const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

const projectRoot = path.resolve(__dirname, '..');
const apiSource = fs.readFileSync(path.join(projectRoot, 'js/api.js'), 'utf8');
const USER_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
const SUBJECT_ID = 'b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a12';
const ASSIGNMENT_ID = 'c0eebc99-9c0b-4ef8-bb6d-6bb9bd380a13';
const NOTE_ID = 'd0eebc99-9c0b-4ef8-bb6d-6bb9bd380a14';
const SKILL_ID = 'e0eebc99-9c0b-4ef8-bb6d-6bb9bd380a15';

function setupApi() {
  const dom = new JSDOM('<!doctype html>', {
    url: 'http://127.0.0.1:5500/pages/subjects.html',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole(),
  });
  const win = dom.window;
  const calls = [];
  const queue = [];
  let unauthorized = 0;
  win.eval(fs.readFileSync(path.join(projectRoot, 'js/config.js'), 'utf8'));
  win.EDUFORGE_CONFIG.USE_MOCK = false;
  win.EduForgeAuth = {
    async getAccessToken() { return 'test-access-token'; },
    async protectPage() {},
    async handleUnauthorized() { unauthorized += 1; },
  };
  win.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    const next = queue.shift();
    if (!next) throw new Error('Unexpected request');
    return {
      ok: next.status >= 200 && next.status < 300,
      status: next.status,
      headers: { get: (name) => name.toLowerCase() === 'content-type' && next.body !== undefined ? 'application/json' : null },
      json: async () => next.body,
      text: async () => next.body === undefined ? '' : JSON.stringify(next.body),
    };
  };
  win.eval(apiSource);
  return {
    win,
    calls,
    unauthorized: () => unauthorized,
    respond(body, status = 200) { queue.push({ body, status }); },
    last() { return calls[calls.length - 1]; },
  };
}

const subjectRow = (patch = {}) => ({
  id: SUBJECT_ID, user_id: USER_ID, name: 'Biology', description: 'Cells', color: '#34d399',
  created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-02T10:00:00Z', ...patch,
});
const assignmentRow = (patch = {}) => ({
  id: ASSIGNMENT_ID, user_id: USER_ID, subject_id: SUBJECT_ID, title: 'Lab report',
  description: 'Submit the report', due_at: '2026-12-18T18:29:00Z', status: 'pending',
  priority: 'high', completed_at: null, created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-02T10:00:00Z', ...patch,
});
const noteRow = (patch = {}) => ({
  id: NOTE_ID, user_id: USER_ID, subject_id: SUBJECT_ID, title: 'Cell notes',
  content: 'Cell structure', tags: ['revision'], created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-02T10:00:00Z', ...patch,
});
const skillRow = (patch = {}) => ({
  id: SKILL_ID, user_id: USER_ID, name: 'Python', category: 'Programming',
  description: 'Build tools', created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-02T10:00:00Z', ...patch,
});
const progressRow = (patch = {}) => ({
  id: 'f0eebc99-9c0b-4ef8-bb6d-6bb9bd380a16', user_id: USER_ID,
  skill_id: SKILL_ID, level: '62.50', note: 'Built a small app', recorded_at: '2026-12-02T10:00:00Z', ...patch,
});

