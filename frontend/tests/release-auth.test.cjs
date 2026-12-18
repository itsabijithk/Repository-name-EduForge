const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

function makeSession(initial = {}) {
  return {
    accessToken: initial.accessToken || null,
    refreshToken: initial.refreshToken || null,
    user: initial.user || null,
    theme: initial.theme || 'dark',
    saved: 0,
    cleared: 0,
    saveSession() { this.saved += 1; },
    clearSession() {
      this.accessToken = null;
      this.refreshToken = null;
      this.user = null;
      this.cleared += 1;
    },
  };
}

function jsonResponse(status, payload) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: () => 'application/json' },
    text: async () => payload == null ? '' : JSON.stringify(payload),
  };
}

function emptyResponse(status = 204) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: () => '' },
    text: async () => '',
  };
}

function createApi(fetchImpl, initialSession) {
  const session = makeSession(initialSession);
  const config = {
    BASE_URL: 'https://api.eduforge.example',
    TIMEOUT_MS: 1000,
    ENDPOINTS: {
      health: '/health',
      auth: {
        login: '/auth/login',
        register: '/auth/register',
        refresh: '/auth/refresh',
        logout: '/auth/logout',
        me: '/auth/me',
        passwordReset: '/auth/password-reset',
        passwordResetComplete: '/auth/password-reset/complete',
      },
      dashboard: { summary: '/dashboard/summary' },
      subjects: '/subjects',
      assignments: '/assignments',
      notes: '/notes',
      skills: '/skills',
      settings: { profile: '/profiles/me' },
    },
  };
  const document = { documentElement: { setAttribute() {} } };
  const window = {
    EDUFORGE_CONFIG: config,
    EDUFORGE_SESSION: session,
    document,
  };
  vm.runInNewContext(read('js/api.js'), {
    window,
    document,
    fetch: fetchImpl,
    AbortController,
    setTimeout,
    clearTimeout,
  });
  return { api: window.EduForgeApi, config, session, document };
}

test('hosted and local configurations always use the real API without mock flags', () => {
  const createWindow = (hostname) => ({
    location: { hostname },
    sessionStorage: { setItem() {}, getItem() { return null; }, removeItem() {} },
    document: { documentElement: { setAttribute() {} } },
  });
  const hosted = createWindow('project-wl108.vercel.app');
  vm.runInNewContext(read('js/config.js'), { window: hosted, URL });
  assert.equal(hosted.EDUFORGE_CONFIG.BASE_URL, 'https://repository-name-eduforge.onrender.com');
  assert.equal('USE_MOCK' in hosted.EDUFORGE_CONFIG, false);

  const local = createWindow('localhost');
  vm.runInNewContext(read('js/config.js'), { window: local, URL });
  assert.equal(local.EDUFORGE_CONFIG.BASE_URL, 'http://127.0.0.1:8000');
  assert.equal('USE_MOCK' in local.EDUFORGE_CONFIG, false);

  const hostedWithLocalOverride = createWindow('project-wl108.vercel.app');
  hostedWithLocalOverride.EDUFORGE_API_BASE = 'http://127.0.0.1:8000';
  assert.throws(
    () => vm.runInNewContext(read('js/config.js'), { window: hostedWithLocalOverride, URL }),
    /Production API base URL must use HTTPS and cannot point to localhost/
  );
});

test('frontend contains no fake students, demo credentials, or mock API implementation', () => {
  const api = read('js/api.js');
  const login = read('pages/login.html');
  const auth = read('js/pages/auth.js');
  assert.equal(fs.existsSync(path.join(root, 'js/mockData.js')), false);
  assert.doesNotMatch(`${api}\n${login}\n${auth}`, /mockCall|mock-jwt|fill-demo-btn|skip to dashboard demo|aarav sharma|eduforge2026/i);
  assert.doesNotMatch(api, /PingSpace|analytics\/overview|milestones/);
});

