import type {
  ExportFormat,
  Member,
  ProjectId,
  ReportModule,
  Role,
  SalaryProfile,
  Task,
  Tone,
} from '@/types';
import { csvCell, texEscape } from '@/utils/download';
import { formatDue, formatLong, today } from '@/utils/date';
import { countByStatus, isRelatedToMember, TASK_STATUS_LABEL } from '@/utils/task';

export const SINGLE_PROJECT_MODULES: ReportModule[] = [
  'velocity',
  'rework',
  'workload',
  'risk',
  'digest',
];

interface ModuleMeta {
  tab: string;
  title: string;
  tone: Tone;
  subtitle: string;
  options: Array<{ label: string; desc: string; checked: boolean }>;
}

export const MODULE_META: Record<ReportModule, ModuleMeta> = {
  velocity: {
    tab: 'Sprint velocity',
    title: 'Sprint Velocity',
    tone: 'klein',
    subtitle: 'Basic options tailored to Sprint Velocity & Flow',
    options: [
      {
        label: '4-stage status counts',
        desc: 'Include To do, In progress, In review, Done totals',
        checked: true,
      },
      {
        label: 'Current sprint scope only',
        desc: 'Filter tasks strictly within active sprint window',
        checked: true,
      },
      {
        label: 'Include personal member tasks',
        desc: 'Factor individual personal cards into velocity',
        checked: false,
      },
    ],
  },
  rework: {
    tab: 'Quality & rework audit',
    title: 'Quality & Rework Audit',
    tone: 'red',
    subtitle: 'Basic options tailored to Quality & Rework chains',
    options: [
      {
        label: 'Parent-child rework lineage',
        desc: 'Audit link between rejected cards and revision tasks',
        checked: true,
      },
      {
        label: 'First-pass approval ratio',
        desc: 'Calculate clean completion rate vs revision requests',
        checked: true,
      },
      {
        label: 'Include resolved rework history',
        desc: 'Show previously approved revisions from past sprints',
        checked: false,
      },
    ],
  },
  workload: {
    tab: 'Team capability',
    title: 'Team Capability',
    tone: 'green',
    subtitle: 'Basic options tailored to Team Capability & Workload',
    options: [
      {
        label: 'AI capability match scores',
        desc: 'Include skill suitability ratings (94% - 98%)',
        checked: true,
      },
      {
        label: 'Active workload balance',
        desc: 'Quantify active task allocation across members',
        checked: true,
      },
      {
        label: 'Highlight skill gaps',
        desc: 'Flag tasks with lower capability match confidence',
        checked: false,
      },
    ],
  },
  risk: {
    tab: 'Inactivity & risk',
    title: 'Inactivity & Risk',
    tone: 'amber',
    subtitle: 'Basic options tailored to Inactivity & Bottlenecks',
    options: [
      {
        label: 'Inactivity check-in alerts',
        desc: 'Highlight assignments with >2h response latency',
        checked: true,
      },
      {
        label: 'Review dependency bottlenecks',
        desc: 'Track tasks blocked by unapproved rework cards',
        checked: true,
      },
      {
        label: 'Member idle telemetry',
        desc: 'Include recent channel interaction timestamps',
        checked: false,
      },
    ],
  },
  digest: {
    tab: 'Sync digest',
    title: 'Sync Digest',
    tone: 'klein',
    subtitle: 'Basic options tailored to Channel Sync & Decisions',
    options: [
      {
        label: 'Channel action decisions',
        desc: 'Summarize agreements logged on Discord & Telegram',
        checked: true,
      },
      {
        label: 'Platform message references',
        desc: 'Include message jump links and channel IDs',
        checked: true,
      },
      {
        label: 'Include crawled quotes',
        desc: 'Attach conversation quotes supporting decisions',
        checked: false,
      },
    ],
  },
  salary: {
    tab: 'Salary review report',
    title: 'Salary Review',
    tone: 'purple',
    subtitle: 'Options tailored to Compensation Appraisal',
    options: [
      {
        label: 'Recommended merit increases',
        desc: 'Include proposed percentage adjustments (+10% to +15%)',
        checked: true,
      },
      {
        label: 'Quality & rework ratios',
        desc: 'Factor in first-pass delivery quality and revisions',
        checked: true,
      },
      {
        label: 'Committee performance rationale',
        desc: 'Attach justification narratives for each member',
        checked: true,
      },
    ],
  },
};

