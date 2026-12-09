import { Button } from '@/components/ui';
import type { ExtractedTask } from '@/types';
import { TaskLinkList, type LinkRow } from './editPanelParts';

/**
 * What the chat proposed, as the candidate's dialog shows it.
 *
 * Reading comes first here: the attachments the extractor found, and one line when nobody
 * was named, which is the only thing that stops Confirm. Changing any of it happens in the
 * task form, the same one a task is written in, which Edit opens.
 */
export function ExtractedCandidatePanel({
  task,
  canEdit,
  onEdit,
}: {
  task: ExtractedTask;
  canEdit: boolean;
  onEdit: () => void;
}) {
  const rows: LinkRow[] = (task.resources ?? []).map((url) => ({ key: `read-${url}`, link: url }));

  return (
    <section
      aria-label="Candidate details"
      className="rounded-[11px] border border-border bg-clay-surface p-3"
    >
      <div className="flex items-center gap-2">
        <h3 className="m-0 text-[13px] font-bold text-ink">Candidate details</h3>
        {canEdit && (
          <Button className="ml-auto" size="xs" icon="edit" onClick={onEdit}>
            Edit
          </Button>
        )}
      </div>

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
