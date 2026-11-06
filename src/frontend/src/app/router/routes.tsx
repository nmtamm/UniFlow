import { Navigate, type RouteObject } from 'react-router-dom';
import { AccountPage } from '@/pages/Account/AccountPage';
import { AuthPage } from '@/pages/Auth/AuthPage';
import { LogoutPage } from '@/pages/Auth/LogoutPage';
import { DashboardPage } from '@/pages/Dashboard/DashboardPage';
import { ExtractionPage } from '@/pages/Extraction/ExtractionPage';
import { ManageTaskPage } from '@/pages/ManageTask/ManageTaskPage';
import { NotificationsPage } from '@/pages/Notifications/NotificationsPage';
import { ReportsPage } from '@/pages/Reports/ReportsPage';
import { SummaryPage } from '@/pages/Summary/SummaryPage';
import { TasksPage } from '@/pages/Tasks/TasksPage';
import { AppShell } from '../layouts/AppShell';
import { RequireAuth } from './RequireAuth';
import { RequireManager } from './RequireManager';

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
      {
        path: '/extraction',
        element: (
          <RequireManager>
            <ExtractionPage />
          </RequireManager>
        ),
      },
      { path: '/tasks', element: <TasksPage /> },
      { path: '/reports', element: <ReportsPage /> },
      { path: '/summary', element: <SummaryPage /> },
      { path: '/notifications', element: <NotificationsPage /> },
      { path: '/manage/:taskId', element: <ManageTaskPage /> },
      { path: '/account', element: <AccountPage /> },
    ],
  },
  { path: '*', element: <Navigate to="/dashboard" replace /> },
];
