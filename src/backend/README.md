# UniFlow Backend Setup and Guidelines
```bash
cd backend
```

## Build Docker Image
For Windows/macOS, run:
```bash
docker build -t backend .
```

For Linux/Ubuntu, run:
```bash
sudo docker build -t backend .
```

## Run With a Container Name:
For Windows/macOS, run:
```bash
docker run --rm -it --name backendcontainer -p 8000:8000 --network uniflow-network -v .:/app backend
```

For Linux/Ubuntu, run:
```bash
sudo docker run --rm -it --name backendcontainer -p 8000:8000 --network uniflow-network -v .:/app backend
```

## Copy an environment file to docker image:
Create an ```.env``` file follow the structure provided in ```.env.sample``` file

For Windows/macOS, run:
```bash
docker cp .\.env backendcontainer:/app/.env
```

For Linux/Ubuntu:
```bash
sudo docker cp ./.env backendcontainer:/app/.env
```

## Test database connection:
For Windows, run:
```bash
Invoke-RestMethod -Method Get -Uri "http://localhost:8000/api/test-database"  
```

For macOS/Linux, run:
```bash
curl "http://localhost:8000/api/test-database"  
```

## Run backend unit tests

From the repository root, run:

```bash
cd src/backend
PYTHONPATH=. pytest -q
```

To run only the manual task creation tests:

```bash
cd src/backend
PYTHONPATH=. pytest -q tests/test_manual_task_api.py
```

To run account management unit tests:

```bash
cd src/backend
PYTHONPATH=. pytest -q tests/test_account_management.py
```

To run extract-task unit tests:

```bash
cd src/backend
PYTHONPATH=. pytest -q tests/test_extraction_*.py
```

To run review and rework management unit tests:

```bash
cd src/backend
PYTHONPATH=. pytest -q tests/test_review_rework_management.py
```

To run proactive notification unit tests:

```bash
cd src/backend
PYTHONPATH=. pytest -q tests/test_proactive_notification.py
```

To run Add Project unit and system tests:

```bash
cd src/backend
PYTHONPATH=. python -m unittest tests/test_unit_add_project.py tests/test_system_add_project.py -v
```

To run Performance Review unit and system tests:

```bash
cd src/backend
PYTHONPATH=. python -m unittest tests/test_performance_review_api.py tests/test_system_performance_review.py -v
```

To run In-Chat Command Execution unit and system tests (Discord + Telegram):

```bash
cd src/backend
PYTHONPATH=. python -m unittest tests/test_unit_inchat_commands.py tests/test_system_inchat_commands.py -v

cd src/telegram_server
PYTHONPATH=. python -m unittest tests/test_unit_telegram_commands.py -v
```

To run Browser E2E system tests (Playwright — Add Project & Performance Review):

```bash
cd e2e
npx playwright test
```
