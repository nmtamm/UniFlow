"""Start and clean up dedicated application services for system tests."""

from __future__ import annotations

import functools
import http.server
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Generator

from .config import E2E_DIR, ROOT

BACKEND_DIR = ROOT / "src" / "backend"
FRONTEND_DIR = ROOT / "src" / "frontend"
BACKEND_IMAGE = "backend"
DOCKER_NETWORK = "uniflow-network"
API_ORIGIN_PLACEHOLDER = "http://__UNIFLOW_API_ORIGIN__"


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


class _SpaHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        return

    def translate_path(self, path: str) -> str:
        resolved = super().translate_path(path)
        if self.command in ("GET", "HEAD") and not Path(resolved).is_file():
            clean = path.split("?", 1)[0].split("#", 1)[0]
            if not clean.startswith("/assets/"):
                return str(Path(self.directory) / "index.html")
        return resolved


def _build_frontend(
    node: str,
    vite: Path,
    with_coverage: bool,
    backend_url: str,
    out_dir: Path,
    cache_dir: Path,
) -> None:
    env = os.environ.copy()
    env["VITE_CACHE_DIR"] = str(cache_dir)
    env["VITE_COVERAGE"] = "true" if with_coverage else "false"
    env["VITE_API_BASE_URL"] = backend_url
    env["VITE_PERFORMANCE_REVIEW"] = "true"
    env["VITE_SUMMARY_API"] = "true"
    env["VITE_PROJECT_SETTINGS_API"] = "true"
    proc = subprocess.run(
        [node, str(vite), "build", "--outDir", str(out_dir), "--emptyOutDir"],
        cwd=FRONTEND_DIR,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        raise ServiceError(f"Frontend build failed (exit {proc.returncode}):\n{(proc.stdout or '')[-4000:]}")


@contextmanager
def build_frontend_template(with_coverage: bool) -> Generator[Path, None, None]:
    """Build the frontend bundle once with a placeholder API origin for per-worker reuse."""
    node = shutil.which("node")
    vite = FRONTEND_DIR / "node_modules" / "vite" / "bin" / "vite.js"
    if not node or not vite.is_file():
        raise ServiceError("Node.js or frontend dependencies are missing; run npm ci in src/frontend.")
    with tempfile.TemporaryDirectory(prefix="uniflow-fe-template-") as temp_dir:
        dist_dir = Path(temp_dir) / "dist"
        cache_dir = Path(temp_dir) / "vite-cache"
        print(
            "Building instrumented frontend static bundle..."
            if with_coverage
            else "Building frontend static bundle...",
            flush=True,
        )
        _build_frontend(node, vite, with_coverage, API_ORIGIN_PLACEHOLDER, dist_dir, cache_dir)
        yield dist_dir


def _materialize_frontend_bundle(template_dir: Path, out_dir: Path, backend_url: str) -> None:
    """Copy a prebuilt frontend bundle and point its API origin placeholder to backend_url."""
    shutil.copytree(template_dir, out_dir)
    for path in out_dir.rglob("*"):
        if not path.is_file() or path.suffix.lower() not in {".js", ".mjs", ".html", ".json"}:
            continue
        text = path.read_text(encoding="utf-8")
        if API_ORIGIN_PLACEHOLDER in text:
            path.write_text(text.replace(API_ORIGIN_PLACEHOLDER, backend_url), encoding="utf-8")


@contextmanager
def managed_services(
    with_coverage: bool,
    frontend_template: Path | None = None,
) -> Generator[dict[str, str], None, None]:
    node = shutil.which("node")
    vite = FRONTEND_DIR / "node_modules" / "vite" / "bin" / "vite.js"
    if frontend_template is None and (not node or not vite.is_file()):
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

    sql_ip = _docker([
        "inspect", "--type", "container", "--format",
        '{{with index .NetworkSettings.Networks "uniflow-network"}}{{.IPAddress}}{{end}}',
        "local-mssql",
    ])
    if not sql_ip:
        raise ServiceError("Start local-mssql on uniflow-network before running system tests.")

    container = ""
    server = None
    server_thread = None
    with tempfile.TemporaryDirectory(prefix="uniflow-service-") as temp_dir:
        cidfile = os.path.join(temp_dir, "backend.cid")
        try:
            command = [
                "run", "-d", "--name", f"uniflow-system-test-{uuid.uuid4().hex}",
                "--cidfile", cidfile,
                "--network", DOCKER_NETWORK, "-p", "127.0.0.1::8000",
                "--add-host", f"local-mssql:{sql_ip}", "-e", "SERVER=local-mssql,1433",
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
                    timeout=90,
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

            dist_dir = Path(temp_dir) / "dist"
            cache_dir = Path(temp_dir) / "vite-cache"
            if frontend_template is not None:
                _materialize_frontend_bundle(frontend_template, dist_dir, backend_url)
            else:
                print("Building instrumented frontend static bundle...", flush=True)
                assert node is not None
                _build_frontend(node, vite, with_coverage, backend_url, dist_dir, cache_dir)

            frontend_port = _free_port()
            frontend_url = f"http://127.0.0.1:{frontend_port}"
            handler = functools.partial(_SpaHandler, directory=str(dist_dir))
            server = http.server.ThreadingHTTPServer(("127.0.0.1", frontend_port), handler)
            server_thread = threading.Thread(target=server.serve_forever, daemon=True)
            server_thread.start()
            _wait_http(frontend_url + "/", lambda: server_thread.is_alive(), "Frontend static server", timeout=15)
            yield {
                "BACKEND_CONTAINER": container,
                "UNIFLOW_API_BASE_URL": backend_url + "/api",
                "UNIFLOW_FRONTEND_BASE_URL": frontend_url,
            }
        finally:
            original_error = sys.exc_info()[1]
            errors = []
            if server is not None:
                try:
                    server.shutdown()
                    server.server_close()
                except OSError as exc:
                    errors.append(f"Could not stop static frontend server: {exc}")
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
