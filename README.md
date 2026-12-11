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

## Build with GitHub Actions

**Build UniFlow** runs on pushes to `main` and on pull requests targeting `main`.
Once the workflow is on `main`, you can also start it from **Actions → Build UniFlow → Run workflow**.

Open the run summary and download the files under **Artifacts**.

- `uniflow-frontend` contains the Vite bundle. The workflow uploads it before running the TypeScript check, so you can download it for preview even if the check fails.
- `uniflow-backend` and `uniflow-telegram_server` contain Docker image archives tagged with the build commit SHA. The archives are kept for seven days.

Extract the downloaded Docker artifact ZIPs, then load the images locally.

```bash
docker load --input uniflow-backend.tar.gz
docker load --input uniflow-telegram_server.tar.gz
```

Use the component setup guides above for runtime configuration and database setup.
