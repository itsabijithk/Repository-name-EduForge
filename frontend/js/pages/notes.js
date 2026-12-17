(function () {
  const api = window.EduForgeApi;
  const ui = window.EduForgeUI;
  const root = document.getElementById('page-root');

  let notes = [];
  let subjects = [];
  let subjectFilter = 'all';
  let searchQuery = '';

  function openNoteModal(existing = null) {
    const live = !window.EDUFORGE_CONFIG.USE_MOCK;
    const subjectOpts = subjects
      .map(
        (s) =>
          `<option value="${ui.escapeHtml(s.id)}" ${existing && existing.subjectId === s.id ? 'selected' : ''}>${ui.escapeHtml(s.code)} — ${ui.escapeHtml(s.name)}</option>`
      )
      .join('');
    const subjectSelect = `${live ? `<option value="" ${!existing || !existing.subjectId ? 'selected' : ''}>No subject</option>` : ''}${subjectOpts || (!live ? '<option value="sub_1">CS301</option>' : '')}`;

    ui.openModal({
      title: existing ? 'Edit Study Note' : 'New Study Note',
      bodyHtml: `
        <form id="note-form">
          <div class="form-group">
            <label class="form-label" for="note-title">Note Title *</label>
            <input id="note-title" class="form-control" value="${existing ? ui.escapeHtml(existing.title) : ''}" placeholder="e.g. ACID Properties & Isolation Levels" required />
          </div>
          <div class="grid-2">
            <div class="form-group">
              <label class="form-label" for="note-subject">Subject</label>
              <select id="note-subject" class="form-control">${subjectSelect}</select>
            </div>
            <div class="form-group">
              <label class="form-label" for="note-tags">Tags (comma separated)</label>
              <input id="note-tags" class="form-control" value="${existing ? ui.escapeHtml(existing.tags.join(', ')) : ''}" placeholder="revision, midterm, sql" />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="note-content">Note Content *</label>
            <textarea id="note-content" class="form-control" style="min-height:160px;" placeholder="Write clear revision points..." required>${existing ? ui.escapeHtml(existing.content) : ''}</textarea>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-ghost" id="cancel-note-btn">Cancel</button>
            <button type="submit" class="btn btn-primary" id="save-note-btn">${existing ? 'Update Note' : 'Save Note'}</button>
          </div>
        </form>
      `,
      onMount() {
        document.getElementById('cancel-note-btn').addEventListener('click', ui.closeModal);
        document.getElementById('note-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = document.getElementById('save-note-btn');
          btn.disabled = true;
          btn.textContent = 'Saving...';
          const payload = {
            title: document.getElementById('note-title').value,
            subjectId: document.getElementById('note-subject').value,
            tags: document
              .getElementById('note-tags')
              .value.split(',')
              .map((t) => t.trim())
              .filter(Boolean),
            content: document.getElementById('note-content').value,
          };
          try {
            if (existing) {
              await api.notes.update(existing.id, payload);
              ui.showToast('Study note updated!', 'success');
            } else {
              await api.notes.create(payload);
              ui.showToast('Study note saved!', 'success');
            }
            ui.closeModal();
            loadNotes();
          } catch (err) {
            ui.showToast(err.message, 'error');
            btn.disabled = false;
            btn.textContent = existing ? 'Update Note' : 'Save Note';
          }
        });
      },
    });
  }

  function renderNotesGrid() {
    const filtered = notes.filter((n) => {
      const matchSubj = subjectFilter === 'all' || n.subjectId === subjectFilter;
      const q = searchQuery.toLowerCase();
      const matchQuery =
        !q ||
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q));
      return matchSubj && matchQuery;
    });

    const container = document.getElementById('notes-grid-container');
    if (!container) return;

    if (!filtered.length) {
      container.innerHTML = ui.renderEmptyState({
        title: notes.length ? 'No notes match your search' : 'No study notes yet',
        description: notes.length
          ? 'Clear your filters or search keyword to view all saved notes.'
          : 'Create structured study notes linked to your courses for faster revision.',
        actionLabel: 'Create Study Note',
        actionId: 'empty-note-btn',
      });
      const btn = document.getElementById('empty-note-btn');
      if (btn) btn.addEventListener('click', () => openNoteModal());
      return;
    }

    container.innerHTML = `
      <div class="grid-2">
        ${filtered
          .map(
            (n) => `
          <article class="card card-interactive">
            <div class="flex justify-between items-center mb-2">
              ${ui.renderBadge(n.subjectCode || n.subjectLabel || '—', 'indigo')}
              <span class="text-xs text-muted">Updated ${ui.escapeHtml(n.updatedAt)}</span>
            </div>
            <h2 class="card-title mb-2">${ui.escapeHtml(n.title)}</h2>
            <p class="text-sm text-muted mb-3" style="white-space:pre-line;">${ui.escapeHtml(n.content)}</p>
            <div class="flex flex-wrap gap-1 mb-3">
              ${n.tags.map((t) => ui.renderBadge(`#${t}`, 'neutral')).join('')}
            </div>
            <div class="flex justify-between items-center pt-2" style="border-top:1px solid var(--border-subtle);">
              <button type="button" class="btn btn-secondary btn-sm edit-note-btn" data-id="${ui.escapeHtml(n.id)}">Edit Note</button>
              <button type="button" class="btn btn-danger btn-sm delete-note-btn" data-id="${ui.escapeHtml(n.id)}">Delete</button>
            </div>
          </article>`
          )
          .join('')}
      </div>
    `;

    container.querySelectorAll('.edit-note-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const note = notes.find((n) => n.id === btn.getAttribute('data-id'));
        if (note) openNoteModal(note);
      });
    });

    container.querySelectorAll('.delete-note-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await api.notes.remove(btn.getAttribute('data-id'));
          ui.showToast('Note deleted.', 'info');
          loadNotes();
        } catch (err) {
          ui.showToast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });
  }

  async function loadNotes() {
    root.innerHTML = ui.renderSkeletonCards(4, 'grid-2');
    try {
      const [notesList, subList] = await Promise.all([api.notes.list(), api.subjects.list()]);
      subjects = subList;
      notes = notesList.map((note) => ({
        ...note,
        subjectLabel: subjects.find((subject) => subject.id === note.subjectId)?.code
          || subjects.find((subject) => subject.id === note.subjectId)?.name
          || '—',
      }));

      const subOptions = subjects
        .map(
          (s) =>
            `<option value="${ui.escapeHtml(s.id)}" ${subjectFilter === s.id ? 'selected' : ''}>${ui.escapeHtml(s.code || s.name)} — ${ui.escapeHtml(s.name)}</option>`
        )
        .join('');

      root.innerHTML = `
        <div class="toolbar">
          <div class="toolbar-filters">
            <input type="search" id="note-search" class="form-control" style="max-width:290px;" placeholder="Search notes or #tags..." value="${ui.escapeHtml(searchQuery)}" />
            <select id="note-subject-filter" class="form-control" style="max-width:240px;">
              <option value="all" ${subjectFilter === 'all' ? 'selected' : ''}>All Subjects</option>
              ${subOptions}
            </select>
          </div>
          <button type="button" id="new-note-btn" class="btn btn-primary btn-sm">+ New Note</button>
        </div>
        <div id="notes-grid-container"></div>
      `;

      document.getElementById('new-note-btn').addEventListener('click', () => openNoteModal());
      document.getElementById('note-search').addEventListener('input', (e) => {
        searchQuery = e.target.value;
        renderNotesGrid();
      });
      document.getElementById('note-subject-filter').addEventListener('change', (e) => {
        subjectFilter = e.target.value;
        renderNotesGrid();
      });

      renderNotesGrid();
    } catch (err) {
      root.innerHTML = ui.renderErrorState({ title: 'Could not load notes', message: err.message });
      const retry = document.getElementById('retry-fetch-btn');
      if (retry) retry.addEventListener('click', loadNotes);
    }
  }

  ui.renderAppShell({
    activePage: 'notes',
    title: 'Study Notes',
    subtitle: 'Organize lecture summaries, formulas, and revision sheets',
    onDemoStateChange: loadNotes,
  });

  loadNotes();
})();
