const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

async function main() {
  const [outputFile, browser, ...specs] = process.argv.slice(2);
  if (!outputFile || !browser || specs.length === 0) {
    throw new Error('Expected an output file, browser, and at least one spec.');
  }

  const cypress = require('cypress');
  const rawDir = process.env.UNIFLOW_COVERAGE_RAW_DIR;
  const reportDir = process.env.UNIFLOW_COVERAGE_REPORT_DIR;
  const mergedDir = rawDir ? path.join(path.dirname(rawDir), 'merged-raw') : null;
  if (mergedDir) {
    fs.mkdirSync(mergedDir, { recursive: true });
  }

  const runs = [];
  let runnerError = null;
  let totalFailures = 0;

  for (let i = 0; i < specs.length; i += 1) {
    const spec = specs[i];
    const result = await cypress.run({
      project: __dirname,
      testingType: 'e2e',
      browser,
      spec,
      config: { trashAssetsBeforeRuns: false },
    });

    if (result.status === 'failed') {
      runnerError = runnerError
        ? `${runnerError}\n${spec}: ${result.message}`
        : `${spec}: ${result.message}`;
      runs.push({
        spec,
        error: result.message || 'Cypress runner failed.',
        stats: {},
        tests: [],
      });
      totalFailures += 1;
    } else {
      for (const run of result.runs || []) {
        const relSpec = path.relative(__dirname, run.spec.absolute).split(path.sep).join('/');
        totalFailures += (run.stats && run.stats.failures) || 0;
        // Do not serialize the Cypress configuration, which can contain secrets.
        runs.push({
          spec: relSpec,
          error: run.error,
          stats: run.stats,
          tests: (run.tests || []).map((test) => {
            const attempts = Array.isArray(test.attempts) ? test.attempts.length : 1;
            return {
              title: test.title,
              state: test.state,
              duration: typeof test.duration === 'number' ? test.duration : 0,
              attempts,
              flaky: test.state === 'passed' && attempts > 1,
              error: test.displayError,
            };
          }),
        });
      }
    }

    if (mergedDir && rawDir) {
      const outJson = path.join(rawDir, 'out.json');
      if (fs.existsSync(outJson)) {
        fs.copyFileSync(outJson, path.join(mergedDir, `spec-${i}.json`));
      }
    }
  }

  if (mergedDir && reportDir) {
    const mergedFiles = fs.readdirSync(mergedDir).filter((f) => f.endsWith('.json'));
    if (mergedFiles.length > 0) {
      const nycBin = require.resolve('nyc/bin/nyc.js');
      execFileSync(
        process.execPath,
        [
          nycBin,
          'report',
          '--cwd',
          path.resolve(__dirname, '..', 'src', 'frontend'),
          '--temp-dir',
          mergedDir,
          '--report-dir',
          reportDir,
          '--reporter',
          'json-summary',
          '--reporter',
          'html',
        ],
        { cwd: __dirname, stdio: 'inherit' },
      );
    }
  }

  const payload = runnerError ? { error: runnerError, runs } : { runs };
  fs.writeFileSync(outputFile, JSON.stringify(payload));
  if (totalFailures > 0 || runnerError) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`System test runner error: ${error.stack || error.message}`);
  process.exitCode = 1;
});
