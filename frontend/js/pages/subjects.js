(function () {
  const api = window.EduForgeApi;
  const ui = window.EduForgeUI;
  const root = document.getElementById('page-root');

  let allSubjects = [];
  let searchQuery = '';

  function openAddSubjectModal(existing = null) {
    const live = !window.EDUFORGE_CONFIG.USE_MOCK;
    const extendedFields = live ? '' : `
      <div class="grid-2">
        <div class="form-group"><label class="form-label" for="sub-code">Course Code *</label><input id="sub-code" class="form-control" value="${existing ? ui.escapeHtml(existing.code || '') : ''}" placeholder="e.g. CS402" ${existing ? '' : 'required'} /></div>
        <div class="form-group"><label class="form-label" for="sub-credits">Credits</label><input id="sub-credits" type="number" min="1" max="6" value="${existing ? ui.escapeHtml(existing.credits || 4) : 4}" class="form-control" /></div>
      </div>`;
    const mockDetails = live ? '' : `
      <div class="grid-2">
        <div class="form-group"><label class="form-label" for="sub-instructor">Instructor</label><input id="sub-instructor" class="form-control" value="${existing ? ui.escapeHtml(existing.instructor || '') : ''}" placeholder="Dr. S. Menon" /></div>
        <div class="form-group"><label class="form-label" for="sub-schedule">Schedule</label><input id="sub-schedule" class="form-control" value="${existing ? ui.escapeHtml(existing.schedule || '') : ''}" placeholder="Mon / Wed • 10:00 AM" /></div>
      </div>`;
    ui.openModal({
      title: existing ? 'Edit Subject' : 'Add New Subject',
      bodyHtml: `
        <form id="add-subject-form">
          ${extendedFields}
          <div class="form-group">
            <label class="form-label" for="sub-name">Subject Name *</label>
            <input id="sub-name" class="form-control" value="${existing ? ui.escapeHtml(existing.name) : ''}" placeholder="e.g. Cloud Native Architectures" required />
          </div>
          ${mockDetails}
          <div class="grid-2">
            <div class="form-group">
              <label class="form-label" for="sub-color">Accent Color</label>
              ${live ? `<input id="sub-color" type="color" class="form-control" value="${existing ? ui.escapeHtml(existing.colorHex || '#38bdf8') : '#38bdf8'}" />` : `<select id="sub-color" class="form-control">
                ${['cyan', 'indigo', 'emerald', 'amber'].map((c) => `<option value="${c}" ${existing && existing.color === c ? 'selected' : ''}>${c[0].toUpperCase()}${c.slice(1)}</option>`).join('')}
              </select>`}
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="sub-desc">Description</label>
            <textarea id="sub-desc" class="form-control" placeholder="Key modules and exam focus...">${existing ? ui.escapeHtml(existing.description || '') : ''}</textarea>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-ghost" id="cancel-sub-btn">Cancel</button>
            <button type="submit" class="btn btn-primary" id="save-sub-btn">${existing ? 'Update Subject' : 'Save Subject'}</button>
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
            const payload = {
              name: document.getElementById('sub-name').value,
              color: document.getElementById('sub-color').value,
              description: document.getElementById('sub-desc').value,
            };
            if (!live) Object.assign(payload, {
              code: document.getElementById('sub-code').value,
              credits: document.getElementById('sub-credits').value,
              instructor: document.getElementById('sub-instructor').value,
              schedule: document.getElementById('sub-schedule').value,
              progress: existing ? existing.progress : 10,
            });
            if (existing) await api.subjects.update(existing.id, payload);
            else await api.subjects.create(payload);
            ui.closeModal();
            ui.showToast(existing ? 'Subject updated.' : 'Subject added.', 'success');
            loadSubjects();
          } catch (err) {
            ui.showToast(err.message || 'Failed to add subject.', 'error');
            btn.disabled = false;
          btn.textContent = existing ? 'Update Subject' : 'Save Subject';
          }
        });
      },
    });
  }

  function renderGrid() {
    const live = !window.EDUFORGE_CONFIG.USE_MOCK;
    const filtered = allSubjects.filter((s) => {
      const q = searchQuery.toLowerCase();
      return (
        !q ||
        String(s.code || '').toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        String(s.instructor || '').toLowerCase().includes(q)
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
      if (btn) btn.addEventListener('click', () => openAddSubjectModal());
      return;
    }

    container.innerHTML = `
      <div class="grid-3">
        ${filtered
          .map(
            (s) => `
          <article class="card card-interactive">
            <div class="flex justify-between items-center mb-2">
              ${ui.renderBadge(s.code || (live ? 'Subject' : ''), s.color || 'cyan')}
              ${!live ? `<span class="text-xs text-muted">${s.credits} Credits • Target ${ui.escapeHtml(s.gradeTarget || '')}</span>` : ''}
            </div>
            <h2 class="card-title mb-1">${ui.escapeHtml(s.name)}</h2>
            ${!live ? `<p class="text-xs text-muted mb-2">${ui.escapeHtml(s.instructor || '')} • ${ui.escapeHtml(s.schedule || '')}</p>` : ''}
            <p class="text-sm text-muted mb-3">${ui.escapeHtml(s.description || '')}</p>

            ${!live ? `<div class="flex justify-between text-xs mb-1"><span>Syllabus Completion</span><strong>${s.progress}%</strong></div>${ui.renderProgressBar(s.progress, s.color === 'emerald' ? 'emerald' : s.color === 'amber' ? 'amber' : '')}` : ''}

            <div class="flex justify-between items-center mt-3 pt-2" style="border-top:1px solid var(--border-subtle);">
              ${!live ? `<button type="button" class="btn btn-secondary btn-sm bump-progress-btn" data-id="${ui.escapeHtml(s.id)}" data-progress="${s.progress}">+10% Progress</button>` : `<button type="button" class="btn btn-secondary btn-sm edit-sub-btn" data-id="${ui.escapeHtml(s.id)}">Edit</button>`}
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

    container.querySelectorAll('.edit-sub-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const subject = allSubjects.find((item) => item.id === btn.getAttribute('data-id'));
        if (subject) openAddSubjectModal(subject);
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
    const live = !window.EDUFORGE_CONFIG.USE_MOCK;
    root.innerHTML = ui.renderSkeletonCards(3, 'grid-3');
    try {
      allSubjects = await api.subjects.list();
      root.innerHTML = `
        <div class="toolbar">
          <div class="toolbar-filters">
            <input type="search" id="subject-search" class="form-control" style="max-width:340px;" placeholder="${live ? 'Search subjects by name...' : 'Search by code, name, or instructor...'}" value="${ui.escapeHtml(searchQuery)}" />
          </div>
          <button type="button" id="add-subject-btn" class="btn btn-primary btn-sm">+ Add Subject</button>
        </div>
        <div id="subjects-grid-container"></div>
      `;
      document.getElementById('add-subject-btn').addEventListener('click', () => openAddSubjectModal());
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