test('all local HTML asset references resolve in the static deployment', () => {
  const htmlFiles = [];
  function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(target);
      else if (entry.name.endsWith('.html')) htmlFiles.push(target);
    }
  }
  walk(root);

  for (const htmlFile of htmlFiles) {
    const contents = fs.readFileSync(htmlFile, 'utf8');
    const references = [...contents.matchAll(/\b(?:src|href)=["']([^"']+)["']/gi)];
    for (const [, reference] of references) {
      if (/^(?:https?:|mailto:|#|data:|javascript:)/i.test(reference)) continue;
      const localPath = reference.split(/[?#]/, 1)[0];
      assert.equal(
        fs.existsSync(path.resolve(path.dirname(htmlFile), localPath)),
        true,
        `${path.relative(root, htmlFile)} references missing ${reference}`
      );
    }
  }
});

test('registration and login expose email-only fields, confirmation, and password toggles', () => {
  const login = read('pages/login.html');
  const register = read('pages/register.html');
  const auth = read('js/pages/auth.js');
  assert.match(login, /data-password-toggle="login-password"/);
  assert.match(register, /id="reg-confirm-password"/);
  assert.match(register, /data-password-toggle="reg-password"/);
  assert.match(auth, /password !== confirmation/);
  assert.match(auth, /email_confirmation_required/);
  assert.match(auth, /target\.origin === window\.location\.origin/);
  assert.match(auth, /target\.pathname\.startsWith\('\/pages\/'\)/);
});

test('protected pages show a verification gate, preserve next destination, and distinguish service errors', () => {
  for (const page of ['dashboard', 'analytics', 'assignments', 'notes', 'settings', 'skills', 'subjects', 'ai-study-room']) {
    const html = read(`pages/${page}.html`);
    assert.match(html, /ef-auth-pending/);
    assert.match(html, /protected-page\.js/);
  }
  const guard = read('js/protected-page.js');
  assert.match(guard, /auth\.getCurrentUser\(\)/);
  assert.match(guard, /error\.status === 401/);
  assert.match(guard, /login\.html\?next=/);
  assert.match(guard, /Could not verify your session/);
  assert.match(guard, /Retry/);
});

test('login sends the backend contract and persists only returned session tokens', async () => {
  let captured;
  const harness = createApi(async (url, options) => {
    captured = { url, options };
    return jsonResponse(200, {
      access_token: 'access-token',
      refresh_token: 'refresh-token',
      user: { id: 'user-id', email: 'student@example.edu', fullName: 'Student', initials: 'ST' },
    });
  });
  await harness.api.auth.login({ email: ' Student@Example.edu ', password: 'a secret password' });
  assert.equal(captured.url, 'https://api.eduforge.example/auth/login');
  assert.deepEqual(JSON.parse(captured.options.body), { email: 'student@example.edu', password: 'a secret password' });
  assert.equal(harness.session.accessToken, 'access-token');
  assert.equal(harness.session.refreshToken, 'refresh-token');
  assert.equal(harness.session.saved, 1);
});

test('subjects use exact CRUD paths and nullable backend fields', async () => {
  const requests = [];
  const harness = createApi(async (url, options) => {
    requests.push({ url, options });
    if (options.method === 'DELETE') return emptyResponse();
    if (options.method === 'GET') return jsonResponse(200, [{
      id: 'subject-id', user_id: 'user-id', name: 'Biology', description: 'Course notes',
      color: '#38BDF8', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    }]);
    return jsonResponse(options.method === 'POST' ? 201 : 200, {
      id: 'subject-id', user_id: 'user-id', name: 'Biology',
      description: options.method === 'PATCH' ? null : 'Course notes',
      color: '#38BDF8', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    });
  });

  const rows = await harness.api.subjects.list();
  assert.equal(rows[0].description, 'Course notes');
  await harness.api.subjects.create({ name: 'Biology', description: '', color: 'cyan' });
  await harness.api.subjects.update('subject-id', { description: null, color: '#818CF8' });
  await harness.api.subjects.remove('subject-id');
  assert.match(requests[0].url, /\/subjects\?limit=100&offset=0$/);
  assert.equal(requests[1].options.method, 'POST');
  assert.deepEqual(JSON.parse(requests[1].options.body), {
    name: 'Biology', description: null, color: '#38BDF8',
  });
  assert.equal(requests[2].options.method, 'PATCH');
  assert.deepEqual(JSON.parse(requests[2].options.body), {
    description: null, color: '#818CF8',
  });
  assert.equal(requests[3].options.method, 'DELETE');
  assert.equal(requests[3].url, 'https://api.eduforge.example/subjects/subject-id');
});

test('confirmed-email signup sends only supported fields and does not create a session', async () => {
  let captured;
  const harness = createApi(async (url, options) => {
    captured = { url, options };
    return jsonResponse(201, {
      access_token: null,
      refresh_token: null,
      user: { id: 'user-id', email: 'student@example.edu', fullName: 'Student', initials: 'ST' },
      email_confirmation_required: true,
    });
  }, { accessToken: 'stale-access', refreshToken: 'stale-refresh' });
  const result = await harness.api.auth.register({
    fullName: ' Student ',
    email: 'STUDENT@example.edu',
    password: 'a secret password',
    semester: 5,
    program: 'not persisted',
  });
  assert.equal(captured.url, 'https://api.eduforge.example/auth/register');
  assert.deepEqual(JSON.parse(captured.options.body), {
    fullName: 'Student',
    email: 'student@example.edu',
    password: 'a secret password',
  });
  assert.equal(result.email_confirmation_required, true);
  assert.equal(harness.session.accessToken, null);
  assert.equal(harness.session.refreshToken, null);
});

test('401 on a protected request rotates tokens and retries with the new access token', async () => {
  const requests = [];
  const harness = createApi(async (url, options) => {
    requests.push({ url, options });
    if (url.endsWith('/auth/me') && requests.filter((request) => request.url.endsWith('/auth/me')).length === 1) {
      return jsonResponse(401, { detail: 'Expired' });
    }
    if (url.endsWith('/auth/refresh')) {
      return jsonResponse(200, {
        access_token: 'new-access',
        refresh_token: 'new-refresh',
        user: { id: 'user-id' },
      });
    }
    return jsonResponse(200, { id: 'user-id' });
  }, { accessToken: 'old-access', refreshToken: 'old-refresh' });

  assert.equal((await harness.api.auth.getCurrentUser()).id, 'user-id');
  assert.equal(requests.length, 3);
  assert.equal(requests[0].options.headers.Authorization, 'Bearer old-access');
  assert.equal(requests[1].url, 'https://api.eduforge.example/auth/refresh');
  assert.equal(requests[1].options.credentials, 'include');
  assert.deepEqual(JSON.parse(requests[1].options.body), { refresh_token: 'old-refresh' });
  assert.equal(requests[2].options.headers.Authorization, 'Bearer new-access');
  assert.equal(harness.session.refreshToken, 'new-refresh');
});

test('refresh service failure does not erase the existing browser session', async () => {
  const harness = createApi(async (url) => {
    if (url.endsWith('/auth/me')) return jsonResponse(401, { detail: 'Expired' });
    return jsonResponse(503, { detail: 'Auth service unavailable' });
  }, { accessToken: 'old-access', refreshToken: 'old-refresh' });

  await assert.rejects(
    harness.api.auth.getCurrentUser(),
    (error) => error.status === 503 && /Auth service unavailable/.test(error.message)
  );
  assert.equal(harness.session.cleared, 0);
  assert.equal(harness.session.accessToken, 'old-access');
});

test('assignment and note adapters preserve nullable fields and empty note content', async () => {
  const requests = [];
  const harness = createApi(async (url, options) => {
    requests.push({ url, options });
    if (url.includes('/assignments?')) return jsonResponse(200, []);
    if (url.endsWith('/assignments')) {
      return jsonResponse(201, {
        id: 'assignment-id', user_id: 'user-id', subject_id: null, title: 'Untimed task',
        description: null, due_at: null, status: 'pending', priority: 'medium',
        completed_at: null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
      });
    }
    if (url.includes('/notes?')) return jsonResponse(200, []);
    return jsonResponse(201, {
      id: 'note-id', user_id: 'user-id', subject_id: null, title: 'Empty note',
      content: '', tags: [], created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    });
  });

  assert.equal((await harness.api.assignments.list()).length, 0);
  const assignment = await harness.api.assignments.create({ title: 'Untimed task', subjectId: '', dueDate: '' });
  assert.equal(assignment.dueDate, '');
  const assignmentPayload = JSON.parse(requests.find((request) => request.url.endsWith('/assignments')).options.body);
  assert.equal(assignmentPayload.subject_id, null);
  assert.equal(assignmentPayload.due_at, null);

  assert.equal((await harness.api.notes.list()).length, 0);
  const note = await harness.api.notes.create({ title: 'Empty note', subjectId: '', content: '', tags: [] });
  assert.equal(note.content, '');
  const notePayload = JSON.parse(requests.find((request) => request.url.endsWith('/notes')).options.body);
  assert.deepEqual(notePayload, { title: 'Empty note', content: '', subject_id: null, tags: [] });
});

test('dashboard maps only real summary and list data', async () => {
  const requests = [];
  const harness = createApi(async (url) => {
    requests.push(url);
    if (url.endsWith('/dashboard/summary')) {
      return jsonResponse(200, {
        subject_count: 2, assignment_count: 3, pending_assignment_count: 1,
        in_progress_assignment_count: 1, completed_assignment_count: 1,
        overdue_assignment_count: 0, skill_count: 4, latest_skill_progress_count: 2,
      });
    }
    return jsonResponse(200, []);
  });

  const dashboard = await harness.api.dashboard.getSummary();
  assert.equal(dashboard.stats.subjectsCount, 2);
  assert.equal(dashboard.stats.pendingAssignments, 2);
  assert.equal(dashboard.stats.skillsCount, 4);
  assert.equal(dashboard.stats.notesCount, 0);
  assert.equal('weeklyStudyHours' in dashboard, false);
  assert.equal(requests.includes('https://api.eduforge.example/dashboard/summary'), true);
});

test('skills use only supported routes and load real append-only progress snapshots', async () => {
  const requests = [];
  const harness = createApi(async (url, options) => {
    requests.push({ url, options });
    if (url.includes('/skills?')) {
      return jsonResponse(200, [{
        id: 'skill-id', user_id: 'user-id', name: 'Python', category: null,
        description: null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
      }]);
    }
    if (url.endsWith('/skills/skill-id/progress')) {
      if (options.method === 'POST') return jsonResponse(201, { id: 'progress-id', level: 20, note: null });
      return jsonResponse(200, [{ id: 'progress-id', level: 20, note: null, recorded_at: '2026-01-02T00:00:00Z' }]);
    }
    return jsonResponse(201, { id: 'skill-id', name: 'Python', category: null, description: null });
  });

  const skills = await harness.api.skills.list();
  assert.equal(skills[0].progress, 20);
  assert.equal(skills[0].latestProgress.id, 'progress-id');
  await harness.api.skills.logProgress('skill-id', 20, '');
  assert.deepEqual(JSON.parse(requests.find((request) => request.options.method === 'POST').options.body), {
    level: 20, note: null,
  });
  assert.equal(requests.some((request) => request.url.includes('milestones')), false);
});

test('settings use only the profile contract and tab-scoped theme preference', async () => {
  const requests = [];
  const harness = createApi(async (url, options) => {
    requests.push({ url, options });
    return jsonResponse(200, {
      id: 'user-id', display_name: 'Student', avatar_url: null,
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    });
  });

  const settings = await harness.api.settings.get();
  assert.equal(settings.user.fullName, 'Student');
  assert.equal(settings.preferences.theme, 'dark');
  await harness.api.settings.updateProfile({ fullName: 'Updated Student' });
  assert.deepEqual(JSON.parse(requests[1].options.body), { display_name: 'Updated Student' });
  assert.equal(requests[0].url, 'https://api.eduforge.example/profiles/me');
  await harness.api.settings.updatePreferences({ theme: 'light' });
  assert.equal(harness.session.theme, 'light');
  await assert.rejects(
    harness.api.settings.updatePreferences({ emailNotifications: true }),
    (error) => error.status === 400
  );
});

test('logout handles 204 and does not report success when the API fails', async () => {
  const success = createApi(async () => emptyResponse(), { accessToken: 'access', refreshToken: 'refresh' });
  assert.equal((await success.api.auth.logout()).ok, true);
  assert.equal(success.session.cleared, 1);

  const failure = createApi(async () => jsonResponse(503, { detail: 'Logout unavailable' }), {
    accessToken: 'access',
    refreshToken: 'refresh',
  });
  await assert.rejects(failure.api.auth.logout(), (error) => error.status === 503);
  assert.equal(failure.session.cleared, 0);
});

test('unsupported analytics and PingSpace APIs are not exposed to the frontend', () => {
  const harness = createApi(async () => jsonResponse(200, {}));
  assert.equal(harness.api.analytics, undefined);
  assert.equal(harness.api.ai, undefined);
  assert.match(read('js/pages/analytics.js'), /Analytics are not available in V1/);
  assert.match(read('js/pages/ai-study-room.js'), /AI Study Room is unavailable/);
  assert.doesNotMatch(read('js/components.js'), /floating-chat|PingSpace|EduForgeOpenFloatingChat/);
});
