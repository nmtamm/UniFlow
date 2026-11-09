import { Icon } from '@/components/ui';
import { cn } from '@/utils/cn';
import { monthName, parseDate } from '@/utils/date';
import { dueTag } from './logic';

/** Day and month on a tile colored by urgency; an alert icon when the chat gave no deadline. */
export function DateBadge({ dueDate }: { dueDate: string | null }) {
  const tone = dueTag(dueDate).tone;
  const date = dueDate ? parseDate(dueDate) : null;
  return (
    <div className={cn('date-badge', `is-${tone}`)} aria-hidden="true">
      {date ? (
        <>
          <span className="date-badge-day">{date.getDate()}</span>
          <span className="date-badge-month">{monthName(date.getMonth()).slice(0, 3)}</span>
        </>
      ) : (
        <Icon name="alert" size={18} />
      )}
    </div>
  );
}
