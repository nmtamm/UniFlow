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
BACKEND_IMAGE = os.environ.get("BACKEND_IMAGE", "backend")
DOCKER_NETWORK = "uniflow-network"
API_ORIGIN_PLACEHOLDER = "http://__UNIFLOW_API_ORIGIN__"

CONTAINER_LABEL_KEY = "com.uniflow.role"
CONTAINER_LABEL_VALUE = "system-test-backend"
RUN_ID_LABEL_KEY = "com.uniflow.run-id"
RUN_ID = uuid.uuid4().hex[:12]

_ACTIVE_CONTAINERS: set[str] = set()
_ACTIVE_ISOLATED_DBS: set[str] = set()
_REGISTRY_LOCK = threading.Lock()


def _load_init_local_mssql():
    scripts_dir = str(ROOT / "src" / "scripts")
    if scripts_dir not in sys.path:
        sys.path.insert(0, scripts_dir)
    import init_local_mssql  # type: ignore[import-not-found]
    return init_local_mssql


def _register_container(container_id: str) -> None:
    with _REGISTRY_LOCK:
        _ACTIVE_CONTAINERS.add(container_id)


def _unregister_container(container_id: str) -> None:
    with _REGISTRY_LOCK:
        _ACTIVE_CONTAINERS.discard(container_id)


def _register_isolated_db(db_name: str) -> None:
    with _REGISTRY_LOCK:
        _ACTIVE_ISOLATED_DBS.add(db_name)


def _unregister_isolated_db(db_name: str) -> None:
    with _REGISTRY_LOCK:
        _ACTIVE_ISOLATED_DBS.discard(db_name)


def cleanup_active_containers() -> None:
    """Best-effort removal of any tracked backend containers (for signal/atexit cleanup)."""
    with _REGISTRY_LOCK:
        containers = list(_ACTIVE_CONTAINERS)
    for cid in containers:
        try:
            subprocess.run(
                ["docker", "rm", "-f", cid],
                capture_output=True,
                text=True,
                check=False,
                timeout=30,
            )
        except (OSError, subprocess.TimeoutExpired):
            pass
        finally:
            _unregister_container(cid)


def cleanup_active_isolated_dbs() -> None:
    """Best-effort drop of any tracked isolated worker databases (for signal/atexit cleanup)."""
    with _REGISTRY_LOCK:
        dbs = list(_ACTIVE_ISOLATED_DBS)
    if not dbs:
        return
    try:
        mssql_mod = _load_init_local_mssql()
    except Exception:
        return
    for db_name in dbs:
        try:
            mssql_mod.drop_database(db_name)
        except Exception:
            pass
        finally:
            _unregister_isolated_db(db_name)


@contextmanager
def isolated_worker_database(worker_idx: int) -> Generator[str, None, None]:
    """Provision an isolated SQL Server database for one worker and drop it on exit."""
    db_name = f"UniFlowDB_w{worker_idx + 1}_{RUN_ID[:6]}"
    mssql_mod = _load_init_local_mssql()
    mssql_mod.ensure_isolated_database(db_name)
    _register_isolated_db(db_name)
    try:
        yield db_name
    finally:
        try:
            mssql_mod.drop_database(db_name)
        except Exception:
            pass
        finally:
            _unregister_isolated_db(db_name)


