import { useState } from 'react';
import { Button, Panel, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import type { ReportModule } from '@/types';
import { MODULE_META, SINGLE_PROJECT_MODULES } from './logic';
import {
  DigestModule,
  ReworkModule,
  RiskModule,
  SalaryModule,
  VelocityModule,
  WorkloadModule,
} from './ReportModules';
import type { ReportState } from './useReports';
import { useSession } from "@/hooks/useSession";

export function ReportsView({ report }: { report: ReportState }) {
  const session = useSession();
  const user_id = session?.session?.member.id;
  const clean_user_id = user_id?.startsWith('u_') ? user_id.slice(2) : user_id;
  const { isAll, label } = useProjectScope(clean_user_id || '');
  const meta = MODULE_META[report.module];

  return (
    <>
      <div>
        <div className="module-header">
          <div className="row">
            <span className="module-header-label">Available report modules</span>
            <Tag tone={isAll ? 'purple' : 'klein'}>
              {isAll ? 'All projects view (unified)' : `Single project view (${label})`}
            </Tag>
          </div>
          <span className="text-muted" style={{ fontSize: 12, fontWeight: 500 }}>
            {isAll
              ? 'Exclusive: salary review report for salary increase consideration across selected projects'
              : 'Select a module to view project analytics and export reports'}
          </span>
        </div>
        <div className="row" role="tablist" aria-label="Report modules">
          {isAll ? (
            <>
              <Button variant="primary" role="tab" aria-selected>
                {MODULE_META.salary.tab}
              </Button>
              <Tag tone="purple" style={{ fontSize: 11.5, padding: '4px 9px' }}>
                All projects view exclusive • salary increase consideration
              </Tag>
            </>
          ) : (
            SINGLE_PROJECT_MODULES.map((m) => (
              <Button
                key={m}
                role="tab"
                aria-selected={report.module === m}
                variant={report.module === m ? 'primary' : 'ghost'}
                onClick={() => report.selectModule(m)}
              >
                {MODULE_META[m].tab}
              </Button>
            ))
          )}
        </div>
      </div>

      <ModuleContent module={report.module} report={report} />

      <div className="two-col">
        <Panel
          title={
            <div>
              <div>
                {isAll ? 'Salary review export configuration' : 'Custom report configuration'}
              </div>
              <div className="text-muted text-sm" style={{ fontWeight: 500, marginTop: 2 }}>
                {meta.subtitle}
              </div>
            </div>
          }
          aside={<Tag tone={meta.tone}>{meta.title}</Tag>}
        >
          <ReportOptions key={report.module} module={report.module} />
          <div className="row" style={{ gap: 10, margin: '12px 0 6px' }}>
            <span className="text-muted" style={{ fontSize: 12, fontWeight: 700 }}>
              Date range:
            </span>
            <input type="date" aria-label="Report start date" defaultValue="2026-10-10" />
            <span className="text-muted" style={{ fontSize: 12 }}>
              to
            </span>
            <input type="date" aria-label="Report end date" defaultValue="2026-10-24" />
          </div>
          <div className="row">
            <Button variant="primary" onClick={() => report.exportReport('md')}>
              Download Markdown (.md)
            </Button>
            <Button onClick={() => report.exportReport('tex')}>
              Download Overleaf LaTeX (.tex)
            </Button>
            <Button onClick={() => report.exportReport('csv')}>Download metrics (.csv)</Button>
          </div>
        </Panel>

        <Panel title="Generated report snapshots">
          <div className="stack-sm">
            {report.snapshots.map((s) => (
              <div key={s.id} className="list-row">
                <div>
                  <div className="list-row-title">{s.title}</div>
                  <div className="list-row-meta" style={{ fontSize: 11 }}>
                    {s.meta}
                  </div>
                </div>
                <Button size="xs" onClick={() => report.exportReport(s.format)}>
                  {s.format === 'md' ? 'Download' : s.format === 'tex' ? 'LaTeX' : 'CSV'}
                </Button>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </>
  );
}

function ModuleContent({ module, report }: { module: ReportModule; report: ReportState }) {
  switch (module) {
    case 'velocity':
      return <VelocityModule report={report} />;
    case 'rework':
      return <ReworkModule report={report} />;
    case 'workload':
      return <WorkloadModule report={report} />;
    case 'risk':
      return <RiskModule />;
    case 'digest':
      return <DigestModule />;
    case 'salary':
      return <SalaryModule report={report} />;
  }
}

function ReportOptions({ module }: { module: ReportModule }) {
  const [checked, setChecked] = useState(() => MODULE_META[module].options.map((o) => o.checked));
  return (
    <div className="stack-sm">
      {MODULE_META[module].options.map((option, i) => (
        <label key={option.label} className="option-row">
          <input
            type="checkbox"
            checked={checked[i]}
            onChange={() => setChecked((c) => c.map((v, j) => (j === i ? !v : v)))}
          />
          <div>
            <div className="option-title">{option.label}</div>
            <div className="option-desc">{option.desc}</div>
          </div>
        </label>
      ))}
    </div>
  );
}
