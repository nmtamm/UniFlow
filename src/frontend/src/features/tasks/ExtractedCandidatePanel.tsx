import type { ExtractedTask } from '@/types';
import { TaskLinkList, type LinkRow } from './editPanelParts';

/** The attachments from chat and any assignee guidance for the candidate. */
export function ExtractedCandidatePanel({ task }: { task: ExtractedTask }) {
  const rows: LinkRow[] = (task.resources ?? []).map((url) => ({ key: `read-${url}`, link: url }));

  return (
    <section
      aria-label="Candidate details"
      className="rounded-[11px] border border-border bg-clay-surface p-3"
    >
      <h3 className="m-0 text-[13px] font-bold text-ink">Candidate details</h3>

      <TaskLinkList rows={rows} editing={false} />
      {rows.length === 0 && (
        <p className="m-0 mt-2.5 text-[12.5px] text-muted">Nothing was attached in the chat.</p>
      )}

      {task.assigneeId === null && (
        <p className="m-0 mt-2.5 text-[12.5px] font-semibold text-amber">
          The chat named no assignee. Choose one before confirming.
        </p>
      )}
    </section>
  );
}
