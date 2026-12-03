# UniFlow front-end

Stack: React + TypeScript (Vite), React Router, TanStack Query, plain CSS with theme variables, Vitest.

The frontend uses the same API client for local mock data and the FastAPI server.

## Setup

Requires Node 20.19 or newer (`.nvmrc` pins 22).

```bash
cd src/frontend
npm install
cp .env.example .env.local
npm run dev          # http://localhost:5173
```

| Command                           | What it does                                         |
| --------------------------------- | ---------------------------------------------------- |
| `npm run dev`                     | Dev server with hot reload                           |
| `npm run build`                   | Type-check and build to `dist/`                      |
| `npm run preview`                 | Serve the built `dist/`                              |
| `npm run lint`                    | ESLint, including the architecture rules below       |
| `npm run format` / `format:check` | Prettier                                             |
| `npm test`                        | Vitest, once (`npm run test:watch` to keep watching) |
| `npm run check`                   | Type-check, lint, format check and tests together    |

### Task Board and Organize tasks

Set `VITE_AUTO_DIVISION` in `.env.local` and run `npm run dev` in either mode.

| Value | API source | How to sign in |
| --- | --- | --- |
| `false` (default when unset in development) | Mock data in the browser. Changes reset when the page reloads. | Use `manager` or `member` with password `demo-password`. |
| `true` | FastAPI at `VITE_API_BASE_URL`. | Start the backend and use an account that belongs to a project. |

Restart Vite after changing `.env.local`. Open `http://localhost:5173/tasks` and use **Organize tasks** as a project manager. In the mock, **UniFlow Release** has existing Sprint and Purpose suggestions to review.

In backend mode, **Get suggestions** uses the Gemini configuration on the server. The current backend still simulates applying AI proposals in memory while its SQL write is pending. See the [Task Board API contract](../../prepared_docs/api-contract/task-board-api-contract.md#project-data-and-task-organization) for the backend routes.

## Folder structure

```
frontend/
├── public/                     Static files served as-is
└── src/
    ├── main.tsx                Entry point: loads the theme and renders <App />
    ├── app/                    Router, providers, layouts
    │   ├── App.tsx             Router + global providers
    │   ├── router/             Routes and the RequireAuth guard
    │   ├── providers/          Session, project scope, toasts, app-wide dialogs
    │   └── layouts/            AppShell: sidebar, mobile menu, page outlet
    ├── pages/
    │   ├── Auth/               Login / register, logged-out screen
    │   ├── Dashboard/          Overview + calendar
    │   ├── Extraction/         Fetch chat -> AI summary -> extracted tasks -> AI task division
    │   ├── Tasks/              Board: To Do, On Going, In Review, Done
    │   └── Reports/            Tabs: velocity, rework, workload, risk, digest, salary
    ├── features/               Each exports its public parts from index.ts
    │   ├── auth/               Login, register, demo sign-in
    │   ├── projects/           Project switcher, add project via Discord/Telegram, role confirmation
    │   ├── extraction/         Fetch messages, summaries, extracted task review, AI summary and task division dialogs
    │   ├── tasks/              Task board, task cards, rework, sprints, new task dialog
    │   ├── calendar/           Deadline calendar and day details
    │   ├── reports/            Report modules, salary review, Markdown/CSV/LaTeX export
    │   └── notifications/      Inbox, notifications drawer, inactivity check-in prompt, sidebar monitor card
    ├── components/
    │   ├── ui/                 Button, Tag, Avatar, Panel, StatTile, Segmented, StepTabs, Icon, Toasts
    │   ├── layout/             Sidebar, Topbar
    │   └── modals/             Modal, Drawer base components
    ├── services/
    │   ├── api/                API client: the only place that calls the backend
    │   └── mock/               Sample data until the backend exists
    ├── hooks/                  Shared hooks: useRole, useSession, useProjectScope, useModals, useToast
    ├── types/                  Shared TypeScript types
    ├── utils/                  Pure helpers: dates, task status, downloads
    ├── styles/                 Theme tokens: clay theme from UI_prototype_v1.html
    ├── assets/
    │   ├── images/
    │   └── fonts/
    └── test/                   Test setup and shared test helpers
```

## Where things live

- **Data.** Pages and features read and change data through TanStack Query hooks that call `api.*` from `@/services/api`. Query keys are in `services/api/queryKeys.ts`, so a change in one feature refreshes the others (for example, moving a task updates the calendar). To connect the backend, replace the function bodies in `services/api/*.ts` with HTTP calls and keep their signatures.
- **Role and scope.** `useRole()` says whether the signed-in person is a manager or a member. `useProjectScope()` gives the active project or the "All projects" view. Both are set up in `app/providers`.
- **Dialogs opened from several places** (AI summary, check-in, task division, add project, notifications drawer) are opened with `useModals().openModal(...)` and rendered by `app/providers/ModalsProvider.tsx`. Dialogs used in one place stay inside their feature.
- **Reminders (UC 2.13).** `features/notifications/useNotifications.ts` polls the pending reminders every minute; `useCheckInPrompt()`, mounted once in `AppShell`, raises the prompt when reminders are found. Member reminders cover assigned `pending-accept`, `to-do` and `on-going` tasks; managers also see project tasks in `in-review`. Selecting **View tasks** marks all of the current user's project reminders as read before navigating to the task board. Project managers set the cadence (minute-accurate, at least 30 minutes, 1 day by default) in `ReminderSettings.tsx`. The client lives in `services/api/reminders.ts` and follows `prepared_docs/api-contract/proactive-notification-api-contract.md`; while `VITE_PROACTIVE_API` is off it runs `reminders.mock.ts`, which answers the same shapes.
- **Pure logic** (board filtering, grouping, visibility rules, report figures and exports) is in each feature's `logic.ts`, next to its tests.

## Rules

- Pages stay thin and compose features.
- Only `services/api` talks to the backend.
- A feature never imports another feature's internals. Shared things go to `components/`, `hooks/`, `utils/` or `types/`.
- Use theme tokens from `styles/` instead of raw colors.
- Manager vs member differences are handled with a shared role hook/guard, not duplicated pages.

ESLint enforces the second and third rules: importing `@/features/<name>/<file>` or `@/services/mock` from outside `services/api` is an error.