export interface SalaryRow {
  member: Member;
  profile: SalaryProfile;
  tasks: Task[];
  finished: number;
  inProgress: number;
  inReview: number;
  todo: number;
  rework: number;
  reworkRate: number;
  projects: ProjectId[];
  recommendedIncrease: number;
}

/** Per-member appraisal figures over the project tasks of the included projects. */
export function computeSalaryReview(
  tasks: Task[],
  members: Member[],
  profiles: SalaryProfile[],
  includedProjects: ProjectId[],
): SalaryRow[] {
  const evaluated = tasks.filter((t) => !t.isPersonal && includedProjects.includes(t.projectId));
  return profiles.flatMap((profile) => {
    const member = members.find((m) => m.id === profile.memberId);
    if (!member) return [];
    const own = evaluated.filter((t) => t.assigneeId === member.id);
    const counts = countByStatus(own);
    const rework = own.filter((t) => t.parentId !== null).length;
    return [
      {
        member,
        profile,
        tasks: own,
        finished: counts.done,
        inProgress: counts.in_progress,
        inReview: counts.in_review,
        todo: counts.todo,
        rework,
        reworkRate: own.length > 0 ? Math.round((rework / own.length) * 100) : 0,
        projects: [...new Set(own.map((t) => t.projectId))],
        recommendedIncrease:
          own.length === 0 ? Math.max(8, profile.baseIncrease - 3) : profile.baseIncrease,
      },
    ];
  });
}

export interface ExportContext {
  module: ReportModule;
  format: ExportFormat;
  role: Role;
  member: Member;
  /** Project name for single-project exports; ignored for the salary report. */
  projectName: string;
  projectId: ProjectId | null;
  tasks: Task[];
  salaryRows: SalaryRow[];
  includedProjects: ProjectId[];
}

export interface ExportFile {
  fileName: string;
  content: string;
}

const STAMP = () => formatLong(today()).replace(/^\w+, /, '');
const fileSafe = (s: string) => s.replace(/\s+/g, '_');

/** Builds the downloadable report for the current module, scope and role. */
export function buildReportExport(ctx: ExportContext): ExportFile {
  return ctx.module === 'salary' ? salaryExport(ctx) : projectExport(ctx);
}

