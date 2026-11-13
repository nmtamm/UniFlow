# UniFlow Backend Setup and Guidelines

## AI Summary REST API

The API contract, integration interfaces, and test instructions are documented in
[`docs/api-contract/summary-api-contract.md`](../../docs/api-contract/summary-api-contract.md).
Message ingestion and AI inference are separate integrations.

## Extract Task REST API

`POST /api/extract` returns task candidates for manager review. See the
[extraction API contract](../../docs/api-contract/extraction-api-contract.md)
for request/response schemas, the integration boundary, and test instructions.

## Build Docker Image
```bash
docker build -t backend .
```

## Run With a Container Name:
```bash
docker run --rm -it --name backendcontainer -p 8000:8000 -v path-to-your-root-folder\backend:/app backend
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
