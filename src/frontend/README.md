# UniFlow front-end

Stack: React + TypeScript (Vite), React Router, TanStack Query, plain CSS with theme variables, Vitest.

The frontend always uses FastAPI. Unit test fixtures and isolated HTTP transports live under src/test/fixtures and src/test.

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

The exported HTML files in prepared_docs/ui-prototype are historical course deliverables and remain unchanged. The live frontend has no demo build mode. API requests go to the configured VITE_API_BASE_URL or, when unset, same-origin /api (Vite dev/preview proxy to localhost:8000). For production without the base URL, configure a reverse proxy for /api.

**Organize tasks** uses the Sprint and Purpose proposal APIs configured for the app. **Get suggestions** uses Gemini on the backend. Until SQL persistence is available, Apply validates the proposal and leaves the draft available for review. Drafts are kept in memory until the backend restarts. See the [Task Board API contract](../../prepared_docs/api-contract/task-board-api-contract.md#project-data-and-task-organization).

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
    │   ├── auth/               Login, register
    │   ├── projects/           Project switcher, add project via Discord/Telegram, role confirmation
    │   ├── extraction/         Live summaries, extracted task review and task division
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
    ├── hooks/                  Shared hooks: useRole, useSession, useProjectScope, useModals, useToast
    ├── types/                  Shared TypeScript types
    ├── utils/                  Pure helpers: dates, task status, downloads
    ├── styles/                 Theme tokens: clay theme from UI_prototype_v1.html
    ├── assets/
    │   ├── images/
    │   └── fonts/
    └── test/                   Test setup, shared helpers and isolated fixtures
```

## Where things live

- **Data.** Pages and features read and change data through TanStack Query hooks that call `api.*` from `@/services/api`. Query keys are in `services/api/queryKeys.ts`, so a change in one feature refreshes the others (for example, moving a task updates the calendar). These implementations must not substitute mock data when the backend is unavailable.
- **Role and scope.** `useRole()` says whether the signed-in person is a manager or a member. `useProjectScope()` gives the active project, the "All projects" view or the "Invitations" view. Invitations covers no project: Notifications lists only project invitations there, and screens that need a project are wrapped in `RequireProject`. Both are set up in `app/providers`.
- **Dialogs opened from several places** (check-in, task division, add project, notifications drawer) are opened with `useModals().openModal(...)` and rendered by `app/providers/ModalsProvider.tsx`. Dialogs used in one place stay inside their feature.
- **Reminders (UC 2.13).** `features/notifications/useNotifications.ts` polls the pending reminders every minute; `useCheckInPrompt()`, mounted once in `AppShell`, raises the prompt when reminders are found. Member reminders cover assigned `pending-accept`, `to-do` and `on-going` tasks; managers also see project tasks in `in-review`. Selecting **View tasks** marks all of the current user's project reminders as read before navigating to the task board. Project managers set the cadence (minute-accurate, at least 30 minutes, 1 day by default) in `ReminderSettings.tsx`. The client lives in `services/api/reminders.ts` and follows `prepared_docs/api-contract/proactive-notification-api-contract.md`.
- **Pure logic** (board filtering, grouping, visibility rules, report figures and exports) is in each feature's `logic.ts`, next to its tests.

## Rules

- Pages stay thin and compose features.
- Only `services/api` talks to the backend.
- A feature never imports another feature's internals. Shared things go to `components/`, `hooks/`, `utils/` or `types/`.
- Use theme tokens from `styles/` instead of raw colors.
- Manager vs member differences are handled with a shared role hook/guard, not duplicated pages.

ESLint enforces feature boundaries and forbids importing test fixtures into production modules. Tests can install isolated HTTP adapters explicitly.

## Archived prototype

The previously exported standalone HTML prototypes remain in prepared_docs/ui-prototype. The legacy build script is retained for provenance, but the current frontend refuses prototype mode to avoid accidentally overwriting them with a live application bundle. Rebuild them only from a historical revision that still contains the offline backend.
