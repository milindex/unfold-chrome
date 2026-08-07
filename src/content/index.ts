import { getLoggedInAccount, resolveAccount } from "./api";
import { state, getCachedAnalysis, loadAccountHistory } from "./state";
import { buildAnalysisIndexMain } from "./analysis";
import { readPersistentMirror } from "./persistence";
import { runOneTimeMigration } from "./migrate";
import { dbRestoreAll } from "../shared/db";
import {
  injectStyles,
  watchRouteChanges,
  applyPlacement,
  showWelcome,
  updateModalContent,
  openModal,
  closeModal,
  updateLoadingUI,
} from "./ui/index";

if (!(window as any).__IG_STATS_ANALYSER__) {
  (window as any).__IG_STATS_ANALYSER__ = true;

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
      // One-time migration of legacy stored data (runs only once).
      await runOneTimeMigration(state.account.username);

      let analysis = await getCachedAnalysis(state.account.username);

      // If extension storage was wiped (e.g. reinstall) but a persistent
      // mirror exists on instagram.com's page storage, restore from it.
      if (!analysis) {
        const mirror = readPersistentMirror(state.account.username);
        if (mirror) {
          await dbRestoreAll(mirror);
          analysis = await getCachedAnalysis(state.account.username);
        }
      }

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
      chrome.storage.local.get("unfold_welcomed", (r: any) => { if (!r?.unfold_welcomed) showWelcome(); });
    } catch { /* non-extension context */ }
  }

  bootstrap();
}

export { updateModalContent, openModal, closeModal, updateLoadingUI };
