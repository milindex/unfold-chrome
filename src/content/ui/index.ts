import { esc, formatNumber, downloadCsv } from "../../shared/utils";
import { ROOT_ID, FAB_ID, RESERVED_PATHS, PROFILE_TABS } from "../../shared/constants";
import { state, createEmptyDiff, getRuntimeConfig, saveSettings, registerApplyPlacement, clearStorage } from "../state";
import { getProfileMeta } from "../api";
import { runAnalysis, runAnalysisBg } from "../analysis";
import { downloadFullBackup, restoreFromFile, writePersistentMirror, clearPersistentMirror } from "../persistence";
import stylesCss from "./styles.css";

console.log('##%UNFOLD loaded: ui.js');

  function trackProgressUpdate({ type, count, page, done }) {
    const key = type === "followers" ? "followers" : "following";
    const track = state.fetchProgress[key];
    track.count = count;
    track.page = page;
    track.done = done;
    updateLoadingUI();
  }

  function listTrackPercent(track, expected) {
    if (track.done) return 100;
    if (expected && expected > 0) {
      return Math.min(99, Math.round((track.count / expected) * 100));
    }
    return Math.min(92, 10 + track.page * 14);
  }

  function computeOverallPercent() {
    const p = state.fetchProgress;
    if (p.phase === "resolve") return 4;
    if (p.phase === "compute") return p._computePct ?? 97;
    if (p.phase === "done") return 100;
    const fp = listTrackPercent(p.followers, p.expectedFollowers);
    const gp = listTrackPercent(p.following, p.expectedFollowing);
    return Math.min(96, Math.round(6 + fp * 0.45 + gp * 0.45));
  }

  function formatProgressCount(track, expected) {
    if (expected) return `${formatNumber(track.count)} / ${formatNumber(expected)}`;
    return `${formatNumber(track.count)} loaded`;
  }


  // ─── Time Estimator ────────────────────────────────────────────────────────

  function estimateDuration(followerCount, followingCount) {
    const cfg = getRuntimeConfig();
    const fp = Math.ceil((followerCount || 0) / cfg.pageSize);
    const gp = Math.ceil((followingCount || 0) / cfg.pageSize);
    const totalPages = cfg.parallelLists ? Math.max(fp, gp) : fp + gp;
    const ms = totalPages * cfg.pageDelayMs;
    return ms;
  }

  function formatDuration(ms) {
    if (ms < 60000) return "~" + Math.ceil(ms / 1000) + "s";
    if (ms < 3600000) {
      const m = Math.ceil(ms / 60000);
      return "~" + m + " min" + (m > 1 ? "s" : "");
    }
    const h = Math.floor(ms / 3600000);
    const m = Math.ceil((ms % 3600000) / 60000);
    return "~" + h + "h " + m + "m";
  }


  // ─── Notices ───────────────────────────────────────────────────────────────

  function setNotices(notices) {
    state.notices = notices;
    if (state.modalRefs?.noticeEl) {
      state.modalRefs.noticeEl.innerHTML = renderNotices();
    }
  }

  function renderNotices() {
    if (!state.notices.length) return "";
    return `<div class="igsa-notices">${state.notices.map(n => `
      <div class="igsa-notice igsa-notice--${n.type}">
        <span class="igsa-notice__icon">${n.type === "warn" ? "⚠" : n.type === "error" ? "✕" : n.type === "info" ? "ℹ" : "✓"}</span>
        <span class="igsa-notice__text">${esc(n.text)}</span>
      </div>`).join("")}</div>`;
  }

  function clearNotices() {
    state.notices = [];
    if (state.modalRefs?.noticeEl) state.modalRefs.noticeEl.innerHTML = "";
  }


  // ─── Background Mode ───────────────────────────────────────────────────────

  function setBgBadge(active) {
    const fab = document.getElementById(FAB_ID);
    if (!fab) return;
    if (active) {
      fab.classList.add("is-bg-active");
      fab.querySelector(".igsa-launcher__text").textContent = "Analyzing…";
    } else {
      fab.classList.remove("is-bg-active");
      fab.querySelector(".igsa-launcher__text").textContent = "Unfold";
    }
  }

  const LIVE_COUNT_TTL_MS = 60000;

  // Refresh live profile counts sparingly so the header can decide whether a new scan is needed.
  async function refreshLiveAccountCounts(force) {
    const username = state.account?.username || state.result?.account?.username;
    if (!username || state.loading) return state.account;
    const now = Date.now();
    const hasFreshCounts = state.accountCheckedAt && (now - state.accountCheckedAt) < LIVE_COUNT_TTL_MS
      && Number.isFinite(state.account?.followerCount) && Number.isFinite(state.account?.followingCount);
    if (!force && hasFreshCounts) return state.account;
    if (state.accountSyncPromise) return state.accountSyncPromise;

    state.accountSyncPromise = getProfileMeta(username).then((meta) => {
      const nextAccount = state.account ? { ...state.account } : { username };
      nextAccount.username = username;
      nextAccount.userId = nextAccount.userId || meta.userId;
      nextAccount.followerCount = meta.followerCount;
      nextAccount.followingCount = meta.followingCount;
      state.account = nextAccount;
      state.accountCheckedAt = Date.now();
      if (state.open && !state.loading) updateModalContent();
      return nextAccount;
    }).catch(() => state.account).finally(() => {
      state.accountSyncPromise = null;
    });

    return state.accountSyncPromise;
  }

  function getHeaderAccountStatus() {
    const accountLabel = state.result?.account?.username || state.account?.username || "";
    if (!accountLabel) return { show: false, text: "" };
    if (!state.result) {
      return { show: false, text: "" };
    }

    const followerCount = state.account?.followerCount;
    const followingCount = state.account?.followingCount;
    if (!Number.isFinite(followerCount) || !Number.isFinite(followingCount)) {
      const checking = state.accountSyncPromise ? " · Checking live counts..." : "";
      return { show: true, text: `@${accountLabel}${checking}`, badge: "Checking", needsReanalyze: false };
    }

    const analyzedFollowers = state.result.counts?.followers ?? 0;
    const analyzedFollowing = state.result.counts?.followings ?? 0;
    const needsReanalyze = followerCount !== analyzedFollowers || followingCount !== analyzedFollowing;
    const status = needsReanalyze ? "Re-analyze needed" : "Up to date";
    return {
      show: true,
      text: `@${accountLabel} · Live ${formatNumber(followerCount)} followers, ${formatNumber(followingCount)} following · ${status}`,
      badge: status,
      needsReanalyze,
    };
  }

  // ─── API ───────────────────────────────────────────────────────────────────

  function invalidateFilterCache() {
    state.filterCache = null;
  }

  function getIndex() {
    return state.result?.counts ? {
      counts: state.result.counts,
      followers: state.result.followers,
      followings: state.result.followings,
    } : null;
  }

  // Build every relationship tab from one source of truth so counts and rows stay aligned.
  function getListByCategory(tab) {
    if (!state.result) return [];
    const { followers, followings } = state.result;
    const followerSet = new Set();
    const followingSet = new Set();
    for (let i = 0; i < followers.length; i++) followerSet.add(followers[i].username);
    for (let i = 0; i < followings.length; i++) followingSet.add(followings[i].username);

    if (tab === "followers") return followers;
    if (tab === "followings") return followings;

    const list = [];
    if (tab === "mutual") {
      for (let i = 0; i < followings.length; i++) {
        if (followerSet.has(followings[i].username)) list.push(followings[i]);
      }
    } else if (tab === "dontFollowMeBack") {
      for (let i = 0; i < followings.length; i++) {
        if (!followerSet.has(followings[i].username)) list.push(followings[i]);
      }
    } else if (tab === "iDontFollowBack") {
      for (let i = 0; i < followers.length; i++) {
        if (!followingSet.has(followers[i].username)) list.push(followers[i]);
      }
    }
    return list;
  }

  function getActiveList() {
    if (!state.result || state.activeTab === "overview") return [];

    const q = state.search.trim().toLowerCase();
    const cacheKey = `${state.activeTab}\u0000${q}`;
    if (state.filterCache?.key === cacheKey) return state.filterCache.list;

    const base = getListByCategory(state.activeTab);

    if (!q) {
      state.filterCache = { key: cacheKey, list: base };
      return base;
    }

    const filtered = [];
    for (let i = 0; i < base.length; i++) {
      const user = base[i];
      if (user.username.includes(q) || (user.full_name && user.full_name.toLowerCase().includes(q))) {
        filtered.push(user);
      }
    }
    state.filterCache = { key: cacheKey, list: filtered };
    return filtered;
  }

  function showToast(message) {
    state.toast = message;
    updateToastUI(message);
    setTimeout(() => {
      state.toast = "";
      updateToastUI("");
    }, 2600);
  }

  function copyActiveList() {
    const list = getActiveList();
    navigator.clipboard.writeText(list.map((u) => u.username).join("\n")).then(() => {
      showToast(`Copied ${list.length} usernames`);
    });
  }



  function usersToCsvRows(users, category) {
    const rows = new Array(users.length);
    for (let i = 0; i < users.length; i++) {
      const u = users[i];
      rows[i] = [category, u.username, u.full_name, u.id, `https://www.instagram.com/${u.username}/`, u.is_verified ? "yes" : "no", u.is_private ? "yes" : "no"]
        .map(csvEscape).join(",");
    }
    return rows;
  }



  const TAB_LABELS = {
    dontFollowMeBack: "dont_follow_back",
    iDontFollowBack: "i_dont_follow_back",
    mutual: "mutual",
    followers: "followers",
    followings: "following",
  };

  function exportActiveListCsv() {
    if (!state.result || state.activeTab === "overview") return;
    const list = getActiveList();
    const headers = "category,username,full_name,id,profile_url,is_verified,is_private";
    const filename = `instagram-${TAB_LABELS[state.activeTab]}-${state.result.account.username}.csv`;
    downloadCsv(filename, [headers, ...usersToCsvRows(list, TAB_LABELS[state.activeTab])].join("\n"));
    showToast(`Exported ${list.length} rows`);
  }

  function exportFullReportCsv() {
    if (!state.result) return;
    const headers = "category,username,full_name,id,profile_url,is_verified,is_private";

    const sections = [
      ["followers", getListByCategory("followers")],
      ["following", getListByCategory("followings")],
      ["dont_follow_back", getListByCategory("dontFollowMeBack")],
      ["i_dont_follow_back", getListByCategory("iDontFollowBack")],
      ["mutual", getListByCategory("mutual")],
    ];
    const rows = [];
    for (const [cat, users] of sections) rows.push(...usersToCsvRows(users, cat));
    downloadCsv(`instagram-stats-${state.result.account.username}.csv`, [headers, ...rows].join("\n"));
    showToast(`Exported ${rows.length} rows`);
  }

  // ─── Modal ─────────────────────────────────────────────────────────────────

  let _overlayEl = null;
  let _modalEl = null;
  let _headerH2 = null;
  let _headerSub = null;
  let _headerActions = null;
  let _bodyEl = null;
  let _footerEl = null;
  let _infiniteObserver = null;
  let _footerSlideTimer = null;

  function ensureRoot() {
    let root = document.getElementById(ROOT_ID);
    if (!root) {
      root = document.createElement("div");
      root.id = ROOT_ID;
      document.body.appendChild(root);
    }
    return root;
  }

  function ensureModalSkeleton() {
    if (_overlayEl && _overlayEl.isConnected) return;
    const root = ensureRoot();
    _rootEl = root;

    root.innerHTML = `
      <div class="igsa-overlay" data-action="overlay">
        <div class="igsa-modal" role="dialog" aria-modal="true">
          <aside class="igsa-sidebar">
            <div class="igsa-sidebar__brand">
              <div style="display:flex;align-items:center;gap:10px">
                <img src="data:image/png;base64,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" alt="Unfold" style="width:32px;height:32px">
                <div>
                  <p class="igsa-eyebrow">Instagram</p>
                  <h2>Unfold</h2>
                </div>
              </div>
              <p class="igsa-sub" hidden></p>
            </div>
            <nav class="igsa-sidebar__nav">
              <button class="igsa-nav-item is-active" data-action="tab" data-tab="overview">Overview</button>
              <button class="igsa-nav-item" data-action="tab" data-tab="followers">Followers</button>
              <button class="igsa-nav-item" data-action="tab" data-tab="followings">Following</button>
              <button class="igsa-nav-item" data-action="tab" data-tab="mutual">Mutual</button>
              <button class="igsa-nav-item" data-action="tab" data-tab="dontFollowMeBack">Don't Follow You Back</button>
              <button class="igsa-nav-item" data-action="tab" data-tab="iDontFollowBack">You Don't Follow Back</button>
              <button class="igsa-nav-item" data-action="tab" data-tab="journal">Journal</button>
            </nav>
            <div class="igsa-sidebar__bottom">
              <button class="igsa-nav-item" data-action="settings">Settings</button>
            </div>
          </aside>
          
          <main class="igsa-main">
            <header class="igsa-main__head">
              <h2 id="igsa-main-title">Overview</h2>
              <div class="igsa-modal__actions"></div>
            </header>
            <div class="igsa-modal__body"></div>
            <footer class="igsa-main__footer" style="display:none;">
              <div class="igsa-footer-active" style="display: none; flex-direction: column; gap: 6px; width: 100%;">
                <div style="display:flex; justify-content:space-between; align-items:flex-end;">
                   <div style="font-weight:600; font-size:13px; color:var(--igsa-brand-primary);">Analyzing Account</div>
                   <div style="font-size:11px; color:var(--igsa-muted); display:flex; gap:8px;">
                      <span class="igsa-footer-stage">Fetching lists...</span>
                      <span>·</span>
                      <span class="igsa-footer-eta">calculating...</span>
                   </div>
                </div>
                <div style="display:flex; align-items:center; gap:12px;">
                  <div class="igsa-track__bar" style="flex:1; height:6px; margin:0;"><div class="igsa-track__fill igsa-footer-fill igsa-track__fill--blue" style="width:0%; transition: width 0.3s ease;"></div></div>
                  <div class="igsa-footer-pct" style="font-weight:600; font-size:12px;">0%</div>
                </div>
              </div>
              <div class="igsa-footer-idle" style="display: flex; width: 100%;">
                 <div class="igsa-footer-slider" style="flex:1;">
                   <div class="igsa-footer-slider-track">
                     <section class="igsa-footer-slide">
                       <div class="igsa-footer-slide__meta">
                         <div class="igsa-footer-slide__title">Analysis Complete</div>
                         <div class="igsa-footer-last-activity">Last activity: -</div>
                       </div>
                       <div class="igsa-footer-slide__badge">Unfold v2.0.5</div>
                     </section>
                     <section class="igsa-footer-slide igsa-footer-sync-slide is-fresh">
                       <div class="igsa-footer-slide__meta">
                         <div class="igsa-footer-slide__title">Live account check</div>
                         <div class="igsa-footer-sync-text">Waiting for account status...</div>
                       </div>
                       <div class="igsa-footer-sync-badge">Ready</div>
                     </section>
                   </div>
                  </div>
               </div>
             </footer>
          </main>
          
          <div class="igsa-cmd-overlay" style="display:none;" data-action="cmd-bg">
            <div class="igsa-cmd-palette">
              <input type="text" class="igsa-cmd-input" placeholder="Search users or commands... ⌘K" />
              <div class="igsa-cmd-results"></div>
            </div>
          </div>
        </div>
      </div>`;

    _overlayEl = root.querySelector(".igsa-overlay");
    _modalEl = root.querySelector(".igsa-modal");
    _headerH2 = root.querySelector("#igsa-main-title");
    _headerSub = _modalEl.querySelector(".igsa-sub");
    _headerActions = _modalEl.querySelector(".igsa-modal__actions");
    _bodyEl = _modalEl.querySelector(".igsa-modal__body");
    _footerEl = _modalEl.querySelector(".igsa-main__footer");

    requestAnimationFrame(() => {
      if (_overlayEl) _overlayEl.classList.add("is-visible");
    });

    _overlayEl.addEventListener("click", async (e) => {
      if (e.target === _overlayEl || e.target.closest("[data-action='cmd-bg']")) {
        closeModal();
        return;
      }
      
      const target = e.target.closest("[data-action]");
      if (!target) return;

      const action = target.dataset.action;
      switch (action) {
        case "toggle-dropdown": {
          const menu = target.querySelector(".igsa-dropdown-menu");
          if (menu) menu.style.display = menu.style.display === "none" ? "block" : "none";
          break;
        }
        case "select-option": {
          const setting = target.dataset.setting;
          const val = target.dataset.value;
          const label = target.textContent;
          const dropdown = target.closest(".igsa-dropdown");
          if (dropdown) {
            const selected = dropdown.querySelector(".igsa-dropdown-selected");
            if (selected) {
               selected.dataset.value = val;
               selected.textContent = label;
            }
            const menu = dropdown.querySelector(".igsa-dropdown-menu");
            if (menu) menu.style.display = "none";
          }
          
          if (setting === "exportType") {
             state.exportType = val;
          } else {
             saveSettings({ [setting]: val });
             if (setting === "launcherPosition") {
               const fab = document.getElementById(FAB_ID);
               if (fab) applyLauncherPosition(fab);
             }
             updateModalContent();
          }
          break;
        }
        case "close": closeModal(); break;
        case "settings": switchPanel("settings", true); break;
        case "exports": switchPanel("exports", true); break;
        case "back": switchPanel("main", true); break;
        case "reanalyze":
          if (state.loading) return;
          state.renderLimit = getRuntimeConfig().listChunk;
          runAnalysis();
          break;
        case "tab":
          if (state.animating) break;
          state.animating = true;
          _bodyEl.classList.add("is-exiting");
          setTimeout(() => {
            state.activeTab = target.dataset.tab;
            state.panel = "main";
            state.search = "";
            state.renderLimit = getRuntimeConfig().listChunk;
            invalidateFilterCache();
            updateModalContent();
            _bodyEl.classList.remove("is-exiting");
            state.animating = false;
          }, 140);
          break;
        case "load-more":
          state.renderLimit += getRuntimeConfig().listChunk;
          updateModalContent();
          break;
        case "toggle-compact":
          state.compactView = !state.compactView;
          saveSettings({ compactView: state.compactView });
          updateListPanel();
          break;
        case "copy":
          copyActiveList();
          break;
        case "csv-download": {
          const type = state.exportType || "all";
          if (type === "all") exportFullReportCsv();
          else {
            const list = getListByCategory(type);
            const headers = "category,username,full_name,id,profile_url,is_verified,is_private";
            const filename = `instagram-${TAB_LABELS[type]}-${state.result.account.username}.csv`;
            downloadCsv(filename, [headers, ...usersToCsvRows(list, TAB_LABELS[type])].join("\n"));
            showToast(`Exported ${list.length} rows`);
          }
          break;
        }
        case "backup-now": {
          const username = state.account?.username || state.result?.account?.username;
          if (username) await writePersistentMirror(username);
          const ok = await downloadFullBackup();
          showToast(ok ? "Backup downloaded" : "Backup failed");
          break;
        }
        case "restore-backup": {
          const input = _modalEl?.querySelector('[data-action="restore-file"]');
          if (input) { (input as HTMLInputElement).value = ""; (input as HTMLInputElement).click(); }
          break;
        }
        case "restore-file": {
          const file = (target as HTMLInputElement).files?.[0];
          if (!file) break;
          const res = await restoreFromFile(file);
          showToast(res.message);
          if (res.ok) {
            state.result = null;
            state.account = null;
            updateModalContent();
          }
          break;
        }
        case "clear-cache": {
          await clearStorage();
          const username = state.account?.username;
          if (username) clearPersistentMirror(username);
          state.result = null;
          state.account = null;
          state.account.history = [];
          updateModalContent();
          showToast("Saved data cleared");
          break;
        }
      }
    });

    // Fallback for broken avatars (e.g. username changed since the snapshot was stored).
    _overlayEl.addEventListener("error", (e) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement) || !img.closest(".igsa-j-user")) return;
      if (img.dataset.fallbackApplied) return;
      img.dataset.fallbackApplied = "1";
      const username = img.dataset.username || "?";
      img.replaceWith(Object.assign(document.createElement("span"), {
        className: "igsa-j-user__initials",
        textContent: (username[0] || "?").toUpperCase(),
        title: username,
      }));
    }, true);

    // Setup Command Palette Listener
    if (!window.__igsaCmdAttached) {
      window.__igsaCmdAttached = true;
      document.addEventListener("keydown", (e) => {
        if (!state.open) return;
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          const overlay = _modalEl.querySelector(".igsa-cmd-overlay");
          if (!overlay) return;
          const isVisible = overlay.style.display !== "none";
          overlay.style.display = isVisible ? "none" : "flex";
          if (!isVisible) {
             const input = overlay.querySelector("input");
             input.value = "";
             input.focus();
             renderCmdResults("");
          }
        }
        if (e.key === "Escape") {
          const overlay = _modalEl.querySelector(".igsa-cmd-overlay");
          if (overlay && overlay.style.display !== "none") {
            e.stopPropagation();
            overlay.style.display = "none";
          }
        }
      });
      
      document.addEventListener("input", (e) => {
         if (e.target && e.target.classList.contains("igsa-cmd-input")) {
            renderCmdResults(e.target.value.toLowerCase());
         }
      });
      
      document.addEventListener("click", (e) => {
         if (e.target && e.target.classList.contains("igsa-cmd-item")) {
            const overlay = _modalEl.querySelector(".igsa-cmd-overlay");
            if (overlay) overlay.style.display = "none";
            const uid = e.target.dataset.uid;
            if (uid) {
               // open user profile in new tab
               const username = e.target.dataset.username;
               if (username) window.open(`/${username}/`, "_blank");
            } else if (e.target.dataset.action === "tab") {
               state.activeTab = e.target.dataset.tab;
               state.panel = "main";
               updateModalContent();
            } else if (e.target.dataset.action === "settings") {
               switchPanel("settings", true);
            } else if (e.target.dataset.action === "reanalyze") {
               if (state.loading) return;
               state.renderLimit = getRuntimeConfig().listChunk;
               runAnalysis();
            } else if (e.target.dataset.action === "exports") {
               switchPanel("exports", true);
            }
         }
      });
    }

    function renderCmdResults(q) {
       const res = _modalEl.querySelector(".igsa-cmd-results");
       if (!res) return;
       
       const allCommands = [
          { label: "Go to Overview", action: "tab", tab: "overview" },
          { label: "Go to Followers", action: "tab", tab: "followers" },
          { label: "Go to Following", action: "tab", tab: "followings" },
          { label: "Open Settings", action: "settings" },
          { label: "Run Analysis", action: "reanalyze" },
          { label: "Exports", action: "exports" }
       ];
       
       let html = "";
       const cmds = q ? allCommands.filter(c => c.label.toLowerCase().includes(q)) : allCommands;
       
       if (cmds.length > 0) {
          html += `<div class="igsa-cmd-group">Commands</div>`;
          cmds.forEach(c => {
             html += `<button class="igsa-cmd-item" data-action="${c.action}" ${c.tab ? `data-tab="${c.tab}"` : ""}>${c.label}</button>`;
          });
       }
       
       if (q && state.result && state.result.counts) {
          const uMap = new Map();
          if (state.result.followers) state.result.followers.forEach(u => uMap.set(u.id, u));
          if (state.result.followings) state.result.followings.forEach(u => uMap.set(u.id, u));
          
          let users = Array.from(uMap.values()).filter(u => 
             (u.username && u.username.toLowerCase().includes(q)) || 
             (u.full_name && u.full_name.toLowerCase().includes(q))
          );
          
          if (users.length > 0) {
             users = users.slice(0, 20); // max 20 users
             html += `<div class="igsa-cmd-group">Users</div>`;
             users.forEach(u => {
                html += `<button class="igsa-cmd-item" data-uid="${u.id}" data-username="${u.username}">
                   <img src="${u.profile_pic_url || ""}" style="width:20px;height:20px;border-radius:50%;margin-right:8px;vertical-align:middle;"/>
                   ${u.username} <span style="opacity:0.5;margin-left:4px;">${u.full_name || ""}</span>
                </button>`;
             });
          }
       }
       
       if (!html) html = `<div class="igsa-cmd-group">No results found</div>`;
       res.innerHTML = html;
    }
  }

  function destroyModalSkeleton() {
    const root = document.getElementById(ROOT_ID);
    if (root) root.innerHTML = "";
    _overlayEl = null;
    _modalEl = null;
    _headerH2 = null;
    _headerSub = null;
    _headerActions = null;
    _bodyEl = null;
    _footerEl = null;
    _rootEl = null;
    state.modalRefs = null;
    if (_infiniteObserver) { _infiniteObserver.disconnect(); _infiniteObserver = null; }
    clearInterval(_footerSlideTimer);
  }

  function updateModalContent() {
    if (!_overlayEl || !_overlayEl.isConnected) {
      ensureModalSkeleton();
    }

    const isSettings = state.panel === "settings";
    const isExports = state.panel === "exports";
    const notMain = isSettings || isExports;
    const headerStatus = getHeaderAccountStatus();

    // Sidebar Active State
    const tabs = _modalEl.querySelectorAll(".igsa-sidebar__nav .igsa-nav-item");
    tabs.forEach(t => t.classList.toggle("is-active", t.dataset.tab === state.activeTab && !notMain));

    // Update Main Title
    const titles = {
      overview: "Overview", followers: "Followers", followings: "Following",
      mutual: "Mutual", dontFollowMeBack: "Don't Follow You Back", iDontFollowBack: "You Don't Follow Back", journal: "Account Journal"
    };
    _headerH2.textContent = isSettings ? "Settings" : isExports ? "Exports" : state.bgRunning ? "Analyzing…" : (titles[state.activeTab] || "Overview");

    _headerSub.hidden = true;

    _headerActions.innerHTML = `
      ${!notMain && state.result ? `<button type="button" class="igsa-btn igsa-btn--primary" data-action="reanalyze" ${state.bgRunning && state.loading ? "disabled" : ""}>${state.bgRunning && state.loading ? "Analyzing..." : (headerStatus.needsReanalyze ? "Re-analyze Needed" : "Re-analyze")}</button>` : ""}
      ${!notMain && state.result ? `<button type="button" class="igsa-btn" data-action="exports">Export</button>` : ""}
      ${notMain ? `<button type="button" class="igsa-btn" data-action="back">← Back</button>` : ""}
      <button type="button" class="igsa-icon-btn" data-action="close" title="Close" style="margin-left: 8px;">✕</button>
    `;

    // Update Body
    let bodyHtml = "";
    if (state.panel === "settings") bodyHtml = renderSettings();
    else if (state.panel === "exports") bodyHtml = renderExports();
    else bodyHtml = renderMainBody();

    if (_bodyEl.innerHTML !== bodyHtml) {
      _bodyEl.innerHTML = bodyHtml;
    }

    bindPerElementEvents(_overlayEl);

    _modalEl.classList.toggle("igsa-modal--settings", notMain);
    _modalEl.classList.toggle("igsa-modal--bg", state.bgRunning);

    if (state.bgRunning && state.loading) {
       if (state.result) {
         _footerEl.style.display = "flex";
         state.modalRefs = state.modalRefs || {};
         state.modalRefs.footerEl = _footerEl;
         state.modalRefs.footerActiveEl = _footerEl.querySelector(".igsa-footer-active");
         state.modalRefs.footerIdleEl = _footerEl.querySelector(".igsa-footer-idle");
         state.modalRefs.footerTimeEl = _footerEl.querySelector(".igsa-footer-last-activity");
         if (state.modalRefs.footerActiveEl) state.modalRefs.footerActiveEl.style.display = "flex";
         if (state.modalRefs.footerIdleEl) state.modalRefs.footerIdleEl.style.display = "none";

         state.modalRefs.footerPctEl = _footerEl.querySelector(".igsa-footer-pct");
         state.modalRefs.footerFillEl = _footerEl.querySelector(".igsa-footer-fill");
         state.modalRefs.footerStageEl = _footerEl.querySelector(".igsa-footer-stage");
         state.modalRefs.footerEtaEl = _footerEl.querySelector(".igsa-footer-eta");
       } else {
          _bodyEl.innerHTML = `<div data-list-panel>${renderSkeleton()}</div>`;
       }
    } else {
       if (_footerEl) {
         if (state.result) {
            _footerEl.style.display = "flex";
            const activeEl = _footerEl.querySelector(".igsa-footer-active");
            const idleEl = _footerEl.querySelector(".igsa-footer-idle");
            if (activeEl) activeEl.style.display = "none";
            if (idleEl) idleEl.style.display = "flex";
            updateFooterUI();
          } else {
             _footerEl.style.display = "none";
          }
        }
     }

    state.modalRefs = state.modalRefs || {};
    state.modalRefs.root = _overlayEl;
    const listWrap = _bodyEl.querySelector("[data-list-panel]");
    if (listWrap) {
      state.modalRefs.listWrap = listWrap;
      updateListPanel();
    }
   }

   function openModal() {
    state.open = true;
    state.panel = "main";
    state.search = "";
    state.renderLimit = getRuntimeConfig().listChunk;
    invalidateFilterCache();
    ensureModalSkeleton();
    updateModalContent();
    refreshLiveAccountCounts(false);
    document.body.style.overflow = "hidden";
  }

  function closeModal() {
    document.body.style.overflow = "";
    if (state.loading && !state.bgRunning) {
      state.bgRunning = true;
      setBgBadge(true);
      state.modalRefs = null;
      state.open = false;
      destroyModalSkeleton();
      showToast("Analysis running in background…");
      return;
    }

    if (state.bgRunning) {
      state.open = false;
      state.modalRefs = null;
      state.panel = "main";
      destroyModalSkeleton();
      return;
    }

    state.open = false;
    state.panel = "main";
    state.abortController?.abort();
    state.loading = false;
    state.modalRefs = null;
    if (state.searchTimer) clearTimeout(state.searchTimer);
    destroyModalSkeleton();
  }

  function updateLoadingUI() {
    if (!state.modalRefs) return;
    const pct = computeOverallPercent();
    const p = state.fetchProgress;

    if (state.modalRefs.pctEl) state.modalRefs.pctEl.textContent = `${pct}%`;
    if (state.modalRefs.fillEl) state.modalRefs.fillEl.style.width = `${pct}%`;
    if (state.modalRefs.footerPctEl) state.modalRefs.footerPctEl.textContent = `${pct}%`;
    if (state.modalRefs.footerFillEl) state.modalRefs.footerFillEl.style.width = `${pct}%`;
    
    let etaText = "calculating...";
    if (p.startTime && pct > 0 && pct < 100) {
      const elapsed = Date.now() - p.startTime;
      const totalEstimated = elapsed / (pct / 100);
      const remaining = totalEstimated - elapsed;
      if (remaining > 0) {
        etaText = `Estimated remaining: ${Math.ceil(remaining / 1000)} sec`;
      }
    } else if (pct === 100) {
      if (p.startTime) {
        etaText = `Completed in ${(Date.now() - p.startTime) / 1000}s`;
      } else {
        etaText = "Completed";
      }
    }

    let stageText = "Connecting...";
    if (p.phase === "fetch") {
       const fCount = p.followers?.count || 0;
       const fExpected = p.expectedFollowers || 0;
       const flCount = p.following?.count || 0;
       const flExpected = p.expectedFollowing || 0;
       if (!p.followers?.done) {
         stageText = `Fetching Followers (${formatProgressCount(p.followers, p.expectedFollowers)})`;
       } else if (!p.following?.done) {
         stageText = `Fetching Following (${formatProgressCount(p.following, p.expectedFollowing)})`;
       } else {
         stageText = "Fetching lists...";
       }
    } else if (p.phase === "compute") {
       stageText = "Computing insights...";
    } else if (p.phase === "done") {
       stageText = "Analysis finished ✓";
       if (state.modalRefs.footerEl && !state.modalRefs.footerTimeout) {
         state.modalRefs.footerTimeout = setTimeout(() => {
           if (state.modalRefs.footerActiveEl) state.modalRefs.footerActiveEl.style.display = "none";
           if (state.modalRefs.footerIdleEl) state.modalRefs.footerIdleEl.style.display = "flex";
           updateFooterUI();
         }, 5000);
       }
    }

    if (state.modalRefs.footerEtaEl) state.modalRefs.footerEtaEl.textContent = etaText;
    if (state.modalRefs.footerStageEl) state.modalRefs.footerStageEl.textContent = stageText;

    if (state.modalRefs.phaseEl) {
      const labels = { resolve: "Connecting", fetch: "Fetching lists", compute: "Crunching stats", done: "Done" };
      state.modalRefs.phaseEl.textContent = labels[p.phase] || "Working";
    }
    if (state.modalRefs.followersCountEl) {
      state.modalRefs.followersCountEl.textContent = formatProgressCount(p.followers, p.expectedFollowers);
    }
    if (state.modalRefs.followingCountEl) {
      state.modalRefs.followingCountEl.textContent = formatProgressCount(p.following, p.expectedFollowing);
    }
    if (state.modalRefs.followersBarEl) {
      state.modalRefs.followersBarEl.style.width = `${listTrackPercent(p.followers, p.expectedFollowers)}%`;
    }
    if (state.modalRefs.followingBarEl) {
      state.modalRefs.followingBarEl.style.width = `${listTrackPercent(p.following, p.expectedFollowing)}%`;
    }
    updateLauncherState();
  }

  function updateToastUI(text) {
    if (!state.modalRefs?.toastEl) return;
    state.modalRefs.toastEl.textContent = text;
    state.modalRefs.toastEl.hidden = !text;
    state.modalRefs.toastEl.classList.toggle("is-visible", Boolean(text));
  }

  function updateFooterUI() {
    if (!_footerEl) return;
    const idleEl = _footerEl.querySelector(".igsa-footer-idle");
    if (!idleEl || !state.result) return;
    const trackEl = idleEl.querySelector(".igsa-footer-slider-track");
    const syncSlideEl = idleEl.querySelector(".igsa-footer-sync-slide");
    const syncTextEl = idleEl.querySelector(".igsa-footer-sync-text");
    const syncBadgeEl = idleEl.querySelector(".igsa-footer-sync-badge");
    const timeEl = idleEl.querySelector(".igsa-footer-last-activity");
    const status = getHeaderAccountStatus();

    if (timeEl && state.result.analyzedAt) {
      timeEl.textContent = `Last activity: ${new Date(state.result.analyzedAt).toLocaleString()}`;
    }

    if (status.show && syncSlideEl && syncTextEl && syncBadgeEl) {
      syncTextEl.textContent = status.text;
      syncBadgeEl.textContent = status.badge || "Ready";
      syncSlideEl.classList.toggle("is-stale", Boolean(status.needsReanalyze));
      syncSlideEl.classList.toggle("is-fresh", !status.needsReanalyze);
      trackEl?.classList.add("has-secondary");
      if (status.badge === "Up to date") {
        startFooterSlider();
      } else {
        clearInterval(_footerSlideTimer);
      }
    } else {
      trackEl?.classList.remove("has-secondary");
      clearInterval(_footerSlideTimer);
    }
  }

  function startFooterSlider() {
    clearInterval(_footerSlideTimer);
    const track = _footerEl?.querySelector(".igsa-footer-slider-track");
    if (!track) return;
    const slides = track.querySelectorAll(".igsa-footer-slide");
    if (slides.length < 2) return;
    _footerSlideTimer = setInterval(() => {
      track.classList.toggle("has-secondary");
    }, 6000);
  }

  const ROW_HEIGHT = 62;

  function formatJournalTimestamp(timestamp) {
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return "Recent activity";
    return date.toLocaleString();
  }

  function renderJournalUsers(users) {
    return users.map((user) => `
      <a href="/${esc(user.username)}/" target="_blank" class="igsa-j-user" data-uid="${esc(user.id || "")}">
        <img src="${esc(user.profile_pic_url || "")}" alt="" loading="lazy" data-username="${esc(user.username)}" />
        <span>${esc(user.username)}</span>
      </a>
    `).join("");
  }

  function renderJournalGroup(title, className, users) {
    if (!users.length) return "";
    return `
      <section class="igsa-journal-group">
        <div class="igsa-journal-group-title ${className}">${title} · ${formatNumber(users.length)}</div>
        <div class="igsa-journal-users">${renderJournalUsers(users)}</div>
      </section>
    `;
  }

  // Render history from normalized entries so both old and new snapshots remain readable.
  function renderJournal() {
    const history = Array.isArray(state.account?.history) ? state.account.history : [];
    if (!history.length) {
      return `<div class="igsa-empty">
        <h3 style="margin-bottom:8px">📖 Account Journal</h3>
        <p style="color:var(--igsa-neutral);max-width:320px;margin:0 auto;line-height:1.5;font-size:14px">
          No history yet.<br><br>
          Run another scan tomorrow. We'll automatically detect:<br>
          • New followers<br>
          • Lost followers<br>
          • New following<br>
          • Unfollowed accounts
        </p>
      </div>`;
    }

    const entries = history.slice().reverse().map((entry) => {
      const diff = entry.diff || createEmptyDiff();
      const groups = [
        renderJournalGroup("New followers", "igsa-text-green", diff.gainedFollowers || []),
        renderJournalGroup("Lost followers", "igsa-text-red", diff.lostFollowers || []),
        renderJournalGroup("New following", "igsa-text-blue", diff.gainedFollowing || []),
        renderJournalGroup("Unfollowed by me", "igsa-text-orange", diff.lostFollowing || []),
      ].filter(Boolean).join("");
      const counts = entry.counts;
      const summary = counts ? `
        <div class="igsa-journal-summary">
          <span>Followers ${formatNumber(counts.followers || 0)}</span>
          <span>Following ${formatNumber(counts.followings || 0)}</span>
          <span>Mutual ${formatNumber(counts.mutual || 0)}</span>
        </div>
      ` : "";
      const body = groups || `<div class="igsa-journal-empty">Snapshot saved. No relationship changes detected.</div>`;
      return `
        <section class="igsa-journal-entry">
          <div class="igsa-journal-date">
            <span>${formatJournalTimestamp(entry.timestamp)}</span>
            ${counts ? `<span>${formatNumber(counts.mutual || 0)} mutual</span>` : ""}
          </div>
          ${summary}
          <div class="igsa-journal-changes">${body}</div>
        </section>
      `;
    }).join("");

    return `
      <section class="igsa-journal-shell">
        <div class="igsa-journal-head">
          <div>
            <div class="igsa-journal-kicker">Account Journal</div>
            <h3 class="igsa-journal-title">Relationship timeline</h3>
          </div>
          <div class="igsa-journal-pill">${formatNumber(history.length)} scans</div>
        </div>
        <div class="igsa-journal-timeline">${entries}</div>
      </section>
    `;
  }

  function renderMainBody() {
    if (state.loading && !state.result) {
      return `<div data-list-panel>${renderSkeleton()}</div>`;
    }
    if (state.error) {
      return `<div class="igsa-empty"><h3>Analysis failed</h3><p>${state.error}</p><button class="igsa-btn igsa-btn--primary" data-action="reanalyze" style="margin-top:16px">Try Again</button></div>`;
    }
    if (!state.result) {
      return `<div class="igsa-empty">
        <h3>Ready to analyze</h3>
        <p>Press the button below to scan your followers and following lists.</p>
        <button class="igsa-btn igsa-btn--primary" data-action="reanalyze" style="margin-top:16px">Run Analysis</button>
      </div>`;
    }

    return `<div data-list-panel>${renderListPanelContent()}</div>`;
  }

  function renderListPanelContent() {
    const bodyParts = [];

    if (state.activeTab !== "overview" && state.activeTab !== "journal") {
      bodyParts.push(`<div class="igsa-toolbar">
        <input type="search" class="igsa-input" placeholder="Search users... ⌘K" value="${esc(state.search)}" data-action="search" />
        <div style="display:flex;gap:6px">
          <button type="button" class="igsa-btn igsa-btn--icon ${state.compactView ? "is-active" : ""}" data-action="toggle-compact" title="Toggle compact view">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="3" width="18" height="4" rx="1"/><rect x="3" y="10" width="18" height="4" rx="1"/><rect x="3" y="17" width="18" height="4" rx="1"/></svg>
          </button>
          <button type="button" class="igsa-btn" data-action="copy">Copy</button>
        </div>
      </div>`);
    }

    bodyParts.push(renderUserList());
    return bodyParts.join("");
  }

  function renderOverview() {
    const { counts } = state.result;
    const history = Array.isArray(state.account?.history) ? state.account.history : [];
    const headerStatus = getHeaderAccountStatus();
    
    let fbRateVal = counts.followings > 0 ? (counts.mutual / counts.followings) * 100 : 0;
    let fbRate = fbRateVal > 0 ? fbRateVal.toFixed(1) : "--";
    
    let healthLabel = "Good";
    let healthClass = "good";
    if (fbRateVal > 90) { healthLabel = "Excellent"; healthClass = "excellent"; }
    else if (fbRateVal < 50 && fbRateVal > 0) { healthLabel = "Needs Work"; healthClass = "poor"; }
    else if (fbRateVal === 0) { healthLabel = "Pending"; healthClass = "good"; }

    let trendHtml = "Run another scan tomorrow to see trends";
    const snapshots = history.filter((entry) => entry?.counts);
    if (snapshots.length > 1) {
       const prev = snapshots[snapshots.length - 2].counts;
       if (prev.followings > 0) {
           const diff = fbRateVal - (prev.mutual / prev.followings * 100);
           if (diff > 0) trendHtml = `▲ +${diff.toFixed(1)}% compared to last scan`;
           else if (diff < 0) trendHtml = `▼ ${Math.abs(diff).toFixed(1)}% compared to last scan`;
           else trendHtml = `No change since last scan`;
       }
    }

    return `
      <section class="igsa-overview-stack">
        <div class="igsa-hero">
          <div class="igsa-hero-title">Account Health</div>
          <div class="igsa-hero-value">
             <span>${fbRate !== "--" ? `${fbRate}% Follow-back` : "No Data"}</span>
             <span class="igsa-hero-badge ${healthClass}">${healthLabel}</span>
          </div>
          <div class="igsa-hero-sub">${trendHtml}</div>
        </div>
      <div class="igsa-stats">
        <div class="igsa-stat" data-action="tab" data-tab="followers">
          <div class="igsa-stat-label">Followers</div>
          <div class="igsa-stat-val" data-count="${counts.followers || 0}">0</div>
        </div>
        <div class="igsa-stat" data-action="tab" data-tab="followings">
          <div class="igsa-stat-label">Following</div>
          <div class="igsa-stat-val" data-count="${counts.followings || 0}">0</div>
        </div>
        <div class="igsa-stat" data-action="tab" data-tab="mutual">
          <div class="igsa-stat-label">Mutual</div>
          <div class="igsa-stat-val" style="color:var(--igsa-info)" data-count="${counts.mutual || 0}">0</div>
        </div>
        <div class="igsa-stat" data-action="tab" data-tab="dontFollowMeBack">
          <div class="igsa-stat-label">Don't follow you back</div>
          <div class="igsa-stat-val" style="color:var(--igsa-warning)" data-count="${counts.dontFollowMeBack || 0}">0</div>
        </div>
        <div class="igsa-stat" data-action="tab" data-tab="iDontFollowBack">
          <div class="igsa-stat-label">You don't follow back</div>
          <div class="igsa-stat-val" style="color:var(--igsa-danger)" data-count="${counts.iDontFollowBack || 0}">0</div>
        </div>
      </div>
      </section>
    `;
  }

  function renderUserList() {
    if (state.activeTab === "overview") return renderOverview();
    if (state.activeTab === "journal") return renderJournal();
    
    const list = getActiveList();
    if (!list.length) return `<div class="igsa-empty"><h3>No users found</h3><p>Try clearing your search or checking another tab.</p></div>`;

    const limit = Math.min(list.length, state.renderLimit);
    const html = new Array(limit);
    for (let i = 0; i < limit; i++) html[i] = renderUserRow(list[i]);
    const remaining = list.length - limit;

    return `
      <div class="igsa-list${state.compactView ? " is-compact" : ""}">${html.join("")}</div>
      ${remaining > 0 ? `<div data-sentinel style="height:1px;"></div>` : ""}`;
  }

