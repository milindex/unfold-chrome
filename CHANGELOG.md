# Changelog

All notable changes to the Unfold extension will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [3.0.0] - 2026-08-08

### Added
- **Build tooling**: Migrated to a modular `src/` structure with esbuild. `npm run build` bundles + minifies to `dist/`, with `npm run watch` for dev. CSS is now a real stylesheet (no more template-string CSS).
- **Single-context architecture**: Analysis now runs entirely in the content script. The service worker, `sw_stubs.js`, and the message bridge were removed — eliminating progress/state-sync bugs.
- **Persistent storage**: New **Settings → Data → Persistent storage** toggle. When ON, data is mirrored to instagram.com's page storage (auto-recovers on reinstall) and a JSON backup is auto-downloaded after each analysis. Manual "Back up now" / "Restore from backup" actions included.
- **One-time legacy migration**: Normalizes old cache/history shapes and cleans up bogus diffs produced by truncated baselines.
- **Broken-avatar fallback**: Journal rows whose profile pic URL 404s (e.g. username changed) now show an initials placeholder.

### Fixed
- **Re-analyze now works**: Account counts are synced from the analyzed result, so the "Re-analyze Needed" status clears after a fresh scan.
- **Complete data on re-scan**: Full paginated fetch on every analysis (no resume from a stale cursor), fixing incomplete lists (e.g. 21/38 vs 313/287).
- **Progress indication during re-analysis**: `bgRunning` is set during runs so the analyzing footer + progress bars show.
- **ID-based diffs**: Journal diffs key on stable user `id` (with username fallback) so renames don't produce false positives.
- **Journal CSS**: `.igsa-journal-*` styles restored after a bad CSS merge, aligned with the design system.
- **Modal layout**: Boxed 80%-width modal with sidebar restored (a dead fullscreen CSS block was no longer overriding it).
- **FAB peek positioning**: Peek opens above the launcher when the FAB is anchored to the bottom of the screen.

## [2.1.1] - 2026-07-05

### Added
- **Tab Transitions**: Tab switching now animates with a smooth 140ms crossfade + slide for a polished feel.

### Changed
- **Todo tracking**: Marked Better Tab Transitions and Compact View as done.

## [2.1.0] - 2026-07-05

### Changed
- **Spacing Scale**: Unified body padding across breakpoints (24px tablet, 28px desktop). Increased stat card padding to 18px for better breathing room.
- **Typography Hierarchy**: Stat labels changed to uppercase with letter-spacing. Stat values bumped to 28px / 700 weight. Hero value gets `line-height: 1.2`.
- **Responsive Layout**: Media queries updated for consistency across mobile, tablet, and desktop views.

## [2.0.9] - 2026-07-05

### Added
- **Compact View Toggle**: New toolbar button to toggle compact row mode — shrinks avatars to 32px, reduces padding to 8px, and tightens font sizes. State persisted in localStorage.

## [2.0.8] - 2026-07-05

### Added
- **Skeleton Loaders**: Replaced the spinner during analysis with skeleton placeholders matching the overview layout — stat cards, hero section, and user list anatomy. Uses the existing shimmer keyframe.

## [2.0.7] - 2026-07-05

### Added
- **Count-Up Animations**: Overview stats now animate from zero to their final value with a cubic ease-out curve over 500ms when the tab is opened.

## [2.0.6] - 2026-07-05

### Added
- **Avatar Preloader Cache**: Profile pictures are preloaded via `new Image()` before each batch is rendered, reducing flicker and layout shift during re-renders.

### Fixed
- **Search Input Not Filtering**: `cacheModalRefs()` was defined but never called — the input listener had no `listWrap` to filter against. Now initialized inside `updateModalContent()`.
- **bindDropdowns ReferenceError**: A call to `bindDropdowns` existed in the event handler but the function was never defined. Added a no-op definition.
- **Search Focus Loss**: The search input lost focus after every keystroke due to innerHTML re-render. Now saves and restores `selectionStart` / `selectionEnd`.

### Changed
- **Search Throttle + Debounce**: Combined approach — runs immediately if ≥100ms since last execution, otherwise debounces at 120ms.

## [2.0.5] - 2026-07-04

### Added
- **Command Palette Search**: The `Ctrl+K` command palette now dynamically searches commands (Settings, Run Analysis, etc.) and seamlessly searches globally for any user in your followers or following lists.
- **Custom Scrollbar**: Replaced default OS scrollbars with a sleek, custom transparent scrollbar to match the native UI aesthetic.

### Fixed
- **Parallel Fetch UI**: Corrected the footer progress bar text to properly display both Follower and Following progress percentages dynamically when `parallelLists` is active.
- **Footer Overflow**: Prevented the progress bar text from overflowing out of the 60px footer container.
- **Timestamp Display**: Fixed the footer "Last activity" timestamp to correctly pull from the `analyzedAt` property on idle states.
- **Layout Consistency**: Hardcoded the sidebars, header, and footer layout heights to maintain pixel-perfect alignment.

## [2.0.4] - 2026-07-04

