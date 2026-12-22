const path = require('node:path');

const rawDir = process.env.UNIFLOW_COVERAGE_RAW_DIR;
const reportDir = process.env.UNIFLOW_COVERAGE_REPORT_DIR;

module.exports = rawDir && reportDir
  ? {
      cwd: path.resolve(__dirname, '..', 'src', 'frontend'),
      'temp-dir': rawDir,
      'report-dir': reportDir,
      reporter: ['json-summary', 'html'],
    }
  : {};
