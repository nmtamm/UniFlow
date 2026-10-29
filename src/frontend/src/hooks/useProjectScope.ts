import { createContext, useContext } from 'react';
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
}

export const ProjectScopeContext = createContext<ProjectScopeValue | null>(null);

export function useProjectScope(): ProjectScopeValue {
  const value = useContext(ProjectScopeContext);
  if (!value) throw new Error('useProjectScope must be used inside ProjectScopeProvider');
  return value;
}
