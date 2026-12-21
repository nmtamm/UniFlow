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
