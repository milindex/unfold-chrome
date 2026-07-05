console.log('##%UNFOLD loaded: state.js');
  // ─── Smart Speed Controller ───────────────────────────────────────────────

  var speedCtrl = {
    baseDelay: 750,
    currentDelay: 750,
    errors: 0,
    lastSuccess: 0,
    throttled: false,
    total429: 0,

    init(delay) {
      this.baseDelay = delay;
      this.currentDelay = delay;
    },

    getDelay() { return this.currentDelay; },

    ok() {
      this.errors = 0;
      this.lastSuccess = Date.now();
      if (this.currentDelay > this.baseDelay) {
        this.currentDelay = Math.max(this.baseDelay, Math.round(this.currentDelay * 0.85));
      }
      this.throttled = false;
    },

    hit429() {
      this.errors++;
      this.total429++;
      this.currentDelay = Math.min(this.baseDelay * Math.pow(2, this.errors), 10000);
      this.throttled = true;
      return this.currentDelay;
    },

    hitError() {
      this.errors = Math.min(this.errors + 1, 4);
    },

    reset() {
      this.errors = 0;
      this.currentDelay = this.baseDelay;
      this.throttled = false;
    },

    setBase(delay) {
      this.baseDelay = delay;
      if (this.currentDelay < delay) this.currentDelay = delay;
    },
  };


  // ─── State ─────────────────────────────────────────────────────────────────

  var state = {
    account: null,
    settings: loadSettings(),
    open: false,
    panel: "main",
    loading: false,
    activeTab: "overview",
    search: "",
    toast: "",
    error: "",
    result: null,
    fromCache: false,
    abortController: null,
    renderLimit: 80,
    filterCache: null,
    searchTimer: null,
    modalRefs: null,
    fetchProgress: createFetchProgress(),
    bgRunning: false,
    compactView: loadSettings().compactView ?? false,
    bgPromise: null,
    bgResolve: null,
    notices: [],
    dbOk: true,
    storageWarn: false,
    animating: false,
    accountCheckedAt: 0,
    accountSyncPromise: null,
  };

  function createEmptyDiff() {
    return {
      gainedFollowers: [],
      lostFollowers: [],
      gainedFollowing: [],
      lostFollowing: [],
    };
  }

  function computeCountsFromLists(followers, followings) {
    const safeFollowers = Array.isArray(followers) ? followers : [];
    const safeFollowings = Array.isArray(followings) ? followings : [];
    const followerSet = new Set();
    const followingSet = new Set();

    for (let i = 0; i < safeFollowers.length; i++) followerSet.add(safeFollowers[i].username);
    for (let i = 0; i < safeFollowings.length; i++) followingSet.add(safeFollowings[i].username);

    const counts = {
      followers: safeFollowers.length,
      followings: safeFollowings.length,
      mutual: 0,
      dontFollowMeBack: 0,
      iDontFollowBack: 0,
    };

    for (let i = 0; i < safeFollowings.length; i++) {
      if (followerSet.has(safeFollowings[i].username)) counts.mutual++;
      else counts.dontFollowMeBack++;
    }
    for (let i = 0; i < safeFollowers.length; i++) {
      if (!followingSet.has(safeFollowers[i].username)) counts.iDontFollowBack++;
    }

    return counts;
  }

  // Normalize history entries so older saved data can still render safely.
  function normalizeHistoryEntry(entry, fallbackAnalysis) {
    const fallbackCounts = fallbackAnalysis
      ? (fallbackAnalysis.counts || computeCountsFromLists(fallbackAnalysis.followers, fallbackAnalysis.followings))
      : null;
    const diff = entry?.diff || createEmptyDiff();
    return {
      timestamp: entry?.timestamp || fallbackAnalysis?.analyzedAt || new Date().toISOString(),
      counts: entry?.counts || fallbackCounts,
      diff: {
        gainedFollowers: Array.isArray(diff.gainedFollowers) ? diff.gainedFollowers : [],
        lostFollowers: Array.isArray(diff.lostFollowers) ? diff.lostFollowers : [],
        gainedFollowing: Array.isArray(diff.gainedFollowing) ? diff.gainedFollowing : [],
        lostFollowing: Array.isArray(diff.lostFollowing) ? diff.lostFollowing : [],
      },
    };
  }

  // Hydrate account history and synthesize a fallback snapshot when only cache exists.
  async function loadAccountHistory(username, fallbackAnalysis) {
    if (!username) return [];
    const raw = await getHistory(username);
    const base = Array.isArray(raw) ? raw : [];
    const history = base.map((entry) => normalizeHistoryEntry(entry, fallbackAnalysis));

    if (!history.length && fallbackAnalysis) {
      history.push(normalizeHistoryEntry({
        timestamp: fallbackAnalysis.analyzedAt,
        counts: fallbackAnalysis.counts || computeCountsFromLists(fallbackAnalysis.followers, fallbackAnalysis.followings),
        diff: createEmptyDiff(),
      }, fallbackAnalysis));
    }

    history.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    return history;
  }

  function getRuntimeConfig() {
    const preset = SPEED_PRESETS[state.settings.speed] || SPEED_PRESETS.balanced;
    return {
      pageSize: preset.pageSize,
      pageDelayMs: preset.pageDelayMs,
      parallelLists: state.settings.parallelFetch !== false,
      listChunk: 80,
      searchDebounceMs: 120,
      fabSaveThrottleMs: 150,
    };
  }

  function createFetchProgress() {
    return {
      startTime: Date.now(),
      phase: "idle",
      followers: { count: 0, page: 0, done: false },
      following: { count: 0, page: 0, done: false },
      expectedFollowers: null,
      expectedFollowing: null,
    };
  }


  // ─── Storage (Settings in localStorage, Data in IndexedDB) ────────────────

  function loadSettings() {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_SETTINGS };
    try {
      const raw = localStorage.getItem(STORAGE.SETTINGS);
      if (!raw) return { ...DEFAULT_SETTINGS };
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings(next) {
    state.settings = { ...state.settings, ...next };
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE.SETTINGS, JSON.stringify(state.settings));
      if (typeof applyPlacement === 'function') applyPlacement();
    }
  }

  async function getCachedAnalysis(username) {
    if (typeof window !== 'undefined') {
      return new Promise(res => chrome.runtime.sendMessage({ type: "GET_CACHE", username }, res));
    }
    try {
      const data = await dbGet(`analysis_${username}`);
      if (!data) return null;
      if (data.version !== CACHE_VERSION || data.account?.username !== username) return null;
      return data;
    } catch {
      return null;
    }
  }

  async function saveCachedAnalysis(username, data) {
    if (typeof window !== 'undefined') return;
    const key = `analysis_${username}`;
    await dbSet(key, data);
  }

  async function getHistory(username) {
    if (typeof window !== 'undefined') {
      return new Promise(res => chrome.runtime.sendMessage({ type: "GET_HISTORY", username }, res));
    }
    try {
      const data = await dbGet(`history_${username}`);
      return data || [];
    } catch {
      return [];
    }
  }

  async function appendHistory(username, diffPayload) {
    if (typeof window !== 'undefined') return;
    const key = `history_${username}`;
    const history = (await dbGet(key)) || [];
    history.push(diffPayload);
    await dbSet(key, history);
  }

  async function clearStorage() {
    if (typeof window !== 'undefined') {
      return new Promise(res => chrome.runtime.sendMessage({ type: "CLEAR_CACHE", username: state.account?.username }, res));
    }
    await dbDelete(`analysis_${state.account?.username || ""}`);
    await dbDelete(`history_${state.account?.username || ""}`);
  }
