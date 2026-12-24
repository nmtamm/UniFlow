import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, queryKeys } from '@/services/api';
import {
  readNavCache,
  useProjectScopeStore,
  writeNavCache,
} from '@/stores/projectScopeStore';
import type { Project, ProjectId, ProjectScope } from '@/types';

export interface ProjectScopeValue {
  scope: ProjectScope;
  setScope: (scope: ProjectScope) => void;
  isAll: boolean;
  /** The selected project, or null in the "All projects" view. */
  activeProject: Project | null;
  /** Ids of every project the current view covers. */
  projectIds: ProjectId[];
  projects: Project[];
  /** "CS300_Project" or "All Projects". */
  label: string;
  isLoading: boolean;
  isError: boolean;
  refetch: () => Promise<unknown>;
}

export function useProjectScope(user_id: number): ProjectScopeValue {
  const clean_user_id = Number(user_id);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: [...queryKeys.projects, 'visible', clean_user_id],
    queryFn: () => api.projects.listProjects(clean_user_id),
    enabled: !Number.isNaN(clean_user_id) && clean_user_id > 0,
  });
  const chosen = useProjectScopeStore((s) => s.chosenScope);
  const setScope = useProjectScopeStore((s) => s.setScope);
  const cached = !Number.isNaN(clean_user_id) && clean_user_id > 0 ? readNavCache(clean_user_id) : null;
  const projects = data ?? cached?.projects ?? [];

  const resolved = useMemo(() => {
    const preferred = chosen ?? cached?.scope ?? null;
    const valid = preferred === 'ALL' || projects.some((p) => p.id === preferred);
    const scope: ProjectScope = valid && preferred ? preferred : (projects[0]?.id ?? 'ALL');
    const isAll = scope === 'ALL';
    const activeProject = isAll ? null : (projects.find((p) => p.id === scope) ?? null);
    return {
      scope,
      setScope,
      isAll,
      activeProject,
      projectIds: isAll ? projects.map((p) => p.id) : [scope],
      projects,
      isLoading,
      isError,
      refetch,
      label: isAll ? 'All Projects' : (activeProject?.name ?? String(scope)),
    };
  }, [chosen, cached?.scope, projects, setScope, isLoading, isError, refetch]);

  useEffect(() => {
    if (data && !Number.isNaN(clean_user_id) && clean_user_id > 0) {
      writeNavCache(clean_user_id, { projects: data, scope: resolved.scope });
    }
  }, [clean_user_id, data, resolved.scope]);

  return resolved;
}