function projectExport(ctx: ExportContext): ExportFile {
  const projectTasks = ctx.tasks.filter((t) => !t.isPersonal && t.projectId === ctx.projectId);
  const name = ctx.projectName;

  if (ctx.role === 'member') {
    const mine = projectTasks.filter((t) => t.assigneeId === ctx.member.id);
    const c = countByStatus(mine);
    const fileName = `UniFlow_${name}_${fileSafe(ctx.member.name)}_Report.${ctx.format}`;
    if (ctx.format === 'csv') {
      return {
        fileName,
        content: [
          'Project,Member,Total Tasks',
          [csvCell(name), csvCell(ctx.member.name), mine.length].join(','),
          '',
          'Task ID,Title,Status,Due Date',
          ...mine.map((t) =>
            [t.id, t.title, TASK_STATUS_LABEL[t.status], formatDue(t.dueDate)]
              .map(csvCell)
              .join(','),
          ),
        ].join('\n'),
      };
    }
    if (ctx.format === 'tex') {
      return {
        fileName,
        content: texDocument(`Personal Progress Report: ${name}`, ctx.member.name, [
          '\\section{Related deliverables}',
          `Total tasks assigned: ${mine.length} (${c.done} done, ${c.in_review} in review, ${c.in_progress} in progress, ${c.todo} to do).`,
          texTaskTable(mine),
        ]),
      };
    }
    return {
      fileName,
      content: [
        `# UniFlow Personal Progress Report (${name})`,
        `Member: ${ctx.member.name} | Role: MEMBER | Generated: ${STAMP()}`,
        '',
        '## My related work & velocity',
        `- Total assigned tasks: ${mine.length}`,
        `- Done: ${c.done}`,
        `- In review: ${c.in_review}`,
        `- In progress: ${c.in_progress}`,
        `- To do: ${c.todo}`,
        '',
        '## Deliverables',
        ...mine.map(
          (t) =>
            `- [${TASK_STATUS_LABEL[t.status]}] **${t.id}: ${t.title}** (Due: ${formatDue(t.dueDate)})`,
        ),
        '',
      ].join('\n'),
    };
  }

  const c = countByStatus(projectTasks);
  const rework = projectTasks.filter((t) => t.parentId !== null).length;
  const fileName = `UniFlow_${name}_${ctx.module}_Report.${ctx.format}`;
  if (ctx.format === 'csv') {
    return {
      fileName,
      content: [
        'Project,Module,Total Tasks,Done,In Review,In Progress,To Do,Rework Chains',
        [
          csvCell(name),
          csvCell(ctx.module),
          projectTasks.length,
          c.done,
          c.in_review,
          c.in_progress,
          c.todo,
          rework,
        ].join(','),
        '',
        'Task ID,Title,Status,Assignee,Due Date,Sprint',
        ...projectTasks.map((t) =>
          [
            t.id,
            t.title,
            TASK_STATUS_LABEL[t.status],
            t.assigneeId,
            t.dueDate,
            t.sprint ?? 'Unsprinted',
          ]
            .map(csvCell)
            .join(','),
        ),
      ].join('\n'),
    };
  }
  if (ctx.format === 'tex') {
    return {
      fileName,
      content: texDocument(`Project Intelligence Report: ${name}`, 'UniFlow', [
        `\\section{Module: ${texEscape(MODULE_META[ctx.module].title)}}`,
        `Total tasks: ${projectTasks.length}, Done: ${c.done}, In review: ${c.in_review}, In progress: ${c.in_progress}, To do: ${c.todo}.`,
        `Rework chains: ${rework}.`,
        texTaskTable(projectTasks),
      ]),
    };
  }
  return {
    fileName,
    content: [
      `# UniFlow Project Intelligence Report (${name})`,
      `Generated: ${STAMP()} | Role: MANAGER | Module: ${MODULE_META[ctx.module].title}`,
      '',
      '## 1. 4-stage task board summary',
      `- Total project tasks: ${projectTasks.length}`,
      `- To do: ${c.todo}`,
      `- In progress: ${c.in_progress}`,
      `- In review: ${c.in_review}`,
      `- Done: ${c.done}`,
      '',
      '## 2. Rework parent-child audit',
      `- Active rework chains: ${rework}`,
      '- Rule enforced: a parent task moves to Done automatically when its rework task is done.',
      '',
    ].join('\n'),
  };
}

