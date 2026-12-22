const fs = require('node:fs');
const path = require('node:path');

async function main() {
  const [outputFile, browser, ...specs] = process.argv.slice(2);
  if (!outputFile || !browser || specs.length === 0) {
    throw new Error('Expected an output file, browser, and at least one spec.');
  }

  const cypress = require('cypress');
  const result = await cypress.run({
    project: __dirname,
    testingType: 'e2e',
    browser,
    spec: specs.join(','),
  });

  if (result.status === 'failed') {
    fs.writeFileSync(outputFile, JSON.stringify({ error: result.message, runs: [] }));
    return;
  }

  // Do not serialize the Cypress configuration, which can contain secrets.
  const runs = result.runs.map((run) => ({
    spec: path.relative(__dirname, run.spec.absolute).split(path.sep).join('/'),
    error: run.error,
    stats: run.stats,
    tests: run.tests.map((test) => ({
      title: test.title,
      state: test.state,
      error: test.displayError,
    })),
  }));
  fs.writeFileSync(outputFile, JSON.stringify({ runs }));
}

main().catch((error) => {
  console.error(`System test runner error: ${error.stack || error.message}`);
  process.exitCode = 1;
});