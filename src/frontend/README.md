# UniFlow front-end

Stack: React + TypeScript (Vite), React Router, TanStack Query, plain CSS with theme variables, Vitest.

The UI follows `docs/analysis and design/UI_prototype_v1.html`. There is no backend yet: `services/api` serves sample data from `services/mock`, held in memory, so changes reset when the page reloads.

## Setup

Requires Node 20.19 or newer (`.nvmrc` pins 22).

```bash
cd frontend
npm install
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

Sign in with the **Manager (Minh Tam)** or **Member (Tuan Anh)** demo buttons, or with any team email from `src/services/mock/data.ts` and any password. The demo treats 17 Oct 2026 as today, to match the sample data (`DEMO_TODAY` in `src/utils/date.ts`).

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
    │   └── notifications/      Notifications drawer, activity check-in, sidebar monitor card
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
- **Pure logic** (board filtering, grouping, visibility rules, report figures and exports) is in each feature's `logic.ts`, next to its tests.

## Rules

- Pages stay thin and compose features.
- Only `services/api` talks to the backend.
- A feature never imports another feature's internals. Shared things go to `components/`, `hooks/`, `utils/` or `types/`.
- Use theme tokens from `styles/` instead of raw colors.
- Manager vs member differences are handled with a shared role hook/guard, not duplicated pages.

ESLint enforces the second and third rules: importing `@/features/<name>/<file>` or `@/services/mock` from outside `services/api` is an error.
