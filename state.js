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
    bgPromise: null,
    bgResolve: null,
    notices: [],
    dbOk: true,
    storageWarn: false,
    animating: false,
  };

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