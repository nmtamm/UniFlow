import { Topbar } from '@/components/layout';
import {
  SummarizeButton,
  SummaryCard,
  SummarySettingsButton,
  useSummaryScreen,
} from '@/features/extraction';

export function SummaryPage() {
  const screen = useSummaryScreen();
  return (
    <div className="page">
      <Topbar
        title="AI summary"
        actions={
          <>
            <SummarySettingsButton screen={screen} />
            <SummarizeButton screen={screen} />
          </>
        }
      />
      <div className="page-body summary-page">
        <SummaryCard screen={screen} />
      </div>
    </div>
  );
}
