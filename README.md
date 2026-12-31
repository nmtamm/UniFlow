# CS300_Project — UniFlow

**UniFlow** is a web application that bridges real-time team communication (Discord and Telegram) with structured project management. It transforms chat conversations into actionable tasks, automates chat summarization, supports AI-powered and manual task organization, monitors deadlines proactively, and streamlines team performance reviews.

## Product Features

The following features are defined in the [Vision Document](docs/requirements/Vision_Document.pdf):

| No. | Feature | Summary | Priority |
| --- | --- | --- | --- |
| 1 | **Register** | Allows a user (Member or Manager) to create a new UniFlow account with a unique username, full name, and password. | High |
| 2 | **Log In** | Authenticates existing users with their username and password to grant access to UniFlow. | High |
| 3 | **Update Full Name** | Allows logged-in users to update their display full name in the Account tab. | High |
| 4 | **Update Password** | Allows users to change their password after validating their current password. | High |
| 5 | **Forget Password** | Supports password recovery for users who have forgotten their login credentials. | High |
| 6 | **Delete Account** | Allows users to permanently delete their UniFlow account after confirming their username and password. | High |
| 7 | **Add a Project** | Enables Managers to create a project by connecting a Discord server or Telegram group and assigning member roles. | High |
| 8 | **Add API key** | Allows Managers to add a Google AI Studio API key to bypass UniFlow AI quota limitations. | High |
| 9 | **Adjust Project Settings** | Enables Managers to configure Auto Extract, Auto Summarize, extraction/summarization intervals, LLM cooldown, and task reminder intervals. | High |
| 10 | **Add Project Members** | Allows Managers to invite and add new members from the connected Discord server or Telegram group to an existing project. | High |
| 11 | **Remove Project Members** | Allows Managers to remove members from a project. | High |
| 12 | **Delete Project** | Enables Managers to permanently delete a project by confirming its exact project name. | High |
| 13 | **Add Project's Sprints** | Allows Managers to create project sprints with a name, start date, end date, and optional description. | High |
| 14 | **Add Project's Purposes** | Allows Managers to create project purposes for organizing tasks. | High |
| 15 | **Organize Tasks** | Enables Managers to partition backlog tasks into sprints and purposes either automatically via AI (LLM) or manually. | High |
| 16 | **Manual Task Assignment** | Allows Managers to manually create tasks with attached documents/links, assign them to members, and handle member approval. | High |
| 17 | **Personal Task Creation** | Allows Members and Managers to create personal tasks in To Do status to track their own work. | High |
| 18 | **Edit & Delete Task** | Allows updating task sprint, purpose, and attachments, as well as deleting pending-accept official tasks or personal tasks. | High |
| 19 | **Progress Tracking** | Provides a task board with four workflow columns (`To Do`, `On Going`, `Rework`, `Done`), grouping by Sprint or Purpose, and filtering by Assignee, Status, or Sprint. | High |
| 20 | **Task's Status Update** | Allows users to transition tasks across lifecycle states (e.g., `To Do` to `On Going` to `In Review`). | High |
| 21 | **Review & Rework Management** | Allows Managers (and Members for personal tasks) to approve `In Review` tasks to `Done` or request rework via parent-child tasks. | High |
| 22 | **Intelligent Chat Summarization** | Uses an LLM pipeline to generate concise, structured summaries of recent chat logs without modifying original messages. | High |
| 23 | **Task Extraction** | Uses an LLM to extract candidate tasks, assignees, due dates, and documents from chat messages for Manager and Member approval. | High |
| 24 | **Proactive Notification** | Sends reminders for unsubmitted or `In Review` tasks in UniFlow and via UniFlow bots on Discord or Telegram. | High |
| 25 | **Performance Review** | Supports end-to-end review cycles with quantitative metrics, peer feedback, optional LLM-generated summaries, and report export (Markdown, PDF, DOCX). | High |
| 26 | **In-Chat Command Execution** | Allows users to invoke core UniFlow features directly in Discord or Telegram using slash commands (e.g., `/tasks`, `/summarize`, `/report`). | High |

To run this project, you have to run through these steps, one by one

## Set Up and Guidelines:

### Step 0: Prepare database
Read and follow guidelines in [Database Implement Guidelines](src/database/README.md)