@contextmanager
def mock_external_services() -> Generator[tuple[dict[str, str], str], None, None]:
    """Start a deterministic local stub container for Gemini, Backblaze B2, and Discord AI messages."""
    mock_script = Path(__file__).resolve().parent / "mock_external.py"
    if not mock_script.is_file():
        raise ServiceError(f"Missing mock_external.py at {mock_script}.")
    _docker(["image", "inspect", BACKEND_IMAGE, "--format", "{{.Id}}"])
    _docker(["network", "inspect", DOCKER_NETWORK, "--format", "{{.Name}}"])

    cid = _docker([
        "run", "-d",
        "--name", f"uniflow-system-test-mock-{RUN_ID}",
        "--label", f"{CONTAINER_LABEL_KEY}={CONTAINER_LABEL_VALUE}",
        "--label", f"{RUN_ID_LABEL_KEY}={RUN_ID}",
        "--network", DOCKER_NETWORK,
        "-p", "127.0.0.1::18080",
        "-v", f"{mock_script}:/tmp/mock_external.py:ro",
        BACKEND_IMAGE,
        "python", "-u", "/tmp/mock_external.py", "--host", "0.0.0.0", "--port", "18080",
    ])
    _register_container(cid)
    try:
        binding = _docker(["port", cid, "18080/tcp"]).splitlines()
        if len(binding) != 1 or not binding[0].startswith("127.0.0.1:"):
            raise ServiceError(f"Unexpected mock external port mapping: {binding}")
        host_port = int(binding[0].rsplit(":", 1)[1])
        _wait_http(
            f"http://127.0.0.1:{host_port}/health",
            lambda: _docker(["inspect", "--format", "{{.State.Running}}", cid]) == "true",
            "Mock external service",
            timeout=30,
        )
        mock_ip = _docker([
            "inspect", "--type", "container", "--format",
            f'{{{{with index .NetworkSettings.Networks "{DOCKER_NETWORK}"}}}}{{{{.IPAddress}}}}{{{{end}}}}',
            cid,
        ])
        if not mock_ip:
            raise ServiceError(f"Mock external container {cid} has no IP on {DOCKER_NETWORK}.")
        env_overrides = {
            "GEMINI_API_BASE_URL": "http://uniflow-mock-external:18080",
            "GEMINI_API_KEY": "AIzaSyMockSystemTestValidKey1234567890",
            "GEMINI_API_KEY_1": "AIzaSyMockSystemTestValidKey1234567890",
            **{f"GEMINI_API_KEY_{i}": "" for i in range(2, 11)},
            "BACKBLAZE_B2_ENDPOINT": "http://uniflow-mock-external:18080",
            "BACKBLAZE_B2_ACCOUNT_ID": "mock-b2-account-id",
            "BACKBLAZE_B2_APPLICATION_KEY": "mock-b2-app-key",
            "BACKBLAZE_B2_BUCKET_NAME": "uniflow-mock-bucket",
            "DISCORD_MOCK_API_BASE_URL": "http://uniflow-mock-external:18080",
            "DISCORD_BOT_TOKEN": "",
            "TELEGRAM_BOT_TOKEN": "",
        }
        yield env_overrides, mock_ip
    finally:
        try:
            _docker(["stop", "--time", "5", cid])
        except ServiceError:
            pass
        try:
            _docker(["rm", "-f", cid])
        except ServiceError:
            pass
        finally:
            _unregister_container(cid)


def is_backend_healthy(container: str, backend_url: str, timeout: float = 5.0) -> bool:
    """Return True if the backend container is running and responds on HTTP."""
    if not container or not backend_url:
        return False
    try:
        running = _docker(["inspect", "--format", "{{.State.Running}}", container])
    except ServiceError:
        return False
    if running != "true":
        return False
    try:
        with urllib.request.urlopen(backend_url.rstrip("/") + "/", timeout=timeout):
            return True
    except urllib.error.HTTPError as exc:
        return exc.code == 404
    except (urllib.error.URLError, TimeoutError, OSError):
        return False


def _read_dotenv_value(env_path: Path, key: str) -> str | None:
    if not env_path.is_file():
        return None
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        if k.strip() != key:
            continue
        val = v.strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in {"'", '"'}:
            val = val[1:-1]
        return val
    return None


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


