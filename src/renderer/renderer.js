const state = {
  interviews: [],
  currentId: null,
  microphoneStream: null,
  systemStream: null,
  microphoneRecorder: null,
  systemRecorder: null,
  microphoneChunks: [],
  systemChunks: [],
  startedAt: 0,
  accumulatedMs: 0,
  timerHandle: null,
  animationHandle: null,
  paused: false,
  recording: false,
  analysers: []
};

const $ = (selector) => document.querySelector(selector);
const elements = {
  listPage: $('#listPage'),
  detailPage: $('#detailPage'),
  interviewList: $('#interviewList'),
  emptyState: $('#emptyState'),
  recordingCount: $('#recordingCount'),
  searchInput: $('#searchInput'),
  pageTitle: $('#pageTitle'),
  modal: $('#recordingModal'),
  title: $('#recordingTitle'),
  timer: $('#timer'),
  recordingStatus: $('#recordingStatus'),
  startButton: $('#startButton'),
  pauseButton: $('#pauseButton'),
  stopButton: $('#stopButton'),
  closeButton: $('#closeModalButton'),
  micMeter: $('#micMeter'),
  systemMeter: $('#systemMeter'),
  micLevelText: $('#micLevelText'),
  systemLevelText: $('#systemLevelText'),
  detailContent: $('#detailContent'),
  toast: $('#toast'),
  setupOverlay: $('#setupOverlay'),
  setupMessage: $('#setupMessage'),
  setupProgress: $('#setupProgress'),
  setupPercent: $('#setupPercent'),
  retrySetupButton: $('#retrySetupButton')
};

function escapeHtml(value = '') {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
  })[character]);
}

