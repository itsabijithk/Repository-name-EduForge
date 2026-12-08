(function () {
  const api = window.EduForgeApi;
  const ui = window.EduForgeUI;
  const cfg = window.EDUFORGE_CONFIG;
  const root = document.getElementById('page-root');
  const taskLabels = { chat: 'AI Chat', summarize: 'Summary', quiz: 'Quiz', study_plan: 'Study Plan' };
  const tasks = ['chat', 'summarize', 'quiz', 'study_plan'];

  let history = [];
  let activeTask = 'chat';
  let activeRecord = null;
  let messages = [];
  let loading = false;
  let loadingHistory = false;
  let error = '';

  function escape(value) { return ui.escapeHtml(value ?? ''); }

  function renderHistory() {
    if (loadingHistory) return '<p class="text-xs text-muted" style="padding:.75rem">Loading your AI history…</p>';
    if (!history.length) return '<p class="text-xs text-muted" style="padding:.75rem">Your saved AI study results will appear here.</p>';
    return history.map((item) => `
      <button type="button" class="ai-history-item ${activeRecord?.id === item.id ? 'selected' : ''}" data-history-id="${escape(item.id)}">
        <span class="ai-sparkle-icon" aria-hidden="true">✦</span>
        <span class="ai-history-meta"><b>${escape(taskLabels[item.taskType] || 'AI result')}</b><small>${escape(item.response.slice(0, 72))}</small></span>
      </button>`).join('');
  }

  function renderChat() {
    if (activeRecord && !messages.length) {
      return `<div class="ai-message-scroll" aria-live="polite"><article class="ai-message-row assistant"><div class="ai-message-avatar">✦</div><div class="ai-message-body"><strong>EduForge AI · Saved response</strong><p>${escape(activeRecord.response)}</p></div></article></div>`;
    }
    if (!messages.length) return `<div class="ai-welcome"><div class="ai-welcome-icon">✦</div><h2>What can I help you study?</h2><p class="text-sm text-muted">Ask a question, summarize study material, make a quiz, or plan your study schedule.</p></div>`;
    return `<div class="ai-message-scroll" id="ai-message-scroll" aria-live="polite">${messages.map((message) => `
      <article class="ai-message-row ${message.role === 'user' ? 'user' : 'assistant'}"><div class="ai-message-avatar">${message.role === 'user' ? 'You' : '✦'}</div><div class="ai-message-body"><strong>${message.role === 'user' ? 'You' : 'EduForge AI'}</strong><p>${escape(message.content)}</p></div></article>`).join('')}
      ${loading ? '<article class="ai-message-row assistant" role="status"><div class="ai-message-body"><strong>EduForge AI</strong><p>Working on your response…</p></div></article>' : ''}</div>`;
  }

  function renderTool() {
    if (activeRecord) return `<div class="ai-message-scroll" aria-live="polite"><article class="ai-message-row assistant"><div class="ai-message-avatar">✦</div><div class="ai-message-body"><strong>${escape(taskLabels[activeRecord.taskType])}</strong><p>${escape(activeRecord.response)}</p></div></article></div>`;
    if (activeTask === 'summarize') return `<form id="ai-tool-form" class="ai-input-area"><label class="form-label" for="ai-content">Study material to summarize</label><textarea class="form-control" id="ai-content" name="content" rows="8" maxlength="100000" required></textarea><div class="ai-composer-footer"><span>Up to 100,000 characters</span><button class="btn btn-primary" type="submit" ${loading ? 'disabled' : ''}>${loading ? 'Summarizing…' : 'Summarize'}</button></div></form>`;
    if (activeTask === 'quiz') return `<form id="ai-tool-form" class="ai-input-area"><label class="form-label" for="ai-content">Study material</label><textarea class="form-control" id="ai-content" name="content" rows="6" maxlength="100000" required></textarea><div class="form-group"><label class="form-label" for="ai-question-count">Number of questions (1–20)</label><input class="form-control" id="ai-question-count" name="questionCount" type="number" min="1" max="20" value="5" required></div><div class="form-group"><label class="form-label" for="ai-difficulty">Difficulty</label><select class="form-control" id="ai-difficulty" name="difficulty"><option value="beginner">Beginner</option><option value="intermediate" selected>Intermediate</option><option value="advanced">Advanced</option></select></div><button class="btn btn-primary" type="submit" ${loading ? 'disabled' : ''}>${loading ? 'Generating…' : 'Generate quiz'}</button></form>`;
    return `<form id="ai-tool-form" class="ai-input-area"><label class="form-label" for="ai-goals">Study goals</label><textarea class="form-control" id="ai-goals" name="goals" rows="4" maxlength="10000" required></textarea><div class="form-group"><label class="form-label" for="ai-days">Plan duration (1–30 days)</label><input class="form-control" id="ai-days" name="days" type="number" min="1" max="30" value="7" required></div><div class="form-group"><label class="form-label" for="ai-minutes">Minutes per day (10–600)</label><input class="form-control" id="ai-minutes" name="minutesPerDay" type="number" min="10" max="600" value="60" required></div><div class="form-group"><label class="form-label" for="ai-constraints">Constraints (optional)</label><textarea class="form-control" id="ai-constraints" name="constraints" rows="2" maxlength="5000"></textarea></div><button class="btn btn-primary" type="submit" ${loading ? 'disabled' : ''}>${loading ? 'Planning…' : 'Create study plan'}</button></form>`;
  }

  function render() {
    const chatTask = activeTask === 'chat';
    root.innerHTML = `<div class="ai-workspace" id="eduforge-ai-room">
      <aside class="ai-history-panel" aria-label="AI history"><div class="ai-history-header"><span class="ai-history-heading">AI HISTORY</span><button type="button" id="ai-refresh-history" class="btn btn-secondary btn-sm">Refresh</button></div><div class="ai-history-list">${renderHistory()}</div></aside>
      <section class="ai-chat-panel"><header class="ai-chat-topbar"><div class="ai-brand-chip"><span class="ai-sparkle-icon">✦</span><div><strong>EduForge AI Study Room</strong><div class="text-xs text-muted">${cfg.USE_MOCK ? 'Mock mode · sample responses' : 'Connected through your authenticated EduForge API'}</div></div></div><button type="button" id="ai-new-task" class="btn btn-secondary btn-sm">New</button></header>
      <nav class="flex flex-wrap items-center gap-2" aria-label="AI study tools" style="padding:.75rem 1.25rem;border-bottom:1px solid var(--border-subtle)">${tasks.map((task) => `<button type="button" class="btn ${activeTask === task ? 'btn-primary' : 'btn-secondary'} btn-sm" data-ai-task="${task}">${taskLabels[task]}</button>`).join('')}</nav>
      ${error ? `<div class="alert-banner error" role="alert" style="margin:.75rem 1.25rem">${escape(error)} <button type="button" id="ai-clear-error" class="btn btn-ghost btn-sm">Dismiss</button></div>` : ''}
      ${chatTask ? renderChat() : renderTool()}
      ${chatTask && !activeRecord ? `<div class="ai-input-area"><form class="ai-composer" id="ai-chat-form"><textarea id="ai-chat-input" class="form-control" aria-label="Message EduForge AI" maxlength="10000" rows="3" placeholder="Ask a study question…" required ${loading ? 'disabled' : ''}></textarea><div class="ai-composer-footer"><small>${cfg.USE_MOCK ? 'Mock history is in memory only.' : 'Chat history is saved to your EduForge account.'}</small><button type="submit" class="ai-send-btn" ${loading ? 'disabled' : ''}>${loading ? 'Sending…' : 'Send'}</button></div></form></div>` : ''}
      </section></div>`;
    bind();
    const scroll = document.getElementById('ai-message-scroll');
    if (scroll) scroll.scrollTop = scroll.scrollHeight;
  }

  async function refreshHistory() {
    loadingHistory = true;
    render();
    try { history = await api.ai.study.listHistory({ limit: 50, offset: 0 }); }
    catch (err) { error = err.message || 'Could not load AI history.'; }
    finally { loadingHistory = false; render(); }
  }

  async function runTask(action) {
    if (loading) return;
    loading = true; error = ''; render();
    try {
      activeRecord = await action();
      messages = [];
      history = await api.ai.study.listHistory({ limit: 50, offset: 0 });
    } catch (err) { error = err.message || 'EduForge AI could not complete that request.'; }
    finally { loading = false; render(); }
  }

  async function sendChat(text) {
    const content = String(text || '').trim();
    if (!content || loading) return;
    const next = [...messages, { role: 'user', content }].slice(-20);
    activeRecord = null;
    loading = true; error = ''; messages = next; render();
    try {
      const record = await api.ai.study.chat(next);
      messages = [...next, { role: 'assistant', content: record.response }];
      activeRecord = record;
      history = await api.ai.study.listHistory({ limit: 50, offset: 0 });
    } catch (err) { messages = messages.slice(0, -1); error = err.message || 'EduForge AI could not respond.'; }
    finally { loading = false; render(); }
  }

  function openHistory(item) {
    activeTask = item.taskType;
    activeRecord = item;
    messages = [];
    if (item.taskType === 'chat') {
      try {
        const thread = JSON.parse(item.prompt);
        if (Array.isArray(thread)) messages = [...thread, { role: 'assistant', content: item.response }];
      } catch (_) { messages = []; }
      activeRecord = messages.length ? null : item;
    }
    render();
  }

  function bind() {
    root.querySelectorAll('[data-ai-task]').forEach((button) => button.addEventListener('click', () => {
      activeTask = button.dataset.aiTask; activeRecord = null; messages = []; error = ''; render();
    }));
    root.querySelectorAll('[data-history-id]').forEach((button) => button.addEventListener('click', () => {
      const item = history.find((entry) => entry.id === button.dataset.historyId);
      if (item) openHistory(item);
    }));
    document.getElementById('ai-refresh-history')?.addEventListener('click', refreshHistory);
    document.getElementById('ai-new-task')?.addEventListener('click', () => { activeRecord = null; messages = []; error = ''; render(); });
    document.getElementById('ai-clear-error')?.addEventListener('click', () => { error = ''; render(); });
    document.getElementById('ai-chat-form')?.addEventListener('submit', (event) => {
      event.preventDefault(); sendChat(document.getElementById('ai-chat-input').value);
    });
    document.getElementById('ai-tool-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      if (activeTask === 'summarize') runTask(() => api.ai.study.summarize(data.get('content')));
      else if (activeTask === 'quiz') runTask(() => api.ai.study.quiz({ content: data.get('content'), questionCount: data.get('questionCount'), difficulty: data.get('difficulty') }));
      else runTask(() => api.ai.study.studyPlan({ goals: data.get('goals'), days: data.get('days'), minutesPerDay: data.get('minutesPerDay'), constraints: data.get('constraints') || null }));
    });
  }

  ui.renderAppShell({ activePage: 'ai-study-room', title: 'AI Study Room', subtitle: 'Chat, summarize, quiz yourself, and plan with EduForge AI' });
  root.innerHTML = ui.renderSkeletonList(3);
  refreshHistory();
})();
