import { useState, type FormEvent } from 'react';
import { Modal } from '@/components/modals';
import { Button, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { useMemberLookup, useScopeMembers } from '@/hooks/useWorkspace';
import type { ProjectId } from '@/types';
import { today } from '@/utils/date';
import { useTaskActions } from './useBoard';

/** Managers add project tasks for anyone; members add private personal tasks for themselves. */
export function NewTaskModal({ onClose }: { onClose: () => void }) {
  const { isManager, member } = useRole();
  const { activeProject, projects, isAll } = useProjectScope();
  const members = useScopeMembers();
  const memberOf = useMemberLookup();
  const showToast = useToast();
  const { create } = useTaskActions();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [projectId, setProjectId] = useState<ProjectId>(activeProject?.id ?? projects[0]?.id ?? '');
  const [assigneeId, setAssigneeId] = useState(isManager ? 'AUTO' : member.id);
  const purposes = projects.find((p) => p.id === projectId)?.purposes ?? [];
  const [purpose, setPurpose] = useState(purposes[0] ?? '');
  const [dueDate, setDueDate] = useState(today());

  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate(
      {
        projectId,
        title:
          title.trim() ||
          (isManager
            ? 'Verify Discord rate-limit retry logic'
            : 'Personal checklist: test edge cases before lab'),
        description: description.trim() || 'Added via New task dialog. Ready for sprint execution.',
        assigneeId: isManager ? assigneeId : member.id,
        purpose: purpose || purposes[0] || 'Other',
        dueDate,
        isPersonal: !isManager,
      },
      {
        onSuccess: ({ task, autoAssigned }) => {
          const name = memberOf(task.assigneeId)?.name ?? 'the team';
          showToast(
            !isManager
              ? `Created personal task "${task.title}" (excluded from official project metrics).`
              : autoAssigned
                ? `AI auto-assigned "${task.title}" to ${name} (best fit for ${task.purpose}). Use "Auto-order into sprint" to place it.`
                : `Created project task "${task.title}" for ${name}. Use "Auto-order into sprint" to place it.`,
            'success',
          );
          onClose();
        },
      },
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      icon="plus"
      maxWidth={540}
      title={
        isManager ? 'Create new project task (Manager)' : 'Create personal tracking task (Member)'
      }
      subtitle={
        isManager
          ? 'Visible to all project members and counted in official project metrics'
          : 'Private self-tracking task — does not count toward official project task metrics'
      }
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="dark" type="submit" form="new-task-form" disabled={create.isPending}>
            Add task to board
          </Button>
        </>
      }
    >
      <div className="callout">
        {isManager ? (
          <>
            <strong>Manager mode:</strong> This task will be published to the shared project board
            for all team members.
          </>
        ) : (
          <>
            <strong>Member mode ({member.name}):</strong> This personal task helps you track your
            own sub-work and is excluded from project-wide statistics.
          </>
        )}
      </div>
      <form id="new-task-form" className="stack" onSubmit={submit}>
        <div>
          <label className="field-label" htmlFor="new-task-title">
            Task title
          </label>
          <input
            id="new-task-title"
            type="text"
            className="w-full"
            placeholder="e.g. Implement webhook retry queue for Discord rate limits"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div>
          <label className="field-label" htmlFor="new-task-desc">
            Task description
          </label>
          <textarea
            id="new-task-desc"
            rows={3}
            className="w-full"
            placeholder="Describe the deliverables and acceptance criteria..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <div className="form-grid-2">
          <div>
            <div className="field-row">
              <label className="field-label" htmlFor="new-task-project" style={{ marginBottom: 0 }}>
                Target project
              </label>
              <Tag tone={isAll ? 'klein' : 'ink'} style={{ fontSize: 9.5 }}>
                {isAll ? 'Selectable' : 'Locked'}
              </Tag>
            </div>
            <select
              id="new-task-project"
              className="w-full"
              value={projectId}
              disabled={!isAll}
              onChange={(e) => {
                setProjectId(e.target.value);
                setPurpose(projects.find((p) => p.id === e.target.value)?.purposes[0] ?? '');
              }}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <div
              className="text-muted"
              style={{ fontSize: 10.5, marginTop: 3, color: isAll ? 'var(--primary)' : undefined }}
            >
              {isAll
                ? 'All projects view: select target project'
                : `Locked to active project: ${projectId}`}
            </div>
          </div>
          <div>
            <label className="field-label" htmlFor="new-task-assignee">
              Assignee
            </label>
            <select
              id="new-task-assignee"
              className="w-full"
              value={isManager ? assigneeId : member.id}
              disabled={!isManager}
              onChange={(e) => setAssigneeId(e.target.value)}
            >
              {isManager ? (
                <>
                  <option value="AUTO">✨ AI auto-assign (best skill match)</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </>
              ) : (
                <option value={member.id}>{member.name}</option>
              )}
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="new-task-purpose">
              Purpose category
            </label>
            <select
              id="new-task-purpose"
              className="w-full"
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
          <div>
            <label className="field-label" htmlFor="new-task-due">
              Due date
            </label>
            <input
              id="new-task-due"
              type="date"
              className="w-full"
              value={dueDate}
              min={today()}
              onChange={(e) => setDueDate(e.target.value)}
              required
            />
          </div>
        </div>
      </form>
    </Modal>
  );
}