function formatDuration(milliseconds = 0) {
  const seconds = Math.floor(milliseconds / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return [hours, minutes, seconds % 60].map((part) => String(part).padStart(2, '0')).join(':');
}

function formatTimestamp(seconds = 0) {
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.floor(seconds % 60);
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.remove('hidden');
  clearTimeout(showToast.timeout);
  showToast.timeout = setTimeout(() => elements.toast.classList.add('hidden'), 3600);
}

function statusLabel(status) {
  return ({
    pending: '等待转写',
    transcribing: '正在转写',
    completed: '转写完成',
    failed: '转写失败'
  })[status] || status;
}

function transcriptPreview(item) {
  return item.transcript?.segments?.slice(0, 2).map((segment) => segment.text).join(' ') || '';
}

async function loadInterviews() {
  state.interviews = await window.interviewAPI.list();
  elements.recordingCount.textContent = state.interviews.length;
  renderList();
  if (state.currentId) {
    const fresh = await window.interviewAPI.get(state.currentId);
    if (fresh) renderDetail(fresh);
  }
}

async function checkRuntime({ autoInstall = false } = {}) {
  let status = await window.interviewAPI.runtimeStatus();
  if (status.ready) {
    elements.setupOverlay.classList.add('hidden');
    clearInterval(checkRuntime.timer);
    return true;
  }
  elements.setupOverlay.classList.remove('hidden');
  if (autoInstall && status.status !== 'running') {
    status = await window.interviewAPI.installRuntime();
  }
  elements.setupMessage.textContent = status.error
    ? `安装失败：${status.error}`
    : status.message;
  elements.setupProgress.style.width = `${status.progress || 0}%`;
  elements.setupPercent.textContent = `${status.progress || 0}%`;
  elements.retrySetupButton.classList.toggle(
    'hidden',
    !['failed', 'interrupted'].includes(status.status)
  );
  if (status.status === 'running' && !checkRuntime.timer) {
    checkRuntime.timer = setInterval(() => checkRuntime(), 1500);
  }
  return false;
}

function renderList() {
  const query = elements.searchInput.value.trim().toLowerCase();
  const filtered = state.interviews.filter((item) => {
    const text = `${item.title} ${transcriptPreview(item)}`.toLowerCase();
    return text.includes(query);
  });
  elements.emptyState.classList.toggle('hidden', state.interviews.length > 0);
  elements.interviewList.innerHTML = filtered.map((item) => `
    <article class="interview-card" data-id="${item.id}">
      <div class="record-icon">◉</div>
      <div class="card-main" data-open="${item.id}">
        <h3>${escapeHtml(item.title)}</h3>
        <p>${new Date(item.createdAt).toLocaleString('zh-CN')} · ${formatDuration(item.durationMs)}</p>
        ${transcriptPreview(item) ? `<p class="preview">${escapeHtml(transcriptPreview(item))}</p>` : ''}
        ${item.status === 'transcribing' ? `
          <div class="mini-progress"><i style="width:${item.progress || 0}%"></i></div>
          <p class="progress-copy">${escapeHtml(item.progressMessage || '后台转写任务准备中')} · ${item.progress || 0}%</p>
        ` : ''}
      </div>
      <div class="card-actions">
        <span class="status ${item.status}">${statusLabel(item.status)}</span>
        <button class="icon-button" data-delete="${item.id}" title="删除">删除</button>
      </div>
    </article>
  `).join('');

  document.querySelectorAll('[data-open]').forEach((node) => {
    node.addEventListener('click', () => openDetail(node.dataset.open));
  });
  document.querySelectorAll('[data-delete]').forEach((node) => {
    node.addEventListener('click', () => deleteInterview(node.dataset.delete));
  });
}

async function openDetail(id) {
  state.currentId = id;
  const item = await window.interviewAPI.get(id);
  if (!item) return;
  elements.listPage.classList.add('hidden');
  elements.detailPage.classList.remove('hidden');
  elements.pageTitle.textContent = '录音详情';
  renderDetail(item);
}

function renderDetail(item) {
  const previousPageScroll = window.scrollY;
  const previousLogPanel = document.querySelector('.log-panel');
  const keepLogOpen = previousLogPanel?.open || false;
  const previousLogScroll = $('#transcriptionLog')?.scrollTop || 0;
  const segments = item.transcript?.segments || [];
  const summary = item.transcript?.summary;
  elements.detailContent.innerHTML = `
    <div class="detail-hero">
      <div class="detail-top">
        <div>
          <h2>${escapeHtml(item.title)}</h2>
          <p>${new Date(item.createdAt).toLocaleString('zh-CN')} · ${formatDuration(item.durationMs)}</p>
        </div>
        <span class="status ${item.status}">${statusLabel(item.status)}</span>
      </div>
      <div class="audio-grid">
        <div class="audio-box"><strong>我的麦克风</strong><audio controls src="${item.audioUrls.microphone}"></audio></div>
        <div class="audio-box"><strong>系统声音 / 面试官</strong><audio controls src="${item.audioUrls.system}"></audio></div>
      </div>
    </div>
    ${item.status === 'completed' ? `<div class="summary-panel"><div class="summary-head"><h3>AI 面试总结</h3><button id="regenerateSummaryButton" class="secondary">重新生成</button></div>${item.summaryError ? `<div class="error-box">${escapeHtml(item.summaryError)}</div>` : ''}${summary ? `<h4>面试概览</h4><p>${escapeHtml(summary.overview || '暂无')}</p><h4>关键问题</h4><ul>${(summary.keyQuestions || []).map((x) => `<li>${escapeHtml(x)}</li>`).join('') || '<li>暂无</li>'}</ul><h4>回答亮点</h4><ul>${(summary.answerHighlights || []).map((x) => `<li>${escapeHtml(x)}</li>`).join('') || '<li>暂无</li>'}</ul><h4>可改进点</h4><ul>${(summary.improvementSuggestions || []).map((x) => `<li>${escapeHtml(x)}</li>`).join('') || '<li>暂无</li>'}</ul><h4>后续跟进</h4><ul>${(summary.followUps || []).map((x) => `<li>${escapeHtml(x)}</li>`).join('') || '<li>暂无</li>'}</ul>` : '<p>尚未生成总结，请先配置 AI 总结。</p>'}</div>` : ''}
    <div class="transcript-panel">
      <h3>逐字稿</h3>
      ${item.status === 'transcribing' ? '<p>正在调用本地 FunASR 转写，请稍候……</p>' : ''}
      ${item.status === 'transcribing' ? `
        <div class="detail-progress"><i style="width:${item.progress || 0}%"></i></div>
        <p class="progress-copy">${escapeHtml(item.progressMessage || '后台转写任务准备中')} · ${item.progress || 0}%</p>
        <p class="background-note">可以关闭客户端，转写将在后台继续。下次打开会自动恢复任务状态。</p>
      ` : ''}
      ${item.status === 'pending' ? '<p>录音已保存，等待转写任务启动……</p>' : ''}
      ${item.status === 'failed' ? `
        <div class="error-box">${escapeHtml(item.error || '转写失败')}</div>
        <p><button id="retryButton" class="primary">重新转写</button></p>
      ` : ''}
      ${item.status === 'completed' && segments.length === 0 ? `
        <div class="no-audio-box">
          <strong>没有声音，暂无转写内容</strong>
          <p>录音文件已正常保存，你仍然可以在上方播放或删除。</p>
        </div>
      ` : ''}
      ${item.status === 'completed' && segments.length > 0 && item.transcript?.emptyTracks?.length ? `
        <div class="track-warning">${
          item.transcript.emptyTracks.includes('microphone') && item.transcript.emptyTracks.includes('system')
            ? '两条音轨均未检测到声音。'
            : item.transcript.emptyTracks.includes('microphone')
              ? '麦克风音轨没有声音。'
              : '系统声音音轨没有声音。'
        }</div>
      ` : ''}
      ${segments.map((segment) => `
        <div class="segment">
          <time>${formatTimestamp(segment.start)}</time>
          <span class="speaker ${segment.speaker === '面试官' ? 'interviewer' : ''}">${escapeHtml(segment.speaker)}</span>
          <p>${escapeHtml(segment.text)}</p>
        </div>
      `).join('')}
      <details class="log-panel">
        <summary id="loadLogButton">查看转写日志</summary>
        <pre id="transcriptionLog">点击后加载日志…</pre>
      </details>
    </div>
  `;
  $('#retryButton')?.addEventListener('click', async () => {
    showToast('已重新开始转写');
    await window.interviewAPI.retry(item.id);
    await loadInterviews();
  });
  $('#regenerateSummaryButton')?.addEventListener('click', async () => { showToast('正在生成 AI 总结…'); await window.interviewAPI.summarize(item.id); await loadInterviews(); });
  $('#loadLogButton')?.addEventListener('click', async () => {
    await loadReadableLog(item.id, previousLogScroll);
  });
  if (keepLogOpen) {
    const panel = document.querySelector('.log-panel');
    panel.open = true;
    void loadReadableLog(item.id, previousLogScroll);
  }
  requestAnimationFrame(() => window.scrollTo(0, previousPageScroll));
}

document.getElementById('aiSettingsButton')?.addEventListener('click', async () => {
  const current = await window.interviewAPI.getAiSettings();
  const enabled = confirm('是否启用 AI 总结？逐字稿文本将发送到你配置的 AI 服务。');
  const endpoint = prompt('API 地址（OpenAI-compatible）', current.endpoint);
  const model = prompt('模型名称', current.model);
  const apiKey = prompt('API Key（留空保持不变）', '');
  if (endpoint && model) await window.interviewAPI.setAiSettings({ enabled, endpoint, model, ...(apiKey ? { apiKey } : {}) });
  showToast(enabled ? 'AI 总结已启用' : 'AI 总结已关闭');
});
document.getElementById('updateButton')?.addEventListener('click', async () => {
  const button = document.getElementById('updateButton'); button.disabled = true; button.textContent = '检查中…';
  try { const update = await window.interviewAPI.checkUpdate(); if (!update.available) showToast('当前已是最新版本'); else if (confirm(`发现新版本 v${update.version}，现在下载升级吗？`)) { button.textContent = '下载中…'; await window.interviewAPI.installUpdate(update.url); } }
  catch (error) { showToast(error.message || '检查更新失败'); }
  finally { button.disabled = false; button.textContent = '检查更新'; }
});

async function loadReadableLog(id, scrollTop = 0) {
  const log = await window.interviewAPI.getLog(id);
  const output = $('#transcriptionLog');
  if (!output) return;
  output.textContent = log || '暂时还没有日志。';
  output.scrollTop = scrollTop;
}

async function deleteInterview(id) {
  const item = state.interviews.find((candidate) => candidate.id === id);
  if (!confirm(`确定删除“${item?.title || '这条录音'}”吗？音频和转写记录都会被删除。`)) return;
  await window.interviewAPI.delete(id);
  if (state.currentId === id) showListPage();
  await loadInterviews();
  showToast('录音已删除');
}

function showListPage() {
  state.currentId = null;
  elements.detailPage.classList.add('hidden');
  elements.listPage.classList.remove('hidden');
  elements.pageTitle.textContent = '我的面试记录';
}

function openRecorder() {
  elements.modal.classList.remove('hidden');
  elements.title.value = `面试 ${new Date().toLocaleDateString('zh-CN')}`;
}

function setRecorderButtons(mode) {
  elements.startButton.classList.toggle('hidden', mode !== 'ready');
  elements.pauseButton.classList.toggle('hidden', mode !== 'recording');
  elements.stopButton.classList.toggle('hidden', mode !== 'recording');
  elements.closeButton.classList.toggle('hidden', mode === 'recording');
}

function supportedMimeType() {
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']
    .find((type) => MediaRecorder.isTypeSupported(type)) || '';
}

function createRecorder(stream, chunks, mimeType) {
  const recorder = new MediaRecorder(new MediaStream(stream.getAudioTracks()), {
    ...(mimeType ? { mimeType } : {}),
    audioBitsPerSecond: 128000
  });
  recorder.addEventListener('dataavailable', (event) => {
    if (event.data.size) chunks.push(event.data);
  });
  return recorder;
}

function attachMeter(stream, bar, label) {
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  context.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(analyser);
  const data = new Uint8Array(analyser.fftSize);
  const meter = { context, analyser, data, bar, label };
  state.analysers.push(meter);
  return meter;
}

function updateMeters() {
  for (const meter of state.analysers) {
    meter.analyser.getByteTimeDomainData(meter.data);
    let sum = 0;
    for (const value of meter.data) {
      const normalized = (value - 128) / 128;
      sum += normalized * normalized;
    }
    const rms = Math.sqrt(sum / meter.data.length);
    const percentage = Math.min(100, Math.round(rms * 280));
    meter.bar.style.width = `${percentage}%`;
    meter.label.textContent = `${percentage}%`;
  }
  state.animationHandle = requestAnimationFrame(updateMeters);
}

function elapsedMs() {
  return state.accumulatedMs + (state.recording && !state.paused ? Date.now() - state.startedAt : 0);
}

function updateTimer() {
  elements.timer.textContent = formatDuration(elapsedMs());
}

async function startRecording() {
  elements.startButton.disabled = true;
  elements.startButton.textContent = '正在请求权限…';
  try {
    state.microphoneStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false
    });
    state.systemStream = await navigator.mediaDevices.getDisplayMedia({
      audio: true,
      video: { width: 2, height: 2, frameRate: 1 }
    });
    if (!state.systemStream.getAudioTracks().length) throw new Error('没有获得系统声音轨道');

    for (const track of state.systemStream.getVideoTracks()) track.enabled = false;
    const mimeType = supportedMimeType();
    state.microphoneChunks = [];
    state.systemChunks = [];
    state.microphoneRecorder = createRecorder(state.microphoneStream, state.microphoneChunks, mimeType);
    state.systemRecorder = createRecorder(state.systemStream, state.systemChunks, mimeType);
    attachMeter(state.microphoneStream, elements.micMeter, elements.micLevelText);
    attachMeter(state.systemStream, elements.systemMeter, elements.systemLevelText);
    state.microphoneRecorder.start(1000);
    state.systemRecorder.start(1000);
    state.startedAt = Date.now();
    state.accumulatedMs = 0;
    state.paused = false;
    state.recording = true;
    state.timerHandle = setInterval(updateTimer, 250);
    updateMeters();
    elements.recordingStatus.classList.add('active');
    elements.recordingStatus.lastElementChild.textContent = '正在录音';
    elements.pauseButton.textContent = 'Ⅱ 暂停';
    setRecorderButtons('recording');
  } catch (error) {
    cleanupStreams();
    showToast(`无法开始录音：${error.message}`);
    setRecorderButtons('ready');
  } finally {
    elements.startButton.disabled = false;
    elements.startButton.textContent = '● 开始录音';
  }
}

