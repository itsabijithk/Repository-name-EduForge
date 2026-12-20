(function () {
  const ui = window.EduForgeUI;
  const root = document.getElementById('page-root');

  ui.renderAppShell({
    activePage: 'analytics',
    title: 'Progress Analytics',
    subtitle: 'Only verified data from your EduForge records is shown.',
  });
  root.innerHTML = ui.renderEmptyState({
    title: 'Analytics are not available in V1',
    description: 'The current API does not provide study-hour, streak, focus, or subject-mastery analytics. No sample charts or statistics are displayed.',
  });
})();
