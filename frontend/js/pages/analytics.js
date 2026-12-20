(function () {
  const api = window.EduForgeApi;
  const ui = window.EduForgeUI;
  const root = document.getElementById('page-root');

  async function loadAnalytics() {
    root.innerHTML = ui.renderSkeletonCards(3, 'grid-3');
    try {
      const data = await api.analytics.getOverview();

      if (!data.weeklyStudyHours.length) {
        root.innerHTML = ui.renderEmptyState({
          title: 'No analytics data yet',
          description: 'Log study sessions and complete assignments to unlock weekly productivity charts.',
        });
        return;
      }

      const maxHours = Math.max(...data.weeklyStudyHours.map((d) => d.hours), 1);
      const b = data.assignmentBreakdown;
      const totalAsg = (b.completed || 0) + (b.in_progress || 0) + (b.pending || 0) + (b.overdue || 0);

      root.innerHTML = `
        <section class="grid-3 mb-4">
          <div class="card">
            <div class="stat-label">Weekly Study Time</div>
            <div class="stat-value">${data.totalWeeklyHours} hrs</div>
            <div class="stat-meta">Across 7 days this week</div>
          </div>
          <div class="card">
            <div class="stat-label">Tasks Completed</div>
            <div class="stat-value" style="color:var(--ef-emerald);">${b.completed} / ${totalAsg}</div>
            <div class="stat-meta">${b.overdue} overdue needing attention</div>
          </div>
          <div class="card">
            <div class="stat-label">Consistency Streak</div>
            <div class="stat-value" style="color:var(--ef-cyan);">${data.streakDays || 14} Days</div>
            <div class="stat-meta">Daily study target active</div>
          </div>
        </section>

        <section class="grid-main-aside mb-4">
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Daily Study Hours (This Week)</h2>
                <p class="text-xs text-muted">Hours logged across subjects &amp; skill practice</p>
              </div>
              ${ui.renderBadge('7-Day Trend', 'cyan')}
            </div>
            <div class="bar-chart" role="img" aria-label="Weekly study hours bar chart">
              ${data.weeklyStudyHours
                .map((d) => {
                  const pct = Math.round((d.hours / maxHours) * 100);
                  return `
                    <div class="bar-col">
                      <span class="bar-value">${d.hours}h</span>
                      <div class="bar-rect" style="height:${Math.max(12, pct)}%;" title="${d.day}: ${d.hours} hours"></div>
                      <span class="bar-label">${ui.escapeHtml(d.day)}</span>
                    </div>`;
                })
                .join('')}
            </div>
          </div>

          <div class="card">
            <h2 class="card-title mb-3">Focus Distribution</h2>
            <div class="flex" style="flex-direction:column;gap:1rem;">
              ${data.focusDistribution
                .map(
                  (f) => `
                <div>
                  <div class="flex justify-between text-sm mb-1">
                    <span>${ui.escapeHtml(f.label)}</span>
                    <strong>${f.percent}%</strong>
                  </div>
                  ${ui.renderProgressBar(f.percent, f.color === 'emerald' ? 'emerald' : f.color === 'indigo' ? 'violet' : '')}
                </div>`
                )
                .join('')}
            </div>

            <div class="mt-4 pt-3" style="border-top:1px solid var(--border-subtle);">
              <h3 class="text-sm mb-2" style="font-weight:700;">Assignment Breakdown</h3>
              <div class="flex flex-wrap gap-1">
                ${ui.renderBadge(`Completed: ${b.completed}`, 'emerald')}
                ${ui.renderBadge(`In Progress: ${b.in_progress}`, 'indigo')}
                ${ui.renderBadge(`Pending: ${b.pending}`, 'neutral')}
                ${ui.renderBadge(`Overdue: ${b.overdue}`, 'rose')}
              </div>
            </div>
          </div>
        </section>

        <section class="card">
          <h2 class="card-title mb-3">Subject Mastery Overview</h2>
          <div class="grid-2">
            ${data.subjects
              .map(
                (s) => `
              <div>
                <div class="flex justify-between text-sm mb-1">
                  <span><strong>${ui.escapeHtml(s.code)}</strong> — ${ui.escapeHtml(s.name)}</span>
                  <span>${s.progress}%</span>
                </div>
                ${ui.renderProgressBar(s.progress, s.color === 'emerald' ? 'emerald' : s.color === 'amber' ? 'amber' : '')}
              </div>`
              )
              .join('')}
          </div>
        </section>
      `;
    } catch (err) {
      root.innerHTML = ui.renderErrorState({ title: 'Could not load analytics', message: err.message });
      const retry = document.getElementById('retry-fetch-btn');
      if (retry) retry.addEventListener('click', loadAnalytics);
    }
  }

  ui.renderAppShell({
    activePage: 'analytics',
    title: 'Progress Analytics',
    subtitle: 'Study activity, completion metrics, and course mastery trends',
    onDemoStateChange: loadAnalytics,
  });

  loadAnalytics();
})();
