(function () {
  const api = window.EduForgeApi;
  const ui = window.EduForgeUI;
  const root = document.getElementById('page-root');

  let skills = [];

  function openAddSkillModal() {
    ui.openModal({
      title: 'Add Technical Skill Goal',
      bodyHtml: `
        <form id="add-skill-form">
          <div class="form-group">
            <label class="form-label" for="sk-name">Skill Name *</label>
            <input id="sk-name" class="form-control" placeholder="e.g. Docker & Containers" required />
          </div>
          <div class="form-group">
              <label class="form-label" for="sk-category">Category</label>
              <input id="sk-category" class="form-control" placeholder="e.g. Backend Engineering" />
          </div>
          <div class="form-group">
            <label class="form-label" for="sk-description">Description</label>
            <textarea id="sk-description" class="form-control" placeholder="What are you learning?"></textarea>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-ghost" id="cancel-sk-btn">Cancel</button>
            <button type="submit" class="btn btn-primary" id="save-sk-btn">Save Skill</button>
          </div>
        </form>
      `,
      onMount() {
        document.getElementById('cancel-sk-btn').addEventListener('click', ui.closeModal);
        document.getElementById('add-skill-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = document.getElementById('save-sk-btn');
          btn.disabled = true;
          btn.textContent = 'Saving...';
          try {
            await api.skills.create({
              name: document.getElementById('sk-name').value,
              category: document.getElementById('sk-category').value,
              description: document.getElementById('sk-description').value,
            });
            ui.closeModal();
            ui.showToast('New skill goal added!', 'success');
            loadSkills();
          } catch (err) {
            ui.showToast(err.message, 'error');
            btn.disabled = false;
            btn.textContent = 'Save Skill';
          }
        });
      },
    });
  }

  async function loadSkills() {
    root.innerHTML = ui.renderSkeletonCards(3, 'grid-3');
    try {
      skills = await api.skills.list();

      if (!skills.length) {
        root.innerHTML = ui.renderEmptyState({
          title: 'No skills tracked yet',
          description: 'Add skills you are learning and record progress snapshots when you practice.',
          actionLabel: 'Add First Skill',
          actionId: 'empty-skill-btn',
        });
        const btn = document.getElementById('empty-skill-btn');
        if (btn) btn.addEventListener('click', openAddSkillModal);
        return;
      }

      const trackedProgress = skills.filter((s) => s.progress !== null);
      const avgPct = trackedProgress.length ? Math.round(trackedProgress.reduce((sum, s) => sum + s.progress, 0) / trackedProgress.length) : null;

      root.innerHTML = `
        <div class="toolbar">
          <div class="flex flex-wrap gap-2">
            ${ui.renderBadge(`${skills.length} Tracked Skills`, 'cyan')}
            ${ui.renderBadge(`${avgPct === null ? 'No progress yet' : `${avgPct}% average latest progress`}`, 'emerald')}
          </div>
          <button type="button" id="new-skill-btn" class="btn btn-primary btn-sm">+ Add Skill Goal</button>
        </div>

        <div class="grid-2">
          ${skills
            .map(
              (s) => `
            <article class="card">
              <div class="flex justify-between items-center mb-2">
              <span class="text-xs text-muted">${ui.escapeHtml(s.category || 'Skill')}</span>
                ${ui.renderBadge(s.progress === null ? 'Not started' : `${s.progress}%`, s.progress === null ? 'neutral' : 'cyan')}
              </div>
              <h2 class="card-title mb-1">${ui.escapeHtml(s.name)}</h2>
              <p class="text-sm text-muted mb-3">${ui.escapeHtml(s.description || 'No description added.')}</p>
              ${s.latestProgress ? `<p class="text-xs text-muted mb-2">Latest update: ${ui.escapeHtml(s.latestProgress.note || 'Progress recorded')} · ${ui.escapeHtml(s.latestProgress.recorded_at)}</p>` : '<p class="text-xs text-muted mb-2">No progress recorded yet.</p>'}

              <div class="flex gap-2 pt-2" style="border-top:1px solid var(--border-subtle);">
                <button type="button" class="btn btn-secondary btn-sm log-progress-btn" data-id="${ui.escapeHtml(s.id)}">Record progress</button>
              </div>
            </article>`
            )
            .join('')}
        </div>
      `;

      document.getElementById('new-skill-btn').addEventListener('click', openAddSkillModal);

      root.querySelectorAll('.log-progress-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const input = window.prompt('Enter your current progress from 0 to 100:');
          if (input === null || input.trim() === '') return;
          const level = Number(input);
          if (!Number.isFinite(level) || level < 0 || level > 100) { ui.showToast('Progress must be between 0 and 100.', 'error'); return; }
          const note = window.prompt('Add an optional note about this update:') || '';
          btn.disabled = true;
          try {
            await api.skills.logProgress(btn.getAttribute('data-id'), level, note);
            ui.showToast('Progress recorded.', 'success');
            loadSkills();
          } catch (err) {
            ui.showToast(err.message, 'error');
            btn.disabled = false;
          }
        });
      });

    } catch (err) {
      root.innerHTML = ui.renderErrorState({ title: 'Could not load skills', message: err.message });
      const retry = document.getElementById('retry-fetch-btn');
      if (retry) retry.addEventListener('click', loadSkills);
    }
  }

  ui.renderAppShell({
    activePage: 'skills',
    title: 'Skill Tracker',
    subtitle: 'Track skills and record dated progress snapshots',
  });

  loadSkills();
})();
