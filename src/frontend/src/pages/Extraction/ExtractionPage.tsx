import { Topbar } from '@/components/layout';
import {
  ExtractedTaskList,
  ExtractTasksButton,
  TaskDivisionButton,
} from '@/features/extraction';

export function ExtractionPage() {
  return (
    <div className="page">
      <Topbar
        title="Task extraction"
        actions={
          <div className="row">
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
