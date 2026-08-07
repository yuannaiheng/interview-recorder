const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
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

const runtimeMessages = {
  STARTING_INSTALLER: '正在启动本地环境安装程序',
  PREPARING_DIRECTORIES: '正在准备安装目录',
  DOWNLOADING_PYTHON: '正在下载 Python 3.11',
  INSTALLING_PYTHON: '正在安装隔离的 Python 3.11',
  CREATING_VIRTUAL_ENV: '正在创建独立运行环境',
  INSTALLING_CPU_ENGINE: '正在安装 CPU 推理引擎，这一步耗时较长',
  INSTALLING_FUNASR: '正在安装 FunASR 和音频组件',
  DOWNLOADING_MODELS: '正在下载中文转写模型，约 2 GB',
  DOWNLOADING_ASR_MODEL: '正在下载主识别模型',
  DOWNLOADING_VAD_MODEL: '正在下载语音检测模型',
  DOWNLOADING_PUNC_MODEL: '正在下载标点模型',
  LOADING_ASR_MODEL: '正在加载中文识别模型',
  MODEL_DOWNLOAD_STALLED: '模型下载长时间没有进展，正在重新连接',
  RETRYING_MODEL_DOWNLOAD: '正在断点续传模型文件',
  VALIDATING_MODELS: '正在验证本地模型',
  RUNTIME_READY: '本地转写环境安装完成',
  INSTALL_FAILED: '安装失败'
};

function powershellExecutable(environment = process.env) {
  const windowsRoot = environment.SystemRoot || environment.WINDIR || 'C:\\Windows';
  return path.join(
    windowsRoot,
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe'
  );
}

function writeRuntimeState(statePath, value) {
  const temporary = `${statePath}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify({
    ...value,
    updatedAt: Date.now() / 1000
  }, null, 2), 'utf8');
  fs.renameSync(temporary, statePath);
}

function localizeRuntimeMessage(message) {
  if (message === 'VALIDATING_DEPENDENCIES') return '正在验证 FunASR 本地依赖';
  return runtimeMessages[message] || message;
}

function isVirtualEnvBaseAvailable(pythonPath) {
  const configPath = path.join(path.dirname(path.dirname(pythonPath)), 'pyvenv.cfg');
  if (!fs.existsSync(configPath)) return true;
  const config = fs.readFileSync(configPath, 'utf8');
  const executable = config.match(/^executable\s*=\s*(.+)$/mi)?.[1]?.trim();
  const home = config.match(/^home\s*=\s*(.+)$/mi)?.[1]?.trim();
  const configuredBase = executable || home || '';
  if (/\.fresh-install-test/i.test(configuredBase)) return false;
  if (executable) return fs.existsSync(executable);
  if (home) return fs.existsSync(path.join(home, 'python.exe'));
  return true;
}

function runtimePaths({ appPath, resourcesPath, userDataPath, homePath, packaged }) {
  if (!packaged) {
    return {
      development: true,
      root: appPath,
      python: path.join(appPath, '.venv', 'Scripts', 'python.exe'),
      models: path.join(appPath, '.models'),
      backend: path.join(appPath, 'backend'),
      state: path.join(appPath, '.runtime-state.json'),
      log: path.join(appPath, '.runtime-install.log')
    };
  }
  const root = path.join(homePath || userDataPath, '.interview-recorder', 'runtime');
  return {
    development: false,
    root,
    python: path.join(root, '.venv', 'Scripts', 'python.exe'),
    models: path.join(root, 'models'),
    backend: path.join(resourcesPath, 'backend'),
    state: path.join(root, 'install-state.json'),
    log: path.join(root, 'install.log')
  };
}

function getRuntimeStatus(paths) {
  const state = readJson(paths.state);
  const pythonExists = fs.existsSync(paths.python);
  const baseAvailable = pythonExists && isVirtualEnvBaseAvailable(paths.python);
  const modelReady = paths.development || fs.existsSync(path.join(paths.models, 'models-ready.json'));
  const dependenciesReady = paths.development || fs.existsSync(path.join(paths.root, 'dependencies-ready.json'));
  const ready = fs.existsSync(paths.python)
    && baseAvailable
    && modelReady
    && dependenciesReady;
  if (pythonExists && !baseAvailable) {
    return {
      ready: false,
      status: 'broken',
      progress: state?.progress || 0,
      message: '本地 Python 环境不完整，需要重新安装',
      error: '虚拟环境依赖的基础 Python 不存在',
      paths
    };
  }
  if (ready) {
    return {
      ready: true,
      status: 'completed',
      progress: 100,
      message: '本地转写环境已就绪',
      paths
    };
  }
  if (pythonExists && baseAvailable && modelReady && !dependenciesReady) {
    return {
      ready: false,
      status: 'incomplete',
      progress: state?.progress || 0,
      message: 'FunASR 本地依赖尚未验证，需要重新安装本地转写环境',
      error: state?.error || null,
      paths
    };
  }
  const running = state?.status === 'running' && isProcessRunning(state.pid);
  const status = running
    ? 'running'
    : (state?.status === 'running' ? 'interrupted' : (state?.status || 'missing'));
  return {
    ready: false,
    status,
    progress: state?.progress || 0,
    message: status === 'interrupted'
      ? '上次安装被中断，可以继续重新安装'
      : localizeRuntimeMessage(state?.message || '需要安装本地转写环境'),
    error: state?.error || null,
    paths
  };
}

function startRuntimeInstall(paths) {
  const current = getRuntimeStatus(paths);
  if (current.ready || current.status === 'running') return current;
  fs.mkdirSync(paths.root, { recursive: true });
  const logFd = fs.openSync(paths.log, 'a');
  const script = path.join(paths.backend, 'install_runtime.ps1');
  writeRuntimeState(paths.state, {
    status: 'running',
    progress: 1,
    message: 'STARTING_INSTALLER',
    pid: process.pid
  });
  const processHandle = spawn(
    powershellExecutable(),
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      script,
      '-RuntimeRoot',
      paths.root,
      '-BackendRoot',
      paths.backend,
      '-StatePath',
      paths.state,
      '-ModelsPath',
      paths.models
    ],
    {
      detached: true,
      windowsHide: true,
      stdio: ['ignore', logFd, logFd]
    }
  );
  fs.closeSync(logFd);
  processHandle.once('spawn', () => {
    writeRuntimeState(paths.state, {
      status: 'running',
      progress: 1,
      message: 'STARTING_INSTALLER',
      pid: processHandle.pid
    });
  });
  processHandle.once('error', (error) => {
    writeRuntimeState(paths.state, {
      status: 'failed',
      progress: 0,
      message: 'INSTALL_FAILED',
      error: `无法启动安装程序：${error.message}`
    });
  });
  processHandle.unref();
  return {
    ready: false,
    status: 'running',
    progress: 1,
    message: '正在启动安装程序',
    paths
  };
}

module.exports = {
  getRuntimeStatus,
  powershellExecutable,
  runtimePaths,
  startRuntimeInstall
};
