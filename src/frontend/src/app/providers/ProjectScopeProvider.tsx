import { useQuery } from '@tanstack/react-query';
import { useMemo, useState, type ReactNode } from 'react';
import { ProjectScopeContext } from '@/hooks/useProjectScope';
import { api, queryKeys } from '@/services/api';
import type { ProjectScope } from '@/types';

export function ProjectScopeProvider({ children }: { children: ReactNode }) {
  const { data: projects = [] } = useQuery({
    queryKey: queryKeys.projects,
    queryFn: api.projects.listProjects,
  });
  const [chosen, setScope] = useState<ProjectScope | null>(null);

  const value = useMemo(() => {
    // Default to the first project; fall back to it if the chosen one disappears.
    const valid = chosen === 'ALL' || projects.some((p) => p.id === chosen);
    const scope: ProjectScope = valid && chosen ? chosen : (projects[0]?.id ?? 'ALL');
    const isAll = scope === 'ALL';
    const activeProject = isAll ? null : (projects.find((p) => p.id === scope) ?? null);
    return {
      scope,
      setScope,
      isAll,
      activeProject,
      projectIds: isAll ? projects.map((p) => p.id) : [scope],
      projects,
      label: isAll ? 'All Projects' : scope,
    };
  }, [chosen, projects]);

  return <ProjectScopeContext.Provider value={value}>{children}</ProjectScopeContext.Provider>;
}
