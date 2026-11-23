# UniFlow Telegram Bot Server Setup and Guidelines

## Build Docker Image
```bash
docker build -t telegramserver .
```

## Run With a Container Name:
```bash
docker run --rm -it --name telegramservercontainer -p 9000:9000 --network uniflow-network -v path-to-your-root-folder\telegram_server:/app telegramserver
```

## Copy an environment file to docker image:
Create an ```.env``` file follow the structure provided in ```.env.sample``` file

```bash
docker cp path-to-your-root-folder\backend\.env telegramservercontainer:/app/.env
```