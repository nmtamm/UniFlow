import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Avatar, EmptyState, Icon, type IconName, Panel, Tag } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useMemberLookup } from '@/hooks/useWorkspace';
import type { InboxEntry, InboxItem } from '@/types';
import { cn } from '@/utils/cn';
import { diffDays, formatShort, today } from '@/utils/date';
import { groupInboxByDay, inboxTime, type InboxFilter, REASON_LABEL } from './logic';
import { useInbox, useInboxActions } from './useInbox';
import { useSession } from '@/hooks/useSession';

/** The Notifications screen: task cards for everyone, feedback cards for project managers. */
export function NotificationList() {
  const [filter, setFilter] = useState<InboxFilter>('all');
  const { items: all, managesAny, isLoading } = useInbox();
  const items = all.filter((item) => filter === 'all' || item.kind === filter);

  const count = (kind: InboxItem['kind']) => all.filter((item) => item.kind === kind).length;
  const tabs: Array<{ value: InboxFilter; label: string; icon: IconName; count: number }> = [
    { value: 'all', label: 'All', icon: 'bell', count: all.length },
    { value: 'task', label: 'Tasks', icon: 'fileText', count: count('task') },
    ...(managesAny
      ? [
          {
            value: 'feedback' as const,
            label: 'Feedback',
            icon: 'chat' as IconName,
            count: count('feedback'),
          },
        ]
      : []),
  ];

  return (
    <Panel className="inbox-card">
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
              <Icon name={tab.icon} size={15} />
              <span>{tab.label}</span>
              <span className="inbox-tab-count">{tab.count}</span>
            </button>
          ))}
        </div>
      </div>

      {!isLoading && items.length === 0 && (
        <EmptyState title="You're all caught up">
          {filter === 'feedback'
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
            {group.items.map((item) => (
              <InboxCard key={item.id} item={item} />
            ))}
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
  feedback_replied: { icon: 'chat', tone: 'is-feedback', text: 'replied to your feedback' },
  submitted_for_review: { icon: 'fileText', tone: 'is-task', text: 'submitted a task for review' },
  task_updated: { icon: 'refresh', tone: 'is-task', text: 'updated the task' },
  completed: { icon: 'check', tone: 'is-task', text: 'completed the task' },
  reminder: { icon: 'alert', tone: 'is-reminder', text: 'is waiting for your check-in' },
  reminder_resent: {
    icon: 'alertTriangle',
    tone: 'is-reminder-resent',
    text: 'sent the check-in reminder again',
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

function InboxCard({ item }: { item: InboxEntry }) {
  const navigate = useNavigate();
  const { openModal } = useModals();
  const session = useSession();
  const user_id = session?.session?.member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { isAll, projects } = useProjectScope(user_id);
  const { markRead } = useInboxActions(item.projectId);
  const memberOf = useMemberLookup(item.projectId);

  const isFeedback = item.kind === 'feedback';
  const person = memberOf(item.actorId ?? null);
  const isSelf = person?.id === item.recipientId;
  const look = isFeedback
    ? { icon: 'chat' as IconName, tone: 'is-feedback', text: 'sent feedback on a task' }
    : TASK_EVENT[item.event];
  const detail = item.note;
  const due = item.dueDate ? dueLabel(item.dueDate) : null;

  const open = () => {
    if (item.unread) markRead.mutate();
    if (isReminder(item)) {
      openModal({
        id: 'checkIn',
        ...(item.kind === 'task' && item.reminderId ? { reminderId: item.reminderId } : {}),
      });
      return;
    }
    navigate(
      `/tasks?taskId=${item.taskId}&projectId=${item.projectId}${item.feedbackId ? `&feedback=${item.feedbackId}` : ''}`,
    );
  };

  return (
    <li>
      <button type="button" className={cn('inbox-item', item.unread && 'is-unread')} onClick={open}>
        <span className={cn('inbox-icon', look.tone)} aria-hidden="true">
          <Icon name={look.icon} size={18} />
        </span>
        <span className="inbox-main">
          <span className="inbox-headline">
            <Avatar member={person} />
            <span>
              <strong>
                {isReminder(item) ? 'UniFlow' : isSelf ? 'You' : (person?.name ?? 'Someone')}
              </strong>{' '}
              {isSelf && item.kind === 'task' && item.event === 'assigned'
                ? 'assigned yourself a task'
                : look.text}
            </span>
            {isFeedback && item.reason && <Tag tone="amber">{REASON_LABEL[item.reason]}</Tag>}
          </span>
          <span className="inbox-task">{item.taskTitle}</span>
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
      </button>
    </li>
  );
}
