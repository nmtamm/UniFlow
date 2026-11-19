import { Topbar } from '@/components/layout';
import { ExtractedTaskList, ExtractTasksButton, ExtractionDemoBar } from '@/features/extraction';

export function ExtractionPage() {
  return (
    <div className="page">
      <Topbar title="Task extraction" actions={<ExtractTasksButton />} />
      <div className="page-body summary-page">
        <ExtractedTaskList />
        <ExtractionDemoBar />
      </div>
    </div>
  );
}