function salaryExport(ctx: ExportContext): ExportFile {
  const included = ctx.includedProjects.join(', ');
  const avg = ctx.salaryRows.length
    ? (
        ctx.salaryRows.reduce((sum, r) => sum + r.recommendedIncrease, 0) / ctx.salaryRows.length
      ).toFixed(1)
    : '0.0';
  const header =
    'Member,Role,Evaluated Projects,Total Tasks,Done,In Progress,In Review,Rework Chains,Rework Rate %,Skill Score %,Recommended Increase %,Merit Tier,Committee Justification';
  const csvRow = (r: SalaryRow, taskCount = r.tasks.length) =>
    [
      csvCell(r.member.name),
      csvCell(r.profile.role),
      csvCell(r.projects.join('; ') || 'Advisory'),
      taskCount,
      r.finished,
      r.inProgress,
      r.inReview,
      r.rework,
      r.reworkRate,
      r.member.skillFit,
      csvCell(`+${r.recommendedIncrease}%`),
      csvCell(r.profile.tier),
      csvCell(r.profile.justification),
    ].join(',');
  const quality = (r: SalaryRow) =>
    r.rework === 0
      ? '0 rework chains (100% first-pass approval)'
      : `${r.rework} rework chains (${r.reworkRate}%)`;

  if (ctx.role === 'member') {
    const mine = ctx.salaryRows.find((r) => r.member.id === ctx.member.id);
    const related = ctx.tasks.filter(
      (t) =>
        !t.isPersonal &&
        ctx.includedProjects.includes(t.projectId) &&
        isRelatedToMember(t, ctx.tasks, ctx.member.id),
    );
    const fileName = `UniFlow_${fileSafe(ctx.member.name)}_Salary_Review_Report.${ctx.format}`;
    if (!mine) {
      return {
        fileName,
        content: `# UniFlow Personal Salary Review\nNo appraisal profile exists for ${ctx.member.name} yet.\n`,
      };
    }
    if (ctx.format === 'csv') {
      return {
        fileName,
        content: [
          header,
          csvRow(mine, related.length),
          '',
          'Related Work & Deliverables',
          'Task ID,Title,Project,Status,Due Date,Description',
          ...related.map((t) =>
            [
              t.id,
              t.title,
              t.projectId,
              TASK_STATUS_LABEL[t.status],
              formatDue(t.dueDate),
              t.description,
            ]
              .map(csvCell)
              .join(','),
          ),
        ].join('\n'),
      };
    }
    if (ctx.format === 'tex') {
      return {
        fileName,
        content: texDocument(
          `Personal Performance Appraisal \\& Merit Adjustment: ${texEscape(mine.member.name)}`,
          'Compensation \\& Performance Committee',
          [
            '\\section{Personal appraisal summary}',
            '\\begin{description}',
            `\\item[Member:] ${texEscape(mine.member.name)} (${texEscape(mine.profile.role)})`,
            `\\item[Evaluated projects:] ${texEscape(included)}`,
            `\\item[Evaluated tasks:] ${related.length} tasks (${mine.finished} done, ${mine.inProgress} in progress)`,
            `\\item[Quality audit:] ${texEscape(quality(mine))}`,
            `\\item[AI capability fit:] ${mine.member.skillFit}\\%`,
            `\\item[Recommended adjustment:] \\textbf{+${mine.recommendedIncrease}\\%} (${texEscape(mine.profile.tier)})`,
            `\\item[Committee rationale:] ${texEscape(mine.profile.justification)}`,
            '\\end{description}',
            '\\section{Related work \\& deliverables}',
            texTaskTable(related),
          ],
        ),
      };
    }
    return {
      fileName,
      content: [
        '# UniFlow Personal Performance Appraisal & Salary Review Report',
        `Member: ${mine.member.name} (${mine.profile.role})`,
        `Generated: ${STAMP()} | Scope: ALL PROJECTS (personal review)`,
        `Included projects: ${included}`,
        '',
        '## 1. Individual performance evaluation',
        `- **Task throughput:** ${related.length} evaluated tasks (${mine.finished} done, ${mine.inProgress} in progress, ${mine.inReview} in review, ${mine.todo} to do)`,
        `- **Quality & rework audit:** ${quality(mine)}`,
        `- **AI capability & skill fit:** ${mine.member.skillFit}%`,
        `- **Recommended salary increase:** **+${mine.recommendedIncrease}%** (${mine.profile.tier})`,
        `- **Committee justification:** ${mine.profile.justification}`,
        '',
        '## 2. Related work & deliverables',
        ...(related.length
          ? related.map(
              (t) =>
                `### [${TASK_STATUS_LABEL[t.status]}] ${t.id}: ${t.title}\n- **Project:** ${t.projectId} | **Due:** ${formatDue(t.dueDate)}${t.parentId ? ` | **Rework on:** ${t.parentId}` : ''}\n- **Description:** ${t.description}\n`,
            )
          : ['_No direct project tasks in the selected projects._']),
        '',
      ].join('\n'),
    };
  }

  const fileName = `UniFlow_Salary_Review_Report.${ctx.format}`;
  if (ctx.format === 'csv') {
    return { fileName, content: [header, ...ctx.salaryRows.map((r) => csvRow(r))].join('\n') };
  }
  if (ctx.format === 'tex') {
    return {
      fileName,
      content: texDocument(
        'UniFlow Performance Appraisal \\& Salary Increase Review',
        'Compensation \\& Performance Committee',
        [
          '\\section{Scope \\& evaluated projects}',
          'This report consolidates multi-project deliverables and quality telemetry across:',
          '\\begin{itemize}',
          ...ctx.includedProjects.map((p) => `  \\item \\textbf{${texEscape(p)}}`),
          '\\end{itemize}',
          '\\section{Member compensation adjustment recommendations}',
          '\\begin{tabular}{llrrp{6cm}}',
          '\\toprule',
          '\\textbf{Member} & \\textbf{Role} & \\textbf{Tasks} & \\textbf{Increase} & \\textbf{Performance rationale} \\\\',
          '\\midrule',
          ...ctx.salaryRows.map(
            (r) =>
              `${texEscape(r.member.name)} & ${texEscape(r.profile.role)} & ${r.tasks.length} & +${r.recommendedIncrease}\\% & ${texEscape(r.profile.justification)} \\\\`,
          ),
          '\\bottomrule',
          '\\end{tabular}',
          '\\section{Committee summary}',
          `Average recommended increase across the team: +${avg}\\%.`,
        ],
      ),
    };
  }
  return {
    fileName,
    content: [
      '# UniFlow Salary Review & Performance Increase Report',
      `Generated: ${STAMP()} | Scope: ALL PROJECTS (unified review)`,
      `Included projects: ${included}`,
      '',
      '## Executive summary',
      'This report evaluates task delivery, rework resolution, skill fit, and cross-project contribution across all included projects for salary increase consideration.',
      '',
      '## Included project datasets',
      ...ctx.includedProjects.map(
        (p) =>
          `- **${p}** (${ctx.tasks.filter((t) => !t.isPersonal && t.projectId === p).length} total tasks)`,
      ),
      '',
      '## Team member appraisal & merit adjustment matrix',
      ...ctx.salaryRows.map((r) =>
        [
          `### ${r.member.name} — ${r.profile.role}`,
          `- **Contributing projects:** ${r.projects.join(', ') || 'Cross-functional advisory'}`,
          `- **Task throughput:** ${r.tasks.length} evaluated tasks (${r.finished} done, ${r.inProgress} in progress, ${r.inReview} in review, ${r.todo} to do)`,
          `- **Quality & rework audit:** ${r.rework} rework chains (${r.reworkRate}% rework rate)`,
          `- **AI capability & skill fit:** ${r.member.skillFit}%`,
          `- **Recommended salary increase:** **+${r.recommendedIncrease}%** (${r.profile.tier})`,
          `- **Performance rationale:** ${r.profile.justification}`,
          '',
        ].join('\n'),
      ),
      '## Budget & compensation summary',
      `- **Average recommended increase:** +${avg}%`,
      '',
    ].join('\n'),
  };
}

function texDocument(title: string, author: string, body: string[]): string {
  return [
    '\\documentclass[11pt]{article}',
    '\\usepackage{booktabs}',
    '\\usepackage{geometry}',
    '\\geometry{a4paper, margin=1in}',
    `\\title{${title}}`,
    `\\author{${author}}`,
    `\\date{${STAMP()}}`,
    '',
    '\\begin{document}',
    '\\maketitle',
    '',
    ...body,
    '',
    '\\end{document}',
    '',
  ].join('\n');
}

function texTaskTable(tasks: Task[]): string {
  if (tasks.length === 0) return 'No tasks in scope.';
  return [
    '\\begin{tabular}{lllp{6cm}}',
    '\\toprule',
    '\\textbf{Task ID} & \\textbf{Project} & \\textbf{Status} & \\textbf{Title} \\\\',
    '\\midrule',
    ...tasks.map(
      (t) =>
        `${texEscape(t.id)} & ${texEscape(t.projectId)} & ${TASK_STATUS_LABEL[t.status]} & ${texEscape(t.title)} \\\\`,
    ),
    '\\bottomrule',
    '\\end{tabular}',
  ].join('\n');
}
