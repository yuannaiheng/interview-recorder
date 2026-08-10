const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSummaryPrompt, parseSummaryResponse, requestAiSummary } = require('../src/ai-summary');

test('builds a Chinese summary prompt from segments', () => {
  assert.match(buildSummaryPrompt({ segments: [{ speaker: '面试官', text: '请介绍项目' }] }), /请介绍项目/);
});
test('parses fenced JSON response', () => {
  const result = parseSummaryResponse('```json\n{"overview":"整体不错","keyQuestions":["项目"],"answerHighlights":[],"improvementSuggestions":[],"followUps":[]}\n```');
  assert.equal(result.overview, '整体不错');
  assert.equal(result.method, 'ai');
});
test('returns empty summary for silent transcript', async () => {
  const result = await requestAiSummary({ transcript: { segments: [] } });
  assert.equal(result.overview, '没有声音，暂无总结内容');
});
