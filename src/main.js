const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, desktopCapturer, ipcMain, session, shell, safeStorage } = require('electron');
const fs = require('node:fs');
const log = require('electron-log/main');
const { InterviewStore } = require('./store');
const {
  clearJob,
  isProcessRunning,
  isRecoverableStartupFailure,
  isStaleRunningState,
  readJob,
  readLog,
  startBackgroundTranscription
} = require('./transcription');
const { getRuntimeStatus, runtimePaths, startRuntimeInstall } = require('./runtime');
const { requestAiSummary, DEFAULT_ENDPOINT } = require('./ai-summary');
const { checkForUpdate, downloadInstaller, launchInstaller } = require('./updater');

let mainWindow;
let store;
let monitorHandle;
let lastMonitorSignature = '';
let runtime;
let aiSettingsPath;
let aiSettings = { enabled: false, endpoint: DEFAULT_ENDPOINT, model: 'gpt-4o-mini', apiKey: '' };

function loadAiSettings() {
  try { const saved = JSON.parse(fs.readFileSync(aiSettingsPath, 'utf8')); aiSettings = { ...aiSettings, ...saved }; } catch {}
  if (aiSettings.apiKey && safeStorage.isEncryptionAvailable()) { try { aiSettings.apiKey = safeStorage.decryptString(Buffer.from(aiSettings.apiKey, 'base64')); } catch { aiSettings.apiKey = ''; } }
}
function saveAiSettings(next) {
  aiSettings = { ...aiSettings, ...next };
  const toSave = { ...aiSettings };
  if (toSave.apiKey && safeStorage.isEncryptionAvailable()) toSave.apiKey = safeStorage.encryptString(toSave.apiKey).toString('base64');
  fs.writeFileSync(aiSettingsPath, JSON.stringify(toSave, null, 2), 'utf8');
}
async function summarize(id) {
  const item = store.get(id); if (!item?.transcript) return;
  if (!item.transcript.segments?.length) return store.update(id, { transcript: { ...item.transcript, summary: await requestAiSummary({ transcript: item.transcript }) } });
  if (!aiSettings.enabled) return;
  try {
    const summary = await requestAiSummary({ ...aiSettings, transcript: item.transcript });
    store.update(id, { transcript: { ...item.transcript, summary } });
    broadcast('interviews:changed');
  } catch (error) {
    store.update(id, { summaryError: error.message });
    broadcast('interviews:changed');
  }
}

function publicInterview(item) {
  if (!item) return null;
  const job = readJob(item);
  return {
    ...item,
    progress: job.state?.progress ?? (item.status === 'completed' ? 100 : 0),
    progressMessage: job.state?.message || null,
    audioUrls: {
      microphone: pathToFileURL(item.files.microphonePath).href,
      system: pathToFileURL(item.files.systemPath).href
    }
  };
}

