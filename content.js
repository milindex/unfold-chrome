console.log('##%UNFOLD loaded: content.js');
// Chrome extension content script — Unfold

if (!window.__IG_STATS_ANALYSER__) {
  window.__IG_STATS_ANALYSER__ = true;

  async function bootstrap() {
    injectStyles();
    watchRouteChanges();

    const cached = await getCachedAnalysis("");
    // try to restore from cache on startup
    try {
      state.account = await getLoggedInAccount();
    } catch { /* not logged in */ }

    if (state.account?.username) {
      const analysis = await getCachedAnalysis(state.account.username);
      if (analysis) {
        state.result = {
          account: analysis.account,
          followers: analysis.followers,
          followings: analysis.followings,
          counts: buildAnalysisIndexMain(analysis.followers, analysis.followings),
          analyzedAt: analysis.analyzedAt,
        };
        state.fromCache = true;
        state.activeTab = "overview";
      }
    }

    applyPlacement();
    try {
      chrome.storage.local.get("unfold_welcomed", (r) => { if (!r?.unfold_welcomed) showWelcome(); });
    } catch { /* non-extension context */ }
  }

  bootstrap();
}