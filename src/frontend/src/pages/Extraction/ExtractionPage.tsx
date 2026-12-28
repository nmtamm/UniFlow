import { Topbar } from '@/components/layout';
import {
  AiSummaryButton,
  ExtractedTaskList,
  ExtractTasksButton,
  FetchMessagesButton,
  TaskDivisionButton,
} from '@/features/extraction';
export function ExtractionPage() {
  return (
    <div className="page">
      <Topbar
        title="Task extraction"
        actions={
          <div className="row">
            <FetchMessagesButton />
            <AiSummaryButton />
            <TaskDivisionButton />
            <ExtractTasksButton />
          </div>
        }
      />
      <div className="page-body summary-page">
        <ExtractedTaskList />
      </div>
    </div>
  );
}
