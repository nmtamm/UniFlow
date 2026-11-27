# UniFlow front-end

Stack: React + TypeScript (Vite), React Router, TanStack Query, plain CSS with theme variables, Vitest.

The frontend uses REST APIs for sign-in, projects and Task Board workflows. Some other screens still use sample data.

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

### Task Board creation

Set `VITE_API_BASE_URL` in `.env.local` to the base URL of the backend and sign in with a backend account that belongs to a project. Restart Vite or rebuild the frontend after changing the environment.

**Create task** sends both official and personal tasks to `POST /api/projects/{project_id}/tasks`. It uses JSON for web links and multipart when files are attached. The registered backend route currently rejects the frontend JSON fields `title` and `personal` and has no multipart handler. The unified request and response, including the upload requirements, are documented in the [Task Board REST contract](../../docs/api-contract/task-board-api-contract.md#tạo-task-từ-task-board).

### Local Sprint Assignment demo

From `src/frontend`, run `npm run dev:sprint-demo` and open `http://127.0.0.1:5174/tasks`. Sign in as `manager` with password `demo-password`. The `member` account uses the same demo password and can be used to check role restrictions.

- **UniFlow Release** starts with one sprint and five unassigned project tasks. Open **Assign tasks → Sprint**. Use **Manual assign** to move selected tasks into Sprint 1. Switch to **Auto assign** to review prefilled assignments and edit the proposed sprint before applying.
- Open **Assign tasks → Purpose**, choose or create a label, select tasks without a purpose, and click **Assign purpose**. On UniFlow Release, the pre-existing QA and Release readiness groups and your updated assignments appear under **Group by → Purpose**. Use **Auto assign** to preview existing and new labels (such as Access & permissions on UniFlow Release). Rename new labels, adjust assignments, and apply to create only the labels used by tasks.
- **Mobile Prototype** starts without a sprint. In **Assign tasks → Sprint**, create a sprint manually or generate a proposal from the unassigned tasks.
- In **All Projects**, the manager can plan sprints for UniFlow Release and Mobile Prototype. Design Review is available as a member project.

- On UniFlow Release, sign in as `member` to drag one of your To do cards into In progress and then In review. Reload to see the saved status. Sign in as `manager` to move it from In review to Done.

The demo uses a local mock API and keeps changes in memory across page reloads. Restart the demo server to restore the fixtures. The normal `npm run dev` command uses the configured backend.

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
    │   ├── Tasks/              Board: To do, In progress, In review, Done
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
- **Reminders (UC 2.13).** `features/notifications/useNotifications.ts` polls the pending reminders every minute; `useCheckInPrompt()`, mounted once in `AppShell`, raises the prompt by itself the first time one arrives — once per task and attempt per page load, so a reload shows a still-unanswered reminder again while moving between screens does not. A reminder is derived from the task's status, so it is keyed by `taskId` plus an `audience`: a member is reminded while a task is `to-do` / `on-going` / `rework_requested`, a manager while it is `in-review`, and a manager of the project sets the cadence (minute-accurate, at least 30 minutes, 1 day by default) in `ReminderSettings.tsx`. The client lives in `services/api/reminders.ts` and follows `prepared_docs/api-contract/proactive-notification-api-contract.md`; while `VITE_PROACTIVE_API` is off it runs `reminders.mock.ts`, which answers the same shapes.
- **Pure logic** (board filtering, grouping, visibility rules, report figures and exports) is in each feature's `logic.ts`, next to its tests.

## Rules

- Pages stay thin and compose features.
- Only `services/api` talks to the backend.
- A feature never imports another feature's internals. Shared things go to `components/`, `hooks/`, `utils/` or `types/`.
- Use theme tokens from `styles/` instead of raw colors.
- Manager vs member differences are handled with a shared role hook/guard, not duplicated pages.

ESLint enforces the second and third rules: importing `@/features/<name>/<file>` or `@/services/mock` from outside `services/api` is an error.
