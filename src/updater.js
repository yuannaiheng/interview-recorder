const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

async function checkForUpdate({ repo, currentVersion, fetchImpl = fetch }) {
  const response = await fetchImpl(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { 'User-Agent': 'InterviewRecorder' } });
  if (!response.ok) throw new Error(`检查更新失败（HTTP ${response.status}）`);
  const release = await response.json();
  const version = String(release.tag_name || '').replace(/^v/, '');
  return { available: Boolean(version && version !== currentVersion), version, notes: release.body || '', url: release.assets?.find((a) => /Setup.*\.exe$/i.test(a.name))?.browser_download_url || release.html_url };
}

async function downloadInstaller(url, targetPath, fetchImpl = fetch) {
  const response = await fetchImpl(url, { headers: { 'User-Agent': 'InterviewRecorder' } });
  if (!response.ok) throw new Error(`下载更新失败（HTTP ${response.status}）`);
  const buffer = Buffer.from(await response.arrayBuffer());
  fs.writeFileSync(targetPath, buffer);
  return targetPath;
}

function launchInstaller(installerPath) {
  spawn(installerPath, [], { detached: true, stdio: 'ignore' }).unref();
}

module.exports = { checkForUpdate, downloadInstaller, launchInstaller };
