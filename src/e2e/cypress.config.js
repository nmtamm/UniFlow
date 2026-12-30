const { defineConfig } = require('cypress');
const { execFileSync, spawn } = require('node:child_process');
const readline = require('node:readline');

function resolveBackendContainer() {
  if (process.env.BACKEND_CONTAINER) {
    return process.env.BACKEND_CONTAINER;
  }
  try {
    const names = execFileSync('docker', ['ps', '--format', '{{.Names}}'], {
      encoding: 'utf8',
    })
      .split('\n')
      .map((name) => name.trim());
    if (names.includes('backendcontainer')) return 'backendcontainer';
    if (names.includes('mycontainer')) return 'mycontainer';
  } catch {
    // Fall back to default container name from backend README
  }
  return 'backendcontainer';
}

const PERSISTENT_SQL_SCRIPT = `
import json, os, pyodbc, sys, time
from dotenv import load_dotenv

load_dotenv()
if os.environ.get("SERVER") != "local-mssql,1433":
    sys.exit("System tests require SERVER=local-mssql,1433")
conn_str = (
    "Driver={ODBC Driver 18 for SQL Server};"
    "Server=" + os.environ["SERVER"] + ";"
    "Database=" + os.environ["DATABASE"] + ";"
    "UID=" + os.environ["UID"] + ";"
    "PWD=" + os.environ["PWD"] + ";"
    "TrustServerCertificate=yes"
)
conn = None

def connect():
    global conn
    for attempt in range(3):
        try:
            conn = pyodbc.connect(conn_str, autocommit=True, timeout=20)
            return
        except pyodbc.OperationalError:
            if attempt == 2:
                raise
            time.sleep(1)

for raw in sys.stdin:
    raw = raw.strip()
    if not raw:
        continue
    req = json.loads(raw)
    mode = req["mode"]
    query = req["query"]
    for attempt in range(2):
        try:
            if conn is None:
                connect()
            cur = conn.cursor()
            cur.execute(query)
            if mode == "rows":
                rows = cur.fetchall() if cur.description else []
                out = [[v.isoformat() if hasattr(v, "isoformat") else v for v in row] for row in rows]
                print(json.dumps({"ok": True, "rows": out}), flush=True)
            else:
                while cur.nextset():
                    pass
                print(json.dumps({"ok": True}), flush=True)
            break
        except pyodbc.Error as exc:
            try:
                if conn is not None:
                    conn.close()
            except Exception:
                pass
            conn = None
            if attempt == 1:
                print(json.dumps({"ok": False, "error": str(exc)}), flush=True)
        except Exception as exc:
            print(json.dumps({"ok": False, "error": str(exc)}), flush=True)
            break
`;

const parsedSqlTimeout = Number.parseInt(process.env.UNIFLOW_SQL_TIMEOUT_MS ?? '30000', 10);
const sqlTimeoutMs = Number.isFinite(parsedSqlTimeout) && parsedSqlTimeout >= 5000 ? parsedSqlTimeout : 30_000;

const parsedTestRetries = Number.parseInt(process.env.CYPRESS_TEST_RETRIES ?? '1', 10);
const runModeRetries = Number.isFinite(parsedTestRetries) && parsedTestRetries >= 0 ? parsedTestRetries : 1;

class PersistentSqlClient {
  constructor() {
    this.proc = null;
    this.rl = null;
    this.stderr = '';
    this.queue = Promise.resolve();
    this.pending = null;
  }

  _reset(reason, isTransportError = true) {
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.resolve({
        ok: false,
        error: reason || this.stderr || 'SQL helper exited.',
        _transportError: isTransportError,
      });
      this.pending = null;
    }
    if (this.rl) {
      this.rl.close();
      this.rl = null;
    }
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
    }
    this.stderr = '';
  }

  _ensureStarted() {
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) {
      return;
    }
    const container = resolveBackendContainer();
    const proc = spawn('docker', ['exec', '-i', container, 'python', '-u', '-c', PERSISTENT_SQL_SCRIPT], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.proc = proc;
    this.stderr = '';
    proc.stdin.on('error', () => {
      // Prevent unhandled EPIPE crashes; exit/timeout handlers resolve pending requests.
    });
    proc.stderr.on('data', (chunk) => {
      this.stderr = (this.stderr + chunk.toString()).slice(-2000);
    });
    proc.on('exit', (code) => {
      if (this.proc === proc) {
        this._reset(`SQL helper exited with code ${code}: ${this.stderr}`.trim(), true);
      }
    });
    this.rl = readline.createInterface({ input: proc.stdout });
    this.rl.on('line', (line) => {
      if (!this.pending) return;
      const { resolve, timer } = this.pending;
      this.pending = null;
      clearTimeout(timer);
      try {
        resolve(JSON.parse(line));
      } catch (err) {
        resolve({ ok: false, error: `Invalid SQL helper JSON: ${err.message}`, _transportError: false });
      }
    });
  }

  _runOnce(mode, query) {
    const task = this.queue.then(
      () =>
        new Promise((resolve) => {
          this._ensureStarted();
          const timer = setTimeout(() => {
            this._reset(`SQL helper timed out after ${sqlTimeoutMs}ms.`, true);
          }, sqlTimeoutMs);
          this.pending = { resolve, timer };
          try {
            this.proc.stdin.write(`${JSON.stringify({ mode, query })}\n`);
          } catch (err) {
            this._reset(`SQL helper write failed: ${err.message}`, true);
          }
        }),
    );
    this.queue = task.catch(() => {});
    return task;
  }

  async run(mode, query) {
    let res = await this._runOnce(mode, query);
    if (mode === 'rows' && res && !res.ok && res._transportError) {
      res = await this._runOnce(mode, query);
    }
    if (res && Object.prototype.hasOwnProperty.call(res, '_transportError')) {
      const { _transportError, ...clean } = res;
      return clean;
    }
    return res;
  }

  close() {
    this._reset('Cypress exited.', false);
  }
}

const sqlClient = new PersistentSqlClient();
process.on('exit', () => sqlClient.close());

module.exports = defineConfig({
  allowCypressEnv: false,
  expose: {
    apiBaseUrl: process.env.UNIFLOW_API_BASE_URL || 'http://localhost:8000/api',
  },
  e2e: {
    baseUrl: process.env.UNIFLOW_FRONTEND_BASE_URL || 'http://localhost:5173',
    specPattern: 'tests/**/*.cy.js',
    supportFile: 'support/e2e.js',
    viewportWidth: 1440,
    viewportHeight: 900,
    defaultCommandTimeout: 15_000,
    requestTimeout: 15_000,
    responseTimeout: 15_000,
    pageLoadTimeout: 60_000,
    taskTimeout: 60_000,
    retries: { runMode: runModeRetries, openMode: 0 },
    video: false,
    screenshotOnRunFailure: true,
    setupNodeEvents(on, config) {
      on('before:browser:launch', (browser, options) => {
        if (browser.family === 'chromium' && browser.name !== 'electron') {
          options.args.push('--mute-audio');
        } else if (browser.family === 'firefox') {
          options.preferences['media.volume_scale'] = '0.0';
        }
        return options;
      });
      require('@cypress/code-coverage/task')(on, config);
      on('task', {
        runSql(query) {
          return sqlClient.run('exec', query);
        },
        runSqlRows(query) {
          return sqlClient.run('rows', query).then((res) => (res.ok ? res : { ...res, rows: [] }));
        },
      });
      return config;
    },
  },
});
