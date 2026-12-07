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
          <div class="grid-2">
            <div class="form-group">
              <label class="form-label" for="sk-category">Category</label>
              <input id="sk-category" class="form-control" value="Backend Engineering" />
            </div>
            <div class="form-group">
              <label class="form-label" for="sk-level">Current Level</label>
              <select id="sk-level" class="form-control">
                <option value="Beginner">Beginner</option>
                <option value="Intermediate" selected>Intermediate</option>
                <option value="Advanced">Advanced</option>
              </select>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="sk-target">Target Practice Hours</label>
            <input id="sk-target" type="number" min="5" max="200" value="30" class="form-control" />
          </div>
          <div class="form-group">
            <label class="form-label" for="sk-goal">Learning Goal</label>
            <textarea id="sk-goal" class="form-control" placeholder="What project or outcome proves mastery?"></textarea>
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
              level: document.getElementById('sk-level').value,
              targetHours: document.getElementById('sk-target').value,
              goal: document.getElementById('sk-goal').value,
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
          description: 'Define technical skills, set target hours, and log study milestones to measure career readiness.',
          actionLabel: 'Add First Skill',
          actionId: 'empty-skill-btn',
        });
        const btn = document.getElementById('empty-skill-btn');
        if (btn) btn.addEventListener('click', openAddSkillModal);
        return;
      }

      const totalHours = skills.reduce((sum, s) => sum + s.loggedHours, 0).toFixed(1);
      const avgPct = Math.round(skills.reduce((sum, s) => sum + s.progress, 0) / skills.length);

      root.innerHTML = `
        <div class="toolbar">
          <div class="flex flex-wrap gap-2">
            ${ui.renderBadge(`${skills.length} Tracked Skills`, 'cyan')}
            ${ui.renderBadge(`${totalHours} hrs Logged`, 'indigo')}
            ${ui.renderBadge(`${avgPct}% Avg Mastery`, 'emerald')}
          </div>
          <button type="button" id="new-skill-btn" class="btn btn-primary btn-sm">+ Add Skill Goal</button>
        </div>

        <div class="grid-2">
          ${skills
            .map(
              (s) => `
            <article class="card">
              <div class="flex justify-between items-center mb-2">
                <span class="text-xs text-muted">${ui.escapeHtml(s.category)}</span>
                ${ui.renderBadge(s.level, s.level === 'Advanced' ? 'emerald' : s.level === 'Intermediate' ? 'cyan' : 'amber')}
              </div>
              <h2 class="card-title mb-1">${ui.escapeHtml(s.name)}</h2>
              <p class="text-sm text-muted mb-3">${ui.escapeHtml(s.goal)}</p>

              <div class="flex justify-between text-xs mb-1">
                <span>${s.loggedHours} / ${s.targetHours} hrs</span>
                <strong>${s.progress}%</strong>
              </div>
              ${ui.renderProgressBar(s.progress, s.progress >= 75 ? 'emerald' : 'violet')}

              <div class="mt-3 mb-3">
                <div class="text-xs text-muted mb-1" style="font-weight:600;">Milestones</div>
                ${s.milestones
                  .map(
                    (m, idx) => `
                  <label class="flex items-center gap-2 text-sm" style="padding:0.25rem 0;cursor:pointer;">
                    <input type="checkbox" class="milestone-toggle" data-skill="${ui.escapeHtml(s.id)}" data-idx="${idx}" ${m.done ? 'checked' : ''} />
                    <span style="${m.done ? 'text-decoration:line-through;color:var(--text-muted);' : ''}">${ui.escapeHtml(m.label)}</span>
                  </label>`
                  )
                  .join('')}
              </div>

              <div class="flex gap-2 pt-2" style="border-top:1px solid var(--border-subtle);">
                <button type="button" class="btn btn-secondary btn-sm log-hr-btn" data-id="${ui.escapeHtml(s.id)}" data-hrs="1">+1 hr Practice</button>
                <button type="button" class="btn btn-ghost btn-sm log-hr-btn" data-id="${ui.escapeHtml(s.id)}" data-hrs="2">+2 hrs</button>
              </div>
            </article>`
            )
            .join('')}
        </div>
      `;

      document.getElementById('new-skill-btn').addEventListener('click', openAddSkillModal);

      root.querySelectorAll('.log-hr-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            await api.skills.logHours(btn.getAttribute('data-id'), Number(btn.getAttribute('data-hrs')));
            ui.showToast('Practice session logged!', 'success');
            loadSkills();
          } catch (err) {
            ui.showToast(err.message, 'error');
            btn.disabled = false;
          }
        });
      });

      root.querySelectorAll('.milestone-toggle').forEach((cb) => {
        cb.addEventListener('change', async () => {
          try {
            await api.skills.toggleMilestone(cb.getAttribute('data-skill'), Number(cb.getAttribute('data-idx')));
            ui.showToast('Skill milestone updated.', 'success');
            loadSkills();
          } catch (err) {
            ui.showToast(err.message, 'error');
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
    subtitle: 'Set learning goals, log practice hours, and check off milestones',
    onDemoStateChange: loadSkills,
  });

  loadSkills();
})();
