# CS300_Project

To run this project, you have to run through these steps, one by one

## Set Up and Guidelines:
Run this to link 2 separate Docker:
```bash
docker network create uniflow-network
```

### Step 1: Run Telegram Bot Server
Read and follow guidelines in [Telegram Bot Server Guidelines](src/telegram_server/README.md)

### Step 2: Run backend
Read and follow guidelines in [Backend Guidelines](src/backend/README.md)

### Step 3: Run frontend
Read and follow guidelines in [Frontend Guidelines](src/frontend/README.md)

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

## Automated Unit Testing Agent

Run backend (`unittest` + `coverage.py`), Telegram server (`unittest` + `coverage.py`), and frontend (`vitest` + `@vitest/coverage-v8`) unit tests directly on your local machine from a single command (no Docker or `act` required), producing unified Pass/Fail and Statement/Method/Branch coverage reports.

### Prerequisites
- **Backend / Telegram:** Python virtual environment (`.venv` at repo root or `src/backend/.venv`) with `coverage` installed (`pip install coverage`).
- **Frontend:** Node.js dependencies installed in `src/frontend` (`npm ci` or `npm install` inside `src/frontend`).

### Running Cross-Platform

#### Windows (PowerShell)
```powershell
# Run all Backend, Telegram Server, and Frontend unit tests + coverage
.\.venv\Scripts\python.exe scripts/unit_testing_agent.py --all

# Run a specific component suite + coverage
.\.venv\Scripts\python.exe scripts/unit_testing_agent.py --component performance-review

# Run only backend, telegram, or frontend target without coverage
.\.venv\Scripts\python.exe scripts/unit_testing_agent.py --component auth-account --target backend --no-coverage
```

#### Linux / macOS (bash / zsh)
```bash
# Run all Backend, Telegram Server, and Frontend unit tests + coverage
./.venv/bin/python scripts/unit_testing_agent.py --all

# Run a specific component suite + coverage
./.venv/bin/python scripts/unit_testing_agent.py --component performance-review

# Run only backend, telegram, or frontend target without coverage
./.venv/bin/python scripts/unit_testing_agent.py --component auth-account --target backend --no-coverage
```
*(You can also run `./scripts/unit_testing_agent.py --all` directly on Linux/macOS if your active Python environment has `coverage` installed.)*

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

Run Cypress system tests from one command. The agent discovers `*.cy.js` files recursively under `e2e/tests`, starts dedicated frontend and backend services, reports results per spec, and collects coverage by default. It stops its own services after the run without stopping existing services.

### Prerequisites

- Install Python, Node.js, Docker, the frontend dependencies (`npm ci` in `src/frontend`), and the Cypress dependencies (`npm ci` followed by `npx cypress install` in `e2e`).
- Configure `src/backend/.env` and a SQL Server database using the backend and database setup guides above. The agent uses that configured database; it does not create one.
- Build the Docker image with `docker build -t backend src/backend` from the repository root, and create the `uniflow-network` Docker network as described above. For coverage, the image needs `coverage.py` with `--save-signal` and function-level JSON support.
- Some tests also require configured live AI or messaging integrations.

**Warning:** Use a disposable test database, not production data. Tests create, change, and delete records: the account-management spec resets the `NMTAM` password and deletes users matching `am%`. Starting another backend also starts its background workers and may connect to configured integrations. Do not run multiple suites concurrently against the same database. Interrupted runs may leave test data behind.

### Running cross-platform

From the repository root, use `python3` on Linux/macOS:

```bash
# Run all specs with coverage (also the default without --all)
python3 scripts/system_testing_agent.py --all

# List specs or run a single spec
python3 scripts/system_testing_agent.py --list
python3 scripts/system_testing_agent.py --component ai-summary

# Use a different installed browser and report directory
python3 scripts/system_testing_agent.py --browser chrome --report-dir reports/custom-system-tests

# Skip coverage reporting
python3 scripts/system_testing_agent.py --all --no-coverage
```

On Windows PowerShell, use `python` in place of `python3`.

### CLI options

- `--all`: Run all discovered specs. This is equivalent to `--component all` and cannot be combined with `--component`.
- `--component <name>`: Run one spec, using its path relative to `e2e/tests` without the `.cy.js` suffix. The default is `all`. Current names are `account-management`, `add-project`, `ai-summary`, `extract-task`, `inchat-commands`, `manual-task-creation`, `performance-review`, `proactive-notification`, `review-rework-management`, and `task-board`.
- `--list`: List discovered component names without running tests.
- `--browser <name>`: Select an installed Cypress browser; the default is headless `electron`.
- `--no-coverage`: Run the managed services without coverage reporting.
- `--existing-services`: Use already-running services instead of starting dedicated ones. By default, Cypress uses the frontend on port 5173 and the backend on port 8000; set `BACKEND_CONTAINER` if the Docker container is not named `backendcontainer` or `mycontainer`.
- `--report-dir <path>`: Set the report directory; the default is `reports/system-tests/`.
- `-h`, `--help`: Show the available options.

With `--existing-services`, use `--no-coverage` for normally started services. To collect coverage instead, start the frontend with `VITE_COVERAGE=true` and run the backend container with `python -m coverage run --branch --source=app --save-signal=USR2 --data-file=/tmp/uniflow-system-coverage -m app.main`. The agent snapshots backend coverage without restarting that container.

### Reports and exit status

The report directory contains `system-test-report.json` and `system-test-report.md`. When coverage is collected, it also contains `backend-coverage.json` and `frontend-coverage/`, including `index.html` and `coverage-summary.json`. Backend function coverage counts functions with at least one executed body statement. Backend coverage includes startup and all requests since the backend process started; frontend coverage includes only instrumented modules loaded during the run. API-only specs that do not load the frontend can be run with `--no-coverage`.

The agent exits nonzero when tests fail, a spec does not run, the runner fails, or requested coverage is missing. It does not enforce a coverage percentage threshold.