function broadcast(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

function transcribe(id, { force = false } = {}) {
  const item = store.get(id);
  if (!item) throw new Error('没有找到这条面试记录');
  try {
    const runtimeStatus = getRuntimeStatus(runtime);
    if (!runtimeStatus.ready) {
      throw new Error('本地转写环境尚未安装完成');
    }
    if (force) clearJob(item);
    const task = startBackgroundTranscription({
      appPath: app.getAppPath(),
      resourcesPath: process.resourcesPath,
      item,
      runtime
    });
    const updated = store.update(id, {
      status: 'transcribing',
      error: null,
      transcript: force ? null : item.transcript
    });
    broadcast('interviews:changed');
    return publicInterview(updated);
  } catch (error) {
    log.error('Failed to start transcription', error);
    const friendly = /No module named|not recognized|ENOENT|Python/i.test(error.message)
      ? 'FunASR 环境尚未安装。请运行项目中的 setup-funasr.ps1 后重试。'
      : error.message;
    const updated = store.update(id, { status: 'failed', error: friendly });
    broadcast('interviews:changed');
    return publicInterview(updated);
  }
}

function synchronizeItem(item, { recover = false } = {}) {
  const job = readJob(item);
  if (job.transcript && job.state?.status === 'completed') {
    if (item.status !== 'completed' || !item.transcript) {
      const updated = store.update(item.id, {
        status: 'completed',
        transcript: job.transcript,
        error: null
      });
      summarize(item.id);
      return updated;
    }
    if (!item.transcript.summary && aiSettings.enabled) summarize(item.id);
    return item;
  }
  if (job.state?.status === 'failed') {
    if (recover && isRecoverableStartupFailure(job.state)) return transcribe(item.id, { force: true });
    if (item.status !== 'failed' || item.error !== job.state.error) {
      const updated = store.update(item.id, {
        status: 'failed',
        error: job.state.error || '转写失败，请查看任务日志'
      });
      return updated;
    }
    return item;
  }
  if (item.status === 'pending' || item.status === 'transcribing') {
    const running = job.state?.status === 'running' && !isStaleRunningState(job.state);
    if (recover && !running) return transcribe(item.id);
  }
  return item;
}

function synchronizeAll({ recover = false } = {}) {
  for (const item of store.list()) synchronizeItem(item, { recover });
  const signature = JSON.stringify(store.list().map((item) => {
    const job = readJob(item);
    return [
      item.id,
      item.status,
      item.updatedAt,
      job.state?.status,
      job.state?.progress,
      job.state?.message,
      job.state?.updatedAt
    ];
  }));
  if (signature !== lastMonitorSignature) {
    lastMonitorSignature = signature;
    broadcast('interviews:changed');
  }
}

function startMonitor() {
  clearInterval(monitorHandle);
  monitorHandle = setInterval(() => synchronizeAll({ recover: true }), 2000);
}

function registerHandlers() {
  ipcMain.handle('interviews:list', () => store.list().map(publicInterview));
  ipcMain.handle('interviews:get', (_event, id) => publicInterview(store.get(id)));
  ipcMain.handle('interviews:delete', (_event, id) => store.delete(id));
  ipcMain.handle('interviews:retry', (_event, id) => transcribe(id, { force: true }));
  ipcMain.handle('interviews:log', (_event, id) => {
    const item = store.get(id);
    return item ? readLog(item) : '';
  });
  ipcMain.handle('runtime:status', () => getRuntimeStatus(runtime));
  ipcMain.handle('runtime:install', () => startRuntimeInstall(runtime));
  ipcMain.handle('ai:get-settings', () => ({ ...aiSettings, apiKey: aiSettings.apiKey ? '********' : '' }));
  ipcMain.handle('ai:set-settings', (_event, next) => { saveAiSettings(next); return { ...aiSettings, apiKey: aiSettings.apiKey ? '********' : '' }; });
  ipcMain.handle('ai:summarize', (_event, id) => summarize(id).then(() => publicInterview(store.get(id))));
  ipcMain.handle('app:check-update', () => checkForUpdate({ repo: 'yuannaiheng/interview-recorder', currentVersion: app.getVersion() }));
  ipcMain.handle('app:install-update', async (_event, url) => {
    const target = path.join(app.getPath('temp'), `InterviewRecorder-update-${Date.now()}.exe`);
    await downloadInstaller(url, target);
    launchInstaller(target);
    setTimeout(() => app.quit(), 500);
    return true;
  });
  ipcMain.handle('recording:save', async (_event, payload) => {
    const item = store.create(payload);
    broadcast('interviews:changed');
    transcribe(item.id);
    return publicInterview(item);
  });
  ipcMain.handle('app:open-data-folder', () => shell.openPath(store.rootDirectory));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1220,
    height: 820,
    minWidth: 980,
    minHeight: 680,
    backgroundColor: '#f5f4ef',
    title: '面试录音助手',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  log.initialize();
  store = new InterviewStore(path.join(app.getPath('documents'), '面试录音助手'));
  runtime = runtimePaths({
    appPath: app.getAppPath(),
    resourcesPath: process.resourcesPath,
    userDataPath: app.getPath('userData'),
    homePath: app.getPath('home'),
    packaged: app.isPackaged
  });
  aiSettingsPath = path.join(app.getPath('userData'), 'ai-settings.json');
  loadAiSettings();

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(['media', 'display-capture'].includes(permission));
  });
  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 0, height: 0 }
      });
      callback({ video: sources[0], audio: 'loopback' });
    } catch {
      callback({});
    }
  });

  registerHandlers();
  synchronizeAll({ recover: true });
  startMonitor();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  clearInterval(monitorHandle);
  if (process.platform !== 'darwin') app.quit();
});
