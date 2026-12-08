const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

const root = path.resolve(__dirname, '..');
const UUID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

async function renderPage(pageFile, api) {
  const dom = new JSDOM('<!doctype html><main id="page-root"></main>', {
    url: 'http://127.0.0.1:5500/pages/test.html',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole(),
  });
  const win = dom.window;
  let modal = null;
  win.EDUFORGE_CONFIG = { USE_MOCK: false };
  win.EduForgeApi = api;
  win.EduForgeUI = {
    renderAppShell() {},
    renderSkeletonCards: () => '<div>loading</div>',
    renderSkeletonList: () => '<div>loading</div>',
    renderEmptyState: ({ actionLabel, actionId } = {}) => (
      actionLabel ? `<button type="button" id="${actionId || 'empty-action-btn'}">${actionLabel}</button>` : '<div>empty</div>'
    ),
    renderErrorState: ({ message }) => `<div class="error">${message}</div>`,
    renderBadge: (label) => `<span>${label}</span>`,
    renderProgressBar: () => '<div class="progress"></div>',
    escapeHtml: (value) => String(value ?? ''),
    showToast() {},
    closeModal() {},
    openModal(value) { modal = value; },
  };
  win.eval(fs.readFileSync(path.join(root, 'js/pages', pageFile), 'utf8'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { dom, win, modal: () => modal };
}

test('live subjects page renders UUID-backed data and opens an API-supported edit form', async () => {
  const page = await renderPage('subjects.js', {
    subjects: { list: async () => [{ id: UUID, name: 'Biology', description: 'Cells', color: 'emerald', colorHex: '#34d399' }] },
  });
  assert.match(page.win.document.getElementById('page-root').textContent, /Biology/);
  page.win.document.querySelector('.edit-sub-btn').click();
  assert.match(page.modal().bodyHtml, /Subject Name/);
  assert.doesNotMatch(page.modal().bodyHtml, /Course Code|Credits|Instructor|Schedule/);
});

test('live assignments page supports editing and omits unsupported estimated hours', async () => {
  const page = await renderPage('assignments.js', {
    assignments: { list: async () => [{
      id: UUID, subjectId: null, title: 'Lab report', notes: 'Details', dueDate: '2026-12-20',
      status: 'pending', apiStatus: 'pending', priority: 'high',
    }] },
    subjects: { list: async () => [] },
  });
  page.win.document.querySelector('.edit-asg-btn').click();
  assert.match(page.modal().bodyHtml, /Update Assignment/);
  assert.doesNotMatch(page.modal().bodyHtml, /Estimated Hours|asg-hours/);
});

test('live notes page renders and exposes existing note editing', async () => {
  const page = await renderPage('notes.js', {
    notes: { list: async () => [{ id: UUID, subjectId: null, subjectCode: '—', title: 'Revision', content: 'Cell notes', tags: [], updatedAt: 'today' }] },
    subjects: { list: async () => [] },
  });
  assert.match(page.win.document.getElementById('page-root').textContent, /Revision/);
  page.win.document.querySelector('.edit-note-btn').click();
  assert.match(page.modal().bodyHtml, /Update Note/);
});

test('live skills page exposes supported skill CRUD and numeric append-only progress controls', async () => {
  const page = await renderPage('skills.js', {
    skills: { list: async () => [{
      id: UUID, name: 'Python', category: 'Programming', description: 'Build tools', goal: 'Build tools',
      progress: 62.5, progressHistory: [{ level: 62.5, recordedAt: '2026-12-02T10:00:00Z', note: 'Built a small app' }],
    }] },
  });
  const html = page.win.document.getElementById('page-root').innerHTML;
  assert.match(html, /record-progress-form/);
  assert.match(html, /Progress history/);
  assert.match(html, /edit-skill-btn/);
  assert.match(html, /delete-skill-btn/);
  page.win.document.querySelector('.edit-skill-btn').click();
  assert.match(page.modal().bodyHtml, /Update Skill/);
  assert.doesNotMatch(page.modal().bodyHtml, /Current Level|Target Practice Hours/);
});

test('live dashboard shows supported counts and hides unsupported hours, streak, and subject progress', async () => {
  const page = await renderPage('dashboard.js', {
    dashboard: { getSummary: async () => ({
      user: { fullName: 'Ada Student' },
      stats: {
        subjectsCount: 1, assignmentsCount: 2, pendingAssignments: 1, pendingOnlyCount: 1,
        inProgressCount: 0, completedAssignments: 1, overdueAssignments: 0,
        notesCount: 3, skillsCount: 2, latestSkillProgressCount: 1,
        completionRate: 50, weeklyStudyHoursTotal: null, avgSkillProgress: null,
      },
      subjects: [{ id: UUID, name: 'Biology', subjectLabel: 'Biology' }],
      upcomingAssignments: [{ id: UUID, title: 'Lab', subjectLabel: 'Biology', dueDate: '2026-12-20', status: 'pending', priority: 'medium' }],
      weeklyStudyHours: [], hasWeeklyStudyHours: false, hasSubjectProgress: false,
    }) },
    assignments: { update: async () => ({}) },
  });
  const html = page.win.document.getElementById('page-root').innerHTML;
  assert.match(html, /Notes/);
  assert.match(html, />3</);
  assert.match(html, /Skills/);
  assert.match(html, /Weekly study hours are not provided/);
  assert.match(html, /Progress unavailable/);
  assert.doesNotMatch(html, /31\.0|Study streak|AI study suggestion|Database Normalization/);
});

test('live analytics displays available summary counts and identifies unavailable statistics', async () => {
  const page = await renderPage('analytics.js', {
    analytics: { getOverview: async () => ({
      live: true, subjectCount: 1, assignmentCount: 2, skillCount: 1, latestSkillProgressCount: 1,
      assignmentBreakdown: { pending: 1, in_progress: 0, completed: 1, overdue: 0 },
      weeklyStudyHours: [], focusDistribution: [], subjects: [], totalWeeklyHours: null, streakDays: null,
    }) },
  });
  const text = page.win.document.getElementById('page-root').textContent;
  assert.match(text, /Subjects/);
  assert.match(text, /Assignments/);
  assert.match(text, /Weekly study time, focus distribution, consistency streaks, and subject mastery are not available/);
  assert.doesNotMatch(text, /14 Days|Study streak/);
});

test('live settings only exposes profile fields that the APIs can store and keeps email with Auth', async () => {
  const profileCalls = [];
  const emailCalls = [];
  const preferenceCalls = [];
  const page = await renderPage('settings.js', {
    settings: {
      get: async () => ({
        user: { id: UUID, fullName: 'Ada Student', email: 'ada@example.edu', avatarUrl: 'https://example.edu/avatar.png' },
        preferences: { theme: 'dark', apiBaseUrl: 'http://127.0.0.1:8000', useMockApi: false },
      }),
      updateProfile: async (payload) => { profileCalls.push(payload); return {}; },
      updateEmail: async (email) => { emailCalls.push(email); return { requiresConfirmation: true }; },
      updatePreferences: async (payload) => { preferenceCalls.push(payload); return { persisted: false }; },
    },
    health: { check: async () => ({ status: 'ok' }) },
  });
  const html = page.win.document.getElementById('page-root').innerHTML;
  assert.match(html, /Supabase Auth Email/);
  assert.match(html, /Avatar URL/);
  assert.doesNotMatch(html, /for="set-program"|set-goal|set-notif-deadlines|set-notif-email/);
  page.win.document.getElementById('set-name').value = 'Ada Updated';
  page.win.document.getElementById('set-avatar-url').value = 'https://example.edu/new.png';
  page.win.document.getElementById('profile-settings-form').dispatchEvent(new page.win.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(profileCalls[0].fullName, 'Ada Updated');
  assert.equal(profileCalls[0].avatarUrl, 'https://example.edu/new.png');
  assert.equal(Object.hasOwn(profileCalls[0], 'email'), false);
  page.win.document.getElementById('set-email').value = 'new@example.edu';
  page.win.document.getElementById('auth-email-form').dispatchEvent(new page.win.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(emailCalls[0], 'new@example.edu');
  page.win.document.getElementById('set-theme').value = 'light';
  page.win.document.getElementById('pref-settings-form').dispatchEvent(new page.win.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(preferenceCalls[0].theme, 'light');
});

test('create buttons on subjects, assignments, and skills open create modals instead of edit modals', async () => {
  const subjectsPage = await renderPage('subjects.js', {
    subjects: { list: async () => [] },
  });
  subjectsPage.win.document.getElementById('add-subject-btn').click();
  assert.equal(subjectsPage.modal().title, 'Add New Subject');
  assert.match(subjectsPage.modal().bodyHtml, /Save Subject/);

  const assignmentsPage = await renderPage('assignments.js', {
    assignments: { list: async () => [] },
    subjects: { list: async () => [] },
  });
  assignmentsPage.win.document.getElementById('new-asg-btn').click();
  assert.equal(assignmentsPage.modal().title, 'Create Assignment');
  assert.match(assignmentsPage.modal().bodyHtml, /Add Assignment/);

  const emptySkillsPage = await renderPage('skills.js', {
    skills: { list: async () => [] },
  });
  emptySkillsPage.win.document.getElementById('empty-skill-btn').click();
  assert.equal(emptySkillsPage.modal().title, 'Add Technical Skill Goal');
  assert.match(emptySkillsPage.modal().bodyHtml, /Save Skill/);

  const populatedSkillsPage = await renderPage('skills.js', {
    skills: { list: async () => [{ id: UUID, name: 'Python', category: 'Code', description: '', progress: 10, progressHistory: [] }] },
  });
  populatedSkillsPage.win.document.getElementById('new-skill-btn').click();
  assert.equal(populatedSkillsPage.modal().title, 'Add Technical Skill Goal');
  assert.match(populatedSkillsPage.modal().bodyHtml, /Save Skill/);
});
