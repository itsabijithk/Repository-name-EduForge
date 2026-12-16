const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

const root = path.resolve(__dirname, '..');
const USER_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
const CONVERSATION_ID = 'b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a12';

function apiHarness() {
  const dom = new JSDOM('<!doctype html>', { url: 'http://localhost/pages/chat.html', runScripts: 'outside-only', virtualConsole: new VirtualConsole() });
  const win = dom.window;
  const calls = [];
  const responses = [];
  win.eval(fs.readFileSync(path.join(root, 'js/config.js'), 'utf8'));
  win.EDUFORGE_CONFIG.USE_MOCK = false;
  win.EduForgeAuth = { async getAccessToken() { return 'test-token'; }, async handleUnauthorized() {} };
  win.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    const response = responses.shift();
    return {
      ok: response.status >= 200 && response.status < 300,
      status: response.status,
      headers: { get: () => response.body === undefined ? null : 'application/json' },
      json: async () => response.body,
      text: async () => JSON.stringify(response.body),
    };
  };
  win.eval(fs.readFileSync(path.join(root, 'js/api.js'), 'utf8'));
  return { win, calls, respond(body, status = 200) { responses.push({ body, status }); } };
}

test('messaging adapter uses authenticated FastAPI routes and normalizes the snake_case contract', async () => {
  const harness = apiHarness();
  harness.respond([{ id: USER_ID, display_name: 'Ada' }]);
  const students = await harness.win.EduForgeApi.messaging.searchStudents('Ad');
  assert.equal(students[0].displayName, 'Ada');
  assert.match(harness.calls[0].url, /\/messaging\/students\?q=Ad&limit=20$/);
  assert.equal(harness.calls[0].options.headers.Authorization, 'Bearer test-token');

  harness.respond([{ id: CONVERSATION_ID, kind: 'direct', name: null, peer_name: 'Ada', last_message: 'Hi', created_at: '2026-12-01T10:00:00Z', last_message_at: null, unread_count: 2, can_add_members: false }]);
  const conversation = (await harness.win.EduForgeApi.messaging.listConversations())[0];
  assert.equal(conversation.title, 'Ada');
  assert.equal(conversation.unreadCount, 2);
  assert.equal(conversation.canAddMembers, false);

  harness.respond({ id: CONVERSATION_ID }, 201);
  await harness.win.EduForgeApi.messaging.createDirect(USER_ID);
  assert.deepEqual(JSON.parse(harness.calls.at(-1).options.body), { student_id: USER_ID });
  harness.respond({ id: CONVERSATION_ID }, 201);
  await harness.win.EduForgeApi.messaging.createGroup('Study group', [USER_ID]);
  assert.deepEqual(JSON.parse(harness.calls.at(-1).options.body), { name: 'Study group', member_ids: [USER_ID] });
  harness.respond({ added: 1 });
  await harness.win.EduForgeApi.messaging.addGroupMembers(CONVERSATION_ID, [USER_ID]);
  assert.match(harness.calls.at(-1).url, new RegExp(`/messaging/conversations/${CONVERSATION_ID}/members$`));
  assert.deepEqual(JSON.parse(harness.calls.at(-1).options.body), { member_ids: [USER_ID] });
  harness.respond([{ id: 'c0eebc99-9c0b-4ef8-bb6d-6bb9bd380a13', conversation_id: CONVERSATION_ID, user_id: USER_ID, sender_name: 'Ada', content: 'Hello', created_at: '2026-12-01T10:01:00Z' }]);
  assert.equal((await harness.win.EduForgeApi.messaging.listMessages(CONVERSATION_ID))[0].content, 'Hello');
  harness.respond({ id: 'd0eebc99-9c0b-4ef8-bb6d-6bb9bd380a14', conversation_id: CONVERSATION_ID, user_id: USER_ID, sender_name: 'Ada', content: 'Reply', created_at: '2026-12-01T10:02:00Z' }, 201);
  assert.equal((await harness.win.EduForgeApi.messaging.sendMessage(CONVERSATION_ID, ' Reply ')).content, 'Reply');
  assert.deepEqual(JSON.parse(harness.calls.at(-1).options.body), { content: 'Reply' });
  harness.respond(undefined, 204);
  await harness.win.EduForgeApi.messaging.markRead(CONVERSATION_ID);
  assert.match(harness.calls.at(-1).url, /\/read$/);
  await assert.rejects(() => harness.win.EduForgeApi.messaging.listMessages('bad-id'), /valid UUID/);
});

