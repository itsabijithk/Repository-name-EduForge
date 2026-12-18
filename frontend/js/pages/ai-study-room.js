(function () {
  const ui = window.EduForgeUI;
  const root = document.getElementById('page-root');

  ui.renderAppShell({
    activePage: 'ai-study-room',
    title: 'AI Study Room',
    subtitle: 'AI assistance is not enabled in the V1 frontend.',
  });
  root.innerHTML = ui.renderEmptyState({
    title: 'AI Study Room is unavailable',
    description: 'The current frontend has no verified connection to the EduForge AI API. It will not generate sample answers, quizzes, summaries, or study plans.',
  });
})();