### Step 1: Create internal network between two dockers
```bash
docker network create uniflow-network
```

### Step 2: Run Telegram Bot Server
Read and follow guidelines in [Telegram Bot Server Guidelines](src/telegram_server/README.md)

### Step 3: Run backend
Read and follow guidelines in [Backend Guidelines](src/backend/README.md)

### Step 4: Run frontend
Read and follow guidelines in [Frontend Guidelines](src/frontend/README.md)

## Automated Unit Testing Agent

Run backend (`unittest` + `coverage.py`), Telegram server (`unittest` + `coverage.py`), and frontend (`vitest` + `@vitest/coverage-v8`) unit tests directly on your local machine from a single command (no Docker or `act` required), producing unified Pass/Fail and Statement/Method/Branch coverage reports.

### Prerequisites
- **Backend / Telegram:** Python virtual environment (`.venv` at repo root or `src/backend/.venv`) with `coverage` installed (`pip install coverage`).
- **Frontend:** Node.js dependencies installed in `src/frontend` (`npm ci` or `npm install` inside `src/frontend`).

### Running Cross-Platform

#### Windows (PowerShell)
```powershell
# Run all Backend, Telegram Server, and Frontend unit tests + coverage
.\.venv\Scripts\python.exe src\scripts\unit_testing_agent.py --all

# Run a specific component suite + coverage
.\.venv\Scripts\python.exe src\scripts\unit_testing_agent.py --component performance-review

# Run only backend, telegram, or frontend target without coverage
.\.venv\Scripts\python.exe src\scripts\unit_testing_agent.py --component auth-account --target backend --no-coverage
```

#### Linux / macOS (bash / zsh)
```bash
# Run all Backend, Telegram Server, and Frontend unit tests + coverage
./.venv/bin/python src/scripts/unit_testing_agent.py --all

# Run a specific component suite + coverage
./.venv/bin/python src/scripts/unit_testing_agent.py --component performance-review

# Run only backend, telegram, or frontend target without coverage
./.venv/bin/python src/scripts/unit_testing_agent.py --component auth-account --target backend --no-coverage
```
*(You can also run `./src/scripts/unit_testing_agent.py --all` directly on Linux/macOS if your active Python environment has `coverage` installed.)*

### CLI Options
- `--all`: Shorthand for `--component all` (runs all Backend unit tests excluding `test_system_review_rework.py`, all Telegram Server tests, and all Frontend unit tests excluding `inbox.live.test.ts`).
- `--component <name>`: Supported components:
  - `auth-account`
  - `add-project`
  - `ai-summary` (default)
  - `extract-task`
  - `task-board`
  - `performance-review`
  - `notifications`
  - `inchat-commands`
  - `project-settings`
  - `calendar`
  - `all`
- `--target {all,backend,telegram,frontend}`: Run only a specific test target (default: `all`).
- `--no-coverage`: Skip coverage collection for faster test-only runs.
- `--report-dir <path>`: Custom output directory (default: `reports/unit-tests/`).

Reports are written to `reports/unit-tests/` (`unit-test-report.json`, `unit-test-report.md`, `backend-htmlcov/index.html`, `telegram-htmlcov/index.html`, and `frontend-coverage/index.html`).

## Automated System Testing Agent

Run Cypress system tests from one command. The agent discovers `*.cy.js` files recursively under `src/e2e/tests`, starts dedicated frontend and backend services, reports results per spec, and collects coverage by default. It stops its own services after the run without stopping existing services.

### Prerequisites

- Install Python, Node.js, Docker, the frontend dependencies (`npm ci` in `src/frontend`), and the Cypress dependencies (`npm ci` followed by `npx cypress install` in `src/e2e`).
- Configure `src/backend/.env` and bootstrap the ephemeral `local-mssql` SQL Server container (keeps any remote/Tailscale `src/backend/.env` untouched):
  ```bash
  docker build -t backend src/backend
  python3 src/scripts/init_local_mssql.py
  # Optional flags: --no-host-port (skip binding 127.0.0.1:1433), --reset, --teardown
  ```
- For coverage, the `backend` image needs `coverage.py` with `--save-signal` and function-level JSON support (included in `src/backend/requirements.txt`).
- Some tests also require configured live AI or messaging integrations.