test('subjects list/get/create/update/delete match FastAPI UUID and snake_case contract', async () => {
  const api = setupApi();
  api.respond([subjectRow()]);
  const list = await api.win.EduForgeApi.subjects.list();
  assert.equal(list[0].id, SUBJECT_ID);
  assert.equal(list[0].color, 'emerald');
  assert.match(api.last().url, /\/subjects\?limit=100&offset=0$/);
  api.respond(subjectRow());
  await api.win.EduForgeApi.subjects.get(SUBJECT_ID);
  assert.match(api.last().url, new RegExp(`/subjects/${SUBJECT_ID}$`));
  api.respond(subjectRow());
  await api.win.EduForgeApi.subjects.create({ name: 'Biology', description: 'Cells', color: 'emerald', code: 'BIO1', credits: 4 });
  assert.equal(api.last().options.method, 'POST');
  assert.deepEqual(JSON.parse(api.last().options.body), { name: 'Biology', description: 'Cells', color: '#34d399' });
  api.respond(subjectRow({ name: 'Advanced Biology' }));
  await api.win.EduForgeApi.subjects.update(SUBJECT_ID, { name: 'Advanced Biology', progress: 90, instructor: 'Not supported' });
  assert.equal(api.last().options.method, 'PATCH');
  assert.deepEqual(JSON.parse(api.last().options.body), { name: 'Advanced Biology' });
  api.respond(undefined, 204);
  assert.equal((await api.win.EduForgeApi.subjects.remove(SUBJECT_ID)).deleted, SUBJECT_ID);
  assert.equal(api.last().options.method, 'DELETE');
});

test('assignments list/get/create/update/delete map subject IDs, due dates, descriptions and statuses', async () => {
  const api = setupApi();
  api.respond([assignmentRow()]);
  const list = await api.win.EduForgeApi.assignments.list();
  assert.equal(list[0].subjectId, SUBJECT_ID);
  assert.equal(list[0].notes, 'Submit the report');
  assert.equal(list[0].priority, 'high');
  api.respond(assignmentRow());
  await api.win.EduForgeApi.assignments.get(ASSIGNMENT_ID);
  assert.match(api.last().url, new RegExp(`/assignments/${ASSIGNMENT_ID}$`));
  api.respond(assignmentRow());
  await api.win.EduForgeApi.assignments.create({
    title: 'Lab report', subjectId: SUBJECT_ID, dueDate: '2026-12-18', notes: 'Submit it',
    status: 'pending', priority: 'high', estimatedHours: 2.5,
  });
  const createBody = JSON.parse(api.last().options.body);
  assert.equal(api.last().options.method, 'POST');
  assert.equal(createBody.subject_id, SUBJECT_ID);
  assert.equal(createBody.description, 'Submit it');
  assert.match(createBody.due_at, /T/);
  assert.equal('estimatedHours' in createBody, false);
  api.respond(assignmentRow({ status: 'completed', completed_at: '2026-12-03T10:00:00Z' }));
  await api.win.EduForgeApi.assignments.update(ASSIGNMENT_ID, { status: 'completed', dueDate: '2026-12-19' });
  assert.equal(api.last().options.method, 'PATCH');
  assert.equal(JSON.parse(api.last().options.body).due_at, new Date('2026-12-19T23:59:00').toISOString());
  api.respond(undefined, 204);
  await api.win.EduForgeApi.assignments.remove(ASSIGNMENT_ID);
  assert.equal(api.last().options.method, 'DELETE');
});

test('notes list/get/create/update/delete map camelCase references and preserve tag arrays', async () => {
  const api = setupApi();
  api.respond([noteRow()]);
  assert.deepEqual((await api.win.EduForgeApi.notes.list())[0].tags, ['revision']);
  api.respond(noteRow());
  await api.win.EduForgeApi.notes.get(NOTE_ID);
  assert.match(api.last().url, new RegExp(`/notes/${NOTE_ID}$`));
  api.respond(noteRow());
  await api.win.EduForgeApi.notes.create({ title: 'Cell notes', content: 'Cell structure', subjectId: SUBJECT_ID, tags: ['revision'] });
  assert.deepEqual(JSON.parse(api.last().options.body), {
    title: 'Cell notes', content: 'Cell structure', subject_id: SUBJECT_ID, tags: ['revision'],
  });
  api.respond(noteRow({ title: 'Updated notes' }));
  await api.win.EduForgeApi.notes.update(NOTE_ID, { title: 'Updated notes', subjectId: null });
  assert.equal(api.last().options.method, 'PATCH');
  assert.deepEqual(JSON.parse(api.last().options.body), { title: 'Updated notes', subject_id: null });
  api.respond(undefined, 204);
  await api.win.EduForgeApi.notes.remove(NOTE_ID);
  assert.equal(api.last().options.method, 'DELETE');
});

