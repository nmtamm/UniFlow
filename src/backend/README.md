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

## Test database connection:
For Windows, run:
```bash
Invoke-RestMethod -Method Get -Uri "http://localhost:8000/api/test-database"  
```
For macOS/Linux, run:
```bash
curl "http://localhost:8000/api/test-database"  
```
