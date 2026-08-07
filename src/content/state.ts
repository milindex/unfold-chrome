import { DEFAULT_SETTINGS, SPEED_PRESETS, STORAGE, CACHE_VERSION } from "../shared/constants";
import { dbGet, dbSet, dbDelete } from "../shared/db";

export const speedCtrl = {
  baseDelay: 750,
  currentDelay: 750,
  errors: 0,
  lastSuccess: 0,
  throttled: false,
  total429: 0,

  init(delay: number) {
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

  setBase(delay: number) {
    this.baseDelay = delay;
    if (this.currentDelay < delay) this.currentDelay = delay;
  },
};

export function loadSettings(): Record<string, any> {
  if (typeof localStorage === "undefined") return { ...DEFAULT_SETTINGS };
  try {
    const raw = localStorage.getItem(STORAGE.SETTINGS);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export interface User {
  username: string;
  full_name: string;
  id: string;
  profile_pic_url: string;
  is_verified: boolean;
  is_private: boolean;
}

export interface Diff {
  gainedFollowers: User[];
  lostFollowers: User[];
  gainedFollowing: User[];
  lostFollowing: User[];
}

export interface HistoryEntry {
  timestamp: string;
  counts?: Counts;
  diff?: Diff;
}

export interface Counts {
  followers: number;
  followings: number;
  mutual: number;
  dontFollowMeBack: number;
  iDontFollowBack: number;
}

export interface AnalysisResult {
  account: { username: string; userId?: string };
  followers: User[];
  followings: User[];
  counts: Counts;
  analyzedAt: string;
}

export interface FetchProgress {
  startTime: number;
  phase: string;
  followers: { count: number; page: number; done: boolean };
  following: { count: number; page: number; done: boolean };
  expectedFollowers: number | null;
  expectedFollowing: number | null;
  _computePct?: number;
}

export function createFetchProgress(): FetchProgress {
  return {
    startTime: Date.now(),
    phase: "idle",
    followers: { count: 0, page: 0, done: false },
    following: { count: 0, page: 0, done: false },
    expectedFollowers: null,
    expectedFollowing: null,
  };
}

export function createEmptyDiff(): Diff {
  return { gainedFollowers: [], lostFollowers: [], gainedFollowing: [], lostFollowing: [] };
}

export function computeCountsFromLists(followers?: User[], followings?: User[]): Counts {
  const safeFollowers = Array.isArray(followers) ? followers : [];
  const safeFollowings = Array.isArray(followings) ? followings : [];
  const followerSet = new Set<string>();
  const followingSet = new Set<string>();

  for (const u of safeFollowers) followerSet.add(u.username);
  for (const u of safeFollowings) followingSet.add(u.username);

  const counts: Counts = {
    followers: safeFollowers.length,
    followings: safeFollowings.length,
    mutual: 0,
    dontFollowMeBack: 0,
    iDontFollowBack: 0,
  };

  for (const u of safeFollowings) {
    if (followerSet.has(u.username)) counts.mutual++;
    else counts.dontFollowMeBack++;
  }
  for (const u of safeFollowers) {
    if (!followingSet.has(u.username)) counts.iDontFollowBack++;
  }

  return counts;
}

export const state: {
  account: any;
  settings: Record<string, any>;
  open: boolean;
  panel: string;
  loading: boolean;
  activeTab: string;
  search: string;
  toast: string;
  error: string;
  result: AnalysisResult | null;
  fromCache: boolean;
  abortController: AbortController | null;
  renderLimit: number;
  filterCache: { key: string; list: User[] } | null;
  searchTimer: number | null;
  modalRefs: any;
  fetchProgress: FetchProgress;
  bgRunning: boolean;
  compactView: boolean;
  bgPromise: Promise<any> | null;
  bgResolve: ((value: any) => void) | null;
  notices: any[];
  dbOk: boolean;
  storageWarn: boolean;
  animating: boolean;
  accountCheckedAt: number;
  accountSyncPromise: Promise<any> | null;
} = {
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

export function getRuntimeConfig() {
  const preset = SPEED_PRESETS[state.settings.speed as keyof typeof SPEED_PRESETS] || SPEED_PRESETS.balanced;
  return {
    pageSize: preset.pageSize,
    pageDelayMs: preset.pageDelayMs,
    parallelLists: state.settings.parallelFetch !== false,
    listChunk: 80,
    searchDebounceMs: 120,
    fabSaveThrottleMs: 150,
  };
}

export function saveSettings(next: Record<string, any>): void {
  state.settings = { ...state.settings, ...next };
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(STORAGE.SETTINGS, JSON.stringify(state.settings));
    applyPlacement?.();
  }
}

export async function getCachedAnalysis(username: string) {
  try {
    const data = await dbGet(`analysis_${username}`);
    if (!data) return null;
    if (data.version !== CACHE_VERSION || data.account?.username !== username) return null;
    return data;
  } catch {
    return null;
  }
}

export async function saveCachedAnalysis(username: string, data: any): Promise<void> {
  const key = `analysis_${username}`;
  await dbSet(key, data);
}

export async function getHistory(username: string) {
  try {
    const data = await dbGet(`history_${username}`);
    return data || [];
  } catch {
    return [];
  }
}

export async function appendHistory(username: string, diffPayload: any): Promise<void> {
  const key = `history_${username}`;
  const history = (await dbGet(key)) || [];
  history.push(diffPayload);
  await dbSet(key, history);
}

export async function clearStorage(): Promise<void> {
  await dbDelete(`analysis_${state.account?.username || ""}`);
  await dbDelete(`history_${state.account?.username || ""}`);
}

export function normalizeHistoryEntry(entry: any, fallbackAnalysis: any): HistoryEntry {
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

export async function loadAccountHistory(username: string, fallbackAnalysis: any): Promise<HistoryEntry[]> {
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

  history.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  return history;
}

let applyPlacement: (() => void) | null = null;
export function registerApplyPlacement(fn: () => void): void {
  applyPlacement = fn;
}