**Warning:** Use the disposable `local-mssql` test database, not production data. Tests create, change, and delete isolated test fixtures during execution. Starting another backend also starts its background workers and may connect to configured integrations. Do not run multiple suites concurrently against the same database. Interrupted runs may leave test data behind.

### Running cross-platform

From the repository root, use `python3` on Linux/macOS:

```bash
# Run all specs with per-worker isolated DBs and deterministic external stubs
python3 src/scripts/system_testing_agent.py --all --workers 4 --isolate-db --mock-external

# List specs or run a single spec
python3 src/scripts/system_testing_agent.py --list
python3 src/scripts/system_testing_agent.py --component ai-summary

# Re-run only failed/incomplete specs from checkpoints
python3 src/scripts/system_testing_agent.py --all --rerun-failed --workers 4

# Run sharded CI slices (with dynamic timings) and merge shard reports
python3 src/scripts/system_testing_agent.py --all --shard 1/4 --timings-file reports/system-tests/spec-timings.json --report-dir reports/shard-1
python3 src/scripts/system_testing_agent.py --all --merge-reports reports/shard-* --report-dir reports/system-tests

# Skip coverage reporting
python3 src/scripts/system_testing_agent.py --all --no-coverage
```

On Windows PowerShell, use `python` in place of `python3`.

### CLI options

- `--all`: Run all discovered specs. This is equivalent to `--component all` and cannot be combined with `--component`.
- `--component <name>`: Run one or more comma-separated specs, using paths relative to `src/e2e/tests` without the `.cy.js` suffix. The default is `all`. Current names are `add-api-key`, `add-project`, `add-project-members`, `add-project-purposes`, `add-project-sprints`, `ai-summary`, `auto-division`, `delete-account`, `delete-project`, `edit-task-detail-and-delete-task`, `extract-task`, `forget-password`, `inchat-commands`, `login`, `manual-task-assignment`, `non-functional`, `performance-review`, `personal-task-creation`, `proactive-notification`, `progress-tracking`, `project-settings`, `register`, `remove-project-members`, `review-rework-management`, `task-status-update`, `update-full-name`, and `update-password`.
- `--list`: List discovered component names without running tests.
- `--browser <name>`: Select an installed Cypress browser; the default is headless `electron`.
- `--workers <n>`: Parallel spec workers; each worker gets an isolated backend container (default `1`; recommended `4-6` on multi-core hosts).
- `--retries <n>`: Auto-retries per spec on infrastructure/timeout failure, recycling unhealthy backend containers (default `2`).
- `--test-retries <n>`: Cypress per-test retries in run mode (default `1`; `0` to disable).
- `--retry-backoff <sec>`: Seconds to wait before retrying a crashed/timed-out spec (default `3.0`).
- `--spec-timeout <sec>`: Per-spec wall-clock timeout in seconds (default `600`).
- `--stall-timeout <sec>`: Kill and retry a spec after this many seconds with no meaningful output (default `180`; `0` to disable).
- `--resume` / `--rerun-failed`: Skip already-passed specs in `<report-dir>/.checkpoint` and re-run failed or incomplete specs.
- `--shard <K/N>`: Run 1-indexed duration-balanced shard `K` of `N` (e.g. `1/4`).
- `--timings-file <path>`: Optional JSON map of component -> seconds (e.g. `spec-timings.json`) for dynamic shard balancing.
- `--isolate-db`: Provision an isolated `UniFlowDB_wN_*` database per worker on `local-mssql` and drop it on exit.
- `--mock-external`: Start a deterministic local stub server for Gemini AI, Backblaze B2/S3, and Discord messages/members instead of calling live external APIs.
- `--merge-reports <paths...>`: Merge shard report/checkpoint directories into `--report-dir` without running Cypress.
- `--no-coverage`: Run the managed services without coverage reporting.
- `--existing-services`: Use already-running services instead of starting dedicated ones. By default, Cypress uses the frontend on port 5173 and the backend on port 8000; set `BACKEND_CONTAINER` if the Docker container is not named `backendcontainer` or `mycontainer`.
- `--report-dir <path>`: Set the report directory; the default is `reports/system-tests/`.
- `-h`, `--help`: Show the available options.