### Added
- **Custom Dropdowns**: Replaced native `<select>` elements with a highly-styled, custom div-based dropdown component for better aesthetics and UI consistency.
- **Footer Status Bar**: Moved the background analysis progress indicator out of a blocking modal into an elegant footer status bar, allowing users to browse cached data while updates run.
- **Progress ETA**: Added live ETA estimation for list fetching during background analysis.
- **Stage Tracking**: Defined detailed background analysis stages (Fetching Followers, Fetching Following, Computing) for better user feedback.

## [2.0.3] - 2026-07-04

### Documentation
- Updated `todo.md` to reflect all completed UI features in the 2.0.x series, including the Command Palette, Hero Dashboard, Semantic Badges, and Hover Interactions.

## [2.0.2] - 2026-07-04

### Fixed
- Fixed missing `renderDropdown` and Dashboard rendering functions that caused the modal body to render empty.

## [2.0.1] - 2026-07-04

### Fixed
- Fixed an `appendChild` error during style injection when loading the extension on Instagram.

## [2.0.0] - 2026-07-04

### Added
- **Two-Column Sidebar Layout**: Transitioned to a professional dashboard feel with left-hand sidebar navigation.
- **Command Palette**: Press `Cmd + K` (or `Ctrl + K`) to quickly search actions or users.
- **Hero Dashboard**: Redesigned overview tab with a gradient Hero Card and follow-back health score.
- **Micro-animations**: Added subtle transition effects to hover states and button interactions.
- **Semantic Badges**: Introduced SVG-based Verified and Private badges in user rows for a flatter UI.

### Changed
- Refactored entire styling system to use semantic CSS variables (`--igsa-*`).
- Widened modal from 800px to 1000px to accommodate new navigation layout.
- Removed top-navigation tabs and redundant button styles.
- Flatted design aesthetics by reducing box-shadows and increasing glassmorphism surface layers.

## [1.2.1] - 2026-07-04

### Fixed
- **Header Actions**: Restored textual buttons for Re-analyze, Exports, and Settings in the top header.
- **Exports Dropdown**: Improved the Exports panel to feature a dropdown menu, allowing you to select which specific list (e.g. Mutual, Followers) you want to download.
- **Scroll Lock**: Disabled background body scrolling on Instagram while the Unfold dashboard is open.

## [1.2.0] - 2026-07-04
### Changed
- **UI/UX Optimization**: Reduced the vertical footprint of the header and statistic cards, allowing the interface to fit comfortably in smaller windows.
- **Ratio Display**: The follower/following ratio is now styled beautifully as a percentage directly in the user card (green for positive, red for negative).
- **Exports Panel**: Moved all CSV data export functionality into a dedicated Exports panel (accessible from the header).
- **Empty States**: Added a detailed "How it works" empty state message to the Account Journal to better explain its functionality to first-time users.
- **Bug Fixes**: Resolved layout duplication issues and fixed a syntax bug in the virtual scrolling implementation.

## [1.1.0] - 2026-07-04
### Added
- **Account Journal**: A brand new "Journal" tab that acts as a time machine for your account.
- **Diffing Engine**: Unfold now compares your newest scan with your previous scan and calculates the exact changes.
- **Historical Timeline**: Visually see precisely who unfollowed you, who you gained, and who you newly followed, grouped by date.
- **Storage Optimization**: We only save the *changes* between scans rather than full snapshots, keeping your database footprint incredibly small over time.

## [1.0.0] - 2026-07-04

### Added
- **Core Analytics**: Complete support for extracting Followers, Following, Mutual, Doesn't Follow Back, and I Don't Follow Back.
- **Service Worker Architecture**: Migrated heavy API fetching and analysis into a background Service Worker to keep the Instagram UI fast and responsive.
- **Cross-Context Messaging**: Seamless bridge between the active Instagram tab and the background worker using `chrome.tabs.sendMessage`.
- **IndexedDB Caching**: Persist follower data locally across origins using isolated Extension IndexedDB storage, with on-demand retrieval for the Content Script.
- **Virtual Scrolling Engine**: Instantly render lists of 100,000+ users at a steady 60 FPS without DOM bloat. 
- **Rich Profile Expansion**: Click on any user's info button to seamlessly fetch their post count, biography, business category, and website.
- **Incremental Fetching**: Intelligent rate-limit pacing and automatic resume for massive follower lists.
- **CSV Export**: Export any list (or all lists) directly to CSV.
- **Polished UI**: Dark-mode modal with beautiful glassmorphism tabs, live progress indicators, and skeleton loaders.

### Fixed
- Fixed bug where cached data was written to the Extension origin but the Content Script tried to read from the Instagram origin.
- Fixed UI layout bugs where the `(i)` button was too far from the username.
- Fixed an issue with `window.indexedDB` failing inside the background worker by migrating to `globalThis.indexedDB`.
- Fixed memory leaks caused by rendering thousands of rows in the DOM simultaneously.

### Security & Privacy
- **100% Local**: All analysis stays on the local machine. No data is sent to external servers.
- **Read-Only API**: Unfold only reads Instagram's native internal API without taking any write actions.