test('skills list/get/create and append-only progress map the supported backend fields', async () => {
  const api = setupApi();
  api.respond([skillRow()]);
  api.respond([progressRow()]);
  const list = await api.win.EduForgeApi.skills.list();
  assert.equal(list[0].progress, 62.5);
  assert.equal(list[0].goal, 'Build tools');
  api.respond(skillRow());
  api.respond([progressRow()]);
  await api.win.EduForgeApi.skills.get(SKILL_ID);
  api.respond(skillRow());
  await api.win.EduForgeApi.skills.create({ name: 'Python', category: 'Programming', description: 'Build tools', targetHours: 30, level: 'Advanced' });
  assert.deepEqual(JSON.parse(api.last().options.body), { name: 'Python', category: 'Programming', description: 'Build tools' });
  api.respond(skillRow({ name: 'Python tools', description: 'Build CLI tools' }));
  api.respond([progressRow()]);
  await api.win.EduForgeApi.skills.update(SKILL_ID, { name: 'Python tools', goal: 'Build CLI tools', targetHours: 50 });
  assert.equal(api.last().options.method, 'GET');
  assert.deepEqual(JSON.parse(api.calls[api.calls.length - 2].options.body), { name: 'Python tools', description: 'Build CLI tools' });
  api.respond(progressRow({ level: '65.00' }), 201);
  const entry = await api.win.EduForgeApi.skills.recordProgress(SKILL_ID, 65, 'Practiced testing');
  assert.equal(api.last().options.method, 'POST');
  assert.match(api.last().url, new RegExp(`/skills/${SKILL_ID}/progress$`));
  assert.deepEqual(JSON.parse(api.last().options.body), { level: 65, note: 'Practiced testing' });
  assert.equal(entry.level, 65);
  await assert.rejects(api.win.EduForgeApi.skills.logHours(SKILL_ID, 1), /not supported/);
  await assert.rejects(api.win.EduForgeApi.skills.toggleMilestone(SKILL_ID, 0), /not supported/);
  api.respond(undefined, 204);
  await api.win.EduForgeApi.skills.remove(SKILL_ID);
  assert.equal(api.last().options.method, 'DELETE');
});

test('client rejects invalid UUIDs, dates and progress before sending requests', async () => {
  const api = setupApi();
  await assert.rejects(api.win.EduForgeApi.subjects.get('sub_1'), (err) => err.status === 422);
  await assert.rejects(api.win.EduForgeApi.assignments.create({ title: 'A', dueDate: '2026-02-31', subjectId: SUBJECT_ID }), (err) => err.status === 422);
  await assert.rejects(api.win.EduForgeApi.notes.remove('bad-id'), (err) => err.status === 422);
  await assert.rejects(api.win.EduForgeApi.skills.recordProgress(SKILL_ID, 100.123), (err) => err.status === 422);
  assert.equal(api.calls.length, 0);
});

test('validation details are readable and unauthorized CRUD responses use the auth handler', async () => {
  const api = setupApi();
  api.respond({ detail: [{ loc: ['body', 'name'], msg: 'Field required' }] }, 422);
  await assert.rejects(api.win.EduForgeApi.subjects.create({ name: 'Example' }), (err) => err.status === 422 && /name: Field required/.test(err.message));
  api.respond({ detail: 'Not authenticated' }, 401);
  await assert.rejects(api.win.EduForgeApi.notes.list(), (err) => err.status === 401 && /Not authenticated/.test(err.message));
  assert.equal(api.unauthorized(), 1);
  api.respond({ detail: 'Skill not found' }, 404);
  await assert.rejects(api.win.EduForgeApi.skills.get(SKILL_ID), (err) => err.status === 404 && /Skill not found/.test(err.message));
});
