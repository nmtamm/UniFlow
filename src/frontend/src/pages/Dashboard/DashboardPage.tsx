import { Topbar } from '@/components/layout';
import { DashboardCalendar } from '@/features/calendar';
import { AiSummaryButton, FetchMessagesButton } from '@/features/extraction';
import { AlertsButton } from '@/features/notifications';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';

export function DashboardPage() {
  const { isManager, member } = useRole();
  const { label } = useProjectScope();
  return (
    <div className="page">
      <Topbar
        title="Dashboard"
        subtitle={`Scope: ${label}`}
        badge={
          isManager
            ? { text: 'Manager view · All team tasks', tone: 'klein' }
            : { text: `Member view · My schedule (${member.name})`, tone: 'green' }
        }
        actions={
          <>
            {isManager && <FetchMessagesButton />}
            {isManager && <AiSummaryButton />}
            <AlertsButton />
          </>
        }
      />
      <div className="page-body">
        <DashboardCalendar />
      </div>
    </div>
  );
}
