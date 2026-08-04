const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { InterviewStore } = require('../src/store');

test('creates, lists, updates, and deletes an interview', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'interview-store-'));
  const store = new InterviewStore(root);
  const item = store.create({
    title: '测试面试',
    durationMs: 1234,
    microphoneBytes: Uint8Array.from([1, 2]),
    systemBytes: Uint8Array.from([3, 4]),
    mimeType: 'audio/webm'
  });
  assert.equal(store.list().length, 1);
  assert.equal(store.get(item.id).title, '测试面试');
  store.update(item.id, { status: 'completed' });
  assert.equal(store.get(item.id).status, 'completed');
  assert.equal(store.delete(item.id), true);
  assert.equal(store.list().length, 0);
});

test('reads an interview index that starts with a UTF-8 BOM', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'interview-store-bom-'));
  const indexPath = path.join(directory, 'interviews.json');
  fs.writeFileSync(indexPath, '\uFEFF[{"id":"bom-record","createdAt":"2026-08-04T00:00:00.000Z"}]', 'utf8');

  const store = new InterviewStore(directory);

  assert.equal(store.list().length, 1);
  assert.equal(store.get('bom-record').id, 'bom-record');
});
