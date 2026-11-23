# UniFlow Backend Setup and Guidelines

## Build Docker Image
```bash
docker build -t backend .
```

## Run With a Container Name:
```bash
docker run --rm -it --name backendcontainer -p 8000:8000 --network uniflow-network -v path-to-your-root-folder\backend:/app backend
```

## Copy an environment file to docker image:
Create an ```.env``` file follow the structure provided in ```.env.sample``` file

```bash
docker cp path-to-your-root-folder\backend\.env backendcontainer:/app/.env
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

## Test Backblaze B2 clickable link:
For Windows, run:
```bash
Invoke-RestMethod -Method Get -Uri "http://localhost:8000/api/telegram/messages?chat_id=-5523802673"
```

For macOS/Linux, run:
```bash
curl "http://localhost:8000/api/telegram/messages?chat_id=-5523802673"
```