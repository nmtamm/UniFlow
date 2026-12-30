"""Idempotent local-mssql container and schema bootstrap for local & CI system tests."""

from __future__ import annotations

import argparse
import os
import re
import socket
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
DB_DIR = ROOT / "src" / "database"

DEFAULT_CONTAINER = "local-mssql"
DEFAULT_NETWORK = "uniflow-network"
DEFAULT_IMAGE = os.environ.get("MSSQL_IMAGE", "mcr.microsoft.com/mssql/server:2022-CU16-ubuntu-22.04")
DEFAULT_BACKEND_IMAGE = os.environ.get("BACKEND_IMAGE", "backend")
DEFAULT_DATABASE = os.environ.get("SYSTEM_TEST_DB_NAME", "UniFlowDB")
_DB_NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,63}$")

BOOTSTRAP_SQL_SCRIPT = r"""
import json
import os
import re
import time
import pyodbc

server = os.environ["DB_SERVER"]
uid = os.environ["DB_UID"]
pwd = os.environ["DB_PWD"]
db_name = os.environ["DB_NAME"]
recreate_db = os.environ.get("RECREATE_DB") == "1"

if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,63}", db_name):
    raise ValueError(f"Unsafe database name: {db_name!r}")


def rewrite_db_name(sql_text, target_db):
    if target_db == "UniFlowDB":
        return sql_text
    out = re.sub(r"DB_ID\s*\(\s*N?'UniFlowDB'\s*\)", f"DB_ID(N'{target_db}')", sql_text, flags=re.IGNORECASE)
    out = re.sub(r"\bCREATE\s+DATABASE\s+(?:\[UniFlowDB\]|UniFlowDB\b)", f"CREATE DATABASE [{target_db}]", out, flags=re.IGNORECASE)
    out = re.sub(r"\bUSE\s+(?:\[UniFlowDB\]|UniFlowDB\b)", f"USE [{target_db}]", out, flags=re.IGNORECASE)
    return out


conn_str = (
    "Driver={ODBC Driver 18 for SQL Server};"
    f"Server={server};"
    "Database=master;"
    f"UID={uid};"
    f"PWD={pwd};"
    "TrustServerCertificate=yes;"
)

conn = None
for attempt in range(15):
    try:
        conn = pyodbc.connect(conn_str, autocommit=True, timeout=15)
        break
    except pyodbc.Error:
        if attempt == 14:
            raise
        time.sleep(2)

assert conn is not None

def run_batches(cursor, sql_text):
    batches = re.split(r"(?im)^\s*GO\s*(?:--.*)?$", sql_text)
    for batch in batches:
        stmt = batch.strip()
        if not stmt:
            continue
        cursor.execute(stmt)
        while cursor.nextset():
            pass

cur = conn.cursor()

if recreate_db and db_name != "UniFlowDB":
    cur.execute(f"SELECT DB_ID(N'{db_name}');")
    if cur.fetchone()[0] is not None:
        cur.execute(f"ALTER DATABASE [{db_name}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;")
        cur.execute(f"DROP DATABASE [{db_name}];")

# 1. Schema (idempotent: run only when core tables do not yet exist)
cur.execute(f"SELECT DB_ID(N'{db_name}');")
db_id = cur.fetchone()[0]
user_table_exists = False
if db_id is not None:
    cur.execute(f"USE [{db_name}];")
    cur.execute("SELECT OBJECT_ID(N'dbo.User', N'U');")
    user_table_exists = cur.fetchone()[0] is not None

if not user_table_exists:
    with open("/db/schema.sql", encoding="utf-8") as f:
        run_batches(cur, rewrite_db_name(f.read(), db_name))

# 2. Switch to target DB & enable Service Broker if needed
cur.execute(f"USE [{db_name}];")
cur.execute(
    f"IF EXISTS (SELECT 1 FROM sys.databases WHERE name = N'{db_name}' AND is_broker_enabled = 0) "
    f"ALTER DATABASE [{db_name}] SET ENABLE_BROKER WITH ROLLBACK IMMEDIATE;"
)
while cur.nextset():
    pass

# 3. Triggers (CREATE OR ALTER TRIGGER — idempotent)
with open("/db/trigger.sql", encoding="utf-8") as f:
    run_batches(cur, rewrite_db_name(f.read(), db_name))

# 4. Service Broker (only when not yet initialized)
cur.execute("SELECT COUNT(*) FROM sys.services WHERE name = N'//UniFlow/NotificationService';")
sb_count = cur.fetchone()[0]
if sb_count == 0:
    with open("/db/service_broker.sql", encoding="utf-8") as f:
        sb_sql = f.read().replace("N'your-master-key-password'", "N'UniFlowMasterKey!2026'")
        run_batches(cur, rewrite_db_name(sb_sql, db_name))

# 5. Minimal static reference seed
with open("/db/seed_minimal.sql", encoding="utf-8") as f:
    run_batches(cur, rewrite_db_name(f.read(), db_name))

# 6. Verification
cur.execute(f"USE [{db_name}];")
cur.execute("SELECT COUNT(*) FROM sys.tables WHERE is_ms_shipped = 0;")
table_count = cur.fetchone()[0]

cur.execute("SELECT COUNT(*) FROM sys.triggers WHERE is_ms_shipped = 0;")
trigger_count = cur.fetchone()[0]

cur.execute(f"SELECT is_broker_enabled FROM sys.databases WHERE name = N'{db_name}';")
broker_enabled = int(cur.fetchone()[0])

cur.execute(
    "SELECT collation_name FROM sys.columns "
    "WHERE object_id = OBJECT_ID(N'dbo.User') AND name = N'user_name';"
)
username_collation = cur.fetchone()[0]

cur.execute("SELECT [id], [name] FROM [dbo].[Role] ORDER BY [id];")
roles = [[int(r[0]), str(r[1])] for r in cur.fetchall()]

summary = {
    "database": db_name,
    "tables": table_count,
    "triggers": trigger_count,
    "is_broker_enabled": broker_enabled,
    "username_collation": username_collation,
    "roles": roles,
}
print(json.dumps(summary), flush=True)

assert table_count >= 20, f"Expected >= 20 tables, got {table_count}"
assert trigger_count >= 15, f"Expected >= 15 triggers, got {trigger_count}"
assert broker_enabled == 1, f"Expected is_broker_enabled=1, got {broker_enabled}"
assert username_collation == "SQL_Latin1_General_CP1_CS_AS", f"Unexpected collation: {username_collation}"
assert roles == [[1, "Manager"], [2, "Member"]], f"Unexpected roles: {roles}"
conn.close()
"""


