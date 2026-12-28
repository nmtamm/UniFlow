import { useId, useState } from 'react';
import { Icon, Tag } from '@/components/ui';
import type { Member, Task } from '@/types';
import { formatMedium } from '@/utils/date';
import { TASK_STATUS_LABEL, TASK_STATUS_TONE } from '@/utils/task';
import { TaskLinkList } from './editPanelParts';
import './taskCreation.css';

export function ParentTaskSummary({
  task,
  projectName,
  owner,
}: {
  task: Task;
  projectName?: string;
  owner?: Member;
}) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const assignee = owner?.fullName || owner?.name || (task.assigneeId ? `#${task.assigneeId}` : 'Unassigned');
  const deadline = task.dueDate && formatMedium(task.dueDate);
  const description = task.description?.trim();
  const links = (task.resources ?? []).filter((link) => link.trim());
  const facts = [
    ['Project', projectName ?? task.projectId],
    ['Assignee', assignee],
    ['Purpose', task.purpose || 'No purpose'],
    ['Sprint', task.sprint || 'No sprint'],
    ['Deadline', deadline || 'No deadline'],
  ];

  return (
    <section aria-label="Parent task details" className="task-creation-section task-parent-summary">
      <button
        className="task-parent-toggle"
        type="button"
        aria-expanded={expanded}
        aria-controls={detailsId}
        onClick={() => setExpanded(!expanded)}
      >
        <span className="flex items-center gap-2 text-xs font-semibold text-muted">
          <span className="mr-auto">Parent task #{task.id}</span>
          <Tag tone={TASK_STATUS_TONE[task.status]}>{TASK_STATUS_LABEL[task.status]}</Tag>
          <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={16} />
        </span>
        <strong className="block text-[14px] text-ink">{task.title}</strong>
        {!expanded && (
          <span className="text-xs text-muted tabular-nums">
            {assignee}
            {deadline && ` · ${deadline}`}
            {links.length > 0 && ` · ${links.length}\u00a0attachment${links.length === 1 ? '' : 's'}`}
          </span>
        )}
      </button>
      <div id={detailsId} hidden={!expanded} className="task-parent-details">
        {description && description !== task.title.trim() && (
          <p className="m-0 whitespace-pre-wrap">{task.description}</p>
        )}
        <dl className="task-parent-facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted">{label}</dt>
              <dd className="m-0 font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {links.length > 0 && (
          <div className="border-t border-border pt-2.5">
            <strong>Attachments</strong>
            <TaskLinkList rows={links.map((link, i) => ({ key: String(i), link }))} editing={false} />
          </div>
        )}
      </div>
    </section>
  );
}
