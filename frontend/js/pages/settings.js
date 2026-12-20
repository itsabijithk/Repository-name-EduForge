(function () {
  const api = window.EduForgeApi;
  const ui = window.EduForgeUI;
  const root = document.getElementById('page-root');

  function renderShell() {
    ui.renderAppShell({
      activePage: 'settings',
      title: 'Settings',
      subtitle: 'Update the profile name saved to your EduForge account.',
    });
  }

  async function loadSettings() {
    root.innerHTML = ui.renderSkeletonList(2);
    try {
      const { user, preferences } = await api.settings.get();
      root.innerHTML = `
        <div class="grid-2">
          <section class="card">
            <h2 class="card-title mb-1">Student Profile</h2>
            <p class="text-xs text-muted mb-3">Your account email is managed by Supabase Auth.</p>
            <p class="text-sm mb-3"><strong>Account email:</strong> ${ui.escapeHtml(user.email || 'Unavailable')}</p>
            <form id="profile-settings-form">
              <div class="form-group">
                <label class="form-label" for="set-name">Full Name</label>
                <input id="set-name" class="form-control" value="${ui.escapeHtml(user.fullName)}" maxlength="120" autocomplete="name" required />
              </div>
              <button type="submit" id="save-profile-btn" class="btn btn-primary btn-sm">Save Profile</button>
            </form>
          </section>

          <section class="card">
            <h2 class="card-title mb-1">Appearance</h2>
            <p class="text-xs text-muted mb-3">Theme preference is saved for this browser tab only.</p>
            <form id="pref-settings-form">
              <div class="form-group">
                <label class="form-label" for="set-theme">Color Theme</label>
                <select id="set-theme" class="form-control">
                  <option value="dark" ${preferences.theme === 'dark' ? 'selected' : ''}>Midnight Dark</option>
                  <option value="light" ${preferences.theme === 'light' ? 'selected' : ''}>Clean Light</option>
                </select>
              </div>
              <button type="submit" class="btn btn-secondary btn-sm">Apply Theme</button>
            </form>
          </section>

          <section class="card">
            <h2 class="card-title mb-1">API Connection</h2>
            <p class="text-xs text-muted mb-3">Check whether the configured EduForge FastAPI service is reachable.</p>
            <button type="button" id="test-health-btn" class="btn btn-secondary btn-sm">Check API Connection</button>
            <p id="health-result" class="text-xs text-muted mt-2" role="status"></p>
          </section>
        </div>
      `;

      document.getElementById('profile-settings-form').addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = document.getElementById('save-profile-btn');
        button.disabled = true;
        button.textContent = 'Saving…';
        try {
          await api.settings.updateProfile({ fullName: document.getElementById('set-name').value });
          ui.showToast('Profile name updated.', 'success');
          renderShell();
          await loadSettings();
        } catch (error) {
          ui.showToast(error.message || 'Could not update your profile.', 'error');
          button.disabled = false;
          button.textContent = 'Save Profile';
        }
      });

      document.getElementById('pref-settings-form').addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = event.currentTarget.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
          await api.settings.updatePreferences({ theme: document.getElementById('set-theme').value });
          ui.showToast('Theme applied for this browser tab.', 'success');
        } catch (error) {
          ui.showToast(error.message, 'error');
        } finally {
          button.disabled = false;
        }
      });

      document.getElementById('test-health-btn').addEventListener('click', async (event) => {
        const button = event.currentTarget;
        const result = document.getElementById('health-result');
        button.disabled = true;
        result.textContent = 'Checking connection…';
        try {
          await api.health.check();
          result.textContent = 'FastAPI is reachable.';
        } catch (error) {
          result.textContent = error.message || 'FastAPI could not be reached.';
        } finally {
          button.disabled = false;
        }
      });
    } catch (error) {
      root.innerHTML = ui.renderErrorState({ title: 'Could not load settings', message: error.message });
      const retry = document.getElementById('retry-fetch-btn');
      if (retry) retry.addEventListener('click', loadSettings);
    }
  }

  renderShell();
  loadSettings();
})();
