const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  candidatePythonPaths,
  findPython,
  isRecoverableStartupFailure,
  isStaleRunningState,
  jobPaths,
  readJob,
  startBackgroundTranscription
} = require('../src/transcription');

test('treats running state without pid as stale', () => {
  assert.equal(isStaleRunningState({
    status: 'running',
    progress: 1,
    message: 'starting',
    updatedAt: Date.now() / 1000
  }), true);
});

test('treats missing local Python startup failure as recoverable', () => {
  assert.equal(
    isRecoverableStartupFailure({
      status: 'failed',
      error: '无法启动本地转写进程：spawn C:\\Users\\choubao\\.interview-recorder\\runtime\\.venv\\Scripts\\python.exe ENOENT'
    }),
    true
  );
  assert.equal(
    isRecoverableStartupFailure({
      status: 'failed',
      error: '音频转换失败：Invalid data found when processing input'
    }),
    false
  );
});

test('suppresses microphone echo duplicated from the system track', () => {
  const script = [
    "import sys",
    "sys.path.insert(0, 'backend')",
    "import transcribe",
    "mic=[{'start':563.69,'end':573.27,'speaker':'\\u6211','text':'\\u55ef\\uff0c\\u5ba2\\u670d\\u55ef\\uff0c\\u90a3\\u8bf4\\u4e00\\u4e0b\\u8fd9\\u4e24\\u4e2a\\u4ea7\\u4ea7\\u54c1\\u4e2a\\u4e2a\\u5728\\u90a3\\u4e2a\\u505a\\u7684\\u4ea7\\u4e4b\\u524d\\uff0c\\u7136\\u540e\\u5bf9\\u5bf9\\u7684\\u5173\\u952e\\u80fd\\u529b\\u7684\\u4e00\\u4e2a\\u8bbe\\u8ba1\\u548c\\u628a\\u63e1\\u662f\\u4ec0\\u4e48\\uff1f'}]",
    "system=[{'start':563.21,'end':572.59,'speaker':'\\u9762\\u8bd5\\u5b98','text':'\\u5ba2\\u670d\\u55ef\\uff0c\\u90a3\\u4e48\\u8bf4\\u4e00\\u4e0b\\u8fd9\\u4e24\\u4e2a\\u4ea7\\u54c1\\uff0c\\u90a3\\u4e2a\\u4f60\\u5728\\u90a3\\u4e2a\\u505a\\u7684\\u505a\\u4e4b\\u524d\\uff0c\\u7136\\u540e\\u5bf9\\u4ed6\\u5173\\u952e\\u80fd\\u529b\\u7684\\u4e00\\u4e2a\\u8bbe\\u8ba1\\u548c\\u628a\\u63e1\\u662f\\u4ec0\\u4e48\\uff1f'}]",
    "kept, removed = transcribe.remove_cross_track_echoes(mic, system)",
    "print(len(kept), len(removed))"
  ].join('; ');
  const result = spawnSync('python', ['-c', script], {
    cwd: path.resolve(__dirname, '..'),
    encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), '0 1');
});

test('rejects a missing packaged Python before spawning', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'missing-python-'));
  const microphonePath = path.join(directory, 'microphone.webm');
  const systemPath = path.join(directory, 'system.webm');
  fs.writeFileSync(microphonePath, '');
  fs.writeFileSync(systemPath, '');
  assert.throws(
    () => startBackgroundTranscription({
      appPath: directory,
      resourcesPath: directory,
      item: { files: { microphonePath, systemPath } },
      runtime: {
        python: path.join(directory, 'missing-python.exe'),
        backend: directory,
        models: directory
      }
    }),
    /本地 Python 不存在/
  );
});

test('prefers explicit Python and project virtual environment', () => {
  const previous = process.env.INTERVIEW_PYTHON;
  process.env.INTERVIEW_PYTHON = 'C:\\custom\\python.exe';
  const candidates = candidatePythonPaths('C:\\project', 'C:\\resources');
  assert.equal(candidates[0], 'C:\\custom\\python.exe');
  assert.equal(candidates[1], path.join('C:\\project', '.venv', 'Scripts', 'python.exe'));
  process.env.INTERVIEW_PYTHON = previous;
});

test('falls back to python command when no environment exists', () => {
  const previous = process.env.INTERVIEW_PYTHON;
  delete process.env.INTERVIEW_PYTHON;
  assert.equal(findPython('Z:\\missing-project', 'Z:\\missing-resources'), 'python');
  process.env.INTERVIEW_PYTHON = previous;
});

test('reads durable background job state and transcript', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'transcription-job-'));
  const item = {
    files: {
      microphonePath: path.join(directory, 'microphone.webm'),
      systemPath: path.join(directory, 'system.webm')
    }
  };
  const paths = jobPaths(item);
  fs.writeFileSync(paths.statePath, JSON.stringify({
    status: 'completed',
    progress: 100,
    message: '没有声音，暂无转写内容'
  }));
  fs.writeFileSync(paths.outputPath, JSON.stringify({
    empty: true,
    segments: []
  }));
  const job = readJob(item);
  assert.equal(job.state.status, 'completed');
  assert.equal(job.state.progress, 100);
  assert.equal(job.transcript.empty, true);
});
