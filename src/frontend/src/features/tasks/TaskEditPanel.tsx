import { Icon } from '@/components/ui';
import { LOCKED_NOTE } from './editFields';
import { TaskLinkList } from './editPanelParts';
import type { TaskEditDraft } from './useTaskEditDraft';

export function TaskEditPanel({ edit }: { edit: TaskEditDraft }) {
  if (edit.hidden) return null;

  return (
    <section
      aria-label={edit.heading}
      className="rounded-[11px] border border-border bg-clay-surface p-3"
    >
      <h3 className="m-0 text-[13px] font-bold text-ink">{edit.heading}</h3>
      {(edit.linkRows.length > 0 || edit.canEditLinks) && (
        <div className="mt-2.5">
          <TaskLinkList rows={edit.linkRows} editing={false} loading={edit.loadingLinks} />
          {!edit.loadingLinks && edit.linkRows.length === 0 && (
            <p className="m-0 text-[12.5px] text-muted">Nothing is linked to this task.</p>
          )}
        </div>
      )}
      {edit.locked && (
        <p className="m-0 mt-3 flex items-start gap-1.5 text-[12.5px] text-muted">
          <Icon name="lock" size={12} className="mt-0.5 shrink-0" />
          <span>{LOCKED_NOTE}</span>
        </p>
      )}
    </section>
  );
}
