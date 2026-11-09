import { Topbar } from '@/components/layout';
import { ReportExportButtons, ReportsView, useReports } from '@/features/reports';
import { useRole } from '@/hooks/useRole';

export function ReportsPage() {
  const { isManager, member } = useRole();
  const report = useReports();
  return (
    <div className="page">
      <Topbar
        title="Reports & analytics"
        subtitle="Project metrics and exports"
        badge={
          isManager
            ? { text: 'Manager view · Team-wide telemetry & appraisals', tone: 'klein' }
            : {
                text: `Member confidential view · ${member.name}'s performance only`,
                tone: 'green',
              }
        }
        actions={<ReportExportButtons report={report} compact />}
      />
      <div className="page-body">
        <ReportsView report={report} />
      </div>
    </div>
  );
}
