// TanStack Query keys, shared so a mutation in one feature refreshes the views of another.
export const queryKeys = {
  account: (userId: number) => ['account', userId] as const,
  members: ['members'] as const,
  projects: ['projects'] as const,
  projectMembers: ['projects', 'members'] as const,
  projectRoles: ['projects', 'roles'] as const,
  /** One project's settings screen: its config and its membership. */
  projectSettings: (projectId: number) => ['projects', 'settings', projectId] as const,
  projectInvitations: (projectId: number) => ['projects', 'invitations', projectId] as const,
  projectSettingsMembers: (projectId: number) =>
    ['projects', 'settings', 'members', projectId] as const,
  /** One project's own AI provider keys (project-api-key-contract.md). */
  projectApiKeys: (projectId: number) => ['projects', 'settings', 'ai-keys', projectId] as const,
  usernameSearch: (query: string) => ['projects', 'settings', 'username', query] as const,
  tasks: ['tasks'] as const,
  /** One project's board tasks. Shared so the board and the calendar read the same rows. */
  projectTasks: (userId: number, projectId: number) =>
    ['tasks', 'board', userId, projectId] as const,
  sprintState: ['tasks', 'sprint-state'] as const,
  extractedTasks: ['extraction', 'tasks'] as const,
  summaries: ['extraction', 'summaries'] as const,
  summarySettings: (projectId: number) => ['extraction', 'summary-settings', projectId] as const,
  reminderSettings: (projectId: number) =>
    ['notifications', 'reminder-settings', projectId] as const,
  /** The real backend's stored summary for one project (summary-api-contract.md). */
  projectSummary: (projectId: number) => ['projects', 'summary', projectId] as const,
  projectCheckpoints: (projectId: number) => ['projects', 'summary', 'checkpoints', projectId] as const,
  summaryStatus: (projectId: number) => ['projects', 'summary', 'status', projectId] as const,
  feedback: ['division', 'feedback'] as const,
  notifications: ['notifications'] as const,
  inbox: ['inbox'] as const,
  taskDetail: (taskId: number) => ['inbox', 'task', taskId] as const,
  /** Pending inactivity reminders (UC 2.13). */
  checkIn: ['notifications', 'check-in'] as const,
  purposes: (projectId: number) => ['projects', 'purposes', projectId] as const,
  sprints: (projectId: number) => ['projects', 'sprints', projectId] as const,
  /** One task's attached links, so an edit refreshes the detail view and the board. */
  taskResources: (taskId: number) => ['tasks', 'resources', taskId] as const,
  performanceCycles: (projectId: number) => ['performance-review', 'cycles', projectId] as const,
  performanceTracking: (projectId: number, cycleId: string) =>
    ['performance-review', 'tracking', projectId, cycleId] as const,
  extractionStatus: (projectId: number) => ['extraction', 'status', projectId] as const,
};

export const mutationKeys = {
  extract: (userId: number, projectId: number) => ['extract', userId, projectId] as const,
  summarize: (userId: number, projectId: number) => ['summarize', userId, projectId] as const,
  fetchMessages: ['extraction', 'fetch-messages'] as const,
};
