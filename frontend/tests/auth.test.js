const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

const root = path.resolve(__dirname, '..');

function setupAuth({ session = null } = {}) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'http://127.0.0.1:5500/pages/login.html',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole(),
  });
  const win = dom.window;
  let callback;
  const calls = {};
  let activeSession = session;
  const fakeClient = {
    auth: {
      getSession: async () => ({ data: { session: activeSession }, error: null }),
      onAuthStateChange: (fn) => { callback = fn; return { data: { subscription: { unsubscribe() {} } } }; },
      signUp: async (args) => { calls.signUp = args; return { data: { user: { id: 'u-1' }, session: null }, error: null }; },
      signInWithPassword: async (args) => { calls.signIn = args; activeSession = { access_token: 'fresh-token', user: { id: 'u-1' } }; return { data: { session: activeSession, user: activeSession.user }, error: null }; },
      signOut: async (options) => { calls.signOut = options || {}; activeSession = null; return { error: null }; },
      getUser: async () => ({ data: { user: { id: 'u-1', email: 'student@example.edu' } }, error: null }),
      updateUser: async (payload) => {
        calls.updateUser = payload;
        return { data: { user: { id: 'u-1', email: 'student@example.edu', new_email: payload.email } }, error: null };
      },
    },
  };
  win.supabase = { createClient: (...args) => { calls.createClient = args; return fakeClient; } };
  win.EDUFORGE_SUPABASE_URL = 'https://sample.supabase.co';
  win.EDUFORGE_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test_only';
  win.eval(fs.readFileSync(path.join(root, 'js/config.js'), 'utf8'));
  win.eval(fs.readFileSync(path.join(root, 'js/supabase-client.js'), 'utf8'));
  return {
    dom, win, calls, fakeClient,
    setSession: (value, event = 'TOKEN_REFRESHED') => { activeSession = value; if (callback) callback(event, value); },
  };
}

test('Supabase client uses only URL and publishable key and enables persistent refreshable PKCE sessions', () => {
  const { calls } = setupAuth();
  assert.deepEqual(calls.createClient.slice(0, 2), ['https://sample.supabase.co', 'sb_publishable_test_only']);
  const options = calls.createClient[2].auth;
  assert.equal(options.storage, calls.createClient[2].auth.storage);
  assert.equal(options.persistSession, true);
  assert.equal(options.autoRefreshToken, true);
  assert.equal(options.detectSessionInUrl, true);
  assert.equal(options.flowType, 'pkce');
});

test('the pinned UMD SDK artifact exposes the browser createClient API used by pages', () => {
  const dom = new JSDOM('<!doctype html>', { runScripts: 'outside-only' });
  const sdkPath = path.join(root, 'node_modules/@supabase/supabase-js/dist/umd/supabase.js');
  dom.window.eval(fs.readFileSync(sdkPath, 'utf8'));
  assert.equal(typeof dom.window.supabase.createClient, 'function');
});

test('registration sends display name metadata and an email-confirmation redirect', async () => {
  const { win, calls } = setupAuth();
  const result = await win.EduForgeAuth.signUp({ fullName: ' Ada Student ', email: 'a@example.edu', password: 'password123' });
  assert.equal(calls.signUp.options.data.display_name, 'Ada Student');
  assert.match(calls.signUp.options.emailRedirectTo, /pages\/login\.html$/);
  assert.equal(result.requiresEmailConfirmation, true);
});

test('registration page explains pending email confirmation and remains on the form', async () => {
  const markup = `<!doctype html><div id="auth-alert" class="hidden"></div>
    <form id="register-form"><input id="reg-name"><input id="reg-email"><input id="reg-program">
    <select id="reg-semester"><option value="1" selected>1</option></select><input id="reg-password">
    <div id="reg-subject-picker"></div><span id="reg-subject-count"></span><input id="reg-custom-subject">
    <button id="reg-add-subject-btn" type="button"></button><button id="register-submit-btn">Create Account</button></form>`;
  const dom = new JSDOM(markup, { url: 'http://127.0.0.1:5500/pages/register.html', runScripts: 'outside-only' });
  const win = dom.window;
  win.EDUFORGE_CONFIG = { USE_MOCK: true };
  win.EDUFORGE_SUBJECT_CATALOG = [{ id: 's1', code: 'CS101', name: 'Foundations' }];
  win.EduForgeUI = { showToast() {}, escapeHtml: (v) => String(v) };
  win.EduForgeApi = { auth: { register: async () => ({ requiresEmailConfirmation: true }) } };
  win.document.getElementById('reg-name').value = 'Ada Student';
  win.document.getElementById('reg-email').value = 'a@example.edu';
  win.document.getElementById('reg-password').value = 'password123';
  win.eval(fs.readFileSync(path.join(root, 'js/pages/auth.js'), 'utf8'));
  win.document.getElementById('register-form').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  const alert = win.document.getElementById('auth-alert');
  assert.match(alert.textContent, /check your email and confirm/i);
  assert.equal(alert.classList.contains('hidden'), false);
});

