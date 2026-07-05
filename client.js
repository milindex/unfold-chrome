console.log('##%UNFOLD loaded: client.js');
// ─── Service Worker Bridge ──────────────────────────────────────────────────

function runAnalysis() {
  state.loading = true;
  state.bgRunning = true;
  state.error = "";
  state.fromCache = false;
  state.fetchProgress.phase = "resolve";
  renderModal(true);
  chrome.runtime.sendMessage({ type: "START_ANALYSIS", settings: state.settings });
}

function runAnalysisBg() {
  state.bgRunning = true;
  setBgBadge(true);
  renderModal(true);
  closeModal();
  chrome.runtime.sendMessage({ type: "START_ANALYSIS", settings: state.settings });
}

  async function refreshAccountHistory(username, fallbackAnalysis) {
    if (!username) return;
    const nextAccount = state.account ? { ...state.account } : { username };
    nextAccount.username = nextAccount.username || username;
    nextAccount.history = await loadAccountHistory(username, fallbackAnalysis);
    state.account = nextAccount;
  }

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "PROGRESS_UPDATE") {
    state.fetchProgress = msg.payload;
    if (state.open && state.loading) {
      updateLoadingUI();
    }
  } else if (msg.type === "SET_NOTICES") {
    setNotices(msg.payload);
  } else if (msg.type === "CLEAR_NOTICES") {
    clearNotices();
  } else if (msg.type === "ANALYSIS_COMPLETE") {
    state.result = msg.payload;
    state.loading = false;
    state.bgRunning = false;
    setBgBadge(false);
    if (state.account) {
      state.account.followerCount = msg.payload?.counts?.followers ?? state.account.followerCount;
      state.account.followingCount = msg.payload?.counts?.followings ?? state.account.followingCount;
      state.accountCheckedAt = Date.now();
    }
    refreshAccountHistory(msg.payload?.account?.username, msg.payload).then(() => {
      if (state.open) {
        clearNotices();
        updateModalContent();
      } else {
        showToast("Analysis complete in background");
      }
    });
  } else if (msg.type === "ANALYSIS_ERROR") {
    state.loading = false;
    state.bgRunning = false;
    state.error = msg.payload;
    setBgBadge(false);
    if (state.open) {
      updateModalContent();
    }
  }
});

function buildAnalysisIndexMain(followers, followings) {
  const followerSet = new Set();
  const followingSet = new Set();

  for (let i = 0; i < followers.length; i++) followerSet.add(followers[i].username);
  for (let i = 0; i < followings.length; i++) followingSet.add(followings[i].username);

  const counts = {
    followers: followers.length,
    followings: followings.length,
    mutual: 0,
    dontFollowMeBack: 0,
    iDontFollowBack: 0,
  };

  for (let i = 0; i < followings.length; i++) {
    if (followerSet.has(followings[i].username)) counts.mutual++;
    else counts.dontFollowMeBack++;
  }
  for (let i = 0; i < followers.length; i++) {
    if (!followingSet.has(followers[i].username)) counts.iDontFollowBack++;
  }

  return counts;
}
