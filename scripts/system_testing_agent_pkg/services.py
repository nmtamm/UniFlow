"""Start and clean up dedicated application services for system tests."""

from __future__ import annotations

import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import uuid
from contextlib import contextmanager
from typing import Generator

from .config import E2E_DIR, ROOT

BACKEND_DIR = ROOT / "src" / "backend"
FRONTEND_DIR = ROOT / "src" / "frontend"
BACKEND_IMAGE = "backend"
DOCKER_NETWORK = "uniflow-network"


class ServiceError(Exception):
    """An agent-owned application service failed to start or stop."""


def _docker(args: list[str]) -> str:
    try:
        result = subprocess.run(["docker", *args], capture_output=True, text=True, check=True, timeout=120)
    except OSError as exc:
        raise ServiceError(f"Could not run Docker: {exc}") from exc
    except subprocess.TimeoutExpired as exc:
        raise ServiceError("Docker command timed out after 120 seconds.") from exc
    except subprocess.CalledProcessError as exc:
        raise ServiceError(f"Docker command failed: {exc.stderr.strip() or exc.returncode}") from exc
    return result.stdout.strip()


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        listener.bind(("127.0.0.1", 0))
        return listener.getsockname()[1]


def _wait_http(url: str, alive, description: str, timeout: float = 60, allow_not_found: bool = False) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if not alive():
            raise ServiceError(f"{description} exited before becoming ready.")
        try:
            with urllib.request.urlopen(url, timeout=1):
                return
        except urllib.error.HTTPError as exc:
            if allow_not_found and exc.code == 404:
                return
            time.sleep(0.25)
        except (urllib.error.URLError, TimeoutError, OSError):
            time.sleep(0.25)
    raise ServiceError(f"{description} did not become ready at {url} within {timeout:.0f} seconds.")


@contextmanager
def managed_services(with_coverage: bool) -> Generator[dict[str, str], None, None]:
    node = shutil.which("node")
    vite = FRONTEND_DIR / "node_modules" / "vite" / "bin" / "vite.js"
    if not node or not vite.is_file():
        raise ServiceError("Node.js or frontend dependencies are missing; run npm ci in src/frontend.")
    if not (E2E_DIR / "node_modules" / "cypress").is_dir():
        raise ServiceError("Cypress is missing; run npm ci and npx cypress install in e2e.")
    if not (BACKEND_DIR / ".env").is_file():
        raise ServiceError("Backend configuration is missing: create src/backend/.env using the backend setup guide.")
    try:
        _docker(["image", "inspect", BACKEND_IMAGE, "--format", "{{.Id}}"])
    except ServiceError as exc:
        raise ServiceError("Backend image is unavailable; build it with docker build -t backend src/backend. " + str(exc)) from exc
    try:
        _docker(["network", "inspect", DOCKER_NETWORK, "--format", "{{.Name}}"])
    except ServiceError as exc:
        raise ServiceError("Docker network uniflow-network is unavailable. " + str(exc)) from exc

    container = ""
    frontend = None
    with tempfile.TemporaryDirectory(prefix="uniflow-service-") as temp_dir, \
         tempfile.TemporaryFile(mode="w+", encoding="utf-8") as frontend_log:
        cidfile = os.path.join(temp_dir, "backend.cid")
        try:
            command = [
                "run", "-d", "--name", f"uniflow-system-test-{uuid.uuid4().hex}",
                "--cidfile", cidfile,
                "--network", DOCKER_NETWORK, "-p", "127.0.0.1::8000",
                "-v", f"{BACKEND_DIR / 'app'}:/app/app:ro",
                "-v", f"{BACKEND_DIR / '.env'}:/app/.env:ro",
                "--tmpfs", "/app/attachments", BACKEND_IMAGE,
            ]
            if with_coverage:
                command.extend([
                    "python", "-m", "coverage", "run", "--branch", "--source=app",
                    "--save-signal=USR2", "--data-file=/tmp/uniflow-system-coverage",
                    "-m", "app.main",
                ])
            output = _docker(command)
            if not re.fullmatch(r"[a-f0-9]{64}", output):
                raise ServiceError(f"Unexpected Docker container ID: {output}")
            container = output
            binding = _docker(["port", container, "8000/tcp"]).splitlines()
            if len(binding) != 1 or not binding[0].startswith("127.0.0.1:"):
                raise ServiceError(f"Unexpected backend port mapping: {binding}")
            try:
                backend_port = int(binding[0].rsplit(":", 1)[1])
            except ValueError as exc:
                raise ServiceError(f"Invalid backend port mapping: {binding[0]}") from exc
            backend_url = f"http://127.0.0.1:{backend_port}"
            try:
                _wait_http(
                    backend_url + "/",
                    lambda: _docker(["inspect", "--format", "{{.State.Running}}", container]) == "true",
                    "Backend",
                    allow_not_found=True,
                )
            except ServiceError as exc:
                try:
                    logs = subprocess.run(
                        ["docker", "logs", "--tail", "30", container],
                        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=True,
                    ).stdout
                except (OSError, subprocess.CalledProcessError) as log_error:
                    logs = f"Could not read backend logs: {log_error}"
                raise ServiceError(f"{exc}\nBackend logs:\n{logs[-4000:]}") from exc

            frontend_port = _free_port()
            frontend_url = f"http://127.0.0.1:{frontend_port}"
            env = os.environ.copy()
            env["VITE_COVERAGE"] = "true" if with_coverage else "false"
            env["VITE_API_BASE_URL"] = backend_url
            frontend = subprocess.Popen(
                [node, str(vite), "--host", "127.0.0.1", "--port", str(frontend_port), "--strictPort"],
                cwd=FRONTEND_DIR, env=env, stdout=frontend_log, stderr=subprocess.STDOUT,
            )
            try:
                _wait_http(frontend_url + "/", lambda: frontend.poll() is None, "Frontend")
            except ServiceError as exc:
                frontend_log.seek(0)
                raise ServiceError(f"{exc}\nFrontend logs:\n{frontend_log.read()[-4000:]}") from exc
            yield {
                "BACKEND_CONTAINER": container,
                "UNIFLOW_API_BASE_URL": backend_url + "/api",
                "UNIFLOW_FRONTEND_BASE_URL": frontend_url,
            }
        finally:
            original_error = sys.exc_info()[1]
            errors = []
            if not container and os.path.isfile(cidfile):
                try:
                    with open(cidfile, encoding="utf-8") as file:
                        candidate = file.read().strip()
                    if re.fullmatch(r"[a-f0-9]{64}", candidate):
                        container = candidate
                    else:
                        errors.append("Docker returned an invalid backend container ID.")
                except OSError as exc:
                    errors.append(f"Could not read agent backend container ID: {exc}")
            if frontend is not None and frontend.poll() is None:
                try:
                    frontend.terminate()
                    frontend.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    try:
                        frontend.kill()
                        frontend.wait()
                        errors.append("Frontend did not stop gracefully.")
                    except OSError as exc:
                        errors.append(f"Could not stop agent frontend: {exc}")
                except OSError as exc:
                    errors.append(f"Could not stop agent frontend: {exc}")
            if container:
                try:
                    _docker(["stop", "--time", "20", container])
                except ServiceError as exc:
                    errors.append(f"Could not stop agent backend {container}: {exc}")
                try:
                    _docker(["rm", container])
                except ServiceError as exc:
                    errors.append(f"Could not remove agent backend {container}: {exc}")
            if errors:
                message = " ".join(errors)
                if original_error is not None:
                    raise ServiceError(f"{original_error} Cleanup error: {message}") from original_error
                raise ServiceError(message)
