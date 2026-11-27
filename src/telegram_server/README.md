# UniFlow Telegram Bot Server Setup and Guidelines
```bash
cd telegram_server
```

## Build Docker Image
For Windows/macOS, run:
```bash
docker build -t telegramserver .
```

For Linux/Ubuntu, run:
```bash
sudo docker build -t telegramserver .
```

## Run With a Container Name:
For Window/macOS, run:
```bash
docker run --rm -it --name telegramservercontainer -p 9000:9000 --network uniflow-network -v .:/app telegramserver
```

For Linux/Ubuntu, run:
```bash
sudo docker run --rm -it --name telegramservercontainer -p 9000:9000 --network uniflow-network -v .:/app telegramserver
```

## Copy an environment file to docker image:
Create an ```.env``` file follow the structure provided in ```.env.sample``` file

For Windows/macOS, run:
```bash
docker cp .\.env telegramservercontainer:/app/.env
```

For Linux/Ubuntu, run:
```bash
sudo docker cp ./.env telegramservercontainer:/app/.env
```
