import { execFileSync } from 'node:child_process';
import { defineConfig } from 'cypress';

export default defineConfig({
  e2e: {
    baseUrl: 'http://localhost:5173',
    specPattern: 'cypress/e2e/**/*.cy.ts',
    supportFile: 'cypress/support/e2e.ts',
    viewportWidth: 1440,
    viewportHeight: 900,
    defaultCommandTimeout: 12000,
    video: false,
    env: {
      apiBase: 'http://localhost:8000/api',
    },
    setupNodeEvents(on) {
      on('task', {
        runSql(query: string): string {
          return execFileSync(
            'docker',
            [
              'exec',
              'local-mssql',
              '/opt/mssql-tools18/bin/sqlcmd',
              '-S',
              'localhost',
              '-U',
              'sa',
              '-P',
              'LocalStrongPassword123!',
              '-C',
              '-I',
              '-h',
              '-1',
              '-W',
              '-d',
              'UniFlowDB',
              '-b',
              '-Q',
              query,
            ],
            { encoding: 'utf8' },
          ).trim();
        },
      });
    },
  },
});
