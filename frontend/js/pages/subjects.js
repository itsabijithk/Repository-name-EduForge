(function () {
  const api = window.EduForgeApi;
  const ui = window.EduForgeUI;
  const root = document.getElementById('page-root');

  let allSubjects = [];
  let searchQuery = '';

  function openAddSubjectModal() {
    ui.openModal({
      title: 'Add New Subject',
      bodyHtml: `
        <form id="add-subject-form">
          <div class="grid-2">
            <div class="form-group">
              <label class="form-label" for="sub-code">Course Code *</label>
              <input id="sub-code" class="form-control" placeholder="e.g. CS402" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="sub-credits">Credits</label>
              <input id="sub-credits" type="number" min="1" max="6" value="4" class="form-control" />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="sub-name">Subject Name *</label>
            <input id="sub-name" class="form-control" placeholder="e.g. Cloud Native Architectures" required />
          </div>
          <div class="grid-2">
            <div class="form-group">
              <label class="form-label" for="sub-instructor">Instructor</label>
              <input id="sub-instructor" class="form-control" placeholder="Dr. S. Menon" />
            </div>
            <div class="form-group">
              <label class="form-label" for="sub-color">Accent Color</label>
              <select id="sub-color" class="form-control">
                <option value="cyan">Cyan</option>
                <option value="indigo">Indigo</option>
                <option value="emerald">Emerald</option>
                <option value="amber">Amber</option>
              </select>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="sub-schedule">Schedule</label>
            <input id="sub-schedule" class="form-control" placeholder="Mon / Wed • 10:00 AM" />
          </div>
          <div class="form-group">
            <label class="form-label" for="sub-desc">Syllabus Summary</label>
            <textarea id="sub-desc" class="form-control" placeholder="Key modules and exam focus..."></textarea>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-ghost" id="cancel-sub-btn">Cancel</button>
            <button type="submit" class="btn btn-primary" id="save-sub-btn">Save Subject</button>
          </div>
        </form>
      `,
      onMount() {
        document.getElementById('cancel-sub-btn').addEventListener('click', ui.closeModal);
        document.getElementById('add-subject-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = document.getElementById('save-sub-btn');
          btn.disabled = true;
          btn.textContent = 'Saving...';
          try {
            await api.subjects.create({
              code: document.getElementById('sub-code').value,
              name: document.getElementById('sub-name').value,
              credits: document.getElementById('sub-credits').value,
              instructor: document.getElementById('sub-instructor').value,
              color: document.getElementById('sub-color').value,
              schedule: document.getElementById('sub-schedule').value,
              description: document.getElementById('sub-desc').value,
              progress: 10,
            });
            ui.closeModal();
            ui.showToast('Subject added to your semester plan.', 'success');
            loadSubjects();
          } catch (err) {
            ui.showToast(err.message || 'Failed to add subject.', 'error');
            btn.disabled = false;
            btn.textContent = 'Save Subject';
          }
        });
      },
    });
  }

  function renderGrid() {
    const filtered = allSubjects.filter((s) => {
      const q = searchQuery.toLowerCase();
      return (
        !q ||
        s.code.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.instructor.toLowerCase().includes(q)
      );
    });

    const container = document.getElementById('subjects-grid-container');
    if (!container) return;

    if (!filtered.length) {
      container.innerHTML = ui.renderEmptyState({
        title: allSubjects.length ? 'No matching subjects' : 'No subjects enrolled yet',
        description: allSubjects.length
          ? 'Try clearing your search filter to view all enrolled subjects.'
          : 'Add your first course to track syllabus progress, schedule, and credits.',
        actionLabel: 'Add Subject',
        actionId: 'empty-add-sub-btn',
      });
      const btn = document.getElementById('empty-add-sub-btn');
      if (btn) btn.addEventListener('click', openAddSubjectModal);
      return;
    }

    container.innerHTML = `
      <div class="grid-3">
        ${filtered
          .map(
            (s) => `
          <article class="card card-interactive">
            <div class="flex justify-between items-center mb-2">
              ${ui.renderBadge(s.code, s.color || 'cyan')}
              <span class="text-xs text-muted">${s.credits} Credits • Target ${ui.escapeHtml(s.gradeTarget)}</span>
            </div>
            <h2 class="card-title mb-1">${ui.escapeHtml(s.name)}</h2>
            <p class="text-xs text-muted mb-2">${ui.escapeHtml(s.instructor)} • ${ui.escapeHtml(s.schedule)}</p>
            <p class="text-sm text-muted mb-3">${ui.escapeHtml(s.description)}</p>

            <div class="flex justify-between text-xs mb-1">
              <span>Syllabus Completion</span>
              <strong>${s.progress}%</strong>
            </div>
            ${ui.renderProgressBar(s.progress, s.color === 'emerald' ? 'emerald' : s.color === 'amber' ? 'amber' : '')}

            <div class="flex justify-between items-center mt-3 pt-2" style="border-top:1px solid var(--border-subtle);">
              <button type="button" class="btn btn-secondary btn-sm bump-progress-btn" data-id="${ui.escapeHtml(s.id)}" data-progress="${s.progress}">
                +10% Progress
              </button>
              <button type="button" class="btn btn-danger btn-sm delete-sub-btn" data-id="${ui.escapeHtml(s.id)}">
                Remove
              </button>
            </div>
          </article>`
          )
          .join('')}
      </div>
    `;

    container.querySelectorAll('.bump-progress-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const next = Math.min(100, Number(btn.getAttribute('data-progress')) + 10);
        btn.disabled = true;
        try {
          await api.subjects.update(id, { progress: next });
          ui.showToast(`Updated syllabus progress to ${next}%.`, 'success');
          loadSubjects();
        } catch (err) {
          ui.showToast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });

    container.querySelectorAll('.delete-sub-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        btn.disabled = true;
        try {
          await api.subjects.remove(id);
          ui.showToast('Subject removed.', 'info');
          loadSubjects();
        } catch (err) {
          ui.showToast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });
  }

  async function loadSubjects() {
    root.innerHTML = ui.renderSkeletonCards(3, 'grid-3');
    try {
      allSubjects = await api.subjects.list();
      root.innerHTML = `
        <div class="toolbar">
          <div class="toolbar-filters">
            <input type="search" id="subject-search" class="form-control" style="max-width:340px;" placeholder="Search by code, name, or instructor..." value="${ui.escapeHtml(searchQuery)}" />
          </div>
          <button type="button" id="add-subject-btn" class="btn btn-primary btn-sm">+ Add Subject</button>
        </div>
        <div id="subjects-grid-container"></div>
      `;
      document.getElementById('add-subject-btn').addEventListener('click', openAddSubjectModal);
      document.getElementById('subject-search').addEventListener('input', (e) => {
        searchQuery = e.target.value;
        renderGrid();
      });
      renderGrid();
    } catch (err) {
      root.innerHTML = ui.renderErrorState({ title: 'Could not load subjects', message: err.message });
      const retry = document.getElementById('retry-fetch-btn');
      if (retry) retry.addEventListener('click', loadSubjects);
    }
  }

  ui.renderAppShell({
    activePage: 'subjects',
    title: 'Subjects & Courses',
    subtitle: 'Manage enrolled courses, syllabus progress, and schedules',
    onDemoStateChange: loadSubjects,
  });

  loadSubjects();
})();