With `--existing-services`, use `--no-coverage` for normally started services. To collect coverage instead, start the frontend with `VITE_COVERAGE=true` and run the backend container with `python -m coverage run --branch --source=app --save-signal=USR2 --data-file=/tmp/uniflow-system-coverage -m app.main`. The agent snapshots backend coverage without restarting that container.

### Reports, CI/CD secrets, and exit status

The report directory contains `system-test-report.json`, `system-test-report.md`, `junit.xml`, `spec-timings.json`, and per-spec logs under `logs/<spec>.log`. When coverage is collected, it also contains `backend-coverage.json` and `frontend-coverage/`, including `index.html` and `coverage-summary.json`. Backend function coverage counts functions with at least one executed body statement. Backend coverage includes startup and all requests since the backend process started; frontend coverage includes only instrumented modules loaded during the run. API-only specs that do not load the frontend can be run with `--no-coverage`.

In GitHub Actions (`.github/workflows/build.yml`):
- **Both `push` to `main` and `pull_request`** run `--mock-external` by default so CI executes deterministically with zero required GitHub Repository Secrets.
- **`workflow_dispatch` with `live_external=true`** runs **live** Gemini AI, Backblaze B2, and Discord APIs using Repository Secrets (**Settings → Secrets and variables → Actions**):
  - **Required for live AI & attachment tests:** `GEMINI_API_KEY_1`..`GEMINI_API_KEY_10` (or `GEMINI_API_KEY`), `BACKBLAZE_B2_ENDPOINT`, `BACKBLAZE_B2_ACCOUNT_ID`, `BACKBLAZE_B2_APPLICATION_KEY`, `BACKBLAZE_B2_BUCKET_NAME`, `DISCORD_BOT_TOKEN`.
  - **Optional (ephemeral defaults generated in CI if omitted):** `MSSQL_SA_PASSWORD`, `AUTH_SECRET`, `PROJECT_AI_KEY_ENCRYPTION_KEY`, `PROJECT_AI_KEY_HMAC_KEY`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `TELEGRAM_BOT_TOKEN`.
- Passing merged runs cache `spec-timings.json` via `actions/cache` for dynamic shard balancing on subsequent runs.

The agent exits nonzero when tests fail, a spec does not run, the runner fails, or requested coverage is missing. It does not enforce a coverage percentage threshold.

## How to run build.yml before pushing to Github

Use `act` to simulate the GitHub Actions CI/CD pipeline locally inside Docker before pushing to GitHub (to run unit tests and measure coverage directly without Docker or `act`, use the **Automated Unit Testing Agent** section below).

### For Windows:

First download act using winget (if you did not install)
```bash
winget install nektos.act
```

Remember to reload terminal before running
```bash
act push
```

### For Linux/Ubuntu:
First download act (if you did not install)
```bash
curl -s https://raw.githubusercontent.com/nektos/act/master/install.sh | sudo bash
```

If your folder path has space, run this:
```bash
ln -s "your-repository-path" ~/your-repository
cd ~/your-repository
```

Remember to reload terminal before running
```bash
sudo ./bin/act push
```

### For macOS:
First download act using Homebrew (if you did not install)
```bash
brew install act
```

Remember to reload terminal before running
```bash
act push
```

## Build with GitHub Actions

**Build UniFlow** runs on pushes to `main` and on pull requests targeting `main`.
Once the workflow is on `main`, you can also start it from **Actions → Build UniFlow → Run workflow**.

Open the run summary and download the files under **Artifacts**.

- `uniflow-frontend` contains the Vite bundle. The build checks TypeScript before bundling.
- `uniflow-backend` and `uniflow-telegram_server` contain Docker image archives tagged with the build commit SHA. The archives are kept for seven days.
- `unit-test-reports` contains the unified JSON/Markdown test summary and Backend/Frontend HTML code coverage reports produced by `unit_testing_agent.py`. The archive is kept for seven days.

Extract the downloaded Docker artifact ZIPs, then load the images locally.

```bash
docker load --input uniflow-backend.tar.gz
docker load --input uniflow-telegram_server.tar.gz
```

Use the component setup guides above for runtime configuration and database setup.

