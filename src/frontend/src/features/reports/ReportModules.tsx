import { useNavigate } from 'react-router-dom';
import { Avatar, Button, EmptyState, Panel, PullQuote, StatTile, Tag } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useMemberLookup, useScopeMembers } from '@/hooks/useWorkspace';
import type { Task } from '@/types';
import { formatDue } from '@/utils/date';
import {
  countByStatus,
  isRelatedToMember,
  TASK_STATUS_LABEL,
  TASK_STATUS_TONE,
} from '@/utils/task';
import type { SalaryRow } from './logic';
import type { ReportState } from './useReports';
import { useSession } from "@/hooks/useSession";

function useProjectTasks(tasks: Task[]): Task[] {
  const session = useSession();
  const user_id = session?.session?.member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { projectIds } = useProjectScope(user_id);
  return tasks.filter((t) => !t.isPersonal && projectIds.includes(t.projectId));
}

function StatusTiles({ tasks, mine }: { tasks: Task[]; mine?: boolean }) {
  const c = countByStatus(tasks);
  const p = mine ? 'My ' : '';
  return (
    <div className="stat-grid" style={{ marginBottom: 18 }}>
      <StatTile value={c['to-do']} label={`${p}To do`} tone="muted" />
      <StatTile value={c['on-going']} label={`${p}In progress`} tone="klein" />
      <StatTile value={c['in-review']} label={`${p}In review`} tone="amber" />
      {/* Only worth a tile when a manager has actually sent something back. */}
      {c.rework_requested > 0 && (
        <StatTile value={c.rework_requested} label={`${p}Rework`} tone="red" />
      )}
      <StatTile value={c.done} label={`${p}Done`} tone="green" />
    </div>
  );
}

function TaskLine({ task }: { task: Task }) {
  return (
    <div className="list-row">
      <div>
        <div className="list-row-title">
          {task.id}: {task.title}
        </div>
        <div className="list-row-meta">
          Due: {formatDue(task.dueDate)} • Project: {task.projectId}
        </div>
      </div>
      <Tag tone={TASK_STATUS_TONE[task.status]}>{TASK_STATUS_LABEL[task.status]}</Tag>
    </div>
  );
}

export function VelocityModule({ report }: { report: ReportState }) {
  const { isManager, member } = useRole();
  const user_id = member.id;

  const { label } = useProjectScope(user_id);
  const projectTasks = useProjectTasks(report.tasks);
  const shown = isManager ? projectTasks : projectTasks.filter((t) => t.assigneeId === member.id);
  const c = countByStatus(shown);

  return (
    <Panel
      title={
        isManager ? (
          'Sprint velocity & flow'
        ) : (
          <>
            My velocity & related task flow <Tag tone="klein">{member.name}</Tag>
          </>
        )
      }
      aside={
        <Tag tone={isManager ? 'klein' : 'purple'}>
          {shown.length} {isManager ? 'project' : 'related'} tasks
        </Tag>
      }
    >
      <PullQuote>
        {isManager ? 'Across ' : 'Viewing your personal task velocity: '}
        <strong>{shown.length} tasks</strong> in {label}, {isManager ? 'the team has' : 'you have'}{' '}
        completed <strong>{c.done}</strong>, with <strong>{c['in-review']} in review</strong>,{' '}
        <strong>{c['on-going']} in progress</strong>, and <strong>{c['to-do']} queued</strong>.
      </PullQuote>
      <StatusTiles tasks={shown} mine={!isManager} />
      {!isManager && (
        <>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 10 }}>
            My related work in scope:
          </div>
          <div className="stack-sm">
            {shown.length === 0 ? (
              <EmptyState>No active tasks assigned to you in this scope.</EmptyState>
            ) : (
              shown.map((t) => <TaskLine key={t.id} task={t} />)
            )}
          </div>
        </>
      )}
    </Panel>
  );
}

