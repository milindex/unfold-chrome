console.log('##%UNFOLD loaded: content.js');
// Chrome extension content script — Unfold

if (!window.__IG_STATS_ANALYSER__) {
  window.__IG_STATS_ANALYSER__ = true;

  async function bootstrap() {
    injectStyles();
    watchRouteChanges();
    // try to restore from cache on startup
    try {
      state.account = await resolveAccount();
      state.accountCheckedAt = Date.now();
    } catch { /* not logged in */ }

    if (!state.account?.username) {
      try {
        state.account = await getLoggedInAccount();
      } catch { /* not logged in */ }
    }

    if (state.account?.username) {
      const analysis = await getCachedAnalysis(state.account.username);
      state.account.history = await loadAccountHistory(state.account.username, analysis);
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