DROP_DB_SQL_SCRIPT = r"""
import os
import re
import pyodbc

db_name = os.environ["DB_NAME"]
if db_name == "UniFlowDB" or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,63}", db_name):
    raise ValueError(f"Refusing to drop database: {db_name!r}")

conn_str = (
    "Driver={ODBC Driver 18 for SQL Server};"
    f"Server={os.environ['DB_SERVER']};"
    "Database=master;"
    f"UID={os.environ['DB_UID']};"
    f"PWD={os.environ['DB_PWD']};"
    "TrustServerCertificate=yes;"
)
conn = pyodbc.connect(conn_str, autocommit=True, timeout=15)
cur = conn.cursor()
cur.execute(f"SELECT DB_ID(N'{db_name}');")
if cur.fetchone()[0] is not None:
    cur.execute(f"ALTER DATABASE [{db_name}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;")
    cur.execute(f"DROP DATABASE [{db_name}];")
conn.close()
"""

DROP_PREFIX_SQL_SCRIPT = r"""
import json
import os
import re
import pyodbc

prefix = os.environ["DB_PREFIX"]
if not prefix or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,31}", prefix) or prefix == "UniFlowDB":
    raise ValueError(f"Unsafe prefix: {prefix!r}")

conn_str = (
    "Driver={ODBC Driver 18 for SQL Server};"
    f"Server={os.environ['DB_SERVER']};"
    "Database=master;"
    f"UID={os.environ['DB_UID']};"
    f"PWD={os.environ['DB_PWD']};"
    "TrustServerCertificate=yes;"
)
conn = pyodbc.connect(conn_str, autocommit=True, timeout=15)
cur = conn.cursor()
cur.execute("SELECT name FROM sys.databases WHERE database_id > 4 AND name LIKE ?;", (prefix + "%",))
targets = [row[0] for row in cur.fetchall() if row[0] != "UniFlowDB"]
dropped = []
for name in targets:
    if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,63}", name):
        continue
    cur.execute(f"ALTER DATABASE [{name}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;")
    cur.execute(f"DROP DATABASE [{name}];")
    dropped.append(name)
print(json.dumps(dropped), flush=True)
conn.close()
"""


class BootstrapError(Exception):
    """Raised when local-mssql bootstrap fails."""


def validate_db_name(db_name: str) -> str:
    """Validate SQL Server database identifier."""
    if not _DB_NAME_RE.fullmatch(db_name or ""):
        raise BootstrapError(f"Invalid database name: {db_name!r}")
    return db_name


