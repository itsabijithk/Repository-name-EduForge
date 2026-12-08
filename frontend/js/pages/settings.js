(function () {
  const api = window.EduForgeApi;
  const ui = window.EduForgeUI;
  const root = document.getElementById('page-root');

  async function loadSettings() {
    const live = !window.EDUFORGE_CONFIG.USE_MOCK;
    root.innerHTML = ui.renderSkeletonList(2);
    try {
      const { user, preferences } = await api.settings.get();

      if (!live && window.EDUFORGE_SESSION.demoState === 'empty') {
        root.innerHTML = ui.renderEmptyState({
          title: 'Settings unavailable in Empty preview',
          description: 'Switch Demo State back to Normal to edit student profile, theme, and FastAPI connection settings.',
        });
        return;
      }

      root.innerHTML = `
        <div class="grid-2">
          <section class="card">
            <h2 class="card-title mb-1">Student Profile</h2>
            <p class="text-xs text-muted mb-3">${live ? 'Your display name and avatar are stored on your EduForge profile.' : 'Updates reflect across your in-memory session.'}</p>
            <form id="profile-settings-form">
              <div class="form-group">
                <label class="form-label" for="set-name">Full Name</label>
                <input id="set-name" class="form-control" maxlength="120" value="${ui.escapeHtml(user.fullName)}" required />
              </div>
              ${!live ? `<div class="form-group">
                <label class="form-label" for="set-email">Student Email</label>
                <input id="set-email" type="email" class="form-control" value="${ui.escapeHtml(user.email)}" required />
              </div>
              <div class="grid-2">
                <div class="form-group">
                  <label class="form-label" for="set-program">Program</label>
                  <input id="set-program" class="form-control" value="${ui.escapeHtml(user.program)}" />
                </div>
                <div class="form-group">
                  <label class="form-label" for="set-goal">Daily Study Goal (hrs)</label>
                  <input id="set-goal" type="number" step="0.5" min="1" max="14" class="form-control" value="${ui.escapeHtml(user.dailyStudyGoalHours)}" />
                </div>
              </div>` : `<div class="form-group"><label class="form-label" for="set-avatar-url">Avatar URL</label><input id="set-avatar-url" type="url" class="form-control" value="${ui.escapeHtml(user.avatarUrl || '')}" placeholder="https://example.edu/avatar.png" /></div>`}
              <button type="submit" id="save-profile-btn" class="btn btn-primary btn-sm">Save Profile</button>
            </form>
            ${live ? `<form id="auth-email-form" class="mt-3"><div class="form-group"><label class="form-label" for="set-email">Supabase Auth Email</label><input id="set-email" type="email" class="form-control" value="${ui.escapeHtml(user.email || '')}" required /></div><p class="text-xs text-muted">Email changes are handled by Supabase Auth and may require confirmation.</p><button type="submit" class="btn btn-secondary btn-sm">Update Email</button></form>` : ''}
          </section>

          <section class="flex" style="flex-direction:column;gap:1.25rem;">
            <div class="card">
              <h2 class="card-title mb-1">Appearance &amp; Notifications</h2>
              <p class="text-xs text-muted mb-3">${live ? 'Theme applies to this browser session. Notification preferences are not available from the current API.' : 'Session-only preferences (no permanent local storage used).'}</p>
              <form id="pref-settings-form">
                <div class="form-group">
                  <label class="form-label" for="set-theme">Color Theme</label>
                  <select id="set-theme" class="form-control">
                    <option value="dark" ${preferences.theme === 'dark' ? 'selected' : ''}>Midnight Dark (Default)</option>
                    <option value="light" ${preferences.theme === 'light' ? 'selected' : ''}>Clean Light</option>
                  </select>
                </div>
                ${!live ? `<label class="flex items-center gap-2 text-sm mb-2" style="cursor:pointer;">
                  <input type="checkbox" id="set-notif-deadlines" ${preferences.deadlineReminders ? 'checked' : ''} />
                  <span>Assignment deadline reminders</span>
                </label>
                <label class="flex items-center gap-2 text-sm mb-3" style="cursor:pointer;">
                  <input type="checkbox" id="set-notif-email" ${preferences.emailNotifications ? 'checked' : ''} />
                  <span>Email progress summaries</span>
                </label>` : ''}
                <button type="submit" class="btn btn-secondary btn-sm">Apply Preferences</button>
              </form>
            </div>

            <div class="card" style="border-color:rgba(56,189,248,0.3);">
              <h2 class="card-title mb-1">FastAPI Backend Connector</h2>
              <p class="text-xs text-muted mb-3">${live ? 'This changes local frontend connection settings for this browser session only.' : `Configure <code class="mono">EDUFORGE_CONFIG</code> for this session to test live API integration.`}</p>
              <form id="api-settings-form">
                <div class="form-group">
                  <label class="form-label" for="set-api-url">FastAPI Base URL</label>
                  <input id="set-api-url" class="form-control mono" value="${ui.escapeHtml(preferences.apiBaseUrl)}" />
                </div>
                <label class="flex items-center gap-2 text-sm mb-3" style="cursor:pointer;">
                  <input type="checkbox" id="set-use-mock" ${preferences.useMockApi ? 'checked' : ''} />
                  <span>Use Mock Data Mode (uncheck for Live FastAPI)</span>
                </label>
                <div class="flex flex-wrap gap-2">
                  <button type="submit" class="btn btn-primary btn-sm">Save API Config</button>
                  <button type="button" id="test-health-btn" class="btn btn-secondary btn-sm">Test /health Endpoint</button>
                </div>
              </form>
              <div id="health-result" class="text-xs text-muted mt-2"></div>
            </div>
          </section>
        </div>
      `;

      document.getElementById('profile-settings-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = document.getElementById('save-profile-btn');
        btn.disabled = true;
        btn.textContent = 'Saving...';
        try {
          const fullName = document.getElementById('set-name').value.trim();
          const initials = fullName
            .split(/\s+/)
            .map((w) => w[0])
            .join('')
            .slice(0, 2)
            .toUpperCase();
          const patch = live ? {
            fullName,
            avatarUrl: document.getElementById('set-avatar-url').value.trim(),
          } : {
            fullName,
            initials: initials || user.initials,
            email: document.getElementById('set-email').value.trim(),
            program: document.getElementById('set-program').value.trim(),
            dailyStudyGoalHours: Number(document.getElementById('set-goal').value) || 4,
          };
          await api.settings.updateProfile(patch);
          ui.showToast('Profile updated!', 'success');
          await loadSettings();
        } catch (err) {
          ui.showToast(err.message, 'error');
        } finally {
          btn.disabled = false;
          btn.textContent = 'Save Profile';
        }
      });

      const emailForm = document.getElementById('auth-email-form');
      if (emailForm) emailForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const result = await api.settings.updateEmail(document.getElementById('set-email').value.trim());
          ui.showToast(
            result.requiresConfirmation
              ? 'Email change requested. Confirm it using the Supabase Auth email.'
              : 'Email updated through Supabase Auth.',
            'success'
          );
        } catch (err) {
          ui.showToast(err.message, 'error');
        }
      });

      document.getElementById('pref-settings-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const patch = { theme: document.getElementById('set-theme').value };
          if (!live) {
            patch.deadlineReminders = document.getElementById('set-notif-deadlines').checked;
            patch.emailNotifications = document.getElementById('set-notif-email').checked;
          }
          await api.settings.updatePreferences(patch);
          ui.showToast(live ? 'Theme applied for this session.' : 'Preferences applied for this session.', 'success');
        } catch (err) {
          ui.showToast(err.message, 'error');
        }
      });

      document.getElementById('api-settings-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await api.settings.updatePreferences({
            apiBaseUrl: document.getElementById('set-api-url').value,
            useMockApi: document.getElementById('set-use-mock').checked,
          });
          ui.showToast('API configuration updated.', 'success');
          ui.renderAppShell({
            activePage: 'settings',
            title: 'Settings & API Config',
            subtitle: 'Manage student profile, theme, and FastAPI backend connection',
            onDemoStateChange: loadSettings,
          });
        } catch (err) {
          ui.showToast(err.message, 'error');
        }
      });

      document.getElementById('test-health-btn').addEventListener('click', async () => {
        const resEl = document.getElementById('health-result');
        resEl.textContent = 'Checking /health...';
        try {
          const result = await api.health.check();
          resEl.textContent = JSON.stringify(result);
          ui.showToast(`Health check: ${result.mode}`, 'success');
        } catch (err) {
          resEl.textContent = err.message;
          ui.showToast(err.message, 'error');
        }
      });
    } catch (err) {
      root.innerHTML = ui.renderErrorState({ title: 'Could not load settings', message: err.message });
      const retry = document.getElementById('retry-fetch-btn');
      if (retry) retry.addEventListener('click', loadSettings);
    }
  }

  ui.renderAppShell({
    activePage: 'settings',
    title: 'Settings & API Config',
    subtitle: 'Manage student profile, theme, and FastAPI backend connection',
    onDemoStateChange: loadSettings,
  });

  loadSettings();
})();
