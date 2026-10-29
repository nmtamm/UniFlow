# UniFlow Backend Setup and Guidelines

## Build Docker Image
```bash
docker build -t myapp .
```

## Run With a Container Name:
```bash
docker run --rm -it --name mycontainer -p 8000:8000 -v path-to-your-root-folder\backend:/app myapp
```

## Copy an environment file to docker image:
Create an ```.env``` file follow the structure provided in ```.env.sample``` file

```bash
docker cp path-to-your-root-folder\backend\.env mycontainer:/app/.env
```

## Initialize Database Schema
Apply the 10 ERD tables (schema-only, 0 seed rows):
```bash
docker exec mycontainer python -m app.database.init_db
```

## Seed Mock Data (Optional)
Seed an expanded mock dataset across all 10 tables:
```bash
docker exec mycontainer python -m app.database.seed_db
```
*(Add `--clean` to wipe existing table rows and reseed from scratch).*

## Clean Database (Optional)
Wipe all data from all 10 tables and reset ID counters:
```bash
docker exec -it mycontainer python -m app.database.clean_db
```
*(Add `-f` or `--force` to skip the confirmation prompt).*

## Test database connection:
```bash
Invoke-RestMethod -Method Get -Uri "http://localhost:8000/api/test-database"  
```

---

## Local Database Development with Docker Compose (Optional)

If you want to run an isolated local MS SQL Server container without connecting to the remote server:

```bash
docker compose up -d
docker exec mycontainer python -m app.database.init_db
```

---

## Database Modules

Located in `app/database/`:
* `schema.sql`: DDL for all 10 domain tables from ERD (`User`, `Project`, `Project_Member`, `Sprint`, `Purpose`, `Task`, `Resource`, `Notification`, `Notification_User`, `Reminder`).
* `init_db.py`: Creates database and applies schema (pure DDL, no seed data).
* `seed_db.py`: Standalone expanded data seeder.
* `clean_db.py`: Standalone data cleanup utility (wipes records in safe foreign key order).
* `simulate_concurrency.py`: Simulates simultaneous button presses, lock timeouts, and deadlocks.
* `database_connection.py`: PyODBC connection module.
* `test.py`: Fast connection test script (`test_database_connection()`).
* `test_suite.py`: Comprehensive test suite testing all positive & negative constraints.
