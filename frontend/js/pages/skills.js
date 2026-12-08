(function () {
  const api = window.EduForgeApi;
  const ui = window.EduForgeUI;
  const root = document.getElementById('page-root');

  let skills = [];

  function openAddSkillModal(existing = null) {
    const live = !window.EDUFORGE_CONFIG.USE_MOCK;
    ui.openModal({
      title: existing ? 'Edit Skill' : 'Add Technical Skill Goal',
      bodyHtml: `
        <form id="add-skill-form">
          <div class="form-group">
            <label class="form-label" for="sk-name">Skill Name *</label>
            <input id="sk-name" class="form-control" value="${existing ? ui.escapeHtml(existing.name) : ''}" placeholder="e.g. Docker & Containers" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="sk-category">Category</label>
            <input id="sk-category" class="form-control" value="${existing ? ui.escapeHtml(existing.category || '') : 'Backend Engineering'}" />
          </div>
          ${!live ? `<div class="grid-2">
            <div class="form-group">
              <label class="form-label" for="sk-level">Current Level</label>
              <select id="sk-level" class="form-control">
                <option value="Beginner" ${existing && existing.level === 'Beginner' ? 'selected' : ''}>Beginner</option>
                <option value="Intermediate" ${!existing || existing.level === 'Intermediate' ? 'selected' : ''}>Intermediate</option>
                <option value="Advanced" ${existing && existing.level === 'Advanced' ? 'selected' : ''}>Advanced</option>
              </select>
            </div>
          </div>` : ''}
          ${!live ? `<div class="form-group">
            <label class="form-label" for="sk-target">Target Practice Hours</label>
            <input id="sk-target" type="number" min="5" max="200" value="${existing ? ui.escapeHtml(existing.targetHours || 30) : 30}" class="form-control" />
          </div>` : ''}
          <div class="form-group">
            <label class="form-label" for="sk-goal">Learning Goal</label>
            <textarea id="sk-goal" class="form-control" placeholder="What project or outcome proves mastery?">${existing ? ui.escapeHtml(existing.description || existing.goal || '') : ''}</textarea>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-ghost" id="cancel-sk-btn">Cancel</button>
            <button type="submit" class="btn btn-primary" id="save-sk-btn">${existing ? 'Update Skill' : 'Save Skill'}</button>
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
            const payload = {
              name: document.getElementById('sk-name').value,
              category: document.getElementById('sk-category').value,
              ...(live ? { description: document.getElementById('sk-goal').value } : {
                level: document.getElementById('sk-level').value,
                targetHours: document.getElementById('sk-target').value,
                goal: document.getElementById('sk-goal').value,
              }),
            };
            if (existing) await api.skills.update(existing.id, payload);
            else await api.skills.create(payload);
            ui.closeModal();
            ui.showToast(existing ? 'Skill updated.' : 'New skill goal added!', 'success');
            loadSkills();
          } catch (err) {
            ui.showToast(err.message, 'error');
            btn.disabled = false;
            btn.textContent = existing ? 'Update Skill' : 'Save Skill';
          }
        });
      },
    });
  }

  async function loadSkills() {
    const live = !window.EDUFORGE_CONFIG.USE_MOCK;
    root.innerHTML = ui.renderSkeletonCards(3, 'grid-3');
    try {
      skills = await api.skills.list();

      if (!skills.length) {
        root.innerHTML = ui.renderEmptyState({
          title: 'No skills tracked yet',
          description: live
            ? 'Add a skill and record percentage progress. Each entry is stored as a dated progress-history item.'
            : 'Define technical skills, set target hours, and log study milestones to measure career readiness.',
          actionLabel: 'Add First Skill',
          actionId: 'empty-skill-btn',
        });
        const btn = document.getElementById('empty-skill-btn');
        if (btn) btn.addEventListener('click', () => openAddSkillModal());
        return;
      }

      const totalHours = live ? null : skills.reduce((sum, s) => sum + s.loggedHours, 0).toFixed(1);
      const avgPct = Math.round(skills.reduce((sum, s) => sum + s.progress, 0) / skills.length);

      root.innerHTML = `
        <div class="toolbar">
          <div class="flex flex-wrap gap-2">
            ${ui.renderBadge(`${skills.length} Tracked Skills`, 'cyan')}
            ${!live ? ui.renderBadge(`${totalHours} hrs Logged`, 'indigo') : ''}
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
                ${live ? ui.renderBadge('Tracked', 'cyan') : ui.renderBadge(s.level, s.level === 'Advanced' ? 'emerald' : s.level === 'Intermediate' ? 'cyan' : 'amber')}
              </div>
              <h2 class="card-title mb-1">${ui.escapeHtml(s.name)}</h2>
              <p class="text-sm text-muted mb-3">${ui.escapeHtml(s.description || s.goal || '')}</p>

              <div class="flex gap-2 mb-2">
                <button type="button" class="btn btn-secondary btn-sm edit-skill-btn" data-id="${ui.escapeHtml(s.id)}">Edit</button>
                <button type="button" class="btn btn-danger btn-sm delete-skill-btn" data-id="${ui.escapeHtml(s.id)}">Delete</button>
              </div>

              <div class="flex justify-between text-xs mb-1">
                <span>${live ? 'Latest recorded progress' : `${s.loggedHours} / ${s.targetHours} hrs`}</span>
                <strong>${s.progress}%</strong>
              </div>
              ${ui.renderProgressBar(s.progress, s.progress >= 75 ? 'emerald' : 'violet')}

              ${live && s.progressHistory.length ? `<details class="mt-2 mb-2"><summary class="text-xs text-muted">Progress history (${s.progressHistory.length})</summary><ul class="mt-2">${s.progressHistory.slice(0, 5).map((entry) => `<li class="text-xs text-muted">${entry.level}% · ${ui.escapeHtml(entry.recordedAt ? new Date(entry.recordedAt).toLocaleString() : '')}${entry.note ? ` — ${ui.escapeHtml(entry.note)}` : ''}</li>`).join('')}</ul></details>` : ''}

              ${live ? `<form class="record-progress-form mt-3 mb-3" data-skill="${ui.escapeHtml(s.id)}">
                <label class="form-label" for="progress-${ui.escapeHtml(s.id)}">Record progress (%)</label>
                <div class="flex gap-2"><input id="progress-${ui.escapeHtml(s.id)}" class="form-control progress-level-input" type="number" min="0" max="100" step="0.01" value="${s.progress}" required /><button class="btn btn-secondary btn-sm" type="submit">Record</button></div>
                <input class="form-control progress-note-input mt-2" maxlength="10000" placeholder="Progress note (optional)" />
              </form>` : `<div class="mt-3 mb-3">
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
              </div>`}

              ${!live ? `<div class="flex gap-2 pt-2" style="border-top:1px solid var(--border-subtle);">
                <button type="button" class="btn btn-secondary btn-sm log-hr-btn" data-id="${ui.escapeHtml(s.id)}" data-hrs="1">+1 hr Practice</button>
                <button type="button" class="btn btn-ghost btn-sm log-hr-btn" data-id="${ui.escapeHtml(s.id)}" data-hrs="2">+2 hrs</button>
              </div>` : ''}
            </article>`
            )
            .join('')}
        </div>
      `;

      document.getElementById('new-skill-btn').addEventListener('click', () => openAddSkillModal());

      root.querySelectorAll('.edit-skill-btn').forEach((button) => {
        button.addEventListener('click', () => {
          const skill = skills.find((item) => item.id === button.getAttribute('data-id'));
          if (skill) openAddSkillModal(skill);
        });
      });
      root.querySelectorAll('.delete-skill-btn').forEach((button) => {
        button.addEventListener('click', async () => {
          button.disabled = true;
          try {
            await api.skills.remove(button.getAttribute('data-id'));
            ui.showToast('Skill deleted.', 'info');
            loadSkills();
          } catch (err) {
            ui.showToast(err.message, 'error');
            button.disabled = false;
          }
        });
      });

      root.querySelectorAll('.record-progress-form').forEach((form) => {
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          const button = form.querySelector('button[type="submit"]');
          button.disabled = true;
          try {
            const level = form.querySelector('.progress-level-input').value;
            const note = form.querySelector('.progress-note-input').value;
            await api.skills.recordProgress(form.getAttribute('data-skill'), level, note);
            ui.showToast('Progress entry recorded.', 'success');
            loadSkills();
          } catch (err) {
            ui.showToast(err.message, 'error');
            button.disabled = false;
          }
        });
      });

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
