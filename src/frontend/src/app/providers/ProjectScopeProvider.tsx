import type { ReactNode } from 'react';

/** Provides project scope context (managed by Zustand useProjectScopeStore). */
export function ProjectScopeProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