test('unauthorized messaging requests invoke Supabase local session handling', async () => {
  const harness = apiHarness();
  let handled = 0;
  harness.win.EduForgeAuth.handleUnauthorized = async () => { handled += 1; };
  harness.respond({ detail: 'Invalid or expired access token' }, 401);
  await assert.rejects(() => harness.win.EduForgeApi.messaging.listConversations(), (error) => error.status === 401);
  assert.equal(handled, 1);
});

test('chat page renders unread counts and escapes message content', async () => {
  const dom = new JSDOM('<main id="page-root"></main>', { url: 'http://localhost/pages/chat.html', runScripts: 'outside-only', virtualConsole: new VirtualConsole() });
  const win = dom.window;
  win.EDUFORGE_CONFIG = { USE_MOCK: false };
  win.EDUFORGE_SESSION = { user: { id: USER_ID } };
  win.EduForgeApi = { messaging: {
    async listConversations() { return [{ id: CONVERSATION_ID, kind: 'direct', title: 'Ada', lastMessage: 'Hi', unreadCount: 2 }]; },
    async listMessages() { return [{ id: 'm1', conversationId: CONVERSATION_ID, userId: 'other', senderName: 'Ada', content: '<script>unsafe()</script>', createdAt: '2026-12-01T10:00:00Z' }]; },
    async markRead() { return { ok: true }; },
  } };
  win.EduForgeUI = {
    renderAppShell() {}, escapeHtml(value) { return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); },
    showToast() {}, openModal() {}, closeModal() {},
  };
  win.eval(fs.readFileSync(path.join(root, 'js/pages/chat.js'), 'utf8'));
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.match(win.document.getElementById('conversation-list').innerHTML, /2 unread messages/);
  win.document.querySelector('[data-conversation-id]').click();
  await new Promise((resolve) => setTimeout(resolve, 10));
  const messages = win.document.getElementById('thread-messages');
  assert.match(messages.textContent, /<script>unsafe\(\)<\/script>/);
  assert.doesNotMatch(messages.innerHTML, /<script>unsafe/);
});

test('chat subscribes to authorized Realtime message inserts and removes the channel on exit', async () => {
  const dom = new JSDOM('<main id="page-root"></main>', { url: 'http://localhost/pages/chat.html', runScripts: 'outside-only', virtualConsole: new VirtualConsole() });
  const win = dom.window;
  let onInsert;
  let removed = false;
  let messageLoads = 0;
  const channel = {
    on(type, filter, handler) { assert.equal(type, 'postgres_changes'); assert.deepEqual(JSON.parse(JSON.stringify(filter)), { event: 'INSERT', schema: 'public', table: 'messages' }); onInsert = handler; return this; },
    subscribe() { return this; },
  };
  win.EDUFORGE_CONFIG = { USE_MOCK: false };
  win.EDUFORGE_SESSION = { user: { id: USER_ID } };
  win.EduForgeAuth = { ready: async () => null, client: { channel: () => channel, removeChannel: async (value) => { assert.equal(value, channel); removed = true; } } };
  win.EduForgeApi = { messaging: {
    async listConversations() { return [{ id: CONVERSATION_ID, kind: 'direct', title: 'Ada', unreadCount: 0 }]; },
    async listMessages() { messageLoads += 1; return []; },
    async markRead() { return { ok: true }; },
  } };
  win.EduForgeUI = { renderAppShell() {}, escapeHtml: (value) => String(value ?? ''), showToast() {} };
  win.eval(fs.readFileSync(path.join(root, 'js/pages/chat.js'), 'utf8'));
  await new Promise((resolve) => setTimeout(resolve, 10));
  win.document.querySelector('[data-conversation-id]').click();
  await new Promise((resolve) => setTimeout(resolve, 10));
  const before = messageLoads;
  await onInsert({ new: { conversation_id: CONVERSATION_ID } });
  assert.equal(messageLoads, before + 1);
  win.dispatchEvent(new win.Event('beforeunload'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(removed, true);
});