function togglePause() {
  if (!state.recording) return;
  if (!state.paused) {
    state.microphoneRecorder.pause();
    state.systemRecorder.pause();
    state.accumulatedMs += Date.now() - state.startedAt;
    state.paused = true;
    elements.pauseButton.textContent = '▶ 继续';
    elements.recordingStatus.classList.remove('active');
    elements.recordingStatus.lastElementChild.textContent = '已暂停';
  } else {
    state.microphoneRecorder.resume();
    state.systemRecorder.resume();
    state.startedAt = Date.now();
    state.paused = false;
    elements.pauseButton.textContent = 'Ⅱ 暂停';
    elements.recordingStatus.classList.add('active');
    elements.recordingStatus.lastElementChild.textContent = '正在录音';
  }
  updateTimer();
}

function recorderStopped(recorder) {
  if (recorder.state === 'inactive') return Promise.resolve();
  return new Promise((resolve) => recorder.addEventListener('stop', resolve, { once: true }));
}

async function stopRecording() {
  if (!state.recording) return;
  elements.stopButton.disabled = true;
  if (!state.paused) state.accumulatedMs += Date.now() - state.startedAt;
  state.recording = false;
  const microphoneStopped = recorderStopped(state.microphoneRecorder);
  const systemStopped = recorderStopped(state.systemRecorder);
  state.microphoneRecorder.stop();
  state.systemRecorder.stop();
  await Promise.all([microphoneStopped, systemStopped]);

  const mimeType = state.microphoneRecorder.mimeType || 'audio/webm';
  const microphoneBlob = new Blob(state.microphoneChunks, { type: mimeType });
  const systemBlob = new Blob(state.systemChunks, { type: mimeType });
  const payload = {
    title: elements.title.value,
    durationMs: state.accumulatedMs,
    mimeType,
    microphoneBytes: new Uint8Array(await microphoneBlob.arrayBuffer()),
    systemBytes: new Uint8Array(await systemBlob.arrayBuffer())
  };
  cleanupStreams();
  elements.modal.classList.add('hidden');
  resetRecorder();
  const saved = await window.interviewAPI.saveRecording(payload);
  await loadInterviews();
  await openDetail(saved.id);
  showToast('录音已保存，正在本地转写');
}