class WorkerServiceSession:
    """Manage a worker's backend container and static frontend server with recycle support."""

    def __init__(
        self,
        with_coverage: bool,
        frontend_template: Path | None = None,
        *,
        database_name: str | None = None,
        extra_backend_env: dict[str, str] | None = None,
        mock_external_ip: str | None = None,
    ) -> None:
        self.with_coverage = with_coverage
        self.frontend_template = frontend_template
        self.database_name = database_name
        self.extra_backend_env = dict(extra_backend_env or {})
        self.mock_external_ip = mock_external_ip
        self.container = ""
        self.backend_url = ""
        self.frontend_url = ""
        self.service_env: dict[str, str] = {}
        self._temp_dir: tempfile.TemporaryDirectory[str] | None = None
        self._server: http.server.ThreadingHTTPServer | None = None
        self._server_thread: threading.Thread | None = None
        self._sql_ip = ""
        self._test_db: str | None = None
        self._test_uid: str | None = None
        self._test_pwd: str | None = None
        self._r2_fallback: str | None = None
        self._node: str | None = None
        self._vite: Path = FRONTEND_DIR / "node_modules" / "vite" / "bin" / "vite.js"

    def _preflight(self) -> None:
        self._node = shutil.which("node")
        if self.frontend_template is None and (not self._node or not self._vite.is_file()):
            raise ServiceError("Node.js or frontend dependencies are missing; run npm ci in src/frontend.")
        if not (E2E_DIR / "node_modules" / "cypress").is_dir():
            raise ServiceError("Cypress is missing; run npm ci and npx cypress install in src/e2e.")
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
        self._sql_ip = sql_ip

        env_server = _read_dotenv_value(BACKEND_DIR / ".env", "SERVER")
        uses_remote_dotenv = (env_server or "").strip() != "local-mssql,1433"
        self._test_db = (
            self.database_name
            or os.environ.get("SYSTEM_TEST_DB_NAME")
            or ("UniFlowDB" if uses_remote_dotenv else None)
        )
        self._test_uid = os.environ.get("SYSTEM_TEST_DB_UID") or ("sa" if uses_remote_dotenv else None)
        self._test_pwd = (
            os.environ.get("SYSTEM_TEST_DB_PWD")
            or os.environ.get("MSSQL_SA_PASSWORD")
            or ("LocalStrongPassword123!" if uses_remote_dotenv else None)
        )
        if "BACKBLAZE_B2_ENDPOINT" in self.extra_backend_env:
            self._r2_fallback = None
        else:
            b2_endpoint = os.environ.get("BACKBLAZE_B2_ENDPOINT") or _read_dotenv_value(
                BACKEND_DIR / ".env", "BACKBLAZE_B2_ENDPOINT"
            )
            self._r2_fallback = None if b2_endpoint else _read_dotenv_value(BACKEND_DIR / ".env", "BACKBLAZE_R2_ENDPOINT")

    def start(self) -> dict[str, str]:
        self._preflight()
        self._temp_dir = tempfile.TemporaryDirectory(prefix="uniflow-service-")
        temp_dir = self._temp_dir.name
        cidfile = os.path.join(temp_dir, "backend.cid")
        try:
            command = [
                "run", "-d", "--name", f"uniflow-system-test-{uuid.uuid4().hex}",
                "--label", f"{CONTAINER_LABEL_KEY}={CONTAINER_LABEL_VALUE}",
                "--label", f"{RUN_ID_LABEL_KEY}={RUN_ID}",
                "--cidfile", cidfile,
                "--network", DOCKER_NETWORK, "-p", "127.0.0.1::8000",
                "--add-host", f"local-mssql:{self._sql_ip}", "-e", "SERVER=local-mssql,1433",
            ]
            if self._test_db:
                command.extend(["-e", f"DATABASE={self._test_db}"])
            if self._test_uid:
                command.extend(["-e", f"UID={self._test_uid}"])
            if self._test_pwd:
                command.extend(["-e", f"PWD={self._test_pwd}"])
            if self._r2_fallback:
                command.extend(["-e", f"BACKBLAZE_B2_ENDPOINT={self._r2_fallback}"])
            if self.mock_external_ip:
                command.extend(["--add-host", f"uniflow-mock-external:{self.mock_external_ip}"])
            for key, val in self.extra_backend_env.items():
                command.extend(["-e", f"{key}={val}"])
            if self.with_coverage:
                coverage_launcher = Path(__file__).resolve().parent / "coverage_launcher.py"
                if not coverage_launcher.is_file():
                    raise ServiceError(f"Missing coverage_launcher.py at {coverage_launcher}.")
                command.extend(["-v", f"{coverage_launcher}:/tmp/coverage_launcher.py:ro"])
            command.extend([
                "-v", f"{BACKEND_DIR / 'app'}:/app/app:ro",
                "-v", f"{BACKEND_DIR / '.env'}:/app/.env:ro",
                "--tmpfs", "/app/attachments", BACKEND_IMAGE,
            ])
            if self.with_coverage:
                command.extend([
                    "python", "/tmp/coverage_launcher.py", "run", "--branch", "--source=app",
                    "--save-signal=USR2", "--data-file=/tmp/uniflow-system-coverage",
                    "-m", "app.main",
                ])
            output = _docker(command)
            if not re.fullmatch(r"[a-f0-9]{64}", output):
                raise ServiceError(f"Unexpected Docker container ID: {output}")
            self.container = output
            _register_container(self.container)
            binding = _docker(["port", self.container, "8000/tcp"]).splitlines()
            if len(binding) != 1 or not binding[0].startswith("127.0.0.1:"):
                raise ServiceError(f"Unexpected backend port mapping: {binding}")
            try:
                backend_port = int(binding[0].rsplit(":", 1)[1])
            except ValueError as exc:
                raise ServiceError(f"Invalid backend port mapping: {binding[0]}") from exc
            self.backend_url = f"http://127.0.0.1:{backend_port}"
            try:
                _wait_http(
                    self.backend_url + "/",
                    lambda: _docker(["inspect", "--format", "{{.State.Running}}", self.container]) == "true",
                    "Backend",
                    timeout=90,
                    allow_not_found=True,
                )
            except ServiceError as exc:
                try:
                    logs = subprocess.run(
                        ["docker", "logs", "--tail", "30", self.container],
                        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=True,
                    ).stdout
                except (OSError, subprocess.CalledProcessError) as log_error:
                    logs = f"Could not read backend logs: {log_error}"
                raise ServiceError(f"{exc}\nBackend logs:\n{logs[-4000:]}") from exc

            dist_dir = Path(temp_dir) / "dist"
            cache_dir = Path(temp_dir) / "vite-cache"
            if self.frontend_template is not None:
                _materialize_frontend_bundle(self.frontend_template, dist_dir, self.backend_url)
            else:
                print("Building instrumented frontend static bundle...", flush=True)
                assert self._node is not None
                _build_frontend(self._node, self._vite, self.with_coverage, self.backend_url, dist_dir, cache_dir)

            frontend_port = _free_port()
            self.frontend_url = f"http://127.0.0.1:{frontend_port}"
            handler = functools.partial(_SpaHandler, directory=str(dist_dir))
            self._server = http.server.ThreadingHTTPServer(("127.0.0.1", frontend_port), handler)
            self._server_thread = threading.Thread(target=self._server.serve_forever, daemon=True)
            self._server_thread.start()
            _wait_http(self.frontend_url + "/", lambda: self._server_thread.is_alive(), "Frontend static server", timeout=15)
            self.service_env = {
                "BACKEND_CONTAINER": self.container,
                "UNIFLOW_API_BASE_URL": self.backend_url + "/api",
                "UNIFLOW_FRONTEND_BASE_URL": self.frontend_url,
            }
            return self.service_env
        except Exception:
            try:
                self.stop(raise_errors=False)
            except ServiceError:
                pass
            raise

    def stop(self, raise_errors: bool = True) -> None:
        errors: list[str] = []
        if self._server is not None:
            try:
                self._server.shutdown()
                self._server.server_close()
            except OSError as exc:
                errors.append(f"Could not stop static frontend server: {exc}")
            finally:
                self._server = None
                self._server_thread = None

        cidfile = os.path.join(self._temp_dir.name, "backend.cid") if self._temp_dir is not None else ""
        if not self.container and cidfile and os.path.isfile(cidfile):
            try:
                with open(cidfile, encoding="utf-8") as file:
                    candidate = file.read().strip()
                if re.fullmatch(r"[a-f0-9]{64}", candidate):
                    self.container = candidate
                else:
                    errors.append("Docker returned an invalid backend container ID.")
            except OSError as exc:
                errors.append(f"Could not read agent backend container ID: {exc}")

        if self.container:
            cid = self.container
            try:
                _docker(["stop", "--time", "20", cid])
            except ServiceError as exc:
                errors.append(f"Could not stop agent backend {cid}: {exc}")
            try:
                _docker(["rm", "-f", cid])
                _unregister_container(cid)
            except ServiceError as exc:
                errors.append(f"Could not remove agent backend {cid}: {exc}")
            self.container = ""

        if self._temp_dir is not None:
            try:
                self._temp_dir.cleanup()
            except OSError as exc:
                errors.append(f"Could not clean temporary service directory: {exc}")
            finally:
                self._temp_dir = None

        self.backend_url = ""
        self.frontend_url = ""
        self.service_env = {}
        if errors and raise_errors:
            raise ServiceError(" ".join(errors))

    def is_healthy(self) -> bool:
        return is_backend_healthy(self.container, self.backend_url)

    def recycle(self) -> dict[str, str]:
        """Stop the current backend/frontend pair and spin up a fresh replacement."""
        self.stop(raise_errors=False)
        return self.start()

    def __enter__(self) -> WorkerServiceSession:
        self.start()
        return self

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        try:
            self.stop(raise_errors=exc_type is None)
        except ServiceError as stop_err:
            if exc_val is not None:
                raise ServiceError(f"{exc_val} Cleanup error: {stop_err}") from exc_val
            raise


@contextmanager
def managed_services(
    with_coverage: bool,
    frontend_template: Path | None = None,
    *,
    database_name: str | None = None,
    extra_backend_env: dict[str, str] | None = None,
    mock_external_ip: str | None = None,
) -> Generator[dict[str, str], None, None]:
    with WorkerServiceSession(
        with_coverage,
        frontend_template=frontend_template,
        database_name=database_name,
        extra_backend_env=extra_backend_env,
        mock_external_ip=mock_external_ip,
    ) as session:
        yield session.service_env
