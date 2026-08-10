const test = require('node:test');
const assert = require('node:assert/strict');
const { checkForUpdate } = require('../src/updater');
test('detects a newer GitHub release and selects setup asset', async () => {
  const result = await checkForUpdate({ repo: 'yuannaiheng/interview-recorder', currentVersion: '0.1.7', fetchImpl: async () => ({ ok: true, json: async () => ({ tag_name: 'v0.1.8', html_url: 'https://github.com/x', assets: [{ name: 'InterviewRecorder-Setup-0.1.8-x64.exe', browser_download_url: 'https://download' }] }) }) });
  assert.equal(result.available, true); assert.equal(result.version, '0.1.8'); assert.equal(result.url, 'https://download');
});
