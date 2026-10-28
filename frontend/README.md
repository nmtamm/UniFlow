# UniFlow front-end

Stack: React + TypeScript (Vite).

## Folder structure

```
frontend/
├── public/                     Static files served as-is
└── src/
    ├── app/                    Router, providers, layouts
    │   └── layouts/            App shell layouts
    ├── pages/
    │   ├── Auth/               Login / register
    │   ├── Dashboard/          Overview + calendar
    │   ├── Extraction/         Fetch chat -> AI summary -> extracted tasks -> AI task division
    │   ├── Tasks/              Board: Backlog, In Progress, Review, Finish
    │   └── Reports/            Tabs: digest, velocity, workload, risk, rework, salary
    ├── features/
    │   ├── auth/               Login, register, session
    │   ├── projects/           Project switcher, add project via Discord/Telegram
    │   ├── extraction/         Chat fetching, summaries, extracted tasks, task division
    │   ├── tasks/              Task board, task cards, sprints
    │   ├── calendar/           Deadline calendar
    │   ├── reports/            Report tabs and export
    │   └── notifications/      Notifications drawer, inactivity check-in
    ├── components/
    │   ├── ui/                 Button, Card, Badge, Tabs...
    │   ├── layout/             Sidebar, Topbar
    │   └── modals/             Modal, Drawer base components
    ├── services/
    │   ├── api/                API client: the only place that calls the backend
    │   └── mock/               Sample data until the backend exists
    ├── hooks/                  Shared hooks, e.g. useRole
    ├── types/                  Shared TypeScript types
    ├── utils/                  Pure helpers: dates, sorting
    ├── styles/                 Theme tokens: clay theme from UI_prototype_v1.html
    ├── assets/
    │   ├── images/
    │   └── fonts/
    └── test/                   Test setup and shared test helpers
```

## Rules

- Pages stay thin and compose features.
- Only `services/api` talks to the backend.
- A feature never imports another feature's internals. Shared things go to `components/`, `hooks/`, `utils/` or `types/`.
- Use theme tokens from `styles/` instead of raw colors.
- Manager vs member differences are handled with a shared role hook/guard, not duplicated pages.
