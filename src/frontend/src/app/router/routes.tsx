import { Navigate, type RouteObject } from 'react-router-dom';
import { AuthPage } from '@/pages/Auth/AuthPage';
import { LogoutPage } from '@/pages/Auth/LogoutPage';
import { DashboardPage } from '@/pages/Dashboard/DashboardPage';
import { ExtractionPage } from '@/pages/Extraction/ExtractionPage';
import { ReportsPage } from '@/pages/Reports/ReportsPage';
import { SummaryPage } from '@/pages/Summary/SummaryPage';
import { TasksPage } from '@/pages/Tasks/TasksPage';
import { AppShell } from '../layouts/AppShell';
import { RequireAuth } from './RequireAuth';

export const routes: RouteObject[] = [
  { path: '/', element: <Navigate to="/dashboard" replace /> },
  { path: '/login', element: <AuthPage mode="login" /> },
  { path: '/register', element: <AuthPage mode="register" /> },
  { path: '/logged-out', element: <LogoutPage /> },
  {
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { path: '/dashboard', element: <DashboardPage /> },
      { path: '/extraction', element: <ExtractionPage /> },
      { path: '/tasks', element: <TasksPage /> },
      { path: '/reports', element: <ReportsPage /> },
      { path: '/summary', element: <SummaryPage /> },
    ],
  },
  { path: '*', element: <Navigate to="/dashboard" replace /> },
];
