import type { ExtractedTask } from '@/types';
import { TaskAttachments, type LinkRow } from './editPanelParts';

/** The attachments from chat and any assignee guidance for the candidate. */
export function ExtractedCandidatePanel({ task }: { task: ExtractedTask }) {
  const rows: LinkRow[] = (task.resources ?? []).map((url) => ({ key: `read-${url}`, link: url }));

  return (
    <>
      <TaskAttachments heading="Candidate details" rows={rows} />
      {task.assigneeId === null && (
        <p className="m-0 text-[12.5px] font-semibold text-amber">
          The chat named no assignee. Choose one before confirming.
        </p>
      )}
    </>
  );
}
