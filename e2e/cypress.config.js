const { defineConfig } = require('cypress');
const { execFileSync } = require('node:child_process');

function runBackendSql(query) {
  const code = `
import os
import pyodbc
import sys

connection = pyodbc.connect(
    "Driver={ODBC Driver 18 for SQL Server};"
    "Server=" + os.environ["SERVER"] + ";"
    "Database=" + os.environ["DATABASE"] + ";"
    "UID=" + os.environ["UID"] + ";"
    "PWD=" + os.environ["PWD"] + ";"
    "TrustServerCertificate=yes",
    autocommit=True,
)
cursor = connection.cursor()
cursor.execute(sys.argv[1])
connection.close()
`;

  execFileSync(
    'docker',
    ['exec', 'backendcontainer', 'python', '-c', code, query],
    { stdio: 'pipe' },
  );
}

function runBackendSqlRows(query) {
  const code = `
import json
import os
import pyodbc
import sys

connection = pyodbc.connect(
    "Driver={ODBC Driver 18 for SQL Server};"
    "Server=" + os.environ["SERVER"] + ";"
    "Database=" + os.environ["DATABASE"] + ";"
    "UID=" + os.environ["UID"] + ";"
    "PWD=" + os.environ["PWD"] + ";"
    "TrustServerCertificate=yes",
    autocommit=True,
)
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
    ['exec', 'backendcontainer', 'python', '-c', code, query],
    { stdio: 'pipe', encoding: 'utf8' },
  );
  const lines = output.trim().split('\n');
  const rows = JSON.parse(lines[0] || '[]');
  return rows;
}

module.exports = defineConfig({
  allowCypressEnv: false,
  e2e: {
    baseUrl: 'http://localhost:5173',
    viewportWidth: 1440,
    viewportHeight: 900,
    defaultCommandTimeout: 15_000,
    requestTimeout: 15_000,
    responseTimeout: 15_000,
    video: false,
    screenshotOnRunFailure: true,
    setupNodeEvents(on) {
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
    },
  },
});
