const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

const root = path.resolve(__dirname, '..');
const USER_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
const SUBJECT_ID = 'b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a12';
const ASSIGNMENT_ID = 'c0eebc99-9c0b-4ef8-bb6d-6bb9bd380a13';
const PROFILE = {
  id: USER_ID, display_name: 'Ada Student', avatar_url: 'https://example.edu/avatar.png',
  created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-02T10:00:00Z',
};

function setup({ responder } = {}) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'http://127.0.0.1:5500/pages/dashboard.html',
    runScripts: 'outside-only', virtualConsole: new VirtualConsole(),
  });
  const win = dom.window;
  const calls = [];
  let unauthorized = 0;
  let emailRequest = null;
  win.eval(fs.readFileSync(path.join(root, 'js/config.js'), 'utf8'));
  win.EDUFORGE_CONFIG.USE_MOCK = false;
  win.EDUFORGE_SESSION.user = { id: USER_ID, fullName: 'Ada Student', email: 'ada@example.edu' };
  win.EduForgeAuth = {
    async getAccessToken() { return 'test-jwt'; },
    async protectPage() {},
    async handleUnauthorized() { unauthorized += 1; },
    async getUser() { return { id: USER_ID, email: 'ada@example.edu', user_metadata: { display_name: 'Ada Auth' } }; },
    async updateEmail(email) { emailRequest = email; return { user: { email: 'ada@example.edu' }, requiresConfirmation: true }; },
  };
  win.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    const result = responder ? responder(String(url), options) : { status: 200, body: {} };
    return {
      ok: result.status >= 200 && result.status < 300,
      status: result.status,
      headers: { get: (key) => key.toLowerCase() === 'content-type' ? 'application/json' : null },
      json: async () => result.body,
      text: async () => JSON.stringify(result.body),
    };
  };
  win.eval(fs.readFileSync(path.join(root, 'js/api.js'), 'utf8'));
  return { win, calls, unauthorized: () => unauthorized, emailRequest: () => emailRequest };
}

function listResponder(overrides = {}) {
  const data = {
    '/dashboard/summary': { status: 200, body: {
      subject_count: 2, assignment_count: 4, pending_assignment_count: 1,
      in_progress_assignment_count: 1, completed_assignment_count: 1,
      overdue_assignment_count: 1, skill_count: 3, latest_skill_progress_count: 2,
    } },
    '/subjects?limit=100&offset=0': { status: 200, body: [{ id: SUBJECT_ID, name: 'Biology', description: '', color: null }] },
    '/assignments?limit=100&offset=0': { status: 200, body: [{
      id: ASSIGNMENT_ID, subject_id: SUBJECT_ID, title: 'Lab report', description: 'Details',
      due_at: '2026-12-20T18:29:00Z', status: 'pending', priority: 'high', completed_at: null,
    }] },
    '/notes?limit=100&offset=0': { status: 200, body: [{ id: 'note-uuid', subject_id: SUBJECT_ID, title: 'Revision', content: '', tags: [] }] },
    ...overrides,
  };
  return (url) => {
    const pathWithQuery = new URL(url).pathname + new URL(url).search;
    return data[pathWithQuery] || { status: 200, body: [] };
  };
}

test('dashboard uses summary counts and existing lists without inventing unavailable statistics', async () => {
  const app = setup({ responder: listResponder() });
  const result = await app.win.EduForgeApi.dashboard.getSummary();
  for (const [key, value] of Object.entries({
    subjectsCount: 2, assignmentsCount: 4, pendingAssignments: 2, pendingOnlyCount: 1,
    inProgressCount: 1, completedAssignments: 1, overdueAssignments: 1,
    notesCount: 1, skillsCount: 3, latestSkillProgressCount: 2,
    completionRate: 25, weeklyStudyHoursTotal: null, avgSkillProgress: null,
  })) assert.equal(result.stats[key], value);
  assert.equal(result.subjects[0].name, 'Biology');
  assert.equal(result.subjects[0].progress, undefined);
  assert.equal(result.upcomingAssignments[0].subjectLabel, 'Biology');
  assert.equal(result.hasWeeklyStudyHours, false);
  assert.ok(app.calls.some((call) => new URL(call.url).pathname === '/dashboard/summary'));
});

test('empty live dashboard normalizes all API counts to zero and has empty collections', async () => {
  const empty = {
    '/dashboard/summary': { status: 200, body: {
      subject_count: 0, assignment_count: 0, pending_assignment_count: 0,
      in_progress_assignment_count: 0, completed_assignment_count: 0,
      overdue_assignment_count: 0, skill_count: 0, latest_skill_progress_count: 0,
    } },
    '/subjects?limit=100&offset=0': { status: 200, body: [] },
    '/assignments?limit=100&offset=0': { status: 200, body: [] },
    '/notes?limit=100&offset=0': { status: 200, body: [] },
  };
  const app = setup({ responder: listResponder(empty) });
  const result = await app.win.EduForgeApi.dashboard.getSummary();
  assert.equal(result.stats.subjectsCount, 0);
  assert.equal(result.stats.assignmentsCount, 0);
  assert.equal(result.stats.notesCount, 0);
  assert.equal(result.stats.skillsCount, 0);
  assert.equal(result.subjects.length, 0);
  assert.equal(result.upcomingAssignments.length, 0);
});

