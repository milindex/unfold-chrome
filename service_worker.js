// Unfold service worker

// Import all required modules for background analysis
try {
  importScripts(
    'config.js',
    'utils.js',
    'db.js',
    'state.js',
    'api.js',
    'sw_stubs.js',
    'analysis.js'
  );
  console.log("Unfold Service Worker: Dependencies loaded successfully.");
} catch (err) {
  console.error("Unfold Service Worker failed to load dependencies:", err);
}

chrome.runtime.onInstalled.addListener(() => {
  console.log("Unfold installed. Navigate to instagram.com to use it.");
});
