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
