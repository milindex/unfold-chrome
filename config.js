console.log('##%UNFOLD loaded: config.js');
  var IG_APP_ID = "936619743392459";
  var API_BASE = "https://www.instagram.com/api/v1";
  var ROOT_ID = "ig-stats-analyser-root";
  var FAB_ID = "ig-stats-analyser-fab";
  var CACHE_VERSION = 2;
  var DB_NAME = "IGSA_DB";
  var DB_VERSION = 1;
  var DB_STORE = "analysis";

  var STORAGE = {
    SETTINGS: "igsa-settings-v1",
    FAB_POS: "igsa-fab-position",
  };

  var SPEED_PRESETS = {
    fast: { pageDelayMs: 400, pageSize: 50, label: "Fast" },
    balanced: { pageDelayMs: 750, pageSize: 50, label: "Balanced" },
    safe: { pageDelayMs: 1200, pageSize: 50, label: "Safe" },
  };

  var DEFAULT_SETTINGS = {
    speed: "balanced",
    parallelFetch: true,
    debug: false,
    compactView: false,
  };

  var RESERVED_PATHS = new Set([
    "explore", "direct", "accounts", "reels", "stories", "p", "reel", "tags",
    "nametag", "tv", "legal", "about", "privacy", "terms", "api", "developer",
    "directory", "session", "your_activity", "emails",
  ]);

  var PROFILE_TABS = new Set(["reels", "tagged", "feed", "guides", "channel"]);

  var USERNAME_PREFIX_RE = /^@/;
  var numberFormatter = new Intl.NumberFormat();
  var cookiePatternCache = new Map();
