# Interview AI Summary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add opt-in AI-generated interview summaries after transcription and display them in recording details.

**Architecture:** A small Node module builds a prompt and calls an OpenAI-compatible Chat Completions endpoint with transcript text only. Main-process IPC owns settings, triggering, persistence, and retry; renderer only presents status and summary fields.

**Tech Stack:** Electron main/preload/renderer, Node built-in `fetch`, Electron `safeStorage`, Node test runner.

## Global Constraints

- AI summary is opt-in and disabled until the user configures it.
- Only transcript text is sent; audio files never leave the computer.
- AI failure must not change successful transcription into a failed transcription.
- Empty transcripts show “没有声音，暂无总结内容”。

### Task 1: Summary client and prompt

**Files:**
- Create: `src/ai-summary.js`
- Test: `tests/ai-summary.test.js`

- [ ] Write failing tests for prompt construction, JSON parsing, timeout/error mapping, and empty transcript handling.
- [ ] Run `npm.cmd test -- tests/ai-summary.test.js` and observe failure.
- [ ] Implement `buildSummaryPrompt(transcript)`, `parseSummaryResponse(text)`, and `requestAiSummary({endpoint, model, apiKey, transcript, fetchImpl})`.
- [ ] Run the focused test and then the full test suite.

### Task 2: Settings and main-process integration

**Files:**
- Modify: `src/main.js`
- Modify: `src/preload.js`
- Test: `tests/main-summary.test.js`

- [ ] Add failing tests for opt-in settings, completed-job auto-trigger, persistence to `transcript.summary`, and non-blocking failure state.
- [ ] Add IPC handlers for reading/updating AI settings, storing API Key with safeStorage where available, generating and retrying summaries.
- [ ] Call summary generation after successful transcription synchronization; do not alter transcription status on AI errors.
- [ ] Run focused and full tests.

### Task 3: Settings and details UI

**Files:**
- Modify: `src/renderer/index.html`
- Modify: `src/renderer/renderer.js`
- Modify: `src/renderer/styles.css`

- [ ] Add failing renderer tests for summary rendering and disabled/not-configured states.
- [ ] Add an AI summary settings panel with enable switch, endpoint, model, and API key fields.
- [ ] Render summary sections, generation status, readable errors, and a “重新生成总结” action in details.
- [ ] Preserve scroll position when refreshing summary/log state.
- [ ] Run full tests and package smoke check.

### Task 4: Documentation and release notes

**Files:**
- Modify: `README.md`
- Modify: `CHANGELOG.md`
- Modify: `package.json`

- [ ] Document opt-in behavior, compatible API format, privacy, and offline fallback.
- [ ] Bump version to `0.1.8` and add release notes.
- [ ] Run `npm.cmd test` and `npm.cmd pack` before release.
