(function () {
  const api = window.EduForgeApi;
  const ui = window.EduForgeUI;
  const root = document.getElementById('page-root');

  let currentSearch = '';
  let cachedSummary = null;


  const tagForAssignment = (a) => {
    if (a.isOverdue) return ui.renderBadge('Overdue', 'rose');
    if (a.priority === 'high') return ui.renderBadge('High priority', 'amber');
    if (a.status === 'in_progress') return ui.renderBadge('In progress', 'indigo');
    if (a.status === 'completed') return ui.renderBadge('Done', 'emerald');
    return ui.renderBadge('Study', 'cyan');
  };

  function renderDashboardView(data) {
    if (
      !data.subjects.length &&
      !data.upcomingAssignments.length &&
      data.stats.subjectsCount === 0
    ) {
      root.innerHTML = ui.renderEmptyState({
        title: 'Your dashboard is currently empty',
        description:
          'Create a subject, assignment, note, or skill to start organizing your work.',
        actionLabel: 'Add First Subject',
        actionId: 'dash-empty-cta',
      });
      const cta = document.getElementById('dash-empty-cta');
      if (cta) cta.addEventListener('click', () => (window.location.href = 'subjects.html'));
      return;
    }

    const firstName = (data.user.fullName || 'Student').split(' ')[0];
    const q = currentSearch.trim().toLowerCase();

    const filteredTasks = data.upcomingAssignments.filter(
      (a) => !q || a.title.toLowerCase().includes(q)
    );
    const filteredSubjects = data.subjects.filter(
      (s) => !q || s.name.toLowerCase().includes(q)
    );


    root.innerHTML = `
      <section class="welcome-banner">
        <div>
          <div class="date">YOUR PERSONAL DASHBOARD</div>
          <h3>Welcome back, ${ui.escapeHtml(firstName)} <span style="color:#7ce5ff;">✦</span></h3>
          <p>Your subjects and academic tasks in one place.</p>
        </div>
        <a href="subjects.html" class="btn btn-primary">Manage subjects</a>
      </section>

      <section class="grid-4 mb-4" aria-label="Key academic metrics">
        <div class="stat-card">
          <div class="flex justify-between items-center">
            <span class="stat-label">Subjects</span>
            <span class="stat-icon">▤</span>
          </div>
          <div class="stat-value">${String(data.stats.subjectsCount).padStart(2, '0')}</div>
          <div class="stat-meta">↑ Your learning space</div>
        </div>

        <div class="stat-card">
          <div class="flex justify-between items-center">
            <span class="stat-label">Open assignments</span>
            <span class="stat-icon" style="color:#ffc878;">✓</span>
          </div>
          <div class="stat-value" id="dash-pending-count">${String(data.stats.pendingAssignments).padStart(2, '0')}</div>
          <div class="stat-meta" style="color:var(--orange);">Keep your deadlines close</div>
        </div>

        <div class="stat-card">
          <div class="flex justify-between items-center">
            <span class="stat-label">Study notes</span>
            <span class="stat-icon" style="color:#bd9cff;">◷</span>
          </div>
          <div class="stat-value">${data.stats.notesCount}</div>
          <div class="stat-meta">Saved notes</div>
        </div>

        <div class="stat-card">
          <div class="flex justify-between items-center">
            <span class="stat-label">Skills</span>
            <span class="stat-icon" style="color:#ffb36d;">✦</span>
          </div>
          <div class="stat-value">${data.stats.skillsCount}</div>
          <div class="stat-meta">Tracked skills</div>
        </div>
      </section>

      <div class="grid-main-aside">
        <div>
          <section class="card mb-4">
            <div class="card-header">
              <h2 class="card-title">Upcoming assignments</h2>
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
                            <span class="task-sub">${ui.escapeHtml(a.dueDate || 'No due date')}</span>
                          </div>
                          ${tagForAssignment(a)}
                        </div>`;
                      })
                      .join('')
                  : '<p class="text-sm text-muted">No matching tasks found. Check Assignments to add one.</p>'
              }
            </div>
          </section>
        </div>

        <div>
          <section class="card mb-4">
            <div class="card-header">
              <h2 class="card-title">Your subjects</h2>
              <a href="subjects.html" style="font-size:12px;color:var(--cyan);">Details →</a>
            </div>
            ${
              filteredSubjects.length
                ? filteredSubjects
                    .map(
                      (s) => `
                  <div class="progress-row">
                    <span class="subject-label" title="${ui.escapeHtml(s.name)}">${ui.escapeHtml(s.name)}</span>
                    <span class="text-xs text-muted">${ui.escapeHtml(s.description || '')}</span>
                  </div>`
                    )
                    .join('')
                : '<p class="text-sm text-muted">No matching subjects.</p>'
            }
          </section>

          <section class="card">
            <div class="card-header">
              <h2 class="card-title">Quick access</h2>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
              <a href="subjects.html" class="mini-btn">▤ Manage subjects</a>
              <a href="notes.html" class="mini-btn">＋ Study notes</a>
              <a href="assignments.html" class="mini-btn">＋ Assignments</a>
              <a href="skills.html" class="mini-btn">◈ Skills</a>
            </div>
          </section>
        </div>
      </div>
    `;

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
    onGlobalSearch: (q) => {
      currentSearch = q;
      if (cachedSummary) renderDashboardView(cachedSummary);
    },
  });

  loadDashboard();
})();
