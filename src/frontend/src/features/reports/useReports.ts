import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { useMembers } from '@/hooks/useWorkspace';
import { api, queryKeys } from '@/services/api';
import type { ExportFormat, ProjectId, ReportModule } from '@/types';
import { downloadText } from '@/utils/download';
import { buildReportExport, computeSalaryReview } from './logic';

/** State shared by the Reports page's top bar and body. */
export function useReports() {
  const { role, member } = useRole();
  const user_id = member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { isAll, activeProject, projects, scope } = useProjectScope(user_id);
  const showToast = useToast();
  const { data: members = [] } = useMembers();
  const { data: tasks = [] } = useQuery({
    queryKey: queryKeys.tasks,
    queryFn: () => api.tasks.listTasks(user_id, Number(scope)),
  });
  const { data: profiles = [] } = useQuery({
    queryKey: queryKeys.salaryProfiles,
    queryFn: api.reports.listSalaryProfiles,
  });
  const { data: snapshots = [] } = useQuery({
    queryKey: queryKeys.snapshots,
    queryFn: api.reports.listSnapshots,
  });

  const [chosen, setChosen] = useState<ReportModule>('velocity');
  const [included, setIncluded] = useState<ProjectId[] | null>(null);

  // The salary review only exists in the All projects view, and is the only module there.
  const module: ReportModule = isAll ? 'salary' : chosen === 'salary' ? 'velocity' : chosen;
  const includedProjects = included ?? projects.map((p) => p.id);
  const salaryRows = useMemo(
    () => computeSalaryReview(tasks, members, profiles, includedProjects),
    [tasks, members, profiles, includedProjects],
  );

  const selectModule = (next: ReportModule) => {
    if (isAll && next !== 'salary') {
      showToast(
        'Only the salary review report can be viewed and exported in All projects view.',
        'warn',
      );
      return;
    }
    if (!isAll && next === 'salary') {
      showToast('The salary review report is exclusive to the All projects view.', 'warn');
      return;
    }
    setChosen(next);
  };

  const toggleProject = (id: ProjectId) => {
    if (includedProjects.includes(id)) {
      if (includedProjects.length === 1) {
        showToast('At least one project must be included in the salary review report.', 'warn');
        return;
      }
      setIncluded(includedProjects.filter((p) => p !== id));
    } else {
      setIncluded([...includedProjects, id]);
    }
  };

  const exportReport = (format: ExportFormat) => {
    const file = buildReportExport({
      module,
      format,
      role,
      member,
      projectName: activeProject?.name ?? 'All_Projects',
      projectId: activeProject?.id ?? null,
      tasks,
      salaryRows,
      includedProjects,
    });
    downloadText(file.fileName, file.content, format);
    showToast(`Downloaded report: ${file.fileName}`, 'success');
  };

  return {
    module,
    selectModule,
    includedProjects,
    toggleProject,
    salaryRows,
    tasks,
    snapshots,
    exportReport,
  };
}

export type ReportState = ReturnType<typeof useReports>;
