import { Navigate, type RouteObject } from 'react-router-dom';
import { AccountPage } from '@/pages/Account/AccountPage';
import { AuthPage } from '@/pages/Auth/AuthPage';
import { DashboardPage } from '@/pages/Dashboard/DashboardPage';
import { ExtractionPage } from '@/pages/Extraction/ExtractionPage';
import { ManageTaskPage } from '@/pages/ManageTask/ManageTaskPage';
import { NotificationsPage } from '@/pages/Notifications/NotificationsPage';
import { PerformanceReviewPage } from '@/pages/PerformanceReview/PerformanceReviewPage';
import { ProjectSettingsPage } from '@/pages/ProjectSettings/ProjectSettingsPage';
import { SummaryPage } from '@/pages/Summary/SummaryPage';
import { TasksPage } from '@/pages/Tasks/TasksPage';
import { AppShell } from '../layouts/AppShell';
import { RequireAuth } from './RequireAuth';
import { RequireManager } from './RequireManager';
import { RequireProject } from './RequireProject';

export const routes: RouteObject[] = [
  { path: '/', element: <Navigate to="/dashboard" replace /> },
  { path: '/login', element: <AuthPage mode="login" /> },
  { path: '/register', element: <AuthPage mode="register" /> },
  {
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { path: '/dashboard', element: <DashboardPage /> },
      {
        path: '/extraction',
        element: (
          <RequireManager>
            <ExtractionPage />
          </RequireManager>
        ),
      },
      {
        path: '/tasks',
        element: (
          <RequireProject title="Task board">
            <TasksPage />
          </RequireProject>
        ),
      },
      {
        path: '/performance-review',
        element: (
          <RequireProject title="Performance review">
            <PerformanceReviewPage />
          </RequireProject>
        ),
      },
      {
        path: '/summary',
        element: (
          <RequireProject title="AI summary">
            <SummaryPage />
          </RequireProject>
        ),
      },
      { path: '/notifications', element: <NotificationsPage /> },
      { path: '/manage/:taskId', element: <ManageTaskPage /> },
      { path: '/account', element: <AccountPage /> },
      {
        path: '/project-settings',
        element: (
          <RequireManager>
            <ProjectSettingsPage />
          </RequireManager>
        ),
      },
    ],
  },
  { path: '*', element: <Navigate to="/dashboard" replace /> },
];
