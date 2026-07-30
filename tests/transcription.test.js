const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  candidatePythonPaths,
  findPython,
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
