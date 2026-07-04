const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, 'content.js');
const lines = fs.readFileSync(src, 'utf8').split('\n');

// Helper to extract lines (1-indexed to match line numbers)
function getLines(start, end) {
  return lines.slice(start - 1, end).join('\n');
}

// Remove the IIFE wrapper and "use strict";
// Lines 1-7:
// 1: // Chrome extension content script — Unfold
// 2: (function () {
// 3:   "use strict";
// 4: 
// 5:   if (window.__IG_STATS_ANALYSER__) return;
// 6:   window.__IG_STATS_ANALYSER__ = true;
// 7: 

const files = {
  'config.js': [
    getLines(8, 45) // IG_APP_ID to cookiePatternCache
  ].join('\n\n'),

  'db.js': [
    getLines(46, 123) // IndexedDB Layer
  ].join('\n\n'),

  'state.js': [
    getLines(200, 249), // Smart Speed Controller
    getLines(250, 300), // State & Config
    getLines(301, 339)  // Storage
  ].join('\n\n'),

  'api.js': [
    getLines(433, 600)  // API
  ].join('\n\n'),

  'analysis.js': [
    getLines(124, 199), // Chunked Main-Thread Computation
    getLines(601, 627), // buildAnalysisIndexMain
    getLines(628, 818), // Analysis
    getLines(819, 853)  // Background Mode
  ].join('\n\n'),

  'utils.js': [
    getLines(854, 867), // esc, formatNumber
    getLines(956, 959), // csvEscape
    getLines(971, 979)  // downloadCsv
  ].join('\n\n'),

  'ui.js': [
    getLines(340, 372), // Loading UI Helpers
    getLines(373, 394), // Time Estimator
    getLines(395, 417), // Notices
    getLines(418, 432), // Background Mode UI
    getLines(868, 955), // invalidateFilterCache, getIndex, getActiveList, showToast, copyActiveList
    getLines(960, 970), // usersToCsvRows
    getLines(980, 1616), // Export CSV + Modals + Helpers
    getLines(1617, 1938), // Event Binding, FAB, Welcome
    getLines(1971, 2378) // Styles
  ].join('\n\n'),

  'content.js': [
    "// Chrome extension content script — Unfold",
    "if (window.__IG_STATS_ANALYSER__) return;", // Wait, we can't return from top-level in a normal script.
    "// Instead, we just check and set a flag",
    "if (!window.__IG_STATS_ANALYSER__) {",
    "  window.__IG_STATS_ANALYSER__ = true;",
    getLines(1939, 1970), // bootstrap()
    "  bootstrap();",
    "}"
  ].join('\n\n')
};

for (const [filename, content] of Object.entries(files)) {
  fs.writeFileSync(path.join(__dirname, filename), content);
  console.log('Created ' + filename);
}