function renderUserRow(user) {
    const isVerified = user.is_verified ? `<span class="igsa-badge verified"><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>Verified</span>` : "";
    const isPrivate = user.is_private ? `<span class="igsa-badge private"><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zM9 6c0-1.66 1.34-3 3-3s3 1.34 3 3v2H9V6zm9 14H6V10h12v10zm-6-3c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2z"/></svg>Private</span>` : "";
    
    return `
      <a href="/${esc(user.username)}/" target="_blank" class="igsa-user" data-uid="${user.id}">
        <img src="${esc(user.profile_pic_url || "")}" alt="" loading="lazy" />
        <div class="igsa-user__info">
          <div class="igsa-user__name-row">
            <span class="igsa-user__username">${esc(user.username)}</span>
            <div class="igsa-badges">${isVerified}${isPrivate}</div>
          </div>
          ${user.full_name ? `<span class="igsa-user__fullname">${esc(user.full_name)}</span>` : ""}
        </div>
      </a>
    `;
  }

  const _profileCache = new Map();
  async function expandProfileRow(row, username) {
    if (state.expandedUsername === username) {
      state.expandedUsername = null;
      updateListPanel();
      return;
    }
    state.expandedUsername = username;
    if (_profileCache.has(username)) {
      updateListPanel();
      return;
    }
    row.classList.add("is-loading");
    try {
      const data = await getProfileMeta(username);
      _profileCache.set(username, data);
      updateListPanel();
    } catch {
      row.classList.remove("is-loading");
    }
  }



  function renderLoading() {
    const pct = computeOverallPercent();
    const p = state.fetchProgress;
    const isComputing = p.phase === "compute";
    const phaseText = isComputing ? "Computing stats…" : p.phase === "fetch" ? "Fetching lists…" : "Working…";
    return `
      <div class="igsa-loading ${isComputing ? "igsa-loading--compute" : ""}">
        <div class="igsa-loading__ring">
          <svg viewBox="0 0 120 120">
            <defs><linearGradient id="ringGrad" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#7c5cff"/><stop offset="100%" stop-color="#22d3ee"/></linearGradient></defs>
            <circle cx="60" cy="60" r="52"/><circle class="igsa-loading__arc" cx="60" cy="60" r="52" stroke="url(#ringGrad)" style="stroke-dashoffset:${326 - (326 * pct) / 100}"/>
          </svg>
          <span class="igsa-loading__pct">${pct}%</span>
        </div>
        <p class="igsa-loading__phase">${phaseText}</p>
        <div class="igsa-loading__bar"><div class="igsa-loading__fill ${isComputing ? "igsa-loading__fill--compute" : ""}" style="width:${pct}%"></div></div>
        <div class="igsa-loading__tracks">
          <div class="igsa-track">
            <div class="igsa-track__head"><span>Followers</span><span>${formatProgressCount(p.followers, p.expectedFollowers)}</span></div>
            <div class="igsa-track__bar"><div class="igsa-track__fill igsa-track__fill--blue" style="width:${listTrackPercent(p.followers, p.expectedFollowers)}%"></div></div>
          </div>
          <div class="igsa-track">
            <div class="igsa-track__head"><span>Following</span><span>${formatProgressCount(p.following, p.expectedFollowing)}</span></div>
            <div class="igsa-track__bar"><div class="igsa-track__fill igsa-track__fill--violet" style="width:${listTrackPercent(p.following, p.expectedFollowing)}%"></div></div>
          </div>
        </div>
        <div class="igsa-loading__meta">
          <span>${esc(SPEED_PRESETS[state.settings.speed]?.label || "Balanced")} mode</span>
          ${speedCtrl.throttled ? `<span class="igsa-throttled">· throttled (${Math.round(speedCtrl.getDelay() / 1000)}s delay)</span>` : ""}
          ${!state.bgRunning ? `<button type="button" class="igsa-btn igsa-btn--ghost-sm" data-action="bg-run">Run in background ✕</button>` : `<span class="igsa-bg-badge">● Background</span>`}
        </div>
      </div>`;
  }

  function renderStatCards() {
    const { counts } = state.result;
    const cards = [
      { key: "overview", label: "Overview", value: null, accent: "var(--igsa-text)" },
      { key: "followers", label: "Followers", value: counts.followers, accent: "#60a5fa" },
      { key: "followings", label: "Following", value: counts.followings, accent: "#c084fc" },
      { key: "dontFollowMeBack", label: "Don't follow you back", value: counts.dontFollowMeBack, accent: "#fb923c" },
      { key: "iDontFollowBack", label: "You don't follow back", value: counts.iDontFollowBack, accent: "#f87171" },
      { key: "mutual", label: "Mutual", value: counts.mutual, accent: "#4ade80" },
      { key: "journal", label: "Journal", value: null, accent: "#fde047" },
    ];

    return `<div class="igsa-stats">${cards.map((c) => `
      <button type="button" class="igsa-stat ${state.activeTab === c.key ? "is-active" : ""}" data-action="tab" data-tab="${c.key}">
        <span class="igsa-stat__value" style="color:${c.accent}">${c.value === null ? "◎" : formatNumber(c.value)}</span>
        <span class="igsa-stat__label">${esc(c.label)}</span>
      </button>`).join("")}</div>`;
  }


