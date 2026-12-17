(function () {
  const api = window.EduForgeApi;
  const ui = window.EduForgeUI;
  const root = document.getElementById('page-root');

  let currentSearch = '';
  let cachedSummary = null;

  const weekdayLabel = () =>
    new Date().toLocaleDateString('en-US', { weekday: 'long' }).toUpperCase();

  const tagForAssignment = (a) => {
    if (a.status === 'overdue' || a.priority === 'high') return ui.renderBadge('Due soon', 'amber');
    if (a.status === 'in_progress') return ui.renderBadge('In progress', 'indigo');
    if (a.status === 'completed') return ui.renderBadge('Done', 'emerald');
    return ui.renderBadge('Study', 'cyan');
  };

  function renderDashboardView(data) {
    const live = !window.EDUFORGE_CONFIG.USE_MOCK;
    const stats = data.stats || {};
    if (
      (live && !stats.subjectsCount && !stats.assignmentsCount && !stats.notesCount && !stats.skillsCount)
      || (!live && !data.subjects.length && !data.upcomingAssignments.length && stats.subjectsCount === 0)
    ) {
      root.innerHTML = ui.renderEmptyState({
        title: 'Your dashboard is currently empty',
        description: live
          ? 'Add a subject, assignment, note, or skill to begin your dashboard.'
          : 'Add your semester subjects and assignments, or switch State back to Normal to explore sample student data.',
        actionLabel: 'Add First Subject',
        actionId: 'dash-empty-cta',
      });
      const cta = document.getElementById('dash-empty-cta');
      if (cta) cta.addEventListener('click', () => (window.location.href = 'subjects.html'));
      return;
    }

    const firstName = (data.user && data.user.fullName ? data.user.fullName : 'Student').split(' ')[0];
    const q = currentSearch.trim().toLowerCase();

    const filteredTasks = data.upcomingAssignments.filter(
      (a) => !q || a.title.toLowerCase().includes(q) || String(a.subjectCode || a.subjectLabel || '').toLowerCase().includes(q)
    );
    const filteredSubjects = data.subjects.filter(
      (s) => !q || s.name.toLowerCase().includes(q) || String(s.code || '').toLowerCase().includes(q)
    );

    const maxHours = Math.max(...(data.weeklyStudyHours || []).map((d) => d.hours), 1);
    const firstSubjectName = (data.subjects[0] && data.subjects[0].name) || (live ? 'your subjects' : 'Database Normalization');

    root.innerHTML = `
      <section class="welcome-banner">
        <div>
          <div class="date">${weekdayLabel()} · YOUR PERSONAL DASHBOARD</div>
          <h3>Welcome back, ${ui.escapeHtml(firstName)} <span style="color:#7ce5ff;">✦</span></h3>
          <p>${live ? 'Your dashboard reflects records and counts currently available from EduForge.' : `Ready to make progress on your goals today? (${ui.escapeHtml(data.user.program)} · ${ui.escapeHtml(data.user.semester)})`}</p>
        </div>
        <button type="button" id="welcome-chat-btn" class="btn btn-primary">Chat with AI assistant ↗</button>
      </section>

      ${live ? `<section class="grid-4 mb-4" aria-label="Key academic metrics">
        <div class="stat-card"><div class="stat-label">Subjects</div><div class="stat-value">${stats.subjectsCount}</div><div class="stat-meta">Stored subjects</div></div>
        <div class="stat-card"><div class="stat-label">Assignments</div><div class="stat-value">${stats.assignmentsCount}</div><div class="stat-meta">${stats.pendingOnlyCount} pending · ${stats.inProgressCount} active · ${stats.completedAssignments} complete · ${stats.overdueAssignments} overdue</div></div>
        <div class="stat-card"><div class="stat-label">Notes</div><div class="stat-value">${stats.notesCount}</div><div class="stat-meta">Stored study notes</div></div>
        <div class="stat-card"><div class="stat-label">Skills</div><div class="stat-value">${stats.skillsCount}</div><div class="stat-meta">${stats.latestSkillProgressCount} with progress recorded</div></div>
      </section>` : `<section class="grid-4 mb-4" aria-label="Key academic metrics">
        <div class="stat-card">
          <div class="flex justify-between items-center">
            <span class="stat-label">Active subjects</span>
            <span class="stat-icon">▤</span>
          </div>
          <div class="stat-value">${String(data.stats.subjectsCount).padStart(2, '0')}</div>
          <div class="stat-meta">↑ Your learning space</div>
        </div>

        <div class="stat-card">
          <div class="flex justify-between items-center">
            <span class="stat-label">Pending tasks</span>
            <span class="stat-icon" style="color:#ffc878;">✓</span>
          </div>
          <div class="stat-value" id="dash-pending-count">${String(data.stats.pendingAssignments).padStart(2, '0')}</div>
          <div class="stat-meta" style="color:var(--orange);">Keep your deadlines close</div>
        </div>

        <div class="stat-card">
          <div class="flex justify-between items-center">
            <span class="stat-label">Study hours</span>
            <span class="stat-icon" style="color:#bd9cff;">◷</span>
          </div>
          <div class="stat-value">${data.stats.weeklyStudyHoursTotal ?? 31.0} <small style="font-size:13px;color:var(--text-secondary);">hrs</small></div>
          <div class="stat-meta">This week</div>
        </div>

        <div class="stat-card">
          <div class="flex justify-between items-center">
            <span class="stat-label">Study streak</span>
            <span class="stat-icon" style="color:#ffb36d;">✦</span>
          </div>
          <div class="stat-value">${data.user.streakDays || 1} <small style="font-size:13px;color:var(--text-secondary);">days</small></div>
          <div class="stat-meta">Build your momentum</div>
        </div>
      </section>`}

      <div class="grid-main-aside">
        <div>
          <section class="card mb-4">
            <div class="card-header">
              <h2 class="card-title">Today's focus</h2>
              <a href="assignments.html" style="font-size:12px;color:var(--cyan);">View all tasks →</a>
            </div>
            <div id="dash-focus-list">
              ${
                filteredTasks.length
                  ? filteredTasks
                      .map((a) => {
                        const isDone = a.status === 'completed';
                        return `
                        <div class="task-row ${isDone ? 'done' : ''}">
                          <button type="button" class="task-check" data-id="${ui.escapeHtml(a.id)}" data-done="${isDone}" aria-label="Toggle task completion">
                            ${isDone ? '✓' : ''}
                          </button>
                          <div class="task-info">
                            <span class="task-title">${ui.escapeHtml(a.title)}</span>
                            <span class="task-sub">${ui.escapeHtml(a.subjectCode || a.subjectLabel || '—')} · ${a.dueDate ? `Due ${ui.escapeHtml(a.dueDate)}` : 'No due date'}${!live && a.estimatedHours != null ? ` · ${a.estimatedHours}h` : ''}</span>
                          </div>
                          ${tagForAssignment(a)}
                        </div>`;
                      })
                      .join('')
                  : '<p class="text-sm text-muted">No matching tasks found. Check Assignments to add one.</p>'
              }
            </div>
          </section>

          ${!live ? `<section class="card">
            <div class="card-header">
              <h2 class="card-title">Weekly study activity</h2>
              ${ui.renderBadge('This week', 'cyan')}
            </div>
            <div class="bar-chart" role="img" aria-label="Weekly study hours bar chart">
              ${(data.weeklyStudyHours || [])
                .map((d) => {
                  const pct = Math.max(18, Math.round((d.hours / maxHours) * 100));
                  return `
                    <div class="bar-col">
                      <span class="bar-value">${d.hours}h</span>
                      <div class="bar-rect" style="height:${pct}%;" title="${d.day}: ${d.hours} hrs"></div>
                      <span class="bar-label">${ui.escapeHtml(d.day.toUpperCase())}</span>
                    </div>`;
                })
                .join('')}
            </div>
          </section>` : `<section class="card"><div class="card-header"><h2 class="card-title">Weekly study activity</h2></div><p class="text-sm text-muted">Weekly study hours are not provided by the current API.</p></section>`}
        </div>

        <div>
          <section class="card mb-4">
            <div class="card-header">
              <h2 class="card-title">Subject progress</h2>
              <a href="subjects.html" style="font-size:12px;color:var(--cyan);">Details →</a>
            </div>
            ${
              filteredSubjects.length
                ? filteredSubjects
                    .map(
                      (s) => `
                  <div class="progress-row">
                    <span class="subject-label" title="${ui.escapeHtml(s.name)}">${ui.escapeHtml(s.name)}</span>
                    ${live ? '<span class="text-xs text-muted">Progress unavailable</span>' : `${ui.renderProgressBar(s.progress, s.color === 'emerald' ? 'emerald' : s.color === 'amber' ? 'amber' : s.color === 'violet' ? 'violet' : '')}<span class="text-xs text-muted" style="width:34px;text-align:right;">${s.progress}%</span>`}
                  </div>`
                    )
                    .join('')
                : '<p class="text-sm text-muted">No matching subjects.</p>'
            }
          </section>

          ${!live ? `<section class="card mb-4">
            <div class="card-header">
              <h2 class="card-title">AI study suggestion</h2>
              <span style="color:#b5a6ff;font-size:13px;font-weight:700;">✦ PingSpace</span>
            </div>
            <div class="ai-suggestion-box">
              <div class="ai-label">YOUR NEXT SMART MOVE</div>
              <p>Try a 25-minute focused session on ${ui.escapeHtml(firstSubjectName)}, then test yourself with 5 quick revision questions.</p>
              <button type="button" id="dash-ai-suggest-btn" class="mini-btn" style="background:transparent;border-color:#7770c8;color:#d8d2ff;">Start with AI →</button>
            </div>
          </section>` : ''}

          <section class="card">
            <div class="card-header">
              <h2 class="card-title">Quick access</h2>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
              <button type="button" id="qa-ask-ai" class="mini-btn">✦ Ask AI</button>
              <a href="notes.html" class="mini-btn">＋ Add note</a>
              <a href="assignments.html" class="mini-btn">＋ Assignment</a>
              <a href="skills.html" class="mini-btn">◈ Add skill</a>
            </div>
          </section>
        </div>
      </div>
    `;

    const openAiFn = () => {
      if (typeof window.EduForgeOpenFloatingChat === 'function') {
        window.EduForgeOpenFloatingChat();
      } else {
        window.location.href = 'ai-study-room.html';
      }
    };

    const welcomeBtn = document.getElementById('welcome-chat-btn');
    const qaAiBtn = document.getElementById('qa-ask-ai');
    const suggestBtn = document.getElementById('dash-ai-suggest-btn');

    if (welcomeBtn) welcomeBtn.addEventListener('click', openAiFn);
    if (qaAiBtn) qaAiBtn.addEventListener('click', openAiFn);
    if (suggestBtn) {
      suggestBtn.addEventListener('click', () => {
        if (typeof window.EduForgeOpenFloatingChat === 'function') {
          window.EduForgeOpenFloatingChat(`Help me revise ${firstSubjectName} with 5 quick questions.`);
        } else {
          window.location.href = 'ai-study-room.html';
        }
      });
    }

    root.querySelectorAll('.task-check').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const wasDone = btn.getAttribute('data-done') === 'true';
        const nextStatus = wasDone ? 'pending' : 'completed';
        btn.disabled = true;
        try {
          await api.assignments.update(id, { status: nextStatus });
          ui.showToast(nextStatus === 'completed' ? 'Task completed!' : 'Task marked pending.', 'success');
          loadDashboard();
        } catch (err) {
          ui.showToast(err.message || 'Could not update task.', 'error');
          btn.disabled = false;
        }
      });
    });
  }

  async function loadDashboard() {
    root.innerHTML = `
      ${ui.renderSkeletonCards(4, 'grid-4')}
      <div class="mt-4">${ui.renderSkeletonList(3)}</div>
    `;
    try {
      cachedSummary = await api.dashboard.getSummary();
      renderDashboardView(cachedSummary);
    } catch (err) {
      root.innerHTML = ui.renderErrorState({
        title: 'Dashboard failed to load',
        message: err.message,
      });
      const retry = document.getElementById('retry-fetch-btn');
      if (retry) retry.addEventListener('click', loadDashboard);
    }
  }

  ui.renderAppShell({
    activePage: 'dashboard',
    eyebrow: 'STUDENT WORKSPACE',
    title: 'Your learning, in one place.',
    onDemoStateChange: loadDashboard,
    onGlobalSearch: (q) => {
      currentSearch = q;
      if (cachedSummary) renderDashboardView(cachedSummary);
    },
  });

  loadDashboard();
})();
