import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useRole } from '@/hooks/useRole';

/** Screens only a project's manager may open; members are sent to the dashboard. */
export function RequireManager({ children }: { children: ReactNode }) {
  const { isManager } = useRole();
  if (!isManager) return <Navigate to="/dashboard" replace />;
  return children;
}
