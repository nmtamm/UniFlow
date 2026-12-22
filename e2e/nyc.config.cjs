const rawDir = process.env.UNIFLOW_COVERAGE_RAW_DIR;
const reportDir = process.env.UNIFLOW_COVERAGE_REPORT_DIR;

module.exports = rawDir && reportDir
  ? {
      'temp-dir': rawDir,
      'report-dir': reportDir,
      reporter: ['json-summary', 'html'],
    }
  : {};