test('login and logout use Supabase Auth and clear application user state', async () => {
  const { win, calls } = setupAuth();
  const signedIn = await win.EduForgeAuth.signIn({ email: 'a@example.edu', password: 'password123' });
  assert.equal(calls.signIn.email, 'a@example.edu');
  assert.equal(signedIn.session.access_token, 'fresh-token');
  await win.EduForgeAuth.signOut();
  assert.deepEqual(calls.signOut, {});
  assert.equal(win.EDUFORGE_SESSION.user, null);
});

test('email changes use Supabase Auth updateUser and report confirmation when pending', async () => {
  const { win, calls } = setupAuth();
  const result = await win.EduForgeAuth.updateEmail('new@example.edu');
  assert.equal(calls.updateUser.email, 'new@example.edu');
  assert.equal(result.requiresConfirmation, true);
});

test('logout falls back to local session revocation when the network sign-out fails', async () => {
  const { win, calls, fakeClient } = setupAuth({ session: { access_token: 'live-token', user: { id: 'u-1' } } });
  fakeClient.auth.signOut = async (options) => {
    calls.signOut = options || {};
    return options ? { error: null } : { error: new Error('network unavailable') };
  };
  win.EDUFORGE_SESSION.user = { id: 'u-1' };
  await win.EduForgeAuth.signOut();
  assert.equal(calls.signOut.scope, 'local');
  assert.equal(win.EDUFORGE_SESSION.user, null);
});

test('refreshed session token is retrieved through the SDK and never copied into EduForge session storage', async () => {
  const { win, calls, setSession } = setupAuth();
  setSession({ access_token: 'refreshed-token', user: { id: 'u-1', user_metadata: { display_name: 'Ada Student' } } });
  const token = await win.EduForgeAuth.getAccessToken();
  assert.equal(token, 'refreshed-token');
  win.EDUFORGE_SESSION.saveSession({});
  const raw = win.sessionStorage.getItem('eduforge_ephemeral_tab_session_v1');
  assert.equal(raw.includes('refreshed-token'), false);
  assert.equal(calls.createClient[2].auth.autoRefreshToken, true);
  assert.equal(win.EDUFORGE_SESSION.user.fullName, 'Ada Student');
});

test('private-page guard returns false when a live session is absent', async () => {
  const { win } = setupAuth();
  win.EDUFORGE_CONFIG.USE_MOCK = false;
  const original = win.location.replace;
  win.location.replace = () => {};
  const allowed = await win.EduForgeAuth.protectPage();
  win.location.replace = original;
  assert.equal(allowed, false);
});

test('live EduForge requests attach bearer token only to an explicitly trusted API origin', async () => {
  const { win } = setupAuth({ session: { access_token: 'trusted-token' } });
  win.EDUFORGE_CONFIG.USE_MOCK = false;
  win.EDUFORGE_SESSION.loadSession();
  let captured;
  win.fetch = async (url, options) => {
    captured = { url, options };
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => [] };
  };
  win.eval(fs.readFileSync(path.join(root, 'js/mockData.js'), 'utf8'));
  win.eval(fs.readFileSync(path.join(root, 'js/api.js'), 'utf8'));
  await win.EduForgeApi.subjects.list();
  assert.equal(new URL(captured.url).origin, 'http://127.0.0.1:8000');
  assert.equal(captured.options.headers.Authorization, 'Bearer trusted-token');
  win.EDUFORGE_CONFIG.BASE_URL = 'https://attacker.example';
  await assert.rejects(win.EduForgeApi.subjects.list(), /trusted API origin/);
});

test('PingSpace receives only its separate token, never the EduForge Supabase token', async () => {
  const { win } = setupAuth({ session: { access_token: 'supabase-secret-token' } });
  win.EDUFORGE_CONFIG.USE_MOCK = false;
  win.EDUFORGE_CONFIG.USE_MOCK_AI = false;
  let request;
  win.fetch = async (_url, options) => {
    request = options;
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ conversations: [] }) };
  };
  win.eval(fs.readFileSync(path.join(root, 'js/mockData.js'), 'utf8'));
  win.eval(fs.readFileSync(path.join(root, 'js/api.js'), 'utf8'));
  await win.EduForgeApi.ai.listConversations();
  assert.equal(request.headers.Authorization, undefined);
  win.EDUFORGE_SESSION.pingSpaceToken = 'separate-pingspace-token';
  await win.EduForgeApi.ai.listConversations();
  assert.equal(request.headers.Authorization, 'Bearer separate-pingspace-token');
});

test('an expired or invalid backend token triggers local Supabase sign-out handling', async () => {
  const { win } = setupAuth({ session: { access_token: 'expired-token' } });
  win.EDUFORGE_CONFIG.USE_MOCK = false;
  let signedOut = false;
  win.EduForgeAuth.handleUnauthorized = async () => { signedOut = true; };
  win.fetch = async () => ({ ok: false, status: 401, headers: { get: () => 'application/json' }, json: async () => ({ detail: 'Unauthorized' }) });
  win.eval(fs.readFileSync(path.join(root, 'js/mockData.js'), 'utf8'));
  win.eval(fs.readFileSync(path.join(root, 'js/api.js'), 'utf8'));
  await assert.rejects(win.EduForgeApi.subjects.list(), /Unauthorized/);
  assert.equal(signedOut, true);
});
