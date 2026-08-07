export const IG_APP_ID = "936619743392459";
export const API_BASE = "https://www.instagram.com/api/v1";
export const ROOT_ID = "ig-stats-analyser-root";
export const FAB_ID = "ig-stats-analyser-fab";
export const CACHE_VERSION = 2;
export const DB_NAME = "IGSA_DB";
export const DB_VERSION = 1;
export const DB_STORE = "analysis";

export const STORAGE = {
  SETTINGS: "igsa-settings-v1",
  FAB_POS: "igsa-fab-position",
  MIRROR: "igsa-persistent-mirror-v1",
};

export const SPEED_PRESETS = {
  fast: { pageDelayMs: 400, pageSize: 50, label: "Fast" },
  balanced: { pageDelayMs: 750, pageSize: 50, label: "Balanced" },
  safe: { pageDelayMs: 1200, pageSize: 50, label: "Safe" },
};

export const DEFAULT_SETTINGS = {
  speed: "balanced",
  parallelFetch: true,
  debug: false,
  compactView: false,
  persistentStorage: false,
};

export const RESERVED_PATHS = new Set([
  "explore", "direct", "accounts", "reels", "stories", "p", "reel", "tags",
  "nametag", "tv", "legal", "about", "privacy", "terms", "api", "developer",
  "directory", "session", "your_activity", "emails",
]);

export const PROFILE_TABS = new Set(["reels", "tagged", "feed", "guides", "channel"]);

export const USERNAME_PREFIX_RE = /^@/;
export const numberFormatter = new Intl.NumberFormat();
export const cookiePatternCache = new Map();
