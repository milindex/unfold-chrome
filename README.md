# Unfold — Instagram Follower Analytics

Chrome MV3 extension that analyzes an Instagram account's followers/following: follow-back check, per-user stats, relationship timeline (journal), and CSV export.

## Architecture

Single-context extension. Everything runs in the **content script** on `instagram.com` (same-origin fetch means cookies/CSRF work directly — no service worker, no message passing).

```
src/
├── manifest.json          # extension manifest (source of truth)
├── shared/                # framework-agnostic, no DOM/API deps
│   ├── constants.ts       # ids, API config, presets, path sets
│   ├── utils.ts           # esc, formatNumber, csvEscape, downloadCsv
│   └── db.ts              # IndexedDB layer (analysis + history snapshots)
└── content/               # everything that runs on instagram.com
    ├── state.ts           # shared mutable state + settings/storage/history
    ├── api.ts             # Instagram web API client
    ├── analysis.ts        # list fetch, diff computation, background mode
    ├── ui/
    │   ├── index.ts       # modal, journal, FAB, settings, exports, styles inject
    │   └── styles.css     # all UI CSS (real stylesheet, bundled at build)
    └── index.ts           # content-script entry / bootstrap

dist/                      # build output — load this folder in chrome://extensions
```

## Build

```bash
npm install        # once
npm run build      # bundles + minifies to dist/
npm run watch      # rebuild on source changes
```

`build.mjs` uses esbuild: bundles `src/content/index.ts` into a single minified IIFE `dist/content.js`, inlines the CSS (imported as text), and copies `src/manifest.json` + `icons/` into `dist/`. The manifest version is synced from `package.json`.

## Loading in Chrome

1. `npm run build`
2. Open `chrome://extensions`
3. Enable **Developer mode** → **Load unpacked** → select the `dist/` folder
4. Reload the extension after each rebuild

## Development notes

- Analysis runs in the content script (same-origin), so `document.cookie` and `fetch(credentials: "include")` work without extra permissions. `permissions: ["storage"]` is all that's required.
- Data lives in IndexedDB (`IGSA_DB`) — nothing is sent anywhere except Instagram's own API.
- Journal diffs are keyed by stable user `id` (with username fallback) so renames don't produce false positives.

## Persistent storage

Browser extensions wipe all their storage (IndexedDB, `chrome.storage`, extension-localStorage) on uninstall — there's no Chrome API that survives it. The **Persistent storage** setting (Settings → Data) works around this two ways:

1. **Page-storage mirror** — your data is also written to instagram.com's own page storage (your content script shares that origin), which survives extension uninstall. On reinstall, Unfold auto-detects the mirror and restores it.
2. **File backups** — a full JSON backup (`unfold-backup-YYYY-MM-DD.json`) is downloaded to your Downloads folder after each analysis. Use **Settings → Data → Back up now / Restore from backup** for manual control.

Backups are plain JSON of the entire IndexedDB store; restore is idempotent (upserts entries).

## One-time legacy migration

Since this extension is single-user, legacy data is migrated once (not via a framework). On first load after an update, `src/content/migrate.ts` runs a one-time pass guarded by a localStorage flag:

- Normalizes old cached analyses (ensures `followers`/`followings` arrays, `version`, `analyzedAt`, `account`)
- Normalizes old history payloads to arrays
- Seeds the persistent mirror if the Persistent storage setting is on

It only runs once; subsequent loads are a no-op.
