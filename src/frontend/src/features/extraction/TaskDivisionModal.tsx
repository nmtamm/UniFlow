import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Modal } from '@/components/modals';
import { Avatar, Button, EmptyState, StepTabs, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { useMemberLookup, useScopeMembers } from '@/hooks/useWorkspace';
import { api, queryKeys } from '@/services/api';
import type { DivisionFeedback } from '@/types';
import { useAutoAssign, useConfirmAll } from './useExtractionCommands';
import { useExtractedTaskActions, useVisibleExtractedTasks } from './useExtraction';

type Mode = 'allocation' | 'feedback';

interface TaskDivisionModalProps {
  onClose: () => void;
  /** Pre-filled member feedback, e.g. from "Request adjustment". */
  feedbackNote?: string;
}

/** Mode 1: the manager reviews the AI's proposed division. Mode 2: members confirm or push back. */
export function TaskDivisionModal({ onClose, feedbackNote }: TaskDivisionModalProps) {
  const { isManager, member } = useRole();
  const [mode, setMode] = useState<Mode>(isManager && !feedbackNote ? 'allocation' : 'feedback');
  const confirmAll = useConfirmAll();
  const { data: feedback = [] } = useQuery({
    queryKey: queryKeys.feedback,
    queryFn: api.extraction.listFeedback,
  });
  const openAdjustments = feedback.filter((f) => f.status === 'adjustment_requested').length;

  const tabs = [
    ...(isManager
      ? [{ value: 'allocation' as const, step: 1, label: 'Mode 1: Manager review & allocation' }]
      : []),
    {
      value: 'feedback' as const,
      step: 2,
      label: 'Mode 2: Team member review & feedback loop',
      extra: openAdjustments > 0 && (
        <Tag tone="amber" style={{ fontSize: 9.5 }}>
          {openAdjustments} adjustment{openAdjustments === 1 ? '' : 's'}
        </Tag>
      ),
    },
  ];

  return (
    <Modal
      open
      onClose={onClose}
      icon="star"
      iconStyle="solid"
      maxWidth={860}
      title="AI task division & capability assessment"
      badge={
        <Tag tone={isManager ? 'klein' : 'green'}>
          {isManager
            ? 'Manager view: Mode 1 & Mode 2'
            : `Member view (${member.name}): Mode 2 only`}
        </Tag>
      }
      subtitle="Managers review the AI's proposed division; members confirm or request adjustments"
      footer={
        <>
          <div className="text-muted text-sm">
            Log out and sign in with another account to compare the manager and member views.
          </div>
          <div className="row">
            <Button onClick={onClose}>Close</Button>
            {isManager && (
              <Button variant="dark" onClick={() => confirmAll(onClose)}>
                Approve & sync to task board
              </Button>
            )}
          </div>
        </>
      }
    >
      <StepTabs tabs={tabs} value={mode} onChange={setMode} label="Division mode" />
      {mode === 'allocation' && isManager ? (
        <AllocationView />
      ) : (
        <FeedbackView feedback={feedback} initialNote={feedbackNote} />
      )}
    </Modal>
  );
}

function AllocationView() {
  const members = useScopeMembers();
  const memberOf = useMemberLookup();
  const { projectIds } = useProjectScope();
  const { tasks } = useVisibleExtractedTasks();
  const { setAssignee } = useExtractedTaskActions();
  const autoAssign = useAutoAssign();
  const { data: boardTasks = [] } = useQuery({
    queryKey: queryKeys.tasks,
    queryFn: api.tasks.listTasks,
  });
  const proposals = tasks.filter((t) => !t.confirmed);

  const activeLoad = (memberId: string) =>
    boardTasks.filter(
      (t) =>
        t.assigneeId === memberId &&
        projectIds.includes(t.projectId) &&
        !t.isPersonal &&
        t.status !== 'done',
    ).length;

  return (
    <div className="stack">
      <div className="callout row-between">
        <div style={{ flex: 1, minWidth: 260 }}>
          <strong>Manager allocation view (Mode 1):</strong> The LLM evaluated each member's skill
          tags, past velocity, and active load to propose a task division. Click{' '}
          <strong>Auto-assign all by skill fit</strong> or adjust individual assignees below.
        </div>
        <Button
          variant="primary"
          icon="star"
          onClick={autoAssign.run}
          disabled={autoAssign.isPending}
        >
          Auto-assign all by skill fit
        </Button>
      </div>

      <div className="capability-grid">
        {members.map((m) => (
          <div key={m.id} className="capability-card">
            <div className="cap-name">
              <Avatar member={m} />
              <span>
                {m.name} ({m.focus})
              </span>
              <span className="cap-score">{m.skillFit}% match</span>
            </div>
            <div className="row" style={{ gap: 4 }}>
              {m.skills.map((skill) => (
                <span key={skill} className="cap-skill">
                  {skill}
                </span>
              ))}
            </div>
            <div className="cap-velocity">
              <span>Velocity: {m.velocity}%</span>
              <span style={{ color: 'var(--primary)' }}>{activeLoad(m.id)} active tasks</span>
            </div>
          </div>
        ))}
      </div>

      <div className="stack-sm">
        {proposals.length === 0 && (
          <EmptyState>Every extracted task in this view is confirmed.</EmptyState>
        )}
        {proposals.map((task) => (
          <div key={task.id} className="proposal-row">
            <div>
              <div style={{ fontWeight: 700, fontSize: 13 }}>{task.title}</div>
              <div className="text-muted" style={{ fontSize: 11 }}>
                Rationale: {task.rationale}
              </div>
            </div>
            <select
              aria-label={`Assignee for ${task.title}`}
              value={task.assigneeId ?? ''}
              onChange={(e) =>
                setAssignee.mutate({ id: task.id, assigneeId: e.target.value || null })
              }
            >
              <option value="">Unassigned</option>
              {task.candidates.map((c) => (
                <option key={c.memberId} value={c.memberId}>
                  {memberOf(c.memberId)?.name} ({c.fit}% fit)
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
    </div>
  );
}

function FeedbackView({
  feedback,
  initialNote,
}: {
  feedback: DivisionFeedback[];
  initialNote?: string;
}) {
  const { isManager, member } = useRole();
  const memberOf = useMemberLookup();
  const queryClient = useQueryClient();
  const showToast = useToast();
  const [note, setNote] = useState(initialNote ?? '');

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.feedback });
  const accept = useMutation({ mutationFn: api.extraction.acceptFeedback, onSuccess: refresh });
  const submit = useMutation({
    mutationFn: (text: string) => api.extraction.submitFeedback(member.id, text),
    onSuccess: (_, text) => {
      refresh();
      setNote('');
      showToast(`Feedback submitted to manager: "${text}"`, 'success');
    },
  });

  // Members only see their own feedback; managers see the whole team's.
  const visible = isManager ? feedback : feedback.filter((f) => f.memberId === member.id);

  const send = () => {
    const text = note.trim();
    if (!text) {
      showToast('Please enter a feedback note first.', 'warn');
      return;
    }
    submit.mutate(text);
  };

  return (
    <div className="stack">
      <div className="callout">
        <strong>Member review & feedback loop (Mode 2):</strong> Team members review their assigned
        tasks, confirm readiness, or propose deadline/scope adjustments.
      </div>
      <div className="stack-sm">
        {visible.length === 0 && <EmptyState>No feedback yet.</EmptyState>}
        {visible.map((item) => {
          const author = memberOf(item.memberId);
          const label = `${author?.name ?? 'Member'} (${author?.focus ?? 'Member'})`;
          if (item.status === 'adjustment_requested') {
            return (
              <div
                key={item.id}
                className="check-item"
                style={{ borderLeft: '4px solid var(--amber)', justifyContent: 'space-between' }}
              >
                <div className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
                  <span className="check-bullet amber">!</span>
                  <div>
                    <strong>{label}</strong> — <Tag tone="amber">Adjustment requested</Tag>
                    <div className="text-muted text-sm" style={{ marginTop: 2 }}>
                      “{item.note}”
                    </div>
                  </div>
                </div>
                {isManager && (
                  <Button
                    size="xs"
                    variant="dark"
                    disabled={accept.isPending}
                    onClick={() =>
                      accept.mutate(item.id, {
                        onSuccess: () =>
                          showToast(`Accepted ${author?.name}'s adjustment.`, 'success'),
                      })
                    }
                  >
                    Accept adjustment
                  </Button>
                )}
              </div>
            );
          }
          return (
            <div
              key={item.id}
              className="check-item done"
              style={{ justifyContent: 'space-between' }}
            >
              <div className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
                <span className="check-bullet">✓</span>
                <div>
                  <strong>{label}</strong>
                  <div className="text-muted" style={{ fontSize: 11 }}>
                    {item.status === 'adjustment_accepted'
                      ? `Adjustment accepted: “${item.note}”`
                      : item.note}
                  </div>
                </div>
              </div>
              <Tag tone="green">
                {item.status === 'adjustment_accepted' ? 'Accepted' : 'Confirmed'}
              </Tag>
            </div>
          );
        })}

        <div className="check-item" style={{ boxShadow: 'var(--shadow-card-sm)' }}>
          <input
            type="text"
            aria-label="Feedback note"
            placeholder="Submit your feedback or deadline adjustment note..."
            style={{ flex: 1 }}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && send()}
            autoFocus={Boolean(initialNote)}
          />
          <Button variant="primary" onClick={send} disabled={submit.isPending}>
            Send feedback
          </Button>
        </div>
      </div>
    </div>
  );
}
