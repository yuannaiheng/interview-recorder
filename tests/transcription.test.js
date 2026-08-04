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

test('suppresses delayed and partial microphone echoes from nearby system speech', () => {
  const script = [
    "import sys",
    "sys.path.insert(0, 'backend')",
    "import transcribe",
    "mic=[",
    "{'start':749.75,'end':752.97,'speaker':'\\u6211','text':'\\u62b1\\u6b49\\u6ca1\\u4e8b\\u6ca1\\u4e8b\\u53ef\\u4ee5\\u542c\\u89c1\\u5417\\uff1f'},",
    "{'start':756.63,'end':767.04,'speaker':'\\u6211','text':'\\u63a5\\u4e00\\u4e0b\\u8033\\u673a\\uff0c\\u54ce\\uff0c\\u6211\\u8bf4\\u4f60\\u80fd\\u542c\\u5230\\u5417\\uff1f'},",
    "{'start':869.27,'end':873.71,'speaker':'\\u6211','text':'\\u5463\\uff0c\\u8fd9\\u4e2a\\u4e5f\\u662f\\u884c\\u4e1a\\u5927\\u8d8b\\u52bf\\u5427\\uff0c\\u6211\\u7406\\u89e3\\u6bcf\\u4e2a\\u4eba\\u90fd\\u90fd\\u5f97\\u5b66\\u4e00\\u5b66\\u3002'},",
    "{'start':873.71,'end':883.71,'speaker':'\\u6211','text':'\\u770b\\u8d77\\u6765\\u55ef\\uff0c\\u6211\\u542c\\u8bf4\\u4e86\\uff0c\\u6211\\u542c\\u8bf4\\u7f8e\\u56e2\\u73b0\\u5728\\u975e\\u5e38\\u91cd\\u89c6AI.\\u55ef\\uff0c\\u5bf9\\uff0c\\u662f\\u7684\\uff0c\\u90a3\\u6211\\u4eec\\u804a\\u4e00\\u4e0b\\u9879\\u76ee\\u7ecf\\u5386\\u5427\\u3002'}]",
    "system=[",
    "{'start':751.38,'end':753.56,'speaker':'\\u9762\\u8bd5\\u5b98','text':'\\u62b1\\u6b49\\uff0c\\u53ef\\u4ee5\\u542c\\u89c1\\u5417\\uff1f'},",
    "{'start':753.56,'end':770.47,'speaker':'\\u9762\\u8bd5\\u5b98','text':'\\u7a0d\\u7b49\\u554a\\uff0c\\u6211\\u63a5\\u4e00\\u4e0b\\u8033\\u673a\\u3002'},",
    "{'start':867.11,'end':876.85,'speaker':'\\u9762\\u8bd5\\u5b98','text':'\\u55ef\\uff0c\\u6211\\u542c\\u8bf4\\u4e86\\uff0c\\u6211\\u542c\\u8bf4\\u7f8e\\u56e2\\u73b0\\u5728\\u975e\\u5e38\\u91cd\\u89c6AI.\\u597d\\u7684\\uff0c\\u884c\\uff0c\\u90a3\\u6211\\u4eec\\u804a\\u4e00\\u4e0b\\u9879\\u76ee\\u7ecf\\u5386\\u5427\\u3002'}]",
    "kept, removed = transcribe.remove_cross_track_echoes(mic, system)",
    "print(len(kept), len(removed), [item['start'] for item in kept])"
  ].join('\n');
  const result = spawnSync('python', ['-c', script], {
    cwd: path.resolve(__dirname, '..'),
    encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), '1 3 [869.27]');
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
