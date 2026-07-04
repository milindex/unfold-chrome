console.log('##%UNFOLD loaded: config.js');
  const IG_APP_ID = "936619743392459";
  const API_BASE = "https://www.instagram.com/api/v1";
  const ROOT_ID = "ig-stats-analyser-root";
  const FAB_ID = "ig-stats-analyser-fab";
  const CACHE_VERSION = 2;
  const DB_NAME = "IGSA_DB";
  const DB_VERSION = 1;
  const DB_STORE = "analysis";

  const STORAGE = {
    SETTINGS: "igsa-settings-v1",
    FAB_POS: "igsa-fab-position",
  };

  const SPEED_PRESETS = {
    fast: { pageDelayMs: 400, pageSize: 50, label: "Fast" },
    balanced: { pageDelayMs: 750, pageSize: 50, label: "Balanced" },
    safe: { pageDelayMs: 1200, pageSize: 50, label: "Safe" },
  };

  const DEFAULT_SETTINGS = {
    speed: "balanced",
    parallelFetch: true,
    debug: false,
  };

  const RESERVED_PATHS = new Set([
    "explore", "direct", "accounts", "reels", "stories", "p", "reel", "tags",
    "nametag", "tv", "legal", "about", "privacy", "terms", "api", "developer",
    "directory", "session", "your_activity", "emails",
  ]);

  const PROFILE_TABS = new Set(["reels", "tagged", "feed", "guides", "channel"]);

  const USERNAME_PREFIX_RE = /^@/;
  const numberFormatter = new Intl.NumberFormat();
  const cookiePatternCache = new Map();
