const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

const root = path.resolve(__dirname, '..');
const HISTORY_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
const AI_RECORD = {
  id: HISTORY_ID, user_id: 'b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a12', task_type: 'summarize',
  prompt: 'Summarize this', response: 'A concise summary', provider: 'test', model: 'test-model',
  input_tokens: 12, output_tokens: 6, created_at: '2026-12-08T10:00:00Z',
};

function setup({ responder, mock = false } = {}) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'http://127.0.0.1:5500/pages/ai-study-room.html', runScripts: 'outside-only', virtualConsole: new VirtualConsole(),
  });
  const win = dom.window;
  const calls = [];
  let unauthorized = 0;
  win.eval(fs.readFileSync(path.join(root, 'js/config.js'), 'utf8'));
  win.eval(fs.readFileSync(path.join(root, 'js/mockData.js'), 'utf8'));
  win.EDUFORGE_CONFIG.USE_MOCK = mock;
  win.EduForgeAuth = {
    async getAccessToken() { return 'edu-test-jwt'; },
    async protectPage() {},
    async handleUnauthorized() { unauthorized += 1; },
  };
  win.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    const result = responder ? responder(String(url), options) : { status: 201, body: AI_RECORD };
    return {
      ok: result.status >= 200 && result.status < 300, status: result.status,
      headers: { get: (key) => key.toLowerCase() === 'content-type' ? 'application/json' : null },
      json: async () => result.body, text: async () => JSON.stringify(result.body),
    };
  };
  win.eval(fs.readFileSync(path.join(root, 'js/api.js'), 'utf8'));
  return { win, calls, unauthorized: () => unauthorized };
}

test('EduForge AI methods use the exact authenticated routes and request field names', async () => {
  const app = setup({ responder: (_url, options) => ({ status: 201, body: { ...AI_RECORD, task_type: JSON.parse(options.body || '{}').messages ? 'chat' : AI_RECORD.task_type } }) });
  const ai = app.win.EduForgeApi.ai.study;
  const calls = [
    [() => ai.chat([{ role: 'user', content: 'Help me' }]), '/ai/chat', { messages: [{ role: 'user', content: 'Help me' }] }],
    [() => ai.summarize('A chapter'), '/ai/summarize', { content: 'A chapter' }],
    [() => ai.quiz({ content: 'A chapter', questionCount: 8, difficulty: 'advanced' }), '/ai/quiz', { content: 'A chapter', question_count: 8, difficulty: 'advanced' }],
    [() => ai.studyPlan({ goals: 'Review biology', days: 9, minutesPerDay: 45, constraints: 'Evenings' }), '/ai/study-plan', { goals: 'Review biology', days: 9, minutes_per_day: 45, constraints: 'Evenings' }],
  ];
  for (const [invoke, endpoint, body] of calls) {
    const result = await invoke();
    const request = app.calls.at(-1);
    assert.equal(new URL(request.url).pathname, endpoint);
    assert.equal(request.options.method, 'POST');
    assert.deepEqual(JSON.parse(request.options.body), body);
    assert.equal(request.options.headers.Authorization, 'Bearer edu-test-jwt');
    assert.equal(result.id, HISTORY_ID);
    assert.equal(result.response, AI_RECORD.response);
  }
});

test('AI history maps response records, filters by task type and supports UUID deletion', async () => {
  const app = setup({ responder: (url) => new URL(url).pathname === '/ai/history/a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'
    ? { status: 204, body: null } : { status: 200, body: [AI_RECORD] } });
  const ai = app.win.EduForgeApi.ai.study;
  const records = await ai.listHistory({ taskType: 'summarize', limit: 10, offset: 20 });
  const request = app.calls[0];
  assert.equal(new URL(request.url).pathname, '/ai/history');
  assert.equal(new URL(request.url).searchParams.get('task_type'), 'summarize');
  assert.equal(new URL(request.url).searchParams.get('limit'), '10');
  assert.equal(new URL(request.url).searchParams.get('offset'), '20');
  assert.equal(request.options.method, 'GET');
  assert.deepEqual(JSON.parse(JSON.stringify(records[0])), {
    id: HISTORY_ID, taskType: 'summarize', prompt: 'Summarize this', response: 'A concise summary',
    provider: 'test', model: 'test-model', createdAt: '2026-12-08T10:00:00Z', inputTokens: 12, outputTokens: 6,
  });
  await ai.deleteHistory(HISTORY_ID);
  assert.equal(new URL(app.calls[1].url).pathname, `/ai/history/${HISTORY_ID}`);
  assert.equal(app.calls[1].options.method, 'DELETE');
});

