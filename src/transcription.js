const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

function candidatePythonPaths(appPath, resourcesPath) {
  return [
    process.env.INTERVIEW_PYTHON,
    path.join(appPath, '.venv', 'Scripts', 'python.exe'),
    path.join(resourcesPath || '', 'backend', '.venv', 'Scripts', 'python.exe'),
    'python'
  ].filter(Boolean);
}

function findPython(appPath, resourcesPath) {
  return candidatePythonPaths(appPath, resourcesPath).find(
    (candidate) => candidate === 'python' || fs.existsSync(candidate)
  );
}

function jobPaths(item) {
  const directory = path.dirname(item.files.microphonePath);
  return {
    directory,
    outputPath: path.join(directory, 'transcript.json'),
    statePath: path.join(directory, 'transcription-state.json'),
    logPath: path.join(directory, 'transcription.log')
  };
}

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function writeJson(filePath, value) {
  const temporaryPath = `${filePath}.tmp`;
  fs.writeFileSync(temporaryPath, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(temporaryPath, filePath);
}

function readJob(item) {
  const paths = jobPaths(item);
  return {
    ...paths,
    state: readJson(paths.statePath),
    transcript: readJson(paths.outputPath)
  };
}

function clearJob(item) {
  const paths = jobPaths(item);
  for (const filePath of [paths.statePath, paths.outputPath]) {
    try {
      fs.unlinkSync(filePath);
    } catch {}
  }
}

function readLog(item, maxCharacters = 12000) {
  const job = readJob(item);
  const { logPath } = job;
  const lines = ['转写任务日志'];
  const seen = new Set();
  const append = (line) => {
    const normalized = String(line || '').trim();
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      lines.push(normalized);
    }
  };

  for (const event of job.state?.history || []) {
    const time = new Date(event.time * 1000).toLocaleTimeString('zh-CN', { hour12: false });
    append(`${time}  ${String(event.progress).padStart(3, ' ')}%  ${event.message}`);
  }

  if (!(job.state?.history || []).length && job.state) {
    append(`${job.state.progress ?? 0}%  ${job.state.message || '任务状态已更新'}`);
  }

  try {
    const raw = fs.readFileSync(logPath, 'utf8')
      .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
      .replace(/\r/g, '\n')
      .slice(-maxCharacters);
    for (const rawLine of raw.split('\n')) {
      const line = rawLine.trim();
      if (/^正在.+…?$/.test(line) || line === '转写完成。') append(line.replace(/…$/, ''));
      if (/empty speech/i.test(line)) append('未检测到有效语音，已按静音音轨处理。');
      if (/Traceback|Error:|Exception:|转写失败|音频转换失败/i.test(line)) append(`错误：${line}`);
    }
  } catch {}

  const emptyTracks = job.transcript?.emptyTracks || [];
  if (emptyTracks.includes('microphone')) append('麦克风音轨：没有声音，暂无转写内容。');
  if (emptyTracks.includes('system')) append('系统声音音轨：没有声音，暂无转写内容。');
  if (job.transcript?.empty) append('结果：没有声音，暂无转写内容。');
  else if (job.state?.status === 'completed') {
    append(`结果：转写完成，共 ${job.transcript?.segments?.length || 0} 段文字。`);
  }
  if (job.state?.status === 'failed') append(`结果：转写失败——${job.state.error || '请重试'}`);
  return lines.join('\n');
}

function isProcessRunning(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function isStaleRunningState(state, staleAfterMs = 10 * 60 * 1000) {
  if (state?.status !== 'running') return false;
  if (!Number.isInteger(state.pid) || state.pid <= 0) return true;
  if (!isProcessRunning(state.pid)) return true;
  const updatedAt = Number(state.updatedAt || 0) * 1000;
  return updatedAt > 0 && Date.now() - updatedAt > staleAfterMs;
}

function isRecoverableStartupFailure(state) {
  if (state?.status !== 'failed') return false;
  const error = String(state.error || '');
  return /ENOENT|Python|python\.exe|FunASR 环境尚未安装|本地转写环境尚未安装/.test(error);
}

function startBackgroundTranscription({ appPath, resourcesPath, item, runtime }) {
  const python = runtime?.python || findPython(appPath, resourcesPath);
  const developmentScript = path.join(appPath, 'backend', 'transcribe.py');
  const packagedScript = path.join(resourcesPath || '', 'backend', 'transcribe.py');
  const scriptPath = runtime?.backend
    ? path.join(runtime.backend, 'transcribe.py')
    : (fs.existsSync(developmentScript) ? developmentScript : packagedScript);
  const paths = jobPaths(item);
  const current = readJob(item);

  if (current.state?.status === 'running' && !isStaleRunningState(current.state)) {
    return { started: false, pid: current.state.pid, ...paths };
  }
  if (!python || (python !== 'python' && !fs.existsSync(python))) {
    throw new Error(`本地 Python 不存在：${python || '未找到可用路径'}`);
  }
  for (const [track, filePath] of Object.entries(item.files || {})) {
    if (!fs.existsSync(filePath)) {
      throw new Error(`录音文件不存在（${track}）：${filePath}`);
    }
  }

  const logFd = fs.openSync(paths.logPath, 'a');
  const processHandle = spawn(
    python,
    [
      '-u',
      scriptPath,
      '--microphone',
      item.files.microphonePath,
      '--system',
      item.files.systemPath,
      '--output',
      paths.outputPath,
      '--state',
      paths.statePath
    ],
    {
      cwd: appPath,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', logFd, logFd],
      env: {
        ...process.env,
        MODELSCOPE_CACHE: runtime?.models || path.join(appPath, '.models'),
        HF_HOME: runtime?.models || path.join(appPath, '.models')
      }
    }
  );
  processHandle.once('spawn', () => {
    writeJson(paths.statePath, {
      status: 'running',
      progress: 1,
      message: '后台任务正在启动',
      pid: processHandle.pid,
      updatedAt: Date.now() / 1000
    });
  });
  processHandle.once('error', (error) => {
    const message = `无法启动本地转写进程：${error.message}`;
    try {
      fs.appendFileSync(paths.logPath, `${message}\n`, 'utf8');
      writeJson(paths.statePath, {
        status: 'failed',
        progress: 0,
        message: '转写启动失败',
        error: message,
        updatedAt: Date.now() / 1000
      });
    } catch {}
  });
  processHandle.once('exit', (code) => {
    if (code === 0) return;
    const latest = readJson(paths.statePath);
    if (latest?.status === 'running') {
      writeJson(paths.statePath, {
        ...latest,
        status: 'failed',
        message: '转写进程异常退出',
        error: `本地转写进程退出码：${code}`,
        updatedAt: Date.now() / 1000
      });
    }
  });
  fs.closeSync(logFd);
  processHandle.unref();
  return { started: true, pid: processHandle.pid, ...paths };
}

module.exports = {
  candidatePythonPaths,
  clearJob,
  findPython,
  isProcessRunning,
  isRecoverableStartupFailure,
  isStaleRunningState,
  jobPaths,
  readJob,
  readLog,
  startBackgroundTranscription
};