function renderExports() {
    return `
      <div class="igsa-settings">
        <h3>Export Data</h3>
        <p style="color:var(--igsa-muted);margin-bottom:12px;font-size:13px;">Download your analysis as a spreadsheet.</p>
        <label class="igsa-field">
          <span>Select list to export</span>
          ${renderDropdown("exportType", [
            {value: "all", label: "All Data (Combined)"},
            {value: "followers", label: "Followers List"},
            {value: "followings", label: "Following List"},
            {value: "dontFollowMeBack", label: "Don't Follow You Back"},
            {value: "iDontFollowBack", label: "You Don't Follow Back"},
            {value: "mutual", label: "Mutual Followers"}
          ], state.exportType || "all")}
        </label>
        <button type="button" class="igsa-btn igsa-btn--primary" data-action="csv-download" style="margin-top:16px;">Download CSV</button>
      </div>`;
  }
  function renderDropdown(setting, options, currentValue) {
    let currentLabel = options.find(o => o.value === currentValue)?.label || options[0].label;
    let optsHtml = options.map(opt => `<div class="igsa-dropdown-item ${opt.value === currentValue ? "is-selected" : ""}" data-action="select-option" data-setting="${setting}" data-value="${opt.value}">${opt.label}</div>`).join('');
    return `
      <div class="igsa-dropdown igsa-input" data-action="toggle-dropdown" data-setting="${setting}" style="padding: 10px;">
        <span class="igsa-dropdown-selected" data-value="${currentValue}">${currentLabel}</span>
        <div class="igsa-dropdown-menu">${optsHtml}</div>
      </div>
    `;
  }

  function renderSettings() {
    const s = state.settings;
    return `
      <div class="igsa-settings">
        <h3>General</h3>
        <label class="igsa-field">
          <span>Launcher Position</span>
          ${renderDropdown("launcherPosition", [
            { value: "right", label: "Right Center" },
            { value: "left", label: "Left Center" },
            { value: "br", label: "Bottom Right" },
            { value: "bl", label: "Bottom Left" }
          ], s.launcherPosition || "right")}
        </label>
        
        <h3>Performance</h3>
        <label class="igsa-field">
          <span>Fetch speed</span>
          ${renderDropdown("speed", [
            { value: "fast", label: "Fast (higher rate-limit risk)" },
            { value: "balanced", label: "Balanced (recommended)" },
            { value: "safe", label: "Safe (slowest)" },
          ], s.speed)}
        </label>
        <label class="igsa-check">
          <input type="checkbox" data-setting="parallelFetch" ${s.parallelFetch !== false ? "checked" : ""} />
          <span>Fetch followers & following in parallel</span>
        </label>

        <h3>Debug</h3>
        <label class="igsa-check">
          <input type="checkbox" data-setting="debug" ${s.debug ? "checked" : ""} />
          <span>Show detailed errors in popup</span>
        </label>

        <h3>Data</h3>
        <label class="igsa-check">
          <input type="checkbox" data-setting="persistentStorage" ${s.persistentStorage ? "checked" : ""} />
          <span>Persistent storage — auto-save a backup file after each analysis</span>
        </label>
        <p style="color:var(--igsa-muted);margin:0 0 14px;font-size:12px;line-height:1.5;">
          Your data normally lives in extension storage, which is erased if Unfold is uninstalled.
          With this on, Unfold also mirrors your data to Instagram's page storage (auto-recovers on
          reinstall) and downloads a backup file to your Downloads folder after each analysis.
        </p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
          <button type="button" class="igsa-btn" data-action="backup-now">Back up now</button>
          <button type="button" class="igsa-btn" data-action="restore-backup">Restore from backup</button>
          <input type="file" accept=".json,application/json" data-action="restore-file" style="display:none;" />
        </div>
        <button type="button" class="igsa-btn igsa-btn--danger" data-action="clear-cache">Clear saved data</button>
      </div>`;
  }

  function getAnalysisConfirmationNotice() {
    const account = state.account;
    if (!account?.followerCount && !account?.followingCount) return null;
    const est = estimateDuration(account.followerCount || 0, account.followingCount || 0);
    const total = (account.followerCount || 0) + (account.followingCount || 0);
    const notices = [];

    if (total > 2000) {
      notices.push({
        type: "info",
        text: `Account: ${formatNumber(account.followerCount || 0)} followers, ${formatNumber(account.followingCount || 0)} following · Est. ${formatDuration(est)}`,
      });
    }
    if (total > 20000) {
      notices.push({
        type: "warn",
        text: `Large account (${formatNumber(total)} total). Data stored in IndexedDB — no limit concerns.`,
      });
    }
    if (speedCtrl.total429 > 0) {
      notices.push({
        type: "warn",
        text: `${speedCtrl.total429} rate limit(s) hit this session. Current delay: ${Math.round(speedCtrl.getDelay() / 1000)}s.`,
      });
    }

    return notices;
  }

  // ─── Main Body ────────────────────────────────────────────────────────────

  function renderSkeleton() {
    const cards = Array.from({ length: 5 }, () => `
      <div class="igsa-skeleton-card">
        <div class="igsa-skeleton-line" style="width:60%;height:13px"></div>
        <div class="igsa-skeleton-line" style="width:40%;height:26px"></div>
      </div>`).join("");
    return `
      <div class="igsa-skeleton">
        <div style="display:flex;flex-direction:column;gap:8px;padding:16px;border-radius:12px;background:var(--igsa-surface);border:1px solid var(--igsa-border)">
          <div class="igsa-skeleton-line" style="width:30%;height:14px"></div>
          <div class="igsa-skeleton-line" style="width:50%;height:30px"></div>
          <div class="igsa-skeleton-line" style="width:40%;height:13px"></div>
        </div>
        <div class="igsa-skeleton-stats">${cards}</div>
      </div>`;
  }



  function cacheModalRefs(root) {
    state.modalRefs = {
      root,
      pctEl: root.querySelector(".igsa-loading__pct"),
      fillEl: root.querySelector(".igsa-loading__fill"),
      phaseEl: root.querySelector(".igsa-loading__phase"),
      followersCountEl: root.querySelector(".igsa-track:nth-child(1) .igsa-track__head span:last-child"),
      followingCountEl: root.querySelector(".igsa-track:nth-child(2) .igsa-track__head span:last-child"),
      followersBarEl: root.querySelector(".igsa-track:nth-child(1) .igsa-track__fill"),
      followingBarEl: root.querySelector(".igsa-track:nth-child(2) .igsa-track__fill"),
      toastEl: root.querySelector(".igsa-toast"),
      listWrap: root.querySelector("[data-list-panel]"),
      footerEl: root.querySelector(".igsa-main__footer"),
      searchEl: root.querySelector('[data-action="search"]'),
      noticeEl: root.querySelector("[data-notices]"),
    };
    updateFooterUI();
  }

  function renderModal(forceFull) {
    if (!state.open) {
      destroyModalSkeleton();
      return;
    }

    if (!forceFull && state.loading && state.modalRefs?.fillEl) {
      updateLoadingUI();
      return;
    }

    updateModalContent();
  }

  const _avatarPreloader = new Set();

  function animateStats() {
    const els = state.modalRefs.listWrap?.querySelectorAll('.igsa-stat-val[data-count]');
    if (!els?.length) return;
    els.forEach(el => {
      const target = parseInt(el.dataset.count);
      if (isNaN(target) || target === 0) {
        el.textContent = formatNumber(target);
        return;
      }
      const duration = 500;
      const start = performance.now();
      function tick(now) {
        const t = Math.min((now - start) / duration, 1);
        const ease = 1 - Math.pow(1 - t, 3);
        el.textContent = formatNumber(Math.round(ease * target));
        if (t < 1) requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
  }

  function preloadAvatar(url) {
    if (!url || _avatarPreloader.has(url)) return;
    _avatarPreloader.add(url);
    const img = new Image();
    img.fetchPriority = "low";
    img.src = url;
  }

  function updateListPanel() {
    if (!state.modalRefs?.listWrap) return;
    if (!state.result) return;

    const prevSearch = state.modalRefs.searchEl;
    const wasFocused = prevSearch && document.activeElement === prevSearch;
    const selStart = wasFocused ? prevSearch.selectionStart : -1;
    const selEnd = wasFocused ? prevSearch.selectionEnd : -1;

    const list = getActiveList();
    const limit = Math.min(list.length, state.renderLimit);
    for (let i = 0; i < limit; i++) preloadAvatar(list[i].profile_pic_url);

    state.modalRefs.listWrap.innerHTML = renderListPanelContent();
    state.modalRefs.searchEl = state.modalRefs.root.querySelector('[data-action="search"]');
    bindPerElementEvents(state.modalRefs.root);
    updateFooterUI();

    if (wasFocused && state.modalRefs.searchEl) {
      state.modalRefs.searchEl.focus();
      if (selStart >= 0) state.modalRefs.searchEl.setSelectionRange(selStart, selEnd);
    }

    if (state.activeTab === "overview") animateStats();

    if (_infiniteObserver) _infiniteObserver.disconnect();
    const sentinel = state.modalRefs.listWrap.querySelector('[data-sentinel]');
    if (sentinel) {
      _infiniteObserver = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting) {
          const list = getActiveList();
          if (state.renderLimit < list.length) {
            state.renderLimit += getRuntimeConfig().listChunk;
            updateListPanel();
          }
        }
      }, { rootMargin: '400px' });
      _infiniteObserver.observe(sentinel);
    }
  }

  // ─── Event Binding ─────────────────────────────────────────────────────────

  function bindListEvents(root) {
    if (!state.modalRefs?.listWrap) return;
    state.modalRefs.listWrap.onscroll = (e) => {
      state.scrollTop = e.target.scrollTop;
      if (!state._scrollRAF) {
        state._scrollRAF = requestAnimationFrame(() => {
          state._scrollRAF = null;
          const currentScroll = state.modalRefs.listWrap.scrollTop;
          const diff = Math.abs(currentScroll - (state._lastRenderScroll || 0));
          if (diff > 50) {
            state._lastRenderScroll = currentScroll;
            updateListPanel();
          }
        });
      }
    };
  }

  function switchPanel(panel, animate) {
    if (state.animating) return;
    if (animate && _bodyEl) {
      state.animating = true;
      _bodyEl.classList.add("is-exiting");
      setTimeout(() => {
        state.panel = panel;
        updateModalContent();
        _bodyEl.classList.remove("is-exiting");
        state.animating = false;
      }, 160);
    } else {
      state.panel = panel;
      updateModalContent();
    }
  }

  function bindDropdowns(root, onChange) {
    // Dropdowns that use data-action="toggle-dropdown" / select-option
    // are handled by the delegated click listener on state.modalRefs.root.
    // No direct binding needed here.
  }

  function bindPerElementEvents(root) {

    root.querySelectorAll('[data-setting]').forEach((el) => {
      const key = el.dataset.setting;
      const event = el.type === "checkbox" ? "change" : "change";
      el.addEventListener(event, () => {
        const value = el.type === "checkbox" ? el.checked : el.value;
        saveSettings({ [key]: value });
        showToast("Settings saved");
      });
    });

    root.querySelector('[data-action="restore-file"]')?.addEventListener("change", async (e) => {
      const input = e.target as HTMLInputElement;
      const file = input.files?.[0];
      if (!file) return;
      const res = await restoreFromFile(file);
      showToast(res.message);
      if (res.ok) {
        state.result = null;
        state.account = null;
        updateModalContent();
      }
      input.value = "";
    });

    root.querySelector('[data-action="search"]')?.addEventListener("input", (e) => {
      const value = e.target.value;
      if (state.searchTimer) clearTimeout(state.searchTimer);

      const now = Date.now();
      const throttleMs = 100;
      if (!state._lastSearchRun || now - state._lastSearchRun >= throttleMs) {
        state._lastSearchRun = now;
        state.search = value;
        state.renderLimit = getRuntimeConfig().listChunk;
        invalidateFilterCache();
        updateListPanel();
      } else {
        state.searchTimer = setTimeout(() => {
          state.search = value;
          state.renderLimit = getRuntimeConfig().listChunk;
          invalidateFilterCache();
          state._lastSearchRun = Date.now();
          updateListPanel();
        }, getRuntimeConfig().searchDebounceMs);
      }
    });

    bindListEvents(root);

    // Attach the global outside-click handler once to avoid duplicate listeners on re-render.
    if (!window.__igsaDocClickAttached) {
      window.__igsaDocClickAttached = true;
      document.addEventListener("click", (e) => {
        if (!e.target.closest("[data-dropdown]")) {
          document.querySelectorAll(".igsa-dropdown__menu.is-open").forEach((m) => m.classList.remove("is-open"));
        }
      });
    }
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.open) {
      e.preventDefault();
      if (state.panel === "settings") {
        switchPanel("main", true);
      } else {
        closeModal();
      }
    }
    
    // Ctrl+Shift+U or Cmd+Shift+U
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "u") {
      e.preventDefault();
      if (state.open) {
        closeModal();
      } else {
        openModal();
      }
    }
  }, true);

  // ─── FAB / Sidebar ─────────────────────────────────────────────────────────

  function pathParts() {
    return location.pathname.split("/").filter(Boolean);
  }

  function isHomePage() { return pathParts().length === 0; }

  function isProfilePage() {
    const parts = pathParts();
    if (!parts.length) return false;
    const head = parts[0].toLowerCase();
    if (RESERVED_PATHS.has(head)) return false;
    if (parts.length === 1) return true;
    return parts.length === 2 && PROFILE_TABS.has(parts[1].toLowerCase());
  }

  function shouldShowLauncher() { return isHomePage() || isProfilePage(); }

  function launcherIcon() {
    return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M4 19V5"/><path d="M4 19h16"/><path d="M8 15l3-4 3 2 4-6"/>
    </svg>`;
  }

  let launcherTimeout = null;
  function resetLauncherTimeout(fab) {
    if (launcherTimeout) clearTimeout(launcherTimeout);
    fab.classList.remove("is-collapsed");
    launcherTimeout = setTimeout(() => {
      fab.classList.add("is-collapsed");
    }, 15000);
  }

  function applyLauncherPosition(fab) {
    const pos = state.settings.launcherPosition || "right";
    // Classes: igsa-pos-left, igsa-pos-right, igsa-pos-bl, igsa-pos-br
    fab.className = `igsa-launcher igsa-pos-${pos}`;
    resetLauncherTimeout(fab);
  }

  function updateLauncherState() {
    const fab = document.getElementById(FAB_ID);
    if (!fab) return;
    
    const textEl = fab.querySelector(".igsa-launcher__text");
    const iconEl = fab.querySelector(".igsa-launcher__icon");
    if (!textEl || !iconEl) return;

    if (state.bgRunning && state.loading) {
       textEl.textContent = `${computeOverallPercent()}%`;
       iconEl.innerHTML = launcherIcon();
    } else if (state.error) {
       textEl.textContent = "Error";
       iconEl.innerHTML = `⚠`;
    } else if (state.result && state.fromCache) {
       textEl.textContent = "History available";
       iconEl.innerHTML = launcherIcon();
    } else if (state.result && !state.fromCache) {
       textEl.textContent = "Up to date ✓";
       iconEl.innerHTML = launcherIcon();
    } else {
       textEl.textContent = "Unfold";
       iconEl.innerHTML = launcherIcon();
    }
    
    // Update Peek
    const peekEl = fab.querySelector(".igsa-launcher__peek");
    if (peekEl && state.result && state.result.counts) {
       const c = state.result.counts;
       peekEl.innerHTML = `
         <div style="font-weight:600; margin-bottom:4px;">Stats</div>
         <div>Followers: ${c.followers || 0}</div>
         <div>Following: ${c.followings || 0}</div>
         <div>Don't follow back: ${c.dontFollowMeBack || 0}</div>
         <div style="color:var(--igsa-muted); font-size:10px; margin-top:4px;">Click to open</div>
       `;
    } else if (peekEl) {
       peekEl.innerHTML = `<div style="color:var(--igsa-muted);">No data yet</div>`;
    }
  }

  function createFloatingButton() {
    let fab = document.getElementById(FAB_ID);
    if (fab) return fab;

    fab = document.createElement("div");
    fab.id = FAB_ID;
    
    fab.innerHTML = `
      <button type="button" class="igsa-launcher__body" aria-label="Open Unfold">
        <span class="igsa-launcher__glow" aria-hidden="true"></span>
        <span class="igsa-launcher__icon">${launcherIcon()}</span>
        <span class="igsa-launcher__text">Unfold</span>
      </button>
      <div class="igsa-launcher__peek"></div>
    `;
    document.body.appendChild(fab);
    applyLauncherPosition(fab);

    const bodyBtn = fab.querySelector(".igsa-launcher__body");
    bodyBtn.addEventListener("click", () => {
      openModal();
    });

    fab.addEventListener("mouseenter", () => resetLauncherTimeout(fab));
    fab.addEventListener("mousemove", () => resetLauncherTimeout(fab));
    
    return fab;
  }

  function applyPlacement() {
    injectStyles();
    const show = shouldShowLauncher();
    const f = createFloatingButton();
    f.style.display = show ? "flex" : "none";
    updateLauncherState();
  }

  registerApplyPlacement(applyPlacement);

  function watchRouteChanges() {
    let lastPath = location.pathname;
    const check = () => {
      if (location.pathname !== lastPath) {
        lastPath = location.pathname;
        applyPlacement();
      }
    };
    const wrap = (method) => {
      const original = history[method];
      history[method] = function (...args) {
        const result = original.apply(this, args);
        check();
        return result;
      };
    };
    wrap("pushState");
    wrap("replaceState");
    window.addEventListener("popstate", check);
  }

  function showWelcome() {
    const exists = document.getElementById("unfold-welcome");
    if (exists) return;
    const overlay = document.createElement("div");
    overlay.id = "unfold-welcome";
    overlay.innerHTML = `
      <div id="unfold-welcome__card">
        <h1>Welcome to Unfold</h1>
        <p class="igsa-sub">Instagram Follower Analytics</p>

        <h2>What it does</h2>
        <p>Unfold analyzes your Instagram followers and following lists, showing who follows you back, who doesn't, and detailed per-user stats — all inside a full-screen dashboard on Instagram.</p>

        <h2>Data & Privacy</h2>
        <ul>
          <li>All follower/following data stays <strong>only on your device</strong> in IndexedDB</li>
          <li><strong>No data</strong> is ever sent to any external server, API, or third party</li>
          <li>The only network requests made are to <strong>Instagram's own API</strong> (the same ones the Instagram web app makes)</li>
          <li>No tracking, no analytics, no ads, no cookies</li>
        </ul>

        <h2>Permissions</h2>
        <ul>
          <li><strong>instagram.com</strong> — the extension only runs on Instagram, where it reads your follower/following lists (read-only)</li>
          <li><strong>Storage</strong> — used to save your analysis data locally on your device</li>
        </ul>

        <h2>Open Source</h2>
        <p>Unfold is open source. You can inspect, build, and verify every line of code.</p>

        <button type="button" class="igsa-btn igsa-btn--primary" id="unfold-welcome__dismiss">Got it — start using Unfold</button>
      </div>`;
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add("is-visible"));
    document.getElementById("unfold-welcome__dismiss").addEventListener("click", () => {
      overlay.classList.remove("is-visible");
      overlay.addEventListener("transitionend", () => overlay.remove(), { once: true });
      try { chrome.storage.local.set({ unfold_welcomed: true }); } catch {}
    });
  }

  // ─── Styles ────────────────────────────────────────────────────────────────

  function injectStyles() {
    if (document.getElementById("igsa-styles")) return;

    const styleEl = document.createElement("style");
    styleEl.id = "igsa-styles";
    styleEl.textContent = stylesCss;
    document.head.appendChild(styleEl);

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.innerHTML = `<defs><linearGradient id="igsaGrad" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#7c5cff"/><stop offset="100%" stop-color="#22d3ee"/></linearGradient></defs>`;
    document.body.appendChild(svg);
  }

