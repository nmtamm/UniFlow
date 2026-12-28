import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EmptyState, Icon, LoadingState, type IconName, Panel, Tag } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useProjectScope } from '@/hooks/useProjectScope';
import type { InboxEntry, InboxItem } from '@/types';
import { cn } from '@/utils/cn';
import { diffDays, formatShort, today } from '@/utils/date';
import { groupInboxByDay, inboxTime, type InboxFilter, REASON_LABEL } from './logic';
import { useInbox, useInboxActions } from './useInbox';
import { useSession } from '@/hooks/useSession';
import { InvitationCard } from './InvitationCard';

/** Invitations appear in their own view and in All Projects, never under a single project. */
export function NotificationList() {
  const [chosenFilter, setFilter] = useState<InboxFilter>('all');
  const { items: all, managesAny, showInvitations, isInvitations, isLoading } = useInbox();

  const count = (kind: InboxItem['kind']) => all.filter((item) => item.kind === kind).length;
  const tabs: Array<{ value: InboxFilter; label: string; count: number }> = [
    { value: 'all', label: 'All', count: all.length },
    ...(showInvitations
      ? [
          {
            value: 'project_invitation' as const,
            label: 'Invitations',
            count: count('project_invitation'),
          },
        ]
      : []),
    { value: 'task', label: 'Tasks', count: count('task') },
    {
      value: 'performance_review',
      label: 'Performance Review',
      count: count('performance_review'),
    },
    ...(managesAny
      ? [
        {
          value: 'feedback' as const,
          label: 'Feedback',
          count: count('feedback'),
        },
      ]
      : []),
  ];
  // Switching the view can take the chosen tab away.
  const filter = isInvitations
    ? 'project_invitation'
    : tabs.some((tab) => tab.value === chosenFilter)
      ? chosenFilter
      : 'all';
  const items = all.filter((item) => filter === 'all' || item.kind === filter);

  return (
    <Panel className="inbox-card">
      {!isInvitations && (
        <div className="inbox-toolbar">
          <div className="inbox-tabs" role="group" aria-label="Show">
            {tabs.map((tab) => (
              <button
                key={tab.value}
                type="button"
                className={cn('inbox-tab', `is-${tab.value}`)}
                aria-pressed={filter === tab.value}
                aria-label={`${tab.label} ${tab.count}`}
                onClick={() => setFilter(tab.value)}
              >
                <span>{tab.label}</span>
                <span className="inbox-tab-count">{tab.count}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {isLoading && (
        <LoadingState
          size="md"
          title="Loading notifications…"
          description="Checking invitations, tasks, reviews, and feedback."
        />
      )}

      {!isLoading && items.length === 0 && (
        <EmptyState
          mascot={filter === 'all' ? 'tori' : 'leo'}
          size="lg"
          title="You're all caught up"
          className="inbox-empty-state"
        >
          {filter === 'project_invitation'
            ? 'No project invitations right now.'
            : filter === 'performance_review'
              ? 'No performance review reminders right now.'
              : filter === 'feedback'
                ? 'No feedback from your members right now.'
                : 'New tasks and updates will show up here.'}
        </EmptyState>
      )}

      {groupInboxByDay(items).map((group) => (
        <section key={group.day} className="inbox-day" aria-labelledby={`inbox-${group.day}`}>
          <h3 id={`inbox-${group.day}`} className="inbox-day-title">
            {group.day}
          </h3>
          <ul className="inbox-list">
            {group.items.map((item) =>
              item.kind === 'project_invitation' ? (
                <li key={item.id}>
                  <InvitationCard
                    userId={item.recipientId}
                    projectId={item.projectId}
                    id={item.id}
                    status={item.invitationStatus}
                    message={item.note}
                    createdAt={item.createdAt}
                    unread={item.unread}
                  />
                </li>
              ) : (
                <InboxCard key={item.id} item={item} />
              ),
            )}
          </ul>
        </section>
      ))}
    </Panel>
  );
}

const TASK_EVENT: Record<
  Extract<InboxItem, { kind: 'task' }>['event'],
  { icon: IconName; tone: string; text: string }
> = {
  assigned: { icon: 'fileText', tone: 'is-task', text: 'assigned you a task' },
  resent: { icon: 'refresh', tone: 'is-resent', text: 'updated your task after your feedback' },
  feedback_rejected: { icon: 'close', tone: 'is-rejected', text: 'kept your task as it was' },
  feedback: { icon: 'chat', tone: 'is-feedback', text: 'replied to your feedback' },
  submitted_for_review: { icon: 'review', tone: 'is-task', text: 'submitted a task for review' },
  task_updated: { icon: 'update', tone: 'is-task', text: 'updated the task' },
  'rework-requested': { icon: 'refresh', tone: 'is-task', text: 'requested rework on the task' },
  completed: { icon: 'check', tone: 'is-completed', text: 'completed the task' },
  reminder: { icon: 'alert', tone: 'is-reminder', text: 'is waiting for your check-in' },
  reminder_resent: {
    icon: 'alertTriangle',
    tone: 'is-reminder-resent',
    text: 'sent the check-in reminder again',
  },
  reply: {
    icon: 'reply',
    tone: 'is-feedback',
    text: 'replied to your feedback',
  },
  summary_created: {
    icon: 'lightbulb',
    tone: 'is-summary',
    text: 'created a summary for the project',
  },
};

/** Reminder cards open the check-in prompt instead of the task board. */
function isReminder(item: InboxEntry): boolean {
  return item.kind === 'task' && (item.event === 'reminder' || item.event === 'reminder_resent');
}

function dueLabel(dueDate: string): { label: string; tone: 'red' | 'amber' | 'ghost' } {
  const days = diffDays(today(), dueDate);
  if (days < 0) return { label: `Overdue since ${formatShort(dueDate)}`, tone: 'red' };
  if (days === 0) return { label: 'Due today', tone: 'red' };
  if (days === 1) return { label: 'Due tomorrow', tone: 'amber' };
  return { label: `Due ${formatShort(dueDate)}`, tone: 'ghost' };
}

function InboxCard({ item }: { item: Exclude<InboxEntry, { kind: 'project_invitation' }> }) {
  const navigate = useNavigate();
  const { openModal } = useModals();
  const session = useSession();
  const user_id = session?.session?.member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { isAll, projects } = useProjectScope(user_id);
  const { markRead } = useInboxActions(item.projectId);

  const isFeedback = item.kind === 'feedback';
  const isPerformanceReview = item.kind === 'performance_review';
  const look =
    item.kind === 'task'
      ? TASK_EVENT[item.event]
      : isFeedback
        ? { icon: 'chat' as const, tone: 'is-feedback' }
        : { icon: 'bell' as const, tone: 'is-reminder' };
  const title = isPerformanceReview ? 'Performance review reminder' : item.taskTitle;
  const detail = item.note;
  const due = !isPerformanceReview && item.dueDate ? dueLabel(item.dueDate) : null;

  const open = () => {
    if (item.kind === 'performance_review') return;
    if (item.unread) markRead.mutate(item.id);
    if (isReminder(item)) {
      openModal({ id: 'checkIn', taskId: item.taskId ?? undefined });
    }
    navigate(
      `/tasks?taskId=${item.taskId}&projectId=${item.projectId}${item.feedbackId ? `&feedback=${item.feedbackId}` : ''}`,
    );
  };

  const Card = isPerformanceReview ? 'div' : 'button';
  return (
    <li>
      <Card
        className={cn('inbox-item', item.unread && 'is-unread')}
        {...(!isPerformanceReview && { type: 'button' as const, onClick: open })}
      >
        <span className={cn('inbox-icon', look.tone)} aria-hidden="true">
          <Icon name={look.icon} size={16} />
        </span>
        <span className="inbox-main">
          {isFeedback && item.reason && (
            <span className="inbox-headline">
              <Tag tone="amber">{REASON_LABEL[item.reason]}</Tag>
            </span>
          )}
          <span className="inbox-task">{title}</span>
          {detail && <span className="inbox-detail">{detail}</span>}
          {(due || isAll) && (
            <span className="inbox-meta">
              {due && <Tag tone={due.tone}>{due.label}</Tag>}
              {isAll && (
                <Tag tone="ghost">
                  {projects.find((p) => p.id === item.projectId)?.name ?? item.projectId}
                </Tag>
              )}
            </span>
          )}
        </span>
        <span className="inbox-side">
          <span className="inbox-time">{inboxTime(item.createdAt)}</span>
          {item.unread && <span className="inbox-unread" aria-label="Unread" />}
        </span>
      </Card>
    </li>
  );
}