export function ReworkModule({ report }: { report: ReportState }) {
  const { isManager, member } = useRole();
  const memberOf = useMemberLookup();
  const projectTasks = useProjectTasks(report.tasks);
  const chains = projectTasks.filter(
    (t) => t.parentId !== null && (isManager || isRelatedToMember(t, report.tasks, member.id)),
  );

  return (
    <Panel
      title={
        isManager ? (
          'Quality & rework audit'
        ) : (
          <>
            My quality & rework audit <Tag tone="klein">{member.name}</Tag>
          </>
        )
      }
      aside={
        <Tag tone={isManager ? 'red' : chains.length > 0 ? 'amber' : 'green'}>
          {chains.length} {isManager ? 'active' : 'related'} rework chains
        </Tag>
      }
    >
      <PullQuote>
        {isManager
          ? 'Tasks sent back for revision spawn an auto-linked child rework card. The parent task automatically moves to Done once the rework card is approved.'
          : 'Viewing your personal quality and rework record, which shows first-pass code & documentation quality.'}
      </PullQuote>
      {chains.length === 0 ? (
        <div className="spotless">
          <div style={{ fontWeight: 800, fontSize: 14 }} className="good">
            Spotless quality record
          </div>
          <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 4 }}>
            No active rework chains in this scope.
          </div>
        </div>
      ) : (
        <div className="stack-sm">
          {chains.map((child) => {
            const parent = report.tasks.find((p) => p.id === child.parentId);
            return (
              <div key={child.id} className="list-row">
                <div>
                  <div className="list-row-title" style={{ fontWeight: 600 }}>
                    {child.id}: {child.title}
                  </div>
                  <div className="list-row-meta">
                    Parent:{' '}
                    <strong>{parent ? `${parent.id} (${parent.title})` : child.parentId}</strong>
                    {isManager &&
                      `, Assignee: ${memberOf(child.assigneeId)?.name ?? child.assigneeId}`}
                  </div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <Tag tone="amber">Child: {TASK_STATUS_LABEL[child.status]}</Tag>
                  <Tag tone="klein">
                    Parent: {parent ? TASK_STATUS_LABEL[parent.status] : 'In review'}
                  </Tag>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );
}

export function WorkloadModule({ report }: { report: ReportState }) {
  const { isManager, member } = useRole();
  const members = useScopeMembers();
  const profiles = new Map(report.salaryRows.map((r) => [r.member.id, r.profile]));
  const shown = isManager ? members : members.filter((m) => m.id === member.id);
  const avgFit = shown.length
    ? (shown.reduce((s, m) => s + ((m as any).skillFit ?? 90), 0) / shown.length).toFixed(1)
    : '0.0';

  return (
    <Panel
      title={isManager ? 'Team capability & workload' : 'My capability & performance profile'}
      aside={<Tag tone="green">{avgFit}% skill fit</Tag>}
    >
      {!isManager && (
        <PullQuote>
          Confidential workload profile: displaying{' '}
          <strong>your individual skill ratings and workload</strong>. Team-wide allocations are
          managed by project leads.
        </PullQuote>
      )}
      <div
        style={{
          display: 'grid',
          gap: 12,
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
        }}
      >
        {shown.map((m) => (
          <div key={m.id} className="appraisal" style={{ borderLeft: '3px solid var(--primary)' }}>
            <div className="row">
              <Avatar member={m} />
              <strong style={{ fontSize: 13 }}>
                {m.name} ({(m as any).defaultRole === 'manager' ? 'Manager' : 'Member'})
              </strong>
              <Tag tone="green" className="mono" style={{ marginLeft: 'auto' }}>
                {(m as any).skillFit ?? 90}%
              </Tag>
            </div>
            <div className="text-muted" style={{ fontSize: 12 }}>
              {profiles.get(m.id)?.competencies ?? ((m as any).skills ?? []).join(', ')}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

export function RiskModule() {
  const { openModal } = useModals();
  const navigate = useNavigate();
  return (
    <Panel title="Bottlenecks & inactivity risk" aside={<Tag tone="amber">Activity telemetry</Tag>}>
      <PullQuote>
        Monitors responsiveness after task assignment. 1 task is currently flagged for check-in; the
        team was active within the last 30 minutes.
      </PullQuote>
      <div className="row">
        <Button variant="amber" onClick={() => openModal({ id: 'checkIn' })}>
          Trigger check-in prompt
        </Button>
        <Button onClick={() => navigate('/tasks')}>View review queue</Button>
      </div>
    </Panel>
  );
}

export function DigestModule() {
  return (
    <Panel
      title="Channel decisions & sync digest"
      aside={<Tag tone="klein">Discord + Telegram</Tag>}
    >
      <PullQuote>
        Key team agreements across channels: established the 4-stage task flow with parent-child
        rework handling, enabled structured task extraction schemas, and activated periodic channel
        crawling.
      </PullQuote>
    </Panel>
  );
}

export function SalaryModule({ report }: { report: ReportState }) {
  const { isManager, member } = useRole();
  const user_id = member.id;

  const { projects } = useProjectScope(user_id);
  const evaluated = report.tasks.filter(
    (t) => !t.isPersonal && report.includedProjects.includes(t.projectId),
  );
  const mine = report.salaryRows.find((r) => r.member.id === member.id);
  const related = evaluated.filter((t) => isRelatedToMember(t, report.tasks, member.id));
  const rows = isManager ? report.salaryRows : mine ? [mine] : [];
  const teamRework = evaluated.length
    ? ((evaluated.filter((t) => t.parentId !== null).length / evaluated.length) * 100).toFixed(1)
    : '0.0';
  const avgIncrease = report.salaryRows.length
    ? (
      report.salaryRows.reduce((s, r) => s + r.recommendedIncrease, 0) / report.salaryRows.length
    ).toFixed(1)
    : '0.0';

  return (
    <Panel
      title={
        <>
          {isManager
            ? 'Salary review & merit increase consideration'
            : 'My performance appraisal & salary review'}
          <Tag tone="purple">
            {isManager ? 'All projects exclusive (manager view)' : 'Member confidential view'}
          </Tag>
        </>
      }
      aside={
        <Tag tone="green">
          {isManager ? 'Compensation committee evaluation' : 'Compensation review'}
        </Tag>
      }
    >
      <PullQuote>
        {isManager ? (
          <>
            This module is <strong>customized for salary increase consideration</strong> across
            cross-project deliverables. It cannot be exported from a single-project view. Choose
            which projects count below.
          </>
        ) : (
          <>
            You are viewing <strong>your individual appraisal and related work</strong>. Other
            members' evaluations are restricted to project managers.
          </>
        )}
      </PullQuote>

      <div className="project-picker">
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700 }}>
              Choose projects included in salary consideration
            </div>
            <div className="text-muted text-sm" style={{ marginTop: 2 }}>
              Check or uncheck projects to re-evaluate throughput, quality audit, and proposed
              adjustments.
            </div>
          </div>
          <Tag tone="klein">
            {report.includedProjects.length} of {projects.length} projects selected
          </Tag>
        </div>
        <div className="row" style={{ gap: 12 }}>
          {projects.map((p) => {
            const checked = report.includedProjects.includes(p.id);
            const count = report.tasks.filter(
              (t) =>
                !t.isPersonal && t.projectId === p.id && (isManager || t.assigneeId === member.id),
            ).length;
            return (
              <label key={p.id} className={`project-choice${checked ? ' checked' : ''}`}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => report.toggleProject(p.id)}
                />
                <div>
                  <div className="row" style={{ gap: 6 }}>
                    <span style={{ fontWeight: 700, fontSize: 13 }}>{p.name}</span>
                    <Tag tone={p.tone}>
                      {p.platform} • {count} {isManager ? 'tasks' : 'of your tasks'}
                    </Tag>
                  </div>
                  <div className="text-muted" style={{ fontSize: 11, marginTop: 2 }}>
                    {p.description}
                  </div>
                </div>
              </label>
            );
          })}
        </div>
      </div>

      <div className="stat-grid" style={{ marginBottom: 18 }}>
        <StatTile
          value={report.includedProjects.length}
          label={isManager ? 'Included projects' : 'Selected projects'}
          tone="primary-text"
        />
        <StatTile
          value={isManager ? evaluated.length : related.length}
          label={isManager ? 'Evaluated tasks' : 'My related work'}
        />
        <StatTile
          value={isManager ? `${teamRework}%` : `${mine?.reworkRate ?? 0}%`}
          label={isManager ? 'Team rework rate' : 'My rework rate'}
          tone={
            isManager
              ? parseFloat(teamRework) > 10
                ? 'amber'
                : 'green'
              : mine && mine.rework > 0
                ? 'amber'
                : 'green'
          }
        />
        <StatTile
          value={isManager ? `+${avgIncrease}%` : `+${mine?.recommendedIncrease ?? 0}%`}
          label={isManager ? 'Avg recommended increase' : 'My recommended increase'}
          tone="green"
        />
      </div>

      <div className="stack">
        {rows.length === 0 && (
          <EmptyState>No appraisal profile exists for {member.name} yet.</EmptyState>
        )}
        {rows.map((row) => (
          <AppraisalCard
            key={row.member.id}
            row={row}
            mine={!isManager}
            taskCount={isManager ? row.tasks.length : related.length}
          />
        ))}
      </div>

      {!isManager && (
        <div style={{ marginTop: 20 }}>
          <div
            className="row-between"
            style={{
              marginBottom: 12,
              borderBottom: '1px solid var(--border-subtle)',
              paddingBottom: 8,
            }}
          >
            <div>
              <div style={{ fontWeight: 800, fontSize: 13.5 }}>
                My related work & deliverables ({related.length} tasks)
              </div>
              <div className="text-muted text-sm" style={{ marginTop: 2 }}>
                Deliverables evaluated towards your salary increase recommendation.
              </div>
            </div>
            <Tag tone="klein">{member.name}'s output</Tag>
          </div>
          <div className="stack-sm">
            {related.length === 0 ? (
              <EmptyState>No direct project tasks in the selected projects.</EmptyState>
            ) : (
              related.map((t) => <TaskLine key={t.id} task={t} />)
            )}
          </div>
        </div>
      )}

      <div className="export-bar row-between">
        <div>
          <div style={{ fontWeight: 700, fontSize: 13 }}>
            {isManager
              ? 'Export formal salary review report'
              : 'Export my performance & related work'}
          </div>
          <div className="text-muted text-sm" style={{ marginTop: 2 }}>
            {isManager
              ? 'Download compensation adjustments and appraisal justifications for department review.'
              : 'Download your individual appraisal and related work evidence.'}
          </div>
        </div>
        <ExportButtons report={report} />
      </div>
    </Panel>
  );
}

function AppraisalCard({
  row,
  mine,
  taskCount,
}: {
  row: SalaryRow;
  mine: boolean;
  taskCount: number;
}) {
  return (
    <div className={`appraisal${mine ? ' mine' : ''}`}>
      <div className="row-between">
        <div className="row" style={{ gap: 12 }}>
          <Avatar member={row.member} size="lg" />
          <div>
            <div className="row">
              <span style={{ fontSize: 14, fontWeight: 700 }}>{row.member.name}</span>
              <Tag tone={mine ? 'klein' : 'ghost'} style={{ fontSize: 11 }}>
                {mine ? `You • ${row.profile.role}` : row.profile.role}
              </Tag>
            </div>
            <div className="text-muted text-sm" style={{ marginTop: 2 }}>
              {row.profile.competencies}
            </div>
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <Tag tone="green" className="increase-tag">
            +{row.recommendedIncrease}% salary increase
          </Tag>
          <div className="text-muted" style={{ fontSize: 10.5, fontWeight: 600, marginTop: 3 }}>
            {row.profile.tier}
          </div>
        </div>
      </div>
      <dl className="appraisal-facts">
        <div>
          <dt>Active projects</dt>
          <dd>{row.projects.length > 0 ? row.projects.join(', ') : 'Advisory'}</dd>
        </div>
        <div>
          <dt>Task volume</dt>
          <dd>
            {taskCount} tasks ({row.finished} done, {row.inProgress} active)
          </dd>
        </div>
        <div>
          <dt>Quality audit</dt>
          <dd className={row.rework > 0 ? 'warn-text' : 'good'}>
            {row.rework === 0
              ? '0 rework (100% first-pass)'
              : `${row.rework} rework (${row.reworkRate}%)`}
          </dd>
        </div>
        <div>
          <dt>Skill fit</dt>
          <dd style={{ color: 'var(--primary)' }}>{((row.member as any).skillFit ?? 90)}% proficiency</dd>
        </div>
      </dl>
      <div className="appraisal-note">
        <strong>{mine ? 'Committee appraisal rationale:' : 'Appraisal justification:'}</strong>{' '}
        {row.profile.justification}
      </div>
    </div>
  );
}

export function ExportButtons({ report, compact }: { report: ReportState; compact?: boolean }) {
  return (
    <div className="row">
      <Button onClick={() => report.exportReport('tex')}>
        {compact ? 'Export Overleaf (.tex)' : 'Export LaTeX (.tex)'}
      </Button>
      <Button onClick={() => report.exportReport('csv')}>
        {compact ? 'Export CSV' : 'Export CSV (.csv)'}
      </Button>
      <Button variant="dark" onClick={() => report.exportReport('md')}>
        {compact ? 'Download report' : 'Download report (.md)'}
      </Button>
    </div>
  );
}
