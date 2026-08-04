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

test('suppresses echoes that trail after the end of interviewer speech', () => {
  const script = [
    "import sys",
    "sys.path.insert(0, 'backend')",
    "import transcribe",
    "mic=[",
    "{'start':889.84,'end':890.92,'speaker':'\\u6211','text':'\\u8fd9\\u4e2a\\u662f\\u5b9e\\u7ebf\\u5e26\\u5417\\uff1f'},",
    "{'start':892.31,'end':893.21,'speaker':'\\u6211','text':'\\u865a\\u7ebf\\u5e26\\u7684\\uff1f'},",
    "{'start':1412.6,'end':1421.04,'speaker':'\\u6211','text':'\\u4ece\\u8fd9\\u4e2a\\u5206\\u6570\\u6765\\u53bb\\u770b\\u4f60\\u5bf9\\u4e8e\\u8fd9\\u4e2a\\u8bc4\\u4ef7\\u662f\\u5426\\u548c\\u771f\\u5b9e\\u8fdb\\u884c\\u4e00\\u4e2a\\u8861\\u91cf\\uff0c\\u5c31\\u662f\\u8fd8\\u662f\\u504f\\u7528\\u6237\\u5fc3\\u667a\\uff0c\\u8fd9\\u53ef\\u4ee5\\u5417\\uff1f'},",
    "{'start':1422.85,'end':1424.99,'speaker':'\\u6211','text':'\\u4ed6\\u5bf9\\u89c4\\u6a21\\u4e0a\\u91cc\\u9762\\u6709\\u9884\\u671f\\u5417\\uff1f'},",
    "{'start':1424.99,'end':1427.25,'speaker':'\\u6211','text':'\\u6bd4\\u65b9\\u8bf4\\u8bc4\\u4ef7\\u6709\\u4ec0\\u4e48\\u76ee\\u6807\\u5462\\uff1f'},",
    "{'start':1427.53,'end':1432.23,'speaker':'\\u6211','text':'\\u5c31\\u6bd4\\u65b9\\u8bf4\\u4f60\\u8bf4\\u6682\\u65f6\\u53ef\\u53c2\\u8003\\u4ed6\\u80fd\\u591f\\u52a0\\u901f\\u7528\\u6237\\u7684\\u51b3\\u7b56\\u6548\\u7387\\u5417\\uff1f'}]",
    "system=[",
    "{'start':877.55,'end':884.15,'speaker':'\\u9762\\u8bd5\\u5b98','text':'\\u55ef\\uff0c\\u5bf9\\u6211\\u770b\\u4f60\\u5728d\\u7aef\\u4ea7\\u54c1\\u7cfb\\u7edf\\u8fd8\\u5e26\\u4e86\\u56db\\u4e2a\\u4eba\\u662f\\u5427\\uff0c\\u8fd9\\u4e2a\\u662f\\u5b9e\\u7ebf\\u5e26\\u5417\\uff1f'},",
    "{'start':884.15,'end':886.01,'speaker':'\\u9762\\u8bd5\\u5b98','text':'\\u8fd8\\u662f\\u865a\\u7ebf\\u5e26\\uff1f'},",
    "{'start':1412.37,'end':1414.85,'speaker':'\\u9762\\u8bd5\\u5b98','text':'\\u90a3\\u4ed6\\u5bf9\\u89c4\\u6a21\\u4e0a\\u91cc\\u9762\\u6709\\u9884\\u671f\\u5417\\uff1f'},",
    "{'start':1414.85,'end':1417.48,'speaker':'\\u9762\\u8bd5\\u5b98','text':'\\u6bd4\\u65b9\\u8bf4\\u8bc4\\u4ef7\\u6709\\u4ec0\\u4e48\\u76ee\\u6807\\u5462\\uff1f'},",
    "{'start':1417.48,'end':1422.69,'speaker':'\\u9762\\u8bd5\\u5b98','text':'\\u5c31\\u6bd4\\u65b9\\u8bf4\\u4f60\\u8bf4\\u5728\\u65f6\\u53ef\\u53c2\\u8003\\u4ed6\\u80fd\\u591f\\u52a0\\u901f\\u7528\\u6237\\u7684\\u51b3\\u7b56\\u6548\\u7387\\u5417\\uff1f'}]",
    "kept, removed = transcribe.remove_cross_track_echoes(mic, system)",
    "print(len(kept), len(removed), [item['start'] for item in kept])"
  ].join('\n');
  const result = spawnSync('python', ['-c', script], {
    cwd: path.resolve(__dirname, '..'),
    encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), '1 5 [1412.6]');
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
