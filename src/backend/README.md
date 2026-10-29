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
Apply the 10 ERD tables (defaults to schema-only, 0 seed rows):
```bash
docker exec mycontainer python -m app.database.init_db
```
*(Add `--seed` if you wish to insert sample development data).*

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
* `schema.sql`: DDL for all 10 domain tables from ERD (`User`, `Project`, `project_member`, `Sprint`, `Purpose`, `Task`, `Resource`, `Notification`, `Notification_User`, `Reminder`).
* `init_db.py`: Database and table creation module.
* `database_connection.py`: PyODBC connection module.
* `test.py`: Connection test script.
