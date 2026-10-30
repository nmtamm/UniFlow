import { Topbar } from '@/components/layout';
import {
  ExtractedTaskList,
  SummaryCard,
  TaskDivisionButton,
} from '@/features/extraction';

export function ExtractionPage() {
  return (
    <div className="page">
      <Topbar
        title="Task extraction"
        actions={<TaskDivisionButton />}
      />
      <div className="page-body narrow">
        <SummaryCard />
        <ExtractedTaskList />
      </div>
    </div>
  );
}
