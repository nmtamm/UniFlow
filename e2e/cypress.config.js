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
      });
    },
  },
});
