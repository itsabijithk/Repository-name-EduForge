/**
 * EduForge Realistic In-Memory Mock Data
 * --------------------------------------
 * Aligned with the EduForge Blueprint tables:
 * users, subjects, assignments, notes, skills, skill_progress, ai_history
 * Stored strictly in memory for the current view/session (no permanent local storage).
 */
(function (global) {
  const clone = (obj) => JSON.parse(JSON.stringify(obj));

  const INITIAL_MOCK_DATA = {
    user: {
      id: 'usr_101',
      fullName: 'Aarav Sharma',
      initials: 'AS',
      email: 'aarav.sharma@eduforge.edu',
      university: 'National Institute of Technology',
      program: 'B.Tech Computer Science & Engineering',
      semester: 'Semester 5',
      targetGpa: 9.0,
      currentGpa: 8.64,
      streakDays: 14,
      dailyStudyGoalHours: 4.5,
      avatarColor: 'cyan-indigo',
    },

    subjects: [
      {
        id: 'sub_1',
        code: 'CS301',
        name: 'Data Structures & Algorithms',
        instructor: 'Dr. Meera Nair',
        credits: 4,
        schedule: 'Mon / Wed / Fri • 09:30 AM',
        progress: 78,
        gradeTarget: 'A+',
        color: 'cyan',
        description: 'Trees, graphs, dynamic programming, greedy heuristics, and amortized complexity.',
      },
      {
        id: 'sub_2',
        code: 'CS304',
        name: 'Database Management Systems',
        instructor: 'Prof. Vikram Rao',
        credits: 4,
        schedule: 'Tue / Thu • 11:00 AM',
        progress: 65,
        gradeTarget: 'A',
        color: 'indigo',
        description: 'Relational algebra, normalization, B+ tree indexing, transactions, and PostgreSQL internals.',
      },
      {
        id: 'sub_3',
        code: 'CS308',
        name: 'Operating Systems',
        instructor: 'Dr. Kavita Iyer',
        credits: 3,
        schedule: 'Mon / Thu • 02:00 PM',
        progress: 54,
        gradeTarget: 'A',
        color: 'violet',
        description: 'Process scheduling, concurrency primitives, virtual memory paging, and file systems.',
      },
      {
        id: 'sub_4',
        code: 'MA302',
        name: 'Probability & Statistics',
        instructor: 'Prof. Arjun Kulkarni',
        credits: 3,
        schedule: 'Tue / Fri • 03:30 PM',
        progress: 82,
        gradeTarget: 'A+',
        color: 'emerald',
        description: 'Bayesian inference, random variables, hypothesis testing, and regression modeling.',
      },
      {
        id: 'sub_5',
        code: 'AI310',
        name: 'Applied Machine Learning',
        instructor: 'Dr. Elena Brooks',
        credits: 4,
        schedule: 'Wed / Fri • 04:45 PM',
        progress: 60,
        gradeTarget: 'A',
        color: 'amber',
        description: 'Supervised pipelines, evaluation metrics, neural foundations, and model deployment.',
      },
    ],

    assignments: [
      {
        id: 'asg_1',
        subjectId: 'sub_1',
        subjectCode: 'CS301',
        title: 'Graph Shortest Path & Dijkstra Lab',
        dueDate: '2026-12-09',
        priority: 'high',
        status: 'in_progress',
        estimatedHours: 3.5,
        notes: 'Implement adjacency list priority queue and benchmark sparse vs dense graphs.',
      },
      {
        id: 'asg_2',
        subjectId: 'sub_2',
        subjectCode: 'CS304',
        title: 'PostgreSQL Schema Normalization Report',
        dueDate: '2026-12-11',
        priority: 'high',
        status: 'pending',
        estimatedHours: 4.0,
        notes: 'Convert ER diagram to 3NF & BCNF with indexing rationale.',
      },
      {
        id: 'asg_3',
        subjectId: 'sub_3',
        subjectCode: 'CS308',
        title: 'Producer-Consumer Mutex Simulation',
        dueDate: '2026-12-06',
        priority: 'high',
        status: 'overdue',
        estimatedHours: 2.5,
        notes: 'Resolve deadlock edge case when buffer capacity reaches 1.',
      },
      {
        id: 'asg_4',
        subjectId: 'sub_4',
        subjectCode: 'MA302',
        title: 'Bayesian Problem Set #4',
        dueDate: '2026-12-14',
        priority: 'medium',
        status: 'pending',
        estimatedHours: 2.0,
        notes: 'Questions 1–8 covering posterior updates and confidence intervals.',
      },
      {
        id: 'asg_5',
        subjectId: 'sub_5',
        subjectCode: 'AI310',
        title: 'Feature Engineering & Cross-Validation',
        dueDate: '2026-12-16',
        priority: 'medium',
        status: 'in_progress',
        estimatedHours: 4.5,
        notes: 'Compare k-fold ROC-AUC across logistic regression and gradient boosting.',
      },
      {
        id: 'asg_6',
        subjectId: 'sub_1',
        subjectCode: 'CS301',
        title: 'Dynamic Programming Memoization Quiz Prep',
        dueDate: '2026-12-04',
        priority: 'low',
        status: 'completed',
        estimatedHours: 2.0,
        notes: 'Completed all 10 knapsack & LCS variants.',
      },
      {
        id: 'asg_7',
        subjectId: 'sub_2',
        subjectCode: 'CS304',
        title: 'SQL Window Functions Worksheet',
        dueDate: '2026-12-02',
        priority: 'medium',
        status: 'completed',
        estimatedHours: 1.5,
        notes: 'Submitted with ranking and rolling average queries.',
      },
    ],

    notes: [
      {
        id: 'note_1',
        subjectId: 'sub_2',
        subjectCode: 'CS304',
        title: 'B-Tree vs Hash Indexing & Query Plans',
        tags: ['indexing', 'postgresql', 'exam-prep'],
        updatedAt: '2026-12-07 14:20',
        content:
          'B-Trees support range queries (<, >, BETWEEN) and ORDER BY efficiently with O(log n) lookup. Hash indexes only support equality (=) lookups. Always inspect EXPLAIN ANALYZE before adding composite indexes—column order matters for leftmost prefix matching.',
      },
      {
        id: 'note_2',
        subjectId: 'sub_3',
        subjectCode: 'CS308',
        title: 'Deadlock Conditions & Banker’s Algorithm',
        tags: ['concurrency', 'deadlocks'],
        updatedAt: '2026-12-06 19:45',
        content:
          'Four Coffman conditions must hold simultaneously for deadlock: Mutual Exclusion, Hold and Wait, No Preemption, and Circular Wait. Breaking Circular Wait via global resource ordering is the most practical prevention pattern.',
      },
      {
        id: 'note_3',
        subjectId: 'sub_1',
        subjectCode: 'CS301',
        title: 'Dynamic Programming State Transitions Checklist',
        tags: ['algorithms', 'dp', 'revision'],
        updatedAt: '2026-12-05 16:10',
        content:
          '1) Define clear state meaning dp[i][j]. 2) Identify base cases. 3) Write recurrence transition. 4) Verify DAG ordering (bottom-up) or memoization table (top-down). 5) Check space optimization to 1D rolling array.',
      },
      {
        id: 'note_4',
        subjectId: 'sub_4',
        subjectCode: 'MA302',
        title: 'Hypothesis Testing: p-value & Type I/II Errors',
        tags: ['statistics', 'formulas'],
        updatedAt: '2026-12-04 11:05',
        content:
          'Type I error (alpha): rejecting a true null hypothesis (false positive). Type II error (beta): failing to reject a false null hypothesis. Statistical power = 1 - beta. Increase sample size n to reduce standard error.',
      },
      {
        id: 'note_5',
        subjectId: 'sub_5',
        subjectCode: 'AI310',
        title: 'Bias-Variance Tradeoff & Regularization',
        tags: ['ml', 'regularization'],
        updatedAt: '2026-12-03 21:30',
        content:
          'L1 (Lasso) drives sparse weights to exact zero and aids feature selection. L2 (Ridge) shrinks correlated weights smoothly. High training error = underfitting (high bias); big train-val gap = overfitting (high variance).',
      },
    ],

    skills: [
      {
        id: 'sk_1',
        name: 'Python & FastAPI',
        category: 'Backend Engineering',
        level: 'Intermediate',
        progress: 74,
        targetHours: 40,
        loggedHours: 29.5,
        goal: 'Build modular REST APIs with Pydantic validation and async endpoints',
        milestones: [
          { label: 'Routing & Pydantic Schemas', done: true },
          { label: 'JWT Auth & Dependency Injection', done: true },
          { label: 'SQLAlchemy & Alembic Migrations', done: false },
        ],
      },
      {
        id: 'sk_2',
        name: 'SQL & PostgreSQL',
        category: 'Databases',
        level: 'Intermediate',
        progress: 68,
        targetHours: 35,
        loggedHours: 24,
        goal: 'Master relational schema design, CTEs, window functions, and indexing',
        milestones: [
          { label: '3NF Normalization & Joins', done: true },
          { label: 'Window Functions & CTEs', done: true },
          { label: 'Query Plan Tuning', done: false },
        ],
      },
      {
        id: 'sk_3',
        name: 'HTML, CSS & Modern JavaScript',
        category: 'Frontend Development',
        level: 'Advanced',
        progress: 86,
        targetHours: 30,
        loggedHours: 26,
        goal: 'Craft responsive multi-page UIs connected cleanly to REST APIs',
        milestones: [
          { label: 'Responsive CSS Grid & Flexbox', done: true },
          { label: 'Centralized Fetch API Layer', done: true },
          { label: 'Accessible Modals & States', done: true },
        ],
      },
      {
        id: 'sk_4',
        name: 'Data Structures & Problem Solving',
        category: 'Core CS',
        level: 'Intermediate',
        progress: 62,
        targetHours: 60,
        loggedHours: 37,
        goal: 'Solve 150 curated graph, tree, and DP problems',
        milestones: [
          { label: 'Trees & BFS/DFS', done: true },
          { label: 'Shortest Paths & Union-Find', done: true },
          { label: '2D Dynamic Programming', done: false },
        ],
      },
      {
        id: 'sk_5',
        name: 'Git Collaboration & CI Workflows',
        category: 'DevOps & Tooling',
        level: 'Beginner',
        progress: 48,
        targetHours: 20,
        loggedHours: 9.5,
        goal: 'Manage feature branches, PR reviews, and automated checks',
        milestones: [
          { label: 'Feature Branch Workflow', done: true },
          { label: 'Rebase & Conflict Resolution', done: false },
          { label: 'GitHub Actions Basics', done: false },
        ],
      },
    ],

    analytics: {
      weeklyStudyHours: [
        { day: 'Mon', hours: 3.8 },
        { day: 'Tue', hours: 4.6 },
        { day: 'Wed', hours: 3.2 },
        { day: 'Thu', hours: 5.1 },
        { day: 'Fri', hours: 4.4 },
        { day: 'Sat', hours: 5.8 },
        { day: 'Sun', hours: 4.1 },
      ],
      focusDistribution: [
        { label: 'Coursework & Labs', percent: 44, color: 'cyan' },
        { label: 'Skill Practice', percent: 31, color: 'indigo' },
        { label: 'Revision & Notes', percent: 25, color: 'emerald' },
      ],
    },

    settings: {
      emailNotifications: true,
      deadlineReminders: true,
      weeklyDigest: false,
      theme: 'dark',
      studyGoalHours: 4.5,
      apiBaseUrl: 'http://127.0.0.1:8000',
      useMockApi: true,
    },

    aiConversations: [
      {
        _id: 'ai_conv_1',
        title: 'CS301 • Dijkstra & Graph Complexity',
        preview: 'Dijkstra runs in O((V + E) log V) with a binary heap priority queue...',
        createdAt: '2026-12-07T09:15:00.000Z',
        updatedAt: '2026-12-07T09:18:00.000Z',
      },
      {
        _id: 'ai_conv_2',
        title: 'CS304 • B-Tree Indexing Revision',
        preview: 'B-Trees support range queries and ORDER BY efficiently, unlike hash indexes...',
        createdAt: '2026-12-06T18:30:00.000Z',
        updatedAt: '2026-12-06T18:35:00.000Z',
      },
    ],

    aiMessagesByConversation: {
      ai_conv_1: [
        {
          _id: 'ai_msg_1',
          role: 'user',
          content: 'Can you explain why Dijkstra fails with negative edge weights and give a quick checklist for my CS301 lab?',
          createdAt: '2026-12-07T09:15:00.000Z',
        },
        {
          _id: 'ai_msg_2',
          role: 'assistant',
          content:
            'Dijkstra assumes that once a vertex is popped from the priority queue, its shortest path is finalized. A negative edge discovered later can lower an already-finalized distance.\n\nChecklist for your CS301 Lab:\n1. Use an adjacency list + min-heap (O((V + E) log V)).\n2. Skip stale heap entries when popped_dist > dist[u].\n3. Use Bellman-Ford instead if negative weights exist.',
          createdAt: '2026-12-07T09:16:00.000Z',
        },
      ],
      ai_conv_2: [
        {
          _id: 'ai_msg_3',
          role: 'user',
          content: 'Summarize when to use a B-Tree index vs a Hash index in PostgreSQL.',
          createdAt: '2026-12-06T18:30:00.000Z',
        },
        {
          _id: 'ai_msg_4',
          role: 'assistant',
          content:
            'B-Trees are the default in PostgreSQL because they handle equality (=), range queries (<, >, BETWEEN), prefix LIKE, and ORDER BY in O(log n). Hash indexes only accelerate exact equality (=) comparisons and cannot sort ranges.',
          createdAt: '2026-12-06T18:31:00.000Z',
        },
      ],
    },

    pingSpaceDirectory: [
      { _id: 'ps_u1', name: 'Abijith K', email: 'abijith@eduforge.edu', role: 'Backend & FastAPI Lead', online: true },
      { _id: 'ps_u2', name: 'Priya Nair', email: 'priya.nair@eduforge.edu', role: 'Database & Supabase', online: true },
      { _id: 'ps_u3', name: 'Rohan Mehta', email: 'rohan.mehta@eduforge.edu', role: 'AI & Algorithms', online: false },
      { _id: 'ps_u4', name: 'Ananya Sen', email: 'ananya.sen@eduforge.edu', role: 'UI/UX & Testing', online: true },
      { _id: 'ps_u5', name: 'Vikram Rao', email: 'vikram.rao@eduforge.edu', role: 'DBMS Study Partner', online: false },
    ],

    pingSpaceConversations: [
      {
        _id: 'ps_conv_1',
        isGroup: true,
        name: 'EduForge Project Team',
        participants: [
          { _id: 'ps_u1', name: 'Abijith K', email: 'abijith@eduforge.edu' },
          { _id: 'ps_u2', name: 'Priya Nair', email: 'priya.nair@eduforge.edu' },
          { _id: 'ps_u4', name: 'Ananya Sen', email: 'ananya.sen@eduforge.edu' },
        ],
        lastMessage: {
          _id: 'ps_m_2',
          text: 'Backend health route is ready—let us connect the frontend API layer next!',
          createdAt: '2026-12-07T14:15:00.000Z',
          sender: { _id: 'ps_u1', name: 'Abijith K' },
        },
        updatedAt: '2026-12-07T14:15:00.000Z',
      },
      {
        _id: 'ps_conv_2',
        isGroup: false,
        name: null,
        participants: [
          { _id: 'ps_u2', name: 'Priya Nair', email: 'priya.nair@eduforge.edu' },
        ],
        lastMessage: {
          _id: 'ps_m_3',
          text: 'Did you finish the B-Tree indexing notes for CS304?',
          createdAt: '2026-12-07T11:40:00.000Z',
          sender: { _id: 'ps_u2', name: 'Priya Nair' },
        },
        updatedAt: '2026-12-07T11:40:00.000Z',
      },
    ],

    pingSpaceMessages: {
      ps_conv_1: [
        {
          _id: 'ps_m_1',
          sender: { _id: 'ps_u2', name: 'Priya Nair' },
          text: 'Hey team, I drafted the Supabase schema tables for subjects and assignments.',
          createdAt: '2026-12-07T14:10:00.000Z',
        },
        {
          _id: 'ps_m_2',
          sender: { _id: 'ps_u1', name: 'Abijith K' },
          text: 'Backend health route is ready—let us connect the frontend API layer next!',
          createdAt: '2026-12-07T14:15:00.000Z',
        },
      ],
      ps_conv_2: [
        {
          _id: 'ps_m_3',
          sender: { _id: 'ps_u2', name: 'Priya Nair' },
          text: 'Did you finish the B-Tree indexing notes for CS304?',
          createdAt: '2026-12-07T11:40:00.000Z',
        },
      ],
    },
  };

  const SUBJECT_CATALOG = [
    {
      id: 'sub_1',
      code: 'CS301',
      name: 'Data Structures & Algorithms',
      instructor: 'Dr. Meera Nair',
      credits: 4,
      schedule: 'Mon / Wed / Fri • 09:30 AM',
      progress: 78,
      gradeTarget: 'A+',
      color: 'cyan',
      description: 'Trees, graphs, dynamic programming, greedy heuristics, and amortized complexity.',
    },
    {
      id: 'sub_2',
      code: 'CS304',
      name: 'Database Management Systems',
      instructor: 'Prof. Vikram Rao',
      credits: 4,
      schedule: 'Tue / Thu • 11:00 AM',
      progress: 65,
      gradeTarget: 'A',
      color: 'indigo',
      description: 'Relational algebra, normalization, B+ tree indexing, transactions, and PostgreSQL internals.',
    },
    {
      id: 'sub_3',
      code: 'CS308',
      name: 'Operating Systems',
      instructor: 'Dr. Kavita Iyer',
      credits: 3,
      schedule: 'Mon / Thu • 02:00 PM',
      progress: 54,
      gradeTarget: 'A',
      color: 'violet',
      description: 'Process scheduling, concurrency primitives, virtual memory paging, and file systems.',
    },
    {
      id: 'sub_4',
      code: 'MA302',
      name: 'Probability & Statistics',
      instructor: 'Prof. Arjun Kulkarni',
      credits: 3,
      schedule: 'Tue / Fri • 03:30 PM',
      progress: 82,
      gradeTarget: 'A+',
      color: 'emerald',
      description: 'Bayesian inference, random variables, hypothesis testing, and regression modeling.',
    },
    {
      id: 'sub_5',
      code: 'AI310',
      name: 'Applied Machine Learning',
      instructor: 'Dr. Elena Brooks',
      credits: 4,
      schedule: 'Wed / Fri • 04:45 PM',
      progress: 60,
      gradeTarget: 'A',
      color: 'amber',
      description: 'Supervised pipelines, evaluation metrics, neural foundations, and model deployment.',
    },
    {
      id: 'sub_6',
      code: 'SE305',
      name: 'Software Engineering',
      instructor: 'Prof. Rohan Mehta',
      credits: 3,
      schedule: 'Tue / Thu • 01:00 PM',
      progress: 40,
      gradeTarget: 'A',
      color: 'cyan',
      description: 'Agile workflows, system architecture, automated testing, and version control.',
    },
    {
      id: 'sub_7',
      code: 'CN306',
      name: 'Computer Networks',
      instructor: 'Dr. Ananya Sen',
      credits: 4,
      schedule: 'Mon / Wed • 03:15 PM',
      progress: 45,
      gradeTarget: 'A',
      color: 'indigo',
      description: 'TCP/IP stack, HTTP/REST protocols, routing algorithms, and network security.',
    },
  ];

  const restoredData = global.EDUFORGE_SESSION ? global.EDUFORGE_SESSION.loadSession() : null;
  if (global.EDUFORGE_SESSION && global.EDUFORGE_SESSION.theme) {
    document.documentElement.setAttribute('data-theme', global.EDUFORGE_SESSION.theme);
  }

  global.EDUFORGE_SUBJECT_CATALOG = clone(SUBJECT_CATALOG);

  global.EDUFORGE_MOCK_STORE = {
    data: restoredData ? restoredData : clone(INITIAL_MOCK_DATA),
    save() {
      if (global.EDUFORGE_SESSION && typeof global.EDUFORGE_SESSION.saveSession === 'function') {
        global.EDUFORGE_SESSION.saveSession(this.data);
      }
    },
    reset() {
      this.data = clone(INITIAL_MOCK_DATA);
      this.save();
    },
    clone,
  };
})(window);
