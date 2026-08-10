const DEFAULT_ENDPOINT = 'https://api.openai.com/v1/chat/completions';

function transcriptText(transcript) {
  return (transcript?.segments || []).map((s) => `${s.speaker || '未知'}：${s.text || ''}`).filter(Boolean).join('\n');
}

function buildSummaryPrompt(transcript) {
  const text = transcriptText(transcript);
  return `请根据下面的中文面试逐字稿，输出严格 JSON，不要 Markdown。字段必须是 overview（字符串）、keyQuestions（字符串数组）、answerHighlights（字符串数组）、improvementSuggestions（字符串数组）、followUps（字符串数组）。内容客观、简洁，不要臆测。\n\n逐字稿：\n${text}`;
}

function parseSummaryResponse(content) {
  const raw = String(content || '').replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(raw);
  const arr = (v) => Array.isArray(v) ? v.map(String).filter(Boolean).slice(0, 10) : [];
  return { overview: String(parsed.overview || ''), keyQuestions: arr(parsed.keyQuestions), answerHighlights: arr(parsed.answerHighlights), improvementSuggestions: arr(parsed.improvementSuggestions), followUps: arr(parsed.followUps), method: 'ai', generatedAt: new Date().toISOString() };
}

async function requestAiSummary({ endpoint = DEFAULT_ENDPOINT, model, apiKey, transcript, fetchImpl = fetch, timeoutMs = 60000 }) {
  if (!transcript?.segments?.length) return { overview: '没有声音，暂无总结内容', keyQuestions: [], answerHighlights: [], improvementSuggestions: [], followUps: [], method: 'ai', generatedAt: new Date().toISOString() };
  if (!endpoint || !model || !apiKey) throw new Error('请先配置 AI 总结的 API 地址、模型和 API Key');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` }, body: JSON.stringify({ model, temperature: 0.2, messages: [{ role: 'system', content: '你是专业面试复盘助手。' }, { role: 'user', content: buildSummaryPrompt(transcript) }] }), signal: controller.signal });
    if (!response.ok) throw new Error(`AI 请求失败（HTTP ${response.status}）`);
    const data = await response.json();
    return parseSummaryResponse(data.choices?.[0]?.message?.content);
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('AI 总结请求超时');
    throw error;
  } finally { clearTimeout(timer); }
}

module.exports = { DEFAULT_ENDPOINT, buildSummaryPrompt, parseSummaryResponse, requestAiSummary };
