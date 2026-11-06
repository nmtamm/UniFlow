import { useCallback, useMemo, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '@/components/modals';
import { Button, Icon, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { useMemberLookup, useMembers } from '@/hooks/useWorkspace';
import { api, queryKeys } from '@/services/api';
import type { ProjectId } from '@/types';
import { cn } from '@/utils/cn';
import { today } from '@/utils/date';
import { useTaskActions, useTasks } from './useBoard';

interface NewTaskModalProps {
  onClose: () => void;
}

/**
 * Redesigned Task Creation Modal conforming to:
 * - Architecture Scenario 7: Manual Task Creation & Assignment
 * - Use Case 2.7: Manual Task Assignment (Manager flow + Alternative 2 non-manager authorization guard)
 * - Use Case 2.8: Personal Task Creation (Member self-tracking flow)
 * - UI/UX Pro Max guidelines (Claymorphic design system, tactile controls, WCAG AA contrast, SVG icons)
 */
export function NewTaskModal({ onClose }: NewTaskModalProps) {
  const { isManager, member, role } = useRole();
  const { activeProject, projects, isAll } = useProjectScope();
  const memberOf = useMemberLookup();
  const showToast = useToast();
  const { create } = useTaskActions();
  const { data: allTasks = [] } = useTasks();

  const { data: projectRoles = {} } = useQuery({
    queryKey: queryKeys.projectRoles,
    queryFn: api.projects.listProjectRoles,
  });

  const { data: allMembers = [] } = useMembers();
  const { data: projectMembers } = useQuery({
    queryKey: queryKeys.projectMembers,
    queryFn: api.projects.listProjectMembers,
  });

  // Selected project state
  const [projectId, setProjectId] = useState<ProjectId>(
    activeProject?.id ?? projects[0]?.id ?? 'CS300_Project',
  );
  const targetProject = projects.find((p) => p.id === projectId) ?? projects[0];

  // Specific role authorization check for the targeted project (Scenario 7 / UC 2.7 Alternative 2)
  const isManagerOf = useCallback(
    (id: ProjectId) => {
      if (projectRoles[id]?.[member.id]) {
        return projectRoles[id][member.id] === 'manager';
      }
      return isAll ? isManager : role === 'manager';
    },
    [projectRoles, member.id, isAll, isManager, role],
  );
  const isManagerOfTarget = useMemo(() => isManagerOf(projectId), [isManagerOf, projectId]);

  // Mode: Manager defaults to project deliverable (UC 2.7); Member defaults to personal task (UC 2.8)
  const [mode, setMode] = useState<'project' | 'personal'>(
    isManagerOfTarget ? 'project' : 'personal',
  );

  // Form Fields
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assigneeId, setAssigneeId] = useState(member.id);
  const purposes = targetProject?.purposes ?? [];
  const [purpose, setPurpose] = useState(purposes[0] ?? 'UI/UX & Frontend');
  const [dueDate, setDueDate] = useState(today());
  const [sprint, setSprint] = useState<string>('NONE');
  const [parentId, setParentId] = useState<string>('NONE');

  // Attached Resources (Resource.link - UC 2.7 step 2)
  const [resources, setResources] = useState<string[]>([]);
  const [customResourceUrl, setCustomResourceUrl] = useState('');
  const [resourceInputError, setResourceInputError] = useState('');

  // Target project members for assignee delegation
  const targetProjectMembers = useMemo(() => {
    if (!projectMembers || !projectId) return allMembers;
    const memberIds = new Set(projectMembers[projectId] ?? []);
    const filtered = allMembers.filter((m) => memberIds.has(m.id));
    return filtered.length > 0 ? filtered : allMembers;
  }, [allMembers, projectMembers, projectId]);

  // Sprints and parent tasks
  const projectTasks = allTasks.filter((t) => !t.isPersonal && t.projectId === projectId);

  // Alternative 2 Guard: Non-manager attempts to author/assign project tasks
  const isUnauthorizedProjectMode = mode === 'project' && !isManagerOfTarget;

  const handleProjectChange = (newProjectId: ProjectId) => {
    setProjectId(newProjectId);
    // Only managers of a project can create its deliverables, so others fall back to a personal task
    if (!isManagerOf(newProjectId)) setMode('personal');
    const newProj = projects.find((p) => p.id === newProjectId);
    if (newProj && newProj.purposes.length > 0) {
      setPurpose(newProj.purposes[0]);
    }
  };

  const handleAddResource = (urlToAdd?: string) => {
    const raw = (urlToAdd ?? customResourceUrl).trim();
    if (!raw) return;

    if (raw === 'http://' || raw === 'https://') {
      setResourceInputError('Please enter a complete URL or reference.');
      return;
    }

    let normalized = raw;
    try {
      // First try parsing directly (supports valid schemes like http:, https:, ftp:, obsidian:, etc.)
      normalized = new URL(raw).toString();
    } catch {
      try {
        // Fall back to prepending https:// for bare domains (e.g. github.com/repo)
        normalized = new URL(`https://${raw}`).toString();
      } catch {
        // Allow non-strict link if user enters custom reference string
        normalized = raw;
      }
    }

    if (resources.includes(normalized) || resources.includes(raw)) {
      setResourceInputError('This resource link is already attached.');
      return;
    }

    setResources([...resources, normalized]);
    setCustomResourceUrl('');
    setResourceInputError('');
  };

  const handleRemoveResource = (index: number) => {
    setResources(resources.filter((_, i) => i !== index));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();

    if (isUnauthorizedProjectMode) {
      showToast(
        'HTTP 403 Forbidden: You are not the manager of this project. Operation aborted.',
        'warn',
      );
      return;
    }

    const finalTitle =
      title.trim() ||
      (mode === 'project'
        ? 'Verify Discord rate-limit retry logic'
        : 'Personal checklist: test edge cases before lab');

    const finalDescription =
      description.trim() ||
      (mode === 'project'
        ? 'Deliverables conforming to PA0 specification. Ready for sprint execution.'
        : 'Private tracking item to break down workload.');

    create.mutate(
      {
        projectId,
        title: finalTitle,
        description: finalDescription,
        assigneeId: mode === 'project' ? assigneeId : member.id,
        purpose: purpose || purposes[0] || 'Other',
        dueDate,
        isPersonal: mode === 'personal',
        sprint: mode === 'project' && sprint !== 'NONE' ? sprint : null,
        parentId: mode === 'project' && parentId !== 'NONE' ? parentId : null,
        resources,
        actorId: member.id,
      },
      {
        onSuccess: ({ task, autoAssigned, requiresConfirmation }) => {
          const assigneeName = memberOf(task.assigneeId)?.name ?? 'the team';
          if (mode === 'personal') {
            showToast(
              `Created personal task "${task.title}" (excluded from official project metrics).`,
              'success',
            );
          } else if (requiresConfirmation) {
            showToast(
              autoAssigned
                ? `AI auto-assigned "${task.title}" to ${assigneeName}. Sent to their Notifications for confirmation before appearing on board.`
                : `Created & assigned project task "${task.title}" for ${assigneeName}. Sent to their Notifications for confirmation before appearing on board.`,
              'info',
            );
          } else {
            showToast(
              autoAssigned
                ? `AI auto-assigned "${task.title}" to ${assigneeName} (best fit for ${task.purpose}). Database triggers dispatched assignment notification.`
                : `Created & assigned project task "${task.title}" for ${assigneeName}. Database triggers dispatched assignment notification.`,
              'success',
            );
          }
          onClose();
        },
        onError: () => {
          showToast('Failed to create task. Please verify your connection.', 'warn');
        },
      },
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      icon="plus"
      maxWidth={680}
      title={
        isManagerOfTarget
          ? mode === 'project'
            ? 'Manual Task Assignment'
            : 'Personal Task Creation'
          : mode === 'project'
            ? 'Project Task Assignment (Restricted)'
            : 'Create personal tracking task (Member)'
      }
      subtitle={
        isUnauthorizedProjectMode
          ? undefined
          : mode === 'project'
            ? 'Visible to all project members and counted in official project metrics'
            : 'Private self-tracking task — does not count toward official project task metrics'
      }
      badge={
        mode === 'project' ? (
          <Tag tone="klein">Project Deliverable</Tag>
        ) : (
          <Tag tone="purple">Personal Checklist</Tag>
        )
      }
      footer={
        <>
          <Button onClick={onClose} variant="ghost" className="cursor-pointer">
            Cancel
          </Button>
          {!isUnauthorizedProjectMode && (
            <Button
              variant="dark"
              type="submit"
              form="new-task-form"
              disabled={create.isPending}
              className="cursor-pointer"
            >
              {create.isPending
                ? 'Persisting to SQL Server...'
                : mode === 'project'
                  ? 'Create & Assign Task'
                  : 'Add task to board'}
            </Button>
          )}
        </>
      }
    >
      {/* Scope Mode Selector (Segmented Buttons): only managers of the target project can choose
          Project Deliverable, so non-managers create personal tasks without a choice */}
      {isManagerOfTarget && (
        <div
          role="group"
          aria-label="Task creation mode"
          className="bg-surface2/80 p-1 rounded-xl border border-border flex items-center gap-1 shadow-inset"
        >
          <button
            type="button"
            aria-pressed={mode === 'project'}
            onClick={() => setMode('project')}
            className={cn(
              'flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
              mode === 'project'
                ? 'bg-clay-card text-primary shadow-card-sm border border-primary/20'
                : 'text-ink-secondary hover:text-ink hover:bg-clay-card/50',
            )}
          >
            <Icon
              name="layers"
              size={13}
              className={mode === 'project' ? 'text-primary' : 'text-muted'}
            />
            <span>Project Deliverable</span>
            <span className="text-[10px] bg-primary-light text-primary font-mono px-1.5 py-0.2 rounded font-bold">
              Manager
            </span>
          </button>

          <button
            type="button"
            aria-pressed={mode === 'personal'}
            onClick={() => setMode('personal')}
            className={cn(
              'flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple',
              mode === 'personal'
                ? 'bg-clay-card text-purple shadow-card-sm border border-purple/20'
                : 'text-ink-secondary hover:text-ink hover:bg-clay-card/50',
            )}
          >
            <Icon
              name="checkCircle2"
              size={13}
              className={mode === 'personal' ? 'text-purple' : 'text-muted'}
            />
            <span>Personal Task</span>
            <span className="text-[10px] bg-purple-light text-purple font-mono px-1.5 py-0.2 rounded font-bold">
              Private
            </span>
          </button>
        </div>
      )}

      {/* Alternative 2: Non-Manager Notice (Scenario 7 / UC 2.7) */}
      {isUnauthorizedProjectMode ? (
        <div
          role="alert"
          className="callout bg-red-light/70 border border-red-border text-red flex items-start gap-3 rounded-xl p-4 shadow-card-sm animate-fadeIn my-4"
        >
          <Icon name="shieldAlert" size={18} className="shrink-0 text-red mt-0.5" />
          <div className="flex-1 text-xs">
            <strong className="block text-sm font-bold text-red mb-1">Notice</strong>
            <p className="text-red leading-relaxed mb-3">
              This feature is only available to manager members.
            </p>
            <Button
              size="xs"
              variant="red"
              onClick={() => setMode('personal')}
              className="font-semibold shadow-sm cursor-pointer"
            >
              Switch to Personal Task
            </Button>
          </div>
        </div>
      ) : (
        /* Main Authoring Form */
        <form
          id="new-task-form"
          aria-labelledby={mode === 'project' ? 'tab-project' : 'tab-personal'}
          className="space-y-4"
          onSubmit={submit}
        >
          {/* Section 1: Core Deliverable Specification */}
          <div className="bg-clay-card p-3.5 rounded-xl border border-border shadow-card-sm space-y-3">
            <div>
              <div className="field-row">
                <label className="field-label text-ink font-bold text-xs" htmlFor="new-task-title">
                  Task Title <span className="text-red">*</span>
                </label>
                <span className="text-[10.5px] font-mono text-muted">{title.length}/100 chars</span>
              </div>
              <input
                id="new-task-title"
                type="text"
                maxLength={100}
                className="w-full text-xs font-semibold placeholder:font-normal placeholder:text-muted"
                placeholder={
                  mode === 'project'
                    ? 'e.g. Implement webhook retry queue for Discord rate limits'
                    : 'e.g. Personal checklist: test edge cases before lab'
                }
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                autoFocus
              />
            </div>

            <div>
              <div className="field-row">
                <label className="field-label text-ink font-bold text-xs" htmlFor="new-task-desc">
                  Description
                </label>
              </div>
              <textarea
                id="new-task-desc"
                rows={3}
                className="w-full text-xs leading-relaxed placeholder:text-muted"
                placeholder={
                  mode === 'project'
                    ? 'Describe deliverables, acceptance criteria, verification steps, and expected outcome...'
                    : 'Private notes, breakdown sub-steps, or self-reminders...'
                }
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </div>

          {/* Section 2: Scope, Delegation & Scheduling */}
          <div className="bg-clay-card p-3.5 rounded-xl border border-border shadow-card-sm">
            <div className="form-grid-2">
              {/* Target Project */}
              <div>
                <div className="field-row">
                  <label className="field-label text-xs" htmlFor="new-task-project">
                    Target Project
                  </label>
                </div>
                <select
                  id="new-task-project"
                  className="w-full text-xs"
                  value={projectId}
                  disabled={!isAll}
                  onChange={(e) => handleProjectChange(e.target.value)}
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.platform})
                    </option>
                  ))}
                </select>
              </div>

              {/* Assignee */}
              <div>
                <div className="field-row">
                  <label className="field-label text-xs" htmlFor="new-task-assignee">
                    Assignee
                  </label>
                </div>
                <select
                  id="new-task-assignee"
                  className="w-full text-xs font-medium"
                  value={mode === 'project' ? assigneeId : member.id}
                  disabled={!isManagerOfTarget || mode === 'personal'}
                  onChange={(e) => setAssigneeId(e.target.value)}
                >
                  {mode === 'project' && isManagerOfTarget ? (
                    targetProjectMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.focus} · {m.defaultRole})
                      </option>
                    ))
                  ) : (
                    <option value={member.id}>{member.name} (You)</option>
                  )}
                </select>
              </div>

              {/* Purpose */}
              <div>
                <label className="field-label text-xs" htmlFor="new-task-purpose">
                  Purpose
                </label>
                <select
                  id="new-task-purpose"
                  className="w-full text-xs"
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                >
                  {purposes.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              {/* Deadline */}
              <div>
                <div className="field-row">
                  <label className="field-label text-xs" htmlFor="new-task-due">
                    Deadline <span className="text-red">*</span>
                  </label>
                </div>
                <input
                  id="new-task-due"
                  type="date"
                  className="w-full text-xs font-mono font-medium"
                  value={dueDate}
                  min={today()}
                  onChange={(e) => setDueDate(e.target.value)}
                  required
                />
              </div>
            </div>
          </div>

          {/* Section 3: Sprint Alignment & Parent Task Hierarchy (Scenario 7) */}
          {mode === 'project' && (
            <div className="bg-clay-card p-3.5 rounded-xl border border-border shadow-card-sm">
              <div className="form-grid-2">
                {/* Sprint */}
                <div>
                  <div className="field-row">
                    <label className="field-label text-xs" htmlFor="new-task-sprint">
                      Sprint
                    </label>
                  </div>
                  <select
                    id="new-task-sprint"
                    className="w-full text-xs font-medium"
                    value={sprint}
                    onChange={(e) => setSprint(e.target.value)}
                  >
                    <option value="NONE">Backlog (Unsprinted / Pending auto-order)</option>
                    <option value="Sprint 1">Sprint 1</option>
                    <option value="Sprint 2">Sprint 2</option>
                  </select>
                </div>

                {/* Subtask / Parent Task Link */}
                <div>
                  <div className="field-row">
                    <label className="field-label text-xs" htmlFor="new-task-parent">
                      Parent Task (if any)
                    </label>
                    {parentId !== 'NONE' && (
                      <Tag tone="purple" style={{ fontSize: 9 }}>
                        Subtask Linked
                      </Tag>
                    )}
                  </div>
                  <select
                    id="new-task-parent"
                    className="w-full text-xs font-medium"
                    value={parentId}
                    onChange={(e) => setParentId(e.target.value)}
                  >
                    <option value="NONE">None (Top-level deliverable)</option>
                    {projectTasks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.id}: {t.title.length > 36 ? `${t.title.slice(0, 36)}...` : t.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* Section 4: Relevant resources and documents */}
          <div className="bg-clay-card p-3.5 rounded-xl border border-border shadow-card-sm space-y-2.5">
            <div className="field-row">
              <div>
                <label
                  className="field-label text-xs font-bold text-ink"
                  htmlFor="new-resource-input"
                >
                  Relevant resources and documents
                </label>
                <div className="text-[11px] text-muted">
                  Attach initial embedded documents, specs, Figma files, or Overleaf draft links
                </div>
              </div>
              <span className="text-[10px] font-mono text-primary font-semibold">
                {resources.length} attached
              </span>
            </div>

            {/* Input & Add Button */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Icon
                  name="link"
                  size={13}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
                />
                <input
                  id="new-resource-input"
                  type="text"
                  className="w-full text-xs pl-8 placeholder:text-muted2"
                  placeholder="Paste URL (e.g. https://github.com/hcmus/uniflow/pull/42)"
                  value={customResourceUrl}
                  onChange={(e) => {
                    setCustomResourceUrl(e.target.value);
                    setResourceInputError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddResource();
                    }
                  }}
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                icon="plus"
                disabled={!customResourceUrl.trim()}
                onClick={() => handleAddResource()}
                className="cursor-pointer"
              >
                Add Link
              </Button>
            </div>

            {resourceInputError && (
              <div className="text-red text-[11px] font-medium">{resourceInputError}</div>
            )}

            {/* List of currently attached resources */}
            {resources.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {resources.map((url, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 p-1.5 px-2.5 rounded-lg bg-surface2/60 border border-border text-xs"
                  >
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1.5 text-primary hover:underline font-mono text-[11px] truncate flex-1"
                      title={url}
                    >
                      <Icon name="externalLink" size={11} className="shrink-0" />
                      <span className="truncate">{url}</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => handleRemoveResource(idx)}
                      className="text-muted hover:text-red transition-colors p-1 cursor-pointer"
                      title="Remove resource"
                      aria-label={`Remove resource ${url}`}
                    >
                      <Icon name="trash" size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>
      )}
    </Modal>
  );
}