def rewrite_db_name(sql_text: str, target_db: str) -> str:
    """Rewrite UniFlowDB database statements in SQL files to target_db."""
    validate_db_name(target_db)
    if target_db == "UniFlowDB":
        return sql_text
    out = re.sub(r"DB_ID\s*\(\s*N?'UniFlowDB'\s*\)", f"DB_ID(N'{target_db}')", sql_text, flags=re.IGNORECASE)
    out = re.sub(r"\bCREATE\s+DATABASE\s+(?:\[UniFlowDB\]|UniFlowDB\b)", f"CREATE DATABASE [{target_db}]", out, flags=re.IGNORECASE)
    out = re.sub(r"\bUSE\s+(?:\[UniFlowDB\]|UniFlowDB\b)", f"USE [{target_db}]", out, flags=re.IGNORECASE)
    return out


def _run(args: list[str], *, timeout: int = 120, check: bool = True, env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
    try:
        return subprocess.run(
            args,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=check,
            env=env,
        )
    except OSError as exc:
        raise BootstrapError(f"Command failed to launch ({args[0]}): {exc}") from exc
    except subprocess.TimeoutExpired as exc:
        raise BootstrapError(f"Command timed out after {timeout}s: {' '.join(args[:4])}") from exc
    except subprocess.CalledProcessError as exc:
        msg = (exc.stderr or exc.stdout or str(exc)).strip()
        raise BootstrapError(f"Command failed ({' '.join(args[:4])}): {msg}") from exc


def _resolve_password() -> str:
    return (
        os.environ.get("SYSTEM_TEST_DB_PWD")
        or os.environ.get("MSSQL_SA_PASSWORD")
        or "LocalStrongPassword123!"
    )


def _ensure_network(network: str) -> None:
    res = _run(["docker", "network", "inspect", network, "--format", "{{.Name}}"], check=False)
    if res.returncode != 0:
        print(f"Creating Docker network {network}...", flush=True)
        _run(["docker", "network", "create", network])


def _cleanup_orphaned_test_containers(*, include_running: bool = False) -> None:
    filters_list = [
        ["--filter", "label=com.uniflow.role=system-test-backend"],
        ["--filter", "name=^/uniflow-system-test-"],
    ]
    ids: list[str] = []
    seen: set[str] = set()
    for extra_filter in filters_list:
        cmd = ["docker", "ps", "-a", *extra_filter]
        if not include_running:
            cmd.extend(["--filter", "status=exited"])
        cmd.append("-q")
        res = _run(cmd, check=False)
        for line in (res.stdout or "").splitlines():
            cid = line.strip()
            if cid and cid not in seen:
                seen.add(cid)
                ids.append(cid)
    if ids:
        print(f"Cleaning up {len(ids)} uniflow-system-test-* container(s)...", flush=True)
        _run(["docker", "rm", "-f", *ids], check=False)


def _container_exists(name: str) -> bool:
    res = _run(["docker", "inspect", "--type", "container", name, "--format", "{{.Id}}"], check=False)
    return res.returncode == 0


def _is_host_port_in_use(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.5)
        return sock.connect_ex(("127.0.0.1", port)) == 0


def _ensure_container(
    *,
    container: str,
    network: str,
    image: str,
    password: str,
    reset: bool,
    no_host_port: bool,
) -> None:
    if reset and _container_exists(container):
        print(f"Resetting container {container}...", flush=True)
        _run(["docker", "rm", "-f", container])

    if _container_exists(container):
        running = _run(["docker", "inspect", "--format", "{{.State.Running}}", container]).stdout.strip()
        if running != "true":
            print(f"Starting existing container {container}...", flush=True)
            _run(["docker", "start", container])
        net_res = _run(
            [
                "docker",
                "inspect",
                "--format",
                f'{{{{with index .NetworkSettings.Networks "{network}"}}}}{{{{.IPAddress}}}}{{{{end}}}}',
                container,
            ],
            check=False,
        )
        if not (net_res.stdout or "").strip():
            print(f"Connecting {container} to network {network}...", flush=True)
            _run(["docker", "network", "connect", network, container])
        return

    img_res = _run(["docker", "image", "inspect", image, "--format", "{{.Id}}"], check=False)
    if img_res.returncode != 0:
        print(f"Pulling SQL Server image {image} (this may take a few minutes on first run)...", flush=True)
        _run(["docker", "pull", image], timeout=600)

    cmd = [
        "docker", "run", "-d",
        "--name", container,
        "--network", network,
    ]
    if not no_host_port:
        if _is_host_port_in_use(1433):
            print("Host port 127.0.0.1:1433 is already in use; starting container on Docker network only.", flush=True)
        else:
            cmd.extend(["-p", "127.0.0.1:1433:1433"])
    cmd.extend([
        "-e", "ACCEPT_EULA=Y",
        "-e", "MSSQL_PID=Developer",
        "-e", f"MSSQL_SA_PASSWORD={password}",
        "--health-cmd", '/opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -Q "SELECT 1" -b -o /dev/null || exit 1',
        "--health-interval=5s",
        "--health-timeout=5s",
        "--health-retries=24",
        "--health-start-period=15s",
        image,
    ])
    print(f"Starting new {container} container...", flush=True)
    _run(cmd)


def _wait_healthy(container: str, timeout: int = 180) -> None:
    print(f"Waiting for {container} to become healthy...", flush=True)
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        res = _run(
            ["docker", "inspect", "--format", "{{.State.Running}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}", container],
            check=False,
        )
        if res.returncode == 0:
            parts = res.stdout.strip().split("|", 1)
            running = parts[0] if parts else ""
            health = parts[1] if len(parts) > 1 else ""
            if health == "healthy":
                print(f"{container} is healthy.", flush=True)
                return
            if running != "true" or health == "unhealthy":
                logs = _run(["docker", "logs", "--tail", "40", container], check=False)
                raise BootstrapError(f"{container} failed to stay healthy (running={running}, health={health}).\n{logs.stdout}\n{logs.stderr}")
        time.sleep(2)
    logs = _run(["docker", "logs", "--tail", "40", container], check=False)
    raise BootstrapError(f"Timed out waiting for {container} healthcheck after {timeout}s.\n{logs.stdout}\n{logs.stderr}")


def _bootstrap_schema(
    container: str,
    network: str,
    backend_image: str,
    database: str,
    password: str,
    *,
    recreate: bool = False,
) -> None:
    validate_db_name(database)
    _run(["docker", "image", "inspect", backend_image, "--format", "{{.Id}}"])
    sql_ip = _run([
        "docker", "inspect", "--type", "container", "--format",
        f'{{{{with index .NetworkSettings.Networks "{network}"}}}}{{{{.IPAddress}}}}{{{{end}}}}',
        container,
    ]).stdout.strip()
    if not sql_ip:
        raise BootstrapError(f"Container {container} has no IP on network {network}.")

    print(f"Bootstrapping schema, triggers, Service Broker, and minimal seed into {database}...", flush=True)
    res = _run(
        [
            "docker", "run", "--rm",
            "--network", network,
            "--add-host", f"local-mssql:{sql_ip}",
            "-v", f"{DB_DIR}:/db:ro",
            "-e", "DB_SERVER=local-mssql,1433",
            "-e", "DB_UID=sa",
            "-e", f"DB_PWD={password}",
            "-e", f"DB_NAME={database}",
            "-e", f"RECREATE_DB={'1' if recreate else '0'}",
            backend_image,
            "python", "-c", BOOTSTRAP_SQL_SCRIPT,
        ],
        timeout=180,
    )
    if res.stdout.strip():
        print(f"DB verification: {res.stdout.strip()}", flush=True)


def ensure_isolated_database(
    database: str,
    *,
    container: str = DEFAULT_CONTAINER,
    network: str = DEFAULT_NETWORK,
    backend_image: str = DEFAULT_BACKEND_IMAGE,
    password: str | None = None,
) -> None:
    """Create and bootstrap an isolated worker database (UniFlowDB_w*) on a running local-mssql."""
    validate_db_name(database)
    if not database.startswith("UniFlowDB_w"):
        raise BootstrapError(f"Isolated worker database must start with 'UniFlowDB_w', got {database!r}.")
    pwd = password or _resolve_password()
    _bootstrap_schema(container, network, backend_image, database, pwd, recreate=True)


def drop_database(
    database: str,
    *,
    container: str = DEFAULT_CONTAINER,
    network: str = DEFAULT_NETWORK,
    backend_image: str = DEFAULT_BACKEND_IMAGE,
    password: str | None = None,
) -> None:
    """Drop an isolated worker database (refuses to drop UniFlowDB)."""
    validate_db_name(database)
    if database == "UniFlowDB":
        raise BootstrapError("Refusing to drop primary database 'UniFlowDB'.")
    if not _container_exists(container):
        return
    sql_ip = _run([
        "docker", "inspect", "--type", "container", "--format",
        f'{{{{with index .NetworkSettings.Networks "{network}"}}}}{{{{.IPAddress}}}}{{{{end}}}}',
        container,
    ], check=False).stdout.strip()
    if not sql_ip:
        return
    pwd = password or _resolve_password()
    _run(
        [
            "docker", "run", "--rm",
            "--network", network,
            "--add-host", f"local-mssql:{sql_ip}",
            "-e", "DB_SERVER=local-mssql,1433",
            "-e", "DB_UID=sa",
            "-e", f"DB_PWD={pwd}",
            "-e", f"DB_NAME={database}",
            backend_image,
            "python", "-c", DROP_DB_SQL_SCRIPT,
        ],
        timeout=60,
    )


def drop_isolated_databases(
    prefix: str = "UniFlowDB_w",
    *,
    container: str = DEFAULT_CONTAINER,
    network: str = DEFAULT_NETWORK,
    backend_image: str = DEFAULT_BACKEND_IMAGE,
    password: str | None = None,
) -> list[str]:
    """Drop any lingering isolated worker databases matching prefix on local-mssql."""
    if not prefix or prefix == "UniFlowDB" or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,31}", prefix):
        raise BootstrapError(f"Unsafe isolated DB prefix: {prefix!r}")
    if not _container_exists(container):
        return []
    sql_ip = _run([
        "docker", "inspect", "--type", "container", "--format",
        f'{{{{with index .NetworkSettings.Networks "{network}"}}}}{{{{.IPAddress}}}}{{{{end}}}}',
        container,
    ], check=False).stdout.strip()
    if not sql_ip:
        return []
    pwd = password or _resolve_password()
    res = _run(
        [
            "docker", "run", "--rm",
            "--network", network,
            "--add-host", f"local-mssql:{sql_ip}",
            "-e", "DB_SERVER=local-mssql,1433",
            "-e", "DB_UID=sa",
            "-e", f"DB_PWD={pwd}",
            "-e", f"DB_PREFIX={prefix}",
            backend_image,
            "python", "-c", DROP_PREFIX_SQL_SCRIPT,
        ],
        timeout=60,
        check=False,
    )
    if res.returncode != 0 or not res.stdout.strip():
        return []
    try:
        import json as _json
        return list(_json.loads(res.stdout.strip()))
    except ValueError:
        return []


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reset", action="store_true", help="Remove and recreate the local-mssql container.")
    parser.add_argument("--teardown", action="store_true", help="Stop and remove local-mssql and exit.")
    parser.add_argument("--container", default=DEFAULT_CONTAINER, help="SQL Server container name (default: local-mssql).")
    parser.add_argument("--network", default=DEFAULT_NETWORK, help="Docker network name (default: uniflow-network).")
    parser.add_argument("--image", default=DEFAULT_IMAGE, help="SQL Server Docker image.")
    parser.add_argument("--backend-image", default=DEFAULT_BACKEND_IMAGE, help="Backend image with pyodbc/msodbcsql18.")
    parser.add_argument("--database", default=DEFAULT_DATABASE, help="Target database name (default: UniFlowDB).")
    parser.add_argument("--no-host-port", action="store_true", help="Do not bind 127.0.0.1:1433 on the host.")
    parser.add_argument("--cleanup-isolated-dbs", action="store_true", help="Drop any lingering UniFlowDB_w* worker databases and exit.")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    if args.cleanup_isolated_dbs:
        dropped = drop_isolated_databases(
            container=args.container,
            network=args.network,
            backend_image=args.backend_image,
        )
        print(f"Dropped {len(dropped)} isolated database(s): {dropped}", flush=True)
        return 0
    if args.teardown:
        _cleanup_orphaned_test_containers(include_running=True)
        drop_isolated_databases(
            container=args.container,
            network=args.network,
            backend_image=args.backend_image,
        )
        if _container_exists(args.container):
            print(f"Removing {args.container}...", flush=True)
            _run(["docker", "rm", "-f", args.container])
        else:
            print(f"Container {args.container} does not exist.", flush=True)
        return 0

    password = _resolve_password()
    _ensure_network(args.network)
    _cleanup_orphaned_test_containers()
    _ensure_container(
        container=args.container,
        network=args.network,
        image=args.image,
        password=password,
        reset=args.reset,
        no_host_port=args.no_host_port,
    )
    _wait_healthy(args.container)
    _bootstrap_schema(args.container, args.network, args.backend_image, args.database, password)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except BootstrapError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(1)
