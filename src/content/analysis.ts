import { formatNumber } from "../shared/utils";
import { state, createFetchProgress, createEmptyDiff, getRuntimeConfig, speedCtrl, saveCachedAnalysis, appendHistory, getCachedAnalysis, loadAccountHistory } from "./state";
import type { Counts, Diff, User } from "./state";
import { resolveAccount, fetchRelationshipList } from "./api";
import { persistAfterAnalysis } from "./persistence";
import { trackProgressUpdate, updateLoadingUI, renderModal, updateModalContent, setNotices, clearNotices, setBgBadge, invalidateFilterCache, showToast, closeModal } from "./ui/index";

const CHUNK_SIZE = 5000;

function chunkedBuildIndex(followers: User[], followings: User[], onChunk: (pct: number) => void): Promise<Counts> {
  const total = followings.length + followers.length;
  const followerSet = new Set<string>();
  const followingSet = new Set<string>();
  let processed = 0;

  for (const u of followers) followerSet.add(u.username);
  for (const u of followings) followingSet.add(u.username);

  const counts: Counts = {
    followers: followers.length,
    followings: followings.length,
    mutual: 0,
    dontFollowMeBack: 0,
    iDontFollowBack: 0,
  };

  function processChunk(start: number) {
    const end = Math.min(start + CHUNK_SIZE, followings.length);
    for (let i = start; i < end; i++) {
      if (followerSet.has(followings[i].username)) counts.mutual++;
      else counts.dontFollowMeBack++;
    }
    processed += end - start;

    if (end < followings.length) {
      onChunk(97 + Math.round((processed / total) * 2));
      setTimeout(() => processChunk(end), 0);
      return;
    }

    processed = 0;
    function processFollowers(start2: number) {
      const end2 = Math.min(start2 + CHUNK_SIZE, followers.length);
      for (let i = start2; i < end2; i++) {
        if (!followingSet.has(followers[i].username)) counts.iDontFollowBack++;
      }
      processed += end2 - start2;

      if (end2 < followers.length) {
        onChunk(99);
        setTimeout(() => processFollowers(end2), 0);
        return;
      }
      onChunk(100);
    }
    setTimeout(() => processFollowers(0), 0);
  }

  return new Promise((resolve) => {
    if (total < CHUNK_SIZE) {
      for (const u of followings) {
        if (followerSet.has(u.username)) counts.mutual++;
        else counts.dontFollowMeBack++;
      }
      for (const u of followers) {
        if (!followingSet.has(u.username)) counts.iDontFollowBack++;
      }
      onChunk(100);
      resolve(counts);
    } else {
      processChunk(0);
      const interval = setInterval(() => {
        if (processed >= total) {
          clearInterval(interval);
          resolve(counts);
        }
      }, 100);
    }
  });
}

function buildAnalysisIndexMain(followers: User[], followings: User[]): Counts {
  const followerSet = new Set<string>();
  const followingSet = new Set<string>();

  for (const u of followers) followerSet.add(u.username);
  for (const u of followings) followingSet.add(u.username);

  const counts: Counts = {
    followers: followers.length,
    followings: followings.length,
    mutual: 0,
    dontFollowMeBack: 0,
    iDontFollowBack: 0,
  };

  for (const u of followings) {
    if (followerSet.has(u.username)) counts.mutual++;
    else counts.dontFollowMeBack++;
  }
  for (const u of followers) {
    if (!followingSet.has(u.username)) counts.iDontFollowBack++;
  }

  return counts;
}

function computeDiff(oldFollowers: User[], oldFollowing: User[], newFollowers: User[], newFollowing: User[]): Diff {
  const key = (u: User) => String(u?.id || u?.username);
  const oldFw = new Set(oldFollowers.map(key));
  const oldFg = new Set(oldFollowing.map(key));
  const newFw = new Set(newFollowers.map(key));
  const newFg = new Set(newFollowing.map(key));

  return {
    gainedFollowers: newFollowers.filter((u) => !oldFw.has(key(u))),
    lostFollowers: oldFollowers.filter((u) => !newFw.has(key(u))),
    gainedFollowing: newFollowing.filter((u) => !oldFg.has(key(u))),
    lostFollowing: oldFollowing.filter((u) => !newFg.has(key(u))),
  };
}

