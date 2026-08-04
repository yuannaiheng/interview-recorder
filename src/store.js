const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function ensureDirectory(directory) {
  fs.mkdirSync(directory, { recursive: true });
  return directory;
}

class InterviewStore {
  constructor(rootDirectory) {
    this.rootDirectory = ensureDirectory(rootDirectory);
    this.indexPath = path.join(this.rootDirectory, 'interviews.json');
    if (!fs.existsSync(this.indexPath)) this.write([]);
  }

  read() {
    try {
      return JSON.parse(fs.readFileSync(this.indexPath, 'utf8').replace(/^\uFEFF/, ''));
    } catch {
      return [];
    }
  }

  write(items) {
    const temporaryPath = `${this.indexPath}.tmp`;
    fs.writeFileSync(temporaryPath, JSON.stringify(items, null, 2), 'utf8');
    fs.renameSync(temporaryPath, this.indexPath);
  }

  list() {
    return this.read().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  get(id) {
    return this.read().find((item) => item.id === id) || null;
  }

  create({ title, durationMs, microphoneBytes, systemBytes, mimeType }) {
    const id = crypto.randomUUID();
    const interviewDirectory = ensureDirectory(path.join(this.rootDirectory, id));
    const extension = mimeType?.includes('ogg') ? 'ogg' : 'webm';
    const microphonePath = path.join(interviewDirectory, `microphone.${extension}`);
    const systemPath = path.join(interviewDirectory, `system.${extension}`);

    fs.writeFileSync(microphonePath, Buffer.from(microphoneBytes));
    fs.writeFileSync(systemPath, Buffer.from(systemBytes));

    const item = {
      id,
      title: title?.trim() || `面试 ${new Date().toLocaleString('zh-CN')}`,
      createdAt: new Date().toISOString(),
      durationMs,
      status: 'pending',
      error: null,
      mimeType: mimeType || 'audio/webm',
      files: { microphonePath, systemPath },
      transcript: null
    };
    const items = this.read();
    items.push(item);
    this.write(items);
    return item;
  }

  update(id, patch) {
    const items = this.read();
    const index = items.findIndex((item) => item.id === id);
    if (index < 0) return null;
    items[index] = { ...items[index], ...patch, updatedAt: new Date().toISOString() };
    this.write(items);
    return items[index];
  }

  delete(id) {
    const items = this.read();
    const item = items.find((candidate) => candidate.id === id);
    if (!item) return false;
    const interviewDirectory = path.resolve(this.rootDirectory, id);
    const root = path.resolve(this.rootDirectory);
    if (interviewDirectory.startsWith(`${root}${path.sep}`) && fs.existsSync(interviewDirectory)) {
      fs.rmSync(interviewDirectory, { recursive: true, force: true });
    }
    this.write(items.filter((candidate) => candidate.id !== id));
    return true;
  }
}

module.exports = { InterviewStore };