test('dashboard failures surface the backend error and do not switch to mock data', async () => {
  const app = setup({ responder: () => ({ status: 503, body: { detail: 'Database unavailable' } }) });
  await assert.rejects(app.win.EduForgeApi.dashboard.getSummary(), (err) => err.status === 503 && /Database unavailable/.test(err.message));
});

test('live analytics uses supported dashboard summary counts instead of an absent analytics route', async () => {
  const app = setup({ responder: (url) => new URL(url).pathname === '/dashboard/summary'
    ? { status: 200, body: {
      subject_count: 2, assignment_count: 5, pending_assignment_count: 2,
      in_progress_assignment_count: 1, completed_assignment_count: 2,
      overdue_assignment_count: 1, skill_count: 3, latest_skill_progress_count: 2,
    } }
    : { status: 404, body: { detail: 'Not found' } } });
  const result = await app.win.EduForgeApi.analytics.getOverview();
  assert.equal(result.live, true);
  assert.equal(result.subjectCount, 2);
  assert.equal(result.assignmentCount, 5);
  assert.deepEqual(JSON.parse(JSON.stringify(result.assignmentBreakdown)), {
    pending: 2, in_progress: 1, completed: 2, overdue: 1,
  });
  assert.equal(result.totalWeeklyHours, null);
  assert.deepEqual(JSON.parse(JSON.stringify(result.weeklyStudyHours)), []);
  assert.equal(new URL(app.calls[0].url).pathname, '/dashboard/summary');
  assert.equal(app.calls.length, 1);
});

test('profile retrieval combines profile fields with the Supabase Auth email', async () => {
  const app = setup({ responder: (url) => new URL(url).pathname === '/profiles/me'
    ? { status: 200, body: PROFILE } : { status: 200, body: {} } });
  const result = await app.win.EduForgeApi.settings.get();
  assert.equal(result.user.id, USER_ID);
  assert.equal(result.user.fullName, 'Ada Student');
  assert.equal(result.user.email, 'ada@example.edu');
  assert.equal(result.user.avatarUrl, PROFILE.avatar_url);
  assert.equal(new URL(app.calls[0].url).pathname, '/profiles/me');
  assert.equal(app.calls[0].options.method, 'GET');
});

test('profile update sends only supported fields using PATCH snake_case', async () => {
  let body;
  const app = setup({ responder: (url, options) => {
    if (new URL(url).pathname === '/profiles/me') {
      body = JSON.parse(options.body);
      return { status: 200, body: { ...PROFILE, display_name: body.display_name, avatar_url: body.avatar_url } };
    }
    return { status: 200, body: {} };
  } });
  const result = await app.win.EduForgeApi.settings.updateProfile({
    fullName: '  New Name ', avatarUrl: 'https://example.edu/new.png',
  });
  assert.equal(app.calls[0].options.method, 'PATCH');
  assert.deepEqual(body, { display_name: 'New Name', avatar_url: 'https://example.edu/new.png' });
  assert.equal(result.fullName, 'New Name');
  assert.equal(result.email, 'ada@example.edu');
});

test('profile rejects unsupported email/program fields and invalid names or avatar URLs locally', async () => {
  const app = setup();
  for (const patch of [
    { email: 'new@example.edu' }, { program: 'BSc' }, { fullName: ' ' },
    { avatarUrl: 'javascript:alert(1)' },
  ]) {
    await assert.rejects(app.win.EduForgeApi.settings.updateProfile(patch), (err) => err.status === 422);
  }
  assert.equal(app.calls.length, 0);
});

test('email changes are delegated to Supabase Auth and never sent to the profile endpoint', async () => {
  const app = setup();
  const result = await app.win.EduForgeApi.settings.updateEmail('new@example.edu');
  assert.equal(app.emailRequest(), 'new@example.edu');
  assert.equal(result.requiresConfirmation, true);
  assert.equal(app.calls.length, 0);
});

test('profile and dashboard unauthorized responses invoke the existing Auth sign-out handler', async () => {
  const app = setup({ responder: () => ({ status: 401, body: { detail: 'Bearer access token required' } }) });
  await assert.rejects(app.win.EduForgeApi.settings.get(), (err) => err.status === 401);
  assert.equal(app.unauthorized(), 1);
});

test('live theme is session-only and unsupported notification preferences are rejected', async () => {
  const app = setup();
  const result = await app.win.EduForgeApi.settings.updatePreferences({ theme: 'light' });
  assert.equal(result.persisted, false);
  assert.equal(app.win.EDUFORGE_SESSION.theme, 'light');
  await assert.rejects(app.win.EduForgeApi.settings.updatePreferences({ deadlineReminders: true }), (err) => err.status === 422);
  assert.equal(app.calls.length, 0);
});
