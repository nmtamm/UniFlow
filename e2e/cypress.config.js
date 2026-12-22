const { defineConfig } = require('cypress');
const { execFileSync } = require('node:child_process');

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

function runBackendSql(query) {
  const container = resolveBackendContainer();
  const code = `
import os
import pyodbc
import sys
import time
from dotenv import load_dotenv

load_dotenv()
conn_str = (
    "Driver={ODBC Driver 18 for SQL Server};"
    "Server=" + os.environ["SERVER"] + ";"
    "Database=" + os.environ["DATABASE"] + ";"
    "UID=" + os.environ["UID"] + ";"
    "PWD=" + os.environ["PWD"] + ";"
    "TrustServerCertificate=yes"
)
connection = None
for attempt in range(3):
    try:
        connection = pyodbc.connect(conn_str, autocommit=True, timeout=20)
        break
    except pyodbc.OperationalError:
        if attempt == 2:
            raise
        time.sleep(2)
cursor = connection.cursor()
cursor.execute(sys.argv[1])
while cursor.nextset():
    pass
connection.close()
`;

  execFileSync(
    'docker',
    ['exec', container, 'python', '-c', code, query],
    { stdio: 'pipe' },
  );
}

function runBackendSqlRows(query) {
  const container = resolveBackendContainer();
  const code = `
import json
import os
import pyodbc
import sys
import time
from dotenv import load_dotenv

load_dotenv()
conn_str = (
    "Driver={ODBC Driver 18 for SQL Server};"
    "Server=" + os.environ["SERVER"] + ";"
    "Database=" + os.environ["DATABASE"] + ";"
    "UID=" + os.environ["UID"] + ";"
    "PWD=" + os.environ["PWD"] + ";"
    "TrustServerCertificate=yes"
)
connection = None
for attempt in range(3):
    try:
        connection = pyodbc.connect(conn_str, autocommit=True, timeout=20)
        break
    except pyodbc.OperationalError:
        if attempt == 2:
            raise
        time.sleep(2)
cursor = connection.cursor()
cursor.execute(sys.argv[1])
columns = [column[0] for column in cursor.description] if cursor.description else []
rows = cursor.fetchall() if cursor.description else []
print(json.dumps([[value.isoformat() if hasattr(value, "isoformat") else value for value in row] for row in rows]))
print("__COLUMNS__" + json.dumps(columns))
connection.close()
`;

  const output = execFileSync(
    'docker',
    ['exec', container, 'python', '-c', code, query],
    { stdio: 'pipe', encoding: 'utf8' },
  );
  const lines = output.trim().split('\n');
  const rows = JSON.parse(lines[0] || '[]');
  return rows;
}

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
    video: false,
    screenshotOnRunFailure: true,
    setupNodeEvents(on, config) {
      require('@cypress/code-coverage/task')(on, config);
      on('task', {
        runSql(query) {
          try {
            runBackendSql(query);
            return { ok: true };
          } catch (error) {
            return { ok: false, error: error.stderr?.toString() || error.message };
          }
        },
        runSqlRows(query) {
          try {
            return { ok: true, rows: runBackendSqlRows(query) };
          } catch (error) {
            return {
              ok: false,
              error: error.stderr?.toString() || error.message,
              rows: [],
            };
          }
        },
      });
      return config;
    },
  },
});
