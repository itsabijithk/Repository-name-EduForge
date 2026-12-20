(function () {
  const api = window.EduForgeApi;
  const ui = window.EduForgeUI;
  const root = document.getElementById('page-root');

  let assignments = [];
  let subjects = [];
  let statusFilter = 'all';
  let searchQuery = '';

  const priorityMap = { high: 'rose', medium: 'amber', low: 'cyan' };

  function openCreateModal() {
    const subjectOpts = subjects
      .map((s) => `<option value="${ui.escapeHtml(s.id)}">${ui.escapeHtml(s.code)} — ${ui.escapeHtml(s.name)}</option>`)
      .join('');

    ui.openModal({
      title: 'Create Assignment',
      bodyHtml: `
        <form id="create-asg-form">
          <div class="form-group">
            <label class="form-label" for="asg-title">Assignment Title *</label>
            <input id="asg-title" class="form-control" placeholder="e.g. REST API Unit Test Suite" required />
          </div>
          <div class="grid-2">
            <div class="form-group">
              <label class="form-label" for="asg-subject">Subject</label>
              <select id="asg-subject" class="form-control">${subjectOpts || '<option value="sub_1">CS301</option>'}</select>
            </div>
            <div class="form-group">
              <label class="form-label" for="asg-due">Due Date *</label>
              <input id="asg-due" type="date" class="form-control" value="2026-12-18" required />
            </div>
          </div>
          <div class="grid-2">
            <div class="form-group">
              <label class="form-label" for="asg-priority">Priority</label>
              <select id="asg-priority" class="form-control">
                <option value="high">High</option>
                <option value="medium" selected>Medium</option>
                <option value="low">Low</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="asg-hours">Estimated Hours</label>
              <input id="asg-hours" type="number" step="0.5" min="0.5" value="2.5" class="form-control" />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="asg-notes">Task Details</label>
            <textarea id="asg-notes" class="form-control" placeholder="Deliverables, rubric notes..."></textarea>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-ghost" id="cancel-asg-btn">Cancel</button>
            <button type="submit" class="btn btn-primary" id="save-asg-btn">Add Assignment</button>
          </div>
        </form>
      `,
      onMount() {
        document.getElementById('cancel-asg-btn').addEventListener('click', ui.closeModal);
        document.getElementById('create-asg-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = document.getElementById('save-asg-btn');
          btn.disabled = true;
          btn.textContent = 'Saving...';
          try {
            await api.assignments.create({
              title: document.getElementById('asg-title').value,
              subjectId: document.getElementById('asg-subject').value,
              dueDate: document.getElementById('asg-due').value,
              priority: document.getElementById('asg-priority').value,
              estimatedHours: document.getElementById('asg-hours').value,
              notes: document.getElementById('asg-notes').value,
            });
            ui.closeModal();
            ui.showToast('Assignment created!', 'success');
            loadAssignments();
          } catch (err) {
            ui.showToast(err.message, 'error');
            btn.disabled = false;
            btn.textContent = 'Add Assignment';
          }
        });
      },
    });
  }

  function renderTable() {
    const filtered = assignments.filter((a) => {
      const matchStatus = statusFilter === 'all' || a.status === statusFilter;
      const q = searchQuery.toLowerCase();
      const matchSearch = !q || a.title.toLowerCase().includes(q) || a.subjectCode.toLowerCase().includes(q);
      return matchStatus && matchSearch;
    });

    const container = document.getElementById('assignments-list-container');
    if (!container) return;

    if (!filtered.length) {
      container.innerHTML = ui.renderEmptyState({
        title: assignments.length ? 'No matching assignments' : 'No assignments found',
        description: assignments.length
          ? 'Adjust your status filter or search query to see other tasks.'
          : 'Create an assignment to start tracking deadlines and priorities.',
        actionLabel: 'Create Assignment',
        actionId: 'empty-create-asg',
      });
      const btn = document.getElementById('empty-create-asg');
      if (btn) btn.addEventListener('click', openCreateModal);
      return;
    }

    container.innerHTML = `
      <div class="table-wrap card" style="padding:0;">
        <table class="data-table">
          <thead>
            <tr>
              <th>Task</th>
              <th>Subject</th>
              <th>Due Date</th>
              <th>Priority</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map(
                (a) => `
              <tr>
                <td>
                  <div style="font-weight:600;">${ui.escapeHtml(a.title)}</div>
                  <div class="text-xs text-muted">${ui.escapeHtml(a.notes)}</div>
                </td>
                <td>${ui.renderBadge(a.subjectCode, 'cyan')}</td>
                <td>${ui.escapeHtml(a.dueDate)}</td>
                <td>${ui.renderBadge(a.priority.toUpperCase(), priorityMap[a.priority] || 'neutral')}</td>
                <td>
                  <select class="demo-state-select status-select" data-id="${ui.escapeHtml(a.id)}" aria-label="Change assignment status">
                    <option value="pending" ${a.status === 'pending' ? 'selected' : ''}>Pending</option>
                    <option value="in_progress" ${a.status === 'in_progress' ? 'selected' : ''}>In Progress</option>
                    <option value="overdue" ${a.status === 'overdue' ? 'selected' : ''}>Overdue</option>
                    <option value="completed" ${a.status === 'completed' ? 'selected' : ''}>Completed</option>
                  </select>
                </td>
                <td>
                  <button type="button" class="btn btn-danger btn-sm delete-asg-btn" data-id="${ui.escapeHtml(a.id)}">Delete</button>
                </td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;

    container.querySelectorAll('.status-select').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const id = sel.getAttribute('data-id');
        try {
          await api.assignments.update(id, { status: sel.value });
          ui.showToast('Assignment status updated.', 'success');
          loadAssignments();
        } catch (err) {
          ui.showToast(err.message, 'error');
        }
      });
    });

    container.querySelectorAll('.delete-asg-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        btn.disabled = true;
        try {
          await api.assignments.remove(id);
          ui.showToast('Assignment deleted.', 'info');
          loadAssignments();
        } catch (err) {
          ui.showToast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });
  }

  async function loadAssignments() {
    root.innerHTML = ui.renderSkeletonList(4);
    try {
      const [asgList, subList] = await Promise.all([api.assignments.list(), api.subjects.list()]);
      assignments = asgList;
      subjects = subList;

      const countBy = (st) => assignments.filter((a) => a.status === st).length;

      root.innerHTML = `
        <div class="grid-4 mb-4">
          <div class="card"><div class="stat-label">Total Tasks</div><div class="stat-value">${assignments.length}</div></div>
          <div class="card"><div class="stat-label">Pending / Active</div><div class="stat-value">${countBy('pending') + countBy('in_progress')}</div></div>
          <div class="card"><div class="stat-label">Overdue</div><div class="stat-value" style="color:var(--ef-rose);">${countBy('overdue')}</div></div>
          <div class="card"><div class="stat-label">Completed</div><div class="stat-value" style="color:var(--ef-emerald);">${countBy('completed')}</div></div>
        </div>

        <div class="toolbar">
          <div class="toolbar-filters">
            <input type="search" id="asg-search" class="form-control" style="max-width:280px;" placeholder="Search assignments..." value="${ui.escapeHtml(searchQuery)}" />
            <select id="asg-status-filter" class="form-control" style="max-width:190px;">
              <option value="all" ${statusFilter === 'all' ? 'selected' : ''}>All Statuses</option>
              <option value="pending" ${statusFilter === 'pending' ? 'selected' : ''}>Pending</option>
              <option value="in_progress" ${statusFilter === 'in_progress' ? 'selected' : ''}>In Progress</option>
              <option value="overdue" ${statusFilter === 'overdue' ? 'selected' : ''}>Overdue</option>
              <option value="completed" ${statusFilter === 'completed' ? 'selected' : ''}>Completed</option>
            </select>
          </div>
          <button type="button" id="new-asg-btn" class="btn btn-primary btn-sm">+ New Assignment</button>
        </div>

        <div id="assignments-list-container"></div>
      `;

      document.getElementById('new-asg-btn').addEventListener('click', openCreateModal);
      document.getElementById('asg-search').addEventListener('input', (e) => {
        searchQuery = e.target.value;
        renderTable();
      });
      document.getElementById('asg-status-filter').addEventListener('change', (e) => {
        statusFilter = e.target.value;
        renderTable();
      });

      renderTable();
    } catch (err) {
      root.innerHTML = ui.renderErrorState({ title: 'Could not load assignments', message: err.message });
      const retry = document.getElementById('retry-fetch-btn');
      if (retry) retry.addEventListener('click', loadAssignments);
    }
  }

  ui.renderAppShell({
    activePage: 'assignments',
    title: 'Assignments & Deadlines',
    subtitle: 'Track due dates, priorities, and completion status',
    onDemoStateChange: loadAssignments,
  });

  loadAssignments();
})();