function cleanupStreams() {
  [state.microphoneStream, state.systemStream].filter(Boolean).forEach((stream) => {
    stream.getTracks().forEach((track) => track.stop());
  });
  state.analysers.forEach((meter) => meter.context.close());
  state.analysers = [];
  cancelAnimationFrame(state.animationHandle);
  clearInterval(state.timerHandle);
}

function resetRecorder() {
  state.recording = false;
  state.paused = false;
  state.accumulatedMs = 0;
  elements.timer.textContent = '00:00:00';
  elements.micMeter.style.width = '0';
  elements.systemMeter.style.width = '0';
  elements.micLevelText.textContent = '0%';
  elements.systemLevelText.textContent = '0%';
  elements.recordingStatus.classList.remove('active');
  elements.recordingStatus.lastElementChild.textContent = '准备开始';
  elements.stopButton.disabled = false;
  setRecorderButtons('ready');
}

$('#newRecordingButton').addEventListener('click', openRecorder);
$('.start-empty').addEventListener('click', openRecorder);
elements.closeButton.addEventListener('click', () => elements.modal.classList.add('hidden'));
elements.startButton.addEventListener('click', startRecording);
elements.pauseButton.addEventListener('click', togglePause);
elements.stopButton.addEventListener('click', stopRecording);
$('#backButton').addEventListener('click', showListPage);
$('#openFolderButton').addEventListener('click', () => window.interviewAPI.openDataFolder());
elements.retrySetupButton.addEventListener('click', () => checkRuntime({ autoInstall: true }));
elements.searchInput.addEventListener('input', renderList);

window.interviewAPI.onChanged(loadInterviews);
window.interviewAPI.onProgress(({ id, message }) => {
  if (state.currentId === id) showToast(message);
});

checkRuntime({ autoInstall: true });
loadInterviews();