// ─── Exports ────────────────────────────────────────────────────────────────
// These are consumed by analysis.ts and the content entry point.

export {
  trackProgressUpdate,
  listTrackPercent,
  computeOverallPercent,
  formatProgressCount,
  estimateDuration,
  formatDuration,
  setNotices,
  renderNotices,
  clearNotices,
  setBgBadge,
  refreshLiveAccountCounts,
  getHeaderAccountStatus,
  invalidateFilterCache,
  getIndex,
  getListByCategory,
  getActiveList,
  showToast,
  copyActiveList,
  usersToCsvRows,
  exportActiveListCsv,
  exportFullReportCsv,
  ensureRoot,
  ensureModalSkeleton,
  destroyModalSkeleton,
  updateModalContent,
  openModal,
  closeModal,
  updateLoadingUI,
  updateToastUI,
  updateFooterUI,
  startFooterSlider,
  formatJournalTimestamp,
  renderJournal,
  renderMainBody,
  renderListPanelContent,
  renderOverview,
  renderUserList,
  renderUserRow,
  renderLoading,
  renderStatCards,
  renderExports,
  renderSettings,
  renderSkeleton,
  renderModal,
  animateStats,
  updateListPanel,
  bindListEvents,
  switchPanel,
  bindDropdowns,
  bindPerElementEvents,
  pathParts,
  isHomePage,
  isProfilePage,
  shouldShowLauncher,
  launcherIcon,
  resetLauncherTimeout,
  applyLauncherPosition,
  updateLauncherState,
  createFloatingButton,
  applyPlacement,
  watchRouteChanges,
  showWelcome,
  injectStyles,
};

