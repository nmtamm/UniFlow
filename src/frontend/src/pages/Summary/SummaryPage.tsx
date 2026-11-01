import { Topbar } from '@/components/layout';
import { SummaryCard } from '@/features/extraction';

export function SummaryPage() {
  return (
    <div className="page">
      <Topbar title="AI summary" />
      <div className="page-body summary-page">
        <SummaryCard />
      </div>
    </div>
  );
}
