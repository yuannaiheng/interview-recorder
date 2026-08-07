const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  getRuntimeStatus,
  powershellExecutable,
  runtimePaths
} = require('../src/runtime');

test('uses the absolute Windows PowerShell executable path', () => {
  assert.equal(
    powershellExecutable({ SystemRoot: 'D:\\Windows' }),
    'D:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
  );
});

test('packaged runtime becomes ready only after Python models and dependency marker exist', () => {
  const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'runtime-status-'));
  const paths = runtimePaths({
    appPath: 'C:\\app',
    resourcesPath: 'C:\\resources',
    userDataPath,
    homePath: userDataPath,
    packaged: true
  });
  assert.equal(getRuntimeStatus(paths).ready, false);
  fs.mkdirSync(path.dirname(paths.python), { recursive: true });
  fs.mkdirSync(paths.models, { recursive: true });
  fs.writeFileSync(paths.python, '');
  fs.writeFileSync(path.join(paths.models, 'models-ready.json'), '{}');
  assert.equal(getRuntimeStatus(paths).ready, false);
  fs.writeFileSync(path.join(paths.root, 'dependencies-ready.json'), '{}');
  assert.equal(getRuntimeStatus(paths).ready, true);
});

test('packaged runtime is not ready when FunASR dependencies have not been verified', () => {
  const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'runtime-missing-deps-'));
  const paths = runtimePaths({
    appPath: 'C:\\app',
    resourcesPath: 'C:\\resources',
    userDataPath,
    homePath: userDataPath,
    packaged: true
  });
  fs.mkdirSync(path.dirname(paths.python), { recursive: true });
  fs.mkdirSync(paths.models, { recursive: true });
  fs.writeFileSync(paths.python, '');
  fs.writeFileSync(path.join(paths.models, 'models-ready.json'), '{}');

  assert.equal(getRuntimeStatus(paths).ready, false);
  assert.equal(getRuntimeStatus(paths).status, 'incomplete');
});

test('packaged runtime is not ready when virtualenv base Python is missing', () => {
  const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'runtime-broken-venv-'));
  const paths = runtimePaths({
    appPath: 'C:\\app',
    resourcesPath: 'C:\\resources',
    userDataPath,
    homePath: userDataPath,
    packaged: true
  });
  fs.mkdirSync(path.dirname(paths.python), { recursive: true });
  fs.mkdirSync(paths.models, { recursive: true });
  fs.writeFileSync(paths.python, '');
  fs.writeFileSync(
    path.join(paths.root, '.venv', 'pyvenv.cfg'),
    'home = C:\\missing-python\nexecutable = C:\\missing-python\\python.exe\n'
  );
  fs.writeFileSync(path.join(paths.models, 'models-ready.json'), '{}');

  assert.equal(getRuntimeStatus(paths).ready, false);
  assert.equal(getRuntimeStatus(paths).status, 'broken');
});

test('packaged runtime is not ready when virtualenv points at temporary test Python', () => {
  const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'runtime-temp-venv-'));
  const paths = runtimePaths({
    appPath: 'C:\\app',
    resourcesPath: 'C:\\resources',
    userDataPath,
    homePath: userDataPath,
    packaged: true
  });
  const temporaryPython = path.join(userDataPath, '.fresh-install-test', 'python', 'python.exe');
  fs.mkdirSync(path.dirname(paths.python), { recursive: true });
  fs.mkdirSync(path.dirname(temporaryPython), { recursive: true });
  fs.mkdirSync(paths.models, { recursive: true });
  fs.writeFileSync(paths.python, '');
  fs.writeFileSync(temporaryPython, '');
  fs.writeFileSync(
    path.join(paths.root, '.venv', 'pyvenv.cfg'),
    `home = ${path.dirname(temporaryPython)}\nexecutable = ${temporaryPython}\n`
  );
  fs.writeFileSync(path.join(paths.models, 'models-ready.json'), '{}');

  assert.equal(getRuntimeStatus(paths).ready, false);
  assert.equal(getRuntimeStatus(paths).status, 'broken');
});

test('stale running installer state is reported as interrupted', () => {
  const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'runtime-interrupted-'));
  const paths = runtimePaths({
    appPath: 'C:\\app',
    resourcesPath: 'C:\\resources',
    userDataPath,
    homePath: userDataPath,
    packaged: true
  });
  fs.mkdirSync(paths.root, { recursive: true });
  fs.writeFileSync(paths.state, JSON.stringify({
    status: 'running',
    progress: 48,
    message: '正在安装',
    pid: 99999999
  }));
  assert.equal(getRuntimeStatus(paths).status, 'interrupted');
});