export async function runAnalysis(): Promise<void> {
  const wasBg = state.bgRunning;
  state.bgRunning = true;
  state.loading = true;
  state.error = "";
  state.fromCache = false;
  state.renderLimit = getRuntimeConfig().listChunk;
  invalidateFilterCache();
  state.modalRefs = null;
  state.fetchProgress = createFetchProgress();
  state.fetchProgress.phase = "resolve";
  if (!wasBg) renderModal(true);

  state.abortController?.abort();
  state.abortController = new AbortController();
  const { signal } = state.abortController;

  try {
    const account = await resolveAccount(signal);
    state.account = account;
    state.fetchProgress.expectedFollowers = account.followerCount;
    state.fetchProgress.expectedFollowing = account.followingCount;
    state.fetchProgress.phase = "fetch";
    updateLoadingUI();

    const cfg = getRuntimeConfig();
    speedCtrl.setBase(cfg.pageDelayMs);

    const existingCache = await getCachedAnalysis(account.username);

    let followers: User[];
    let followings: User[];
    let followerMaxId = "";
    let followingMaxId = "";

    if (cfg.parallelLists) {
      const [fRes, gRes] = await Promise.all([
        fetchRelationshipList(account.userId, "followers", (u) => {
          trackProgressUpdate(u);
          updateLoadingUI();
        }, signal, ""),
        fetchRelationshipList(account.userId, "following", (u) => {
          trackProgressUpdate(u);
          updateLoadingUI();
        }, signal, ""),
      ]);
      followers = fRes.users;
      followings = gRes.users;
      followerMaxId = fRes.lastMaxId;
      followingMaxId = gRes.lastMaxId;
    } else {
      const fRes = await fetchRelationshipList(account.userId, "followers", (u) => {
        trackProgressUpdate(u);
        updateLoadingUI();
      }, signal, "");
      const gRes = await fetchRelationshipList(account.userId, "following", (u) => {
        trackProgressUpdate(u);
        updateLoadingUI();
      }, signal, "");
      followers = fRes.users;
      followings = gRes.users;
      followerMaxId = fRes.lastMaxId;
      followingMaxId = gRes.lastMaxId;
    }

    state.fetchProgress.phase = "compute";
    state.fetchProgress.followers.done = true;
    state.fetchProgress.following.done = true;
    updateLoadingUI();

    let counts = await chunkedBuildIndex(followers, followings, (pct) => {
      state.fetchProgress._computePct = pct;
      if (state.modalRefs?.pctEl) state.modalRefs.pctEl.textContent = `${pct}%`;
      if (state.modalRefs?.fillEl) state.modalRefs.fillEl.style.width = `${pct}%`;
    });

    const result = {
      account: { username: account.username, userId: account.userId },
      followers,
      followings,
      counts,
      analyzedAt: new Date().toISOString(),
    };

    state.result = result;
    state.fromCache = false;

    const oldCache = await getCachedAnalysis(account.username);

    const cachePayload = {
      version: 2,
      account: { username: account.username, userId: account.userId },
      followers,
      followings,
      followerMaxId,
      followingMaxId,
      analyzedAt: new Date().toISOString(),
      incremental: true,
    };
    await saveCachedAnalysis(account.username, cachePayload);

    const historyEntry = {
      timestamp: cachePayload.analyzedAt,
      counts,
      diff: createEmptyDiff(),
    };
    if (oldCache && oldCache.followers && oldCache.followings) {
      // Guard against truncated baseline caches (e.g. from an interrupted or
      // resumed scan): if the previous snapshot has far fewer users than the
      // account's live counts, the lists are incomplete and any diff against
      // them would be a false positive.
      const liveF = account.followerCount || 0;
      const liveG = account.followingCount || 0;
      const baselineComplete =
        (liveF === 0 || oldCache.followers.length >= liveF * 0.7) &&
        (liveG === 0 || oldCache.followings.length >= liveG * 0.7);
      if (baselineComplete) {
        historyEntry.diff = computeDiff(oldCache.followers, oldCache.followings, followers, followings);
      }
    }
    await appendHistory(account.username, historyEntry);

    clearNotices();

    const totalSize = followers.length + followings.length;
    if (totalSize > 15000) {
      setNotices([{
        type: "warn",
        text: `Large dataset (${formatNumber(totalSize)} users) — list navigation may be slower`,
      }]);
    }

    state.fetchProgress.phase = "done";
    state.activeTab = "overview";
    invalidateFilterCache();

    state.account = state.account || { username: account.username, userId: account.userId };
    state.account.username = account.username;
    state.account.followerCount = counts.followers;
    state.account.followingCount = counts.followings;
    state.accountCheckedAt = Date.now();
    state.account.history = await loadAccountHistory(account.username, result);

    await persistAfterAnalysis(account.username);
  } catch (err: any) {
    if (err.name === "AbortError") return;
    if (err.message === "429") {
      speedCtrl.hit429();
      state.error = `Rate limited by Instagram. Slowdown applied (now ${Math.round(speedCtrl.getDelay() / 1000)}s between requests). Please try again.`;
      setNotices([{
        type: "error",
        text: `Instagram rate limit hit. ${speedCtrl.total429} total 429s this session.`,
      }]);
    } else {
      state.error = err.message || String(err);
      if (state.settings.debug) {
        const details = [
          `Type: ${err.name || "N/A"}`,
          `URL: ${err.stack?.split("\n")[0] || "N/A"}`,
          `Phase: ${state.fetchProgress.phase}`,
          `Followers: ${state.fetchProgress.followers.count}`,
          `Following: ${state.fetchProgress.following.count}`,
          `Speed: ${speedCtrl.baseDelay}ms base / ${Math.round(speedCtrl.getDelay())}ms current`,
          `429s: ${speedCtrl.total429}`,
        ];
        state.error += `\n\n[Debug]\n${details.join("\n")}`;
      }
    }
  } finally {
    state.loading = false;
    if (!state.bgRunning) {
      renderModal(true);
    } else {
      endBackground();
    }
  }
}

function startBackground() {
  state.bgRunning = true;
  setBgBadge(true);
  state.bgPromise = new Promise((resolve) => { state.bgResolve = resolve; });
}

function endBackground() {
  state.bgRunning = false;
  state.loading = false;
  state.fetchProgress.phase = "done";
  setBgBadge(false);
  if (state.bgResolve) {
    state.bgResolve(state.result);
    state.bgResolve = null;
  }
  state.bgPromise = null;
  if (state.result) {
    if (state.open) {
      clearNotices();
      updateModalContent();
    } else {
      showToast("Analysis complete in background");
    }
  }
}

export async function runAnalysisBg() {
  startBackground();
  renderModal(true);
  closeModal();
  await runAnalysis();
}

export { buildAnalysisIndexMain, chunkedBuildIndex, computeDiff };