test('AI adapters reject values outside backend request constraints before sending', async () => {
  const app = setup();
  const ai = app.win.EduForgeApi.ai.study;
  await assert.rejects(ai.chat([]), (err) => err.status === 422);
  await assert.rejects(ai.chat([{ role: 'assistant', content: 'not final user' }]), (err) => err.status === 422);
  await assert.rejects(ai.quiz({ content: 'x', questionCount: 21 }), (err) => err.status === 422);
  await assert.rejects(ai.quiz({ content: 'x', difficulty: 'expert' }), (err) => err.status === 422);
  await assert.rejects(ai.studyPlan({ goals: 'x', days: 31 }), (err) => err.status === 422);
  await assert.rejects(ai.studyPlan({ goals: 'x', minutesPerDay: 9 }), (err) => err.status === 422);
  await assert.rejects(ai.deleteHistory('not-a-uuid'), (err) => err.status === 422);
  assert.equal(app.calls.length, 0);
});

test('AI request failures preserve backend errors and unauthorized handling', async () => {
  const app = setup({ responder: () => ({ status: 401, body: { detail: 'Bearer access token required' } }) });
  await assert.rejects(app.win.EduForgeApi.ai.study.summarize('Notes'), (err) => err.status === 401 && /Bearer access token/.test(err.message));
  assert.equal(app.unauthorized(), 1);
});

test('mock EduForge AI is isolated from network calls and keeps local mock history', async () => {
  const app = setup({ mock: true });
  const ai = app.win.EduForgeApi.ai.study;
  const record = await ai.summarize('Mock-only study content');
  assert.match(record.response, /Summary:/);
  assert.equal((await ai.listHistory()).length, 1);
  assert.equal(app.calls.length, 0);
});

test('Study Room presents all backend AI tools and submits chat through the EduForge API adapter', async () => {
  const app = setup({ mock: true });
  const win = app.win;
  win.EDUFORGE_CONFIG.MOCK_DELAY_MS = 0;
  win.document.body.innerHTML = '<div id="app-sidebar"></div><div id="app-topbar"></div><main id="page-root"></main>';
  win.EduForgeUI = {
    renderAppShell() {}, renderSkeletonList: () => '<div>loading</div>',
    escapeHtml: (value) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    showToast() {},
  };
  win.eval(fs.readFileSync(path.join(root, 'js/pages/ai-study-room.js'), 'utf8'));
  await new Promise((resolve) => setTimeout(resolve, 20));
  const html = win.document.getElementById('page-root').innerHTML;
  assert.match(html, /AI Chat/);
  assert.match(html, /Summary/);
  assert.match(html, /Quiz/);
  assert.match(html, /Study Plan/);
  assert.match(html, /Mock mode/);
  win.document.getElementById('ai-chat-input').value = 'Explain photosynthesis';
  win.document.getElementById('ai-chat-form').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(app.calls.length, 0);
  assert.match(win.document.getElementById('page-root').textContent, /Study response: Explain photosynthesis/);
});

test('Study Room tool forms pass values to the summarize, quiz, and study-plan adapters', async () => {
  const app = setup({ mock: true });
  const win = app.win;
  win.EDUFORGE_CONFIG.MOCK_DELAY_MS = 0;
  win.document.body.innerHTML = '<div id="app-sidebar"></div><div id="app-topbar"></div><main id="page-root"></main>';
  win.EduForgeUI = {
    renderAppShell() {}, renderSkeletonList: () => '<div>loading</div>',
    escapeHtml: (value) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    showToast() {},
  };
  const calls = [];
  for (const method of ['summarize', 'quiz', 'studyPlan']) {
    win.EduForgeApi.ai.study[method] = async (payload) => {
      calls.push({ method, payload });
      return { id: HISTORY_ID, taskType: method, response: `${method} result` };
    };
  }
  win.EduForgeApi.ai.study.listHistory = async () => [];
  win.eval(fs.readFileSync(path.join(root, 'js/pages/ai-study-room.js'), 'utf8'));
  await new Promise((resolve) => setTimeout(resolve, 10));

  const clickTask = async (task) => {
    win.document.querySelector(`[data-ai-task="${task}"]`).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  await clickTask('summarize');
  win.document.getElementById('ai-content').value = 'Lecture notes';
  win.document.getElementById('ai-tool-form').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 10));
  await clickTask('quiz');
  win.document.getElementById('ai-content').value = 'Cell biology';
  win.document.getElementById('ai-question-count').value = '7';
  win.document.getElementById('ai-difficulty').value = 'advanced';
  win.document.getElementById('ai-tool-form').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 10));
  await clickTask('study_plan');
  win.document.getElementById('ai-goals').value = 'Revise genetics';
  win.document.getElementById('ai-days').value = '5';
  win.document.getElementById('ai-minutes').value = '40';
  win.document.getElementById('ai-constraints').value = 'Evenings only';
  win.document.getElementById('ai-tool-form').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    { method: 'summarize', payload: 'Lecture notes' },
    { method: 'quiz', payload: { content: 'Cell biology', questionCount: '7', difficulty: 'advanced' } },
    { method: 'studyPlan', payload: { goals: 'Revise genetics', days: '5', minutesPerDay: '40', constraints: 'Evenings only' } },
  ]);
  assert.equal(app.calls.length, 0);
});
