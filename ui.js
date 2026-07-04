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

  function getActiveList() {
    if (!state.result || state.activeTab === "overview") return [];

    const q = state.search.trim().toLowerCase();
    const cacheKey = `${state.activeTab}\u0000${q}`;
    if (state.filterCache?.key === cacheKey) return state.filterCache.list;

    const all = state.result;
    const followers = all.followers;
    const followings = all.followings;
    const followerSet = new Set();
    const followingSet = new Set();

    for (let i = 0; i < followers.length; i++) followerSet.add(followers[i].username);
    for (let i = 0; i < followings.length; i++) followingSet.add(followings[i].username);

    let base;
    switch (state.activeTab) {
      case "followers": base = followers; break;
      case "followings": base = followings; break;
      case "mutual": {
        base = [];
        for (let i = 0; i < followings.length; i++) {
          if (followerSet.has(followings[i].username)) base.push(followings[i]);
        }
        break;
      }
      case "dontFollowMeBack": {
        base = [];
        for (let i = 0; i < followings.length; i++) {
          if (!followerSet.has(followings[i].username)) base.push(followings[i]);
        }
        break;
      }
      case "iDontFollowBack": {
        base = [];
        for (let i = 0; i < followers.length; i++) {
          if (!followingSet.has(followers[i].username)) base.push(followers[i]);
        }
        break;
      }
      default: base = [];
    }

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
  let _rootEl = null;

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
              <p class="igsa-eyebrow">Instagram</p>
              <h2>Unfold</h2>
              <p class="igsa-sub" hidden></p>
            </div>
            <nav class="igsa-sidebar__nav">
              <button class="igsa-nav-item is-active" data-action="tab" data-tab="overview">Overview</button>
              <button class="igsa-nav-item" data-action="tab" data-tab="followers">Followers</button>
              <button class="igsa-nav-item" data-action="tab" data-tab="followings">Following</button>
              <button class="igsa-nav-item" data-action="tab" data-tab="mutual">Mutual</button>
              <button class="igsa-nav-item" data-action="tab" data-tab="dontFollowMeBack">Don't Follow Back</button>
              <button class="igsa-nav-item" data-action="tab" data-tab="iDontFollowBack">I Don't Follow Back</button>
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

    requestAnimationFrame(() => {
      if (_overlayEl) _overlayEl.classList.add("is-visible");
    });

    _overlayEl.addEventListener("click", (e) => {
      if (e.target === _overlayEl || e.target.closest("[data-action='cmd-bg']")) {
        closeModal();
        return;
      }
      
      const target = e.target.closest("[data-action]");
      if (!target) return;

      const action = target.dataset.action;
      switch (action) {
        case "close": closeModal(); break;
        case "settings": switchPanel("settings", true); break;
        case "exports": switchPanel("exports", true); break;
        case "back": switchPanel("main", true); break;
        case "reanalyze":
          if (state.loading) return;
          state.result = null;
          state.renderLimit = getRuntimeConfig().listChunk;
          updateModalContent();
          runAnalysis();
          break;
        case "tab":
          state.activeTab = target.dataset.tab;
          state.panel = "main";
          state.search = "";
          state.renderLimit = getRuntimeConfig().listChunk;
          invalidateFilterCache();
          updateModalContent();
          break;
        case "load-more":
          state.renderLimit += getRuntimeConfig().listChunk;
          updateModalContent();
          break;
        case "copy":
          copyActiveList();
          break;
        case "csv-download": {
          const select = document.getElementById("igsa-export-type");
          const type = select ? select.value : "all";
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
      }
    });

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
             // Render initial commands
             const res = overlay.querySelector(".igsa-cmd-results");
             res.innerHTML = `<div class="igsa-cmd-group">Commands</div>
                <button class="igsa-cmd-item" data-action="tab" data-tab="followers">Go to Followers</button>
                <button class="igsa-cmd-item" data-action="settings">Open Settings</button>
                <button class="igsa-cmd-item" data-action="reanalyze">Run Analysis</button>
                <button class="igsa-cmd-item" data-action="exports">Exports</button>`;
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
    _rootEl = null;
    state.modalRefs = null;
  }

  function updateModalContent() {
    if (!_overlayEl || !_overlayEl.isConnected) {
      ensureModalSkeleton();
    }

    const isSettings = state.panel === "settings";
    const isExports = state.panel === "exports";
    const notMain = isSettings || isExports;
    const accountLabel = state.result?.account?.username || state.account?.username || "";

    // Sidebar Active State
    const tabs = _modalEl.querySelectorAll(".igsa-sidebar__nav .igsa-nav-item");
    tabs.forEach(t => t.classList.toggle("is-active", t.dataset.tab === state.activeTab && !notMain));

    // Update Main Title
    const titles = {
      overview: "Overview", followers: "Followers", followings: "Following",
      mutual: "Mutual", dontFollowMeBack: "Don't Follow Back", iDontFollowBack: "I Don't Follow Back", journal: "Account Journal"
    };
    _headerH2.textContent = isSettings ? "Settings" : isExports ? "Exports" : state.bgRunning ? "Analyzing…" : (titles[state.activeTab] || "Overview");

    if (accountLabel && notMain) {
      _headerSub.textContent = `@${accountLabel}`;
      _headerSub.hidden = false;
    } else {
      _headerSub.hidden = true;
    }

    _headerActions.innerHTML = `
      ${!notMain && state.result ? `<button type="button" class="igsa-btn igsa-btn--primary" data-action="reanalyze">Re-analyze</button>` : ""}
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

    _modalEl.classList.toggle("igsa-modal--settings", notMain);
    _modalEl.classList.toggle("igsa-modal--bg", state.bgRunning);

    if (state.bgRunning && state.loading) {
       _bodyEl.innerHTML = `<div class="igsa-empty"><div class="igsa-spinner"></div><p style="margin-top:16px;">Analysis is running in the background. You can close this window and continue using Instagram.</p></div>`;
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
  }

  function updateToastUI(text) {
    if (!state.modalRefs?.toastEl) return;
    state.modalRefs.toastEl.textContent = text;
    state.modalRefs.toastEl.hidden = !text;
    state.modalRefs.toastEl.classList.toggle("is-visible", Boolean(text));
  }

  const ROW_HEIGHT = 62;

  function renderJournal() {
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

  function renderMainBody() {
    if (state.loading && !state.result) {
      return `<div class="igsa-empty"><div class="igsa-spinner"></div><p style="margin-top:16px;">Analyzing account... this may take a moment.</p></div>`;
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

    const bodyParts = [];

    if (state.activeTab !== "overview" && state.activeTab !== "journal") {
      bodyParts.push(`<div class="igsa-toolbar">
        <input type="search" class="igsa-input" placeholder="Search users... ⌘K" value="${esc(state.search)}" data-action="search" />
        <button type="button" class="igsa-btn" data-action="copy">Copy</button>
      </div>`);
    }

    bodyParts.push(renderUserList());

    return bodyParts.join("");
  }

  function renderOverview() {
    const { counts } = state.result;
    const { history } = state.account;
    
    let fbRate = counts.following > 0 ? (counts.mutual / counts.following) * 100 : 0;
    fbRate = fbRate.toFixed(1);
    
    let healthLabel = "Good";
    let healthClass = "good";
    if (fbRate > 90) { healthLabel = "Excellent"; healthClass = "excellent"; }
    else if (fbRate < 50) { healthLabel = "Needs Work"; healthClass = "poor"; }

    let trendHtml = "Run another scan tomorrow to see trends";
    if (history && history.length > 1) {
       const prev = history[history.length - 2].counts;
       const diff = fbRate - (prev.mutual / prev.following * 100);
       if (diff > 0) trendHtml = `▲ +${diff.toFixed(1)}% compared to last scan`;
       else if (diff < 0) trendHtml = `▼ ${Math.abs(diff).toFixed(1)}% compared to last scan`;
       else trendHtml = `No change since last scan`;
    }

    return `
      <div class="igsa-hero">
        <div class="igsa-hero-title">Account Health</div>
        <div class="igsa-hero-value">
           <span>${fbRate}% Follow-back</span>
           <span class="igsa-hero-badge ${healthClass}">${healthLabel}</span>
        </div>
        <div class="igsa-hero-sub">${trendHtml}</div>
      </div>
      <div class="igsa-stats">
        <div class="igsa-stat" data-action="tab" data-tab="followers">
          <div class="igsa-stat-label">Followers</div>
          <div class="igsa-stat-val">${formatNumber(counts.followers)}</div>
        </div>
        <div class="igsa-stat" data-action="tab" data-tab="followings">
          <div class="igsa-stat-label">Following</div>
          <div class="igsa-stat-val">${formatNumber(counts.following)}</div>
        </div>
        <div class="igsa-stat" data-action="tab" data-tab="mutual">
          <div class="igsa-stat-label">Mutual</div>
          <div class="igsa-stat-val" style="color:var(--igsa-info)">${formatNumber(counts.mutual)}</div>
        </div>
        <div class="igsa-stat" data-action="tab" data-tab="dontFollowMeBack">
          <div class="igsa-stat-label">Don't follow you back</div>
          <div class="igsa-stat-val" style="color:var(--igsa-warning)">${formatNumber(counts.following - counts.mutual)}</div>
        </div>
        <div class="igsa-stat" data-action="tab" data-tab="iDontFollowBack">
          <div class="igsa-stat-label">You don't follow back</div>
          <div class="igsa-stat-val" style="color:var(--igsa-danger)">${formatNumber(counts.followers - counts.mutual)}</div>
        </div>
      </div>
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
      <div class="igsa-list">${html.join("")}</div>
      ${remaining > 0 ? `<button type="button" class="igsa-btn igsa-btn--ghost igsa-load-more" data-action="load-more" style="width:100%;margin-top:12px;">Load ${formatNumber(Math.min(getRuntimeConfig().listChunk, remaining))} more · ${formatNumber(remaining)} left</button>` : ""}`;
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
      { key: "dontFollowMeBack", label: "Don't follow back", value: counts.dontFollowMeBack, accent: "#fb923c" },
      { key: "iDontFollowBack", label: "You don't follow", value: counts.iDontFollowBack, accent: "#f87171" },
      { key: "mutual", label: "Mutual", value: counts.mutual, accent: "#4ade80" },
      { key: "journal", label: "Journal", value: null, accent: "#fde047" },
    ];

    return `<div class="igsa-stats">${cards.map((c) => `
      <button type="button" class="igsa-stat ${state.activeTab === c.key ? "is-active" : ""}" data-action="tab" data-tab="${c.key}">
        <span class="igsa-stat__value" style="color:${c.accent}">${c.value === null ? "◎" : formatNumber(c.value)}</span>
        <span class="igsa-stat__label">${esc(c.label)}</span>
      </button>`).join("")}</div>`;
  }

  function renderOverview() {
    const { counts } = state.result;
    const { history } = state.account;
    
    let fbRate = counts.following > 0 ? (counts.mutual / counts.following) * 100 : 0;
    fbRate = fbRate.toFixed(1);
    
    let healthLabel = "Good";
    let healthClass = "good";
    if (fbRate > 90) { healthLabel = "Excellent"; healthClass = "excellent"; }
    else if (fbRate < 50) { healthLabel = "Needs Work"; healthClass = "poor"; }

    let trendHtml = "Run another scan tomorrow to see trends";
    if (history && history.length > 1) {
       const prev = history[history.length - 2].counts;
       const diff = fbRate - (prev.mutual / prev.following * 100);
       if (diff > 0) trendHtml = `▲ +${diff.toFixed(1)}% compared to last scan`;
       else if (diff < 0) trendHtml = `▼ ${Math.abs(diff).toFixed(1)}% compared to last scan`;
       else trendHtml = `No change since last scan`;
    }

    return `
      <div class="igsa-hero">
        <div class="igsa-hero-title">Account Health</div>
        <div class="igsa-hero-value">
           <span>${fbRate}% Follow-back</span>
           <span class="igsa-hero-badge ${healthClass}">${healthLabel}</span>
        </div>
        <div class="igsa-hero-sub">${trendHtml}</div>
      </div>
      <div class="igsa-stats">
        <div class="igsa-stat" data-action="tab" data-tab="followers">
          <div class="igsa-stat-label">Followers</div>
          <div class="igsa-stat-val">${formatNumber(counts.followers)}</div>
        </div>
        <div class="igsa-stat" data-action="tab" data-tab="followings">
          <div class="igsa-stat-label">Following</div>
          <div class="igsa-stat-val">${formatNumber(counts.following)}</div>
        </div>
        <div class="igsa-stat" data-action="tab" data-tab="mutual">
          <div class="igsa-stat-label">Mutual</div>
          <div class="igsa-stat-val" style="color:var(--igsa-info)">${formatNumber(counts.mutual)}</div>
        </div>
        <div class="igsa-stat" data-action="tab" data-tab="dontFollowMeBack">
          <div class="igsa-stat-label">Don't follow you back</div>
          <div class="igsa-stat-val" style="color:var(--igsa-warning)">${formatNumber(counts.following - counts.mutual)}</div>
        </div>
        <div class="igsa-stat" data-action="tab" data-tab="iDontFollowBack">
          <div class="igsa-stat-label">You don't follow back</div>
          <div class="igsa-stat-val" style="color:var(--igsa-danger)">${formatNumber(counts.followers - counts.mutual)}</div>
        </div>
      </div>
    `;
  }
function renderExports() {
    return `
      <div class="igsa-settings">
        <h3>Export Data</h3>
        <p style="color:var(--igsa-muted);margin-bottom:12px;font-size:13px;">Download your analysis as a spreadsheet.</p>
        <label class="igsa-field">
          <span>Select list to export</span>
          <select id="igsa-export-type" class="igsa-input" style="padding: 10px;">
            <option value="all">All Data (Combined)</option>
            <option value="followers">Followers List</option>
            <option value="followings">Following List</option>
            <option value="dontFollowMeBack">Don't Follow Me Back</option>
            <option value="iDontFollowBack">I Don't Follow Back</option>
            <option value="mutual">Mutual Followers</option>
          </select>
        </label>
        <button type="button" class="igsa-btn igsa-btn--primary" data-action="csv-download" style="margin-top:16px;">Download CSV</button>
      </div>`;
  }
  function renderDropdown(setting, options, currentValue) {
    let optsHtml = options.map(opt => `<option value="${opt.value}" ${opt.value === currentValue ? "selected" : ""}>${opt.label}</option>`).join('');
    return `<select class="igsa-input" data-setting="${setting}" style="padding: 10px;">${optsHtml}</select>`;
  }

  function renderSettings() {
    const s = state.settings;
    return `
      <div class="igsa-settings">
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

  function renderMainBody() {
    if (state.loading && !state.result) {
      return `<div class="igsa-empty"><div class="igsa-spinner"></div><p style="margin-top:16px;">Analyzing account... this may take a moment.</p></div>`;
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

    const bodyParts = [];

    if (state.activeTab !== "overview" && state.activeTab !== "journal") {
      bodyParts.push(`<div class="igsa-toolbar">
        <input type="search" class="igsa-input" placeholder="Search users... ⌘K" value="${esc(state.search)}" data-action="search" />
        <button type="button" class="igsa-btn" data-action="copy">Copy</button>
      </div>`);
    }

    bodyParts.push(renderUserList());

    return bodyParts.join("");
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
      listWrap: root.querySelector(".igsa-list"),
      footerEl: root.querySelector(".igsa-footer"),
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

  function updateListPanel() {
    if (!state.modalRefs?.listWrap) return;
    state.modalRefs.listWrap.innerHTML = renderUserList();
    bindListEvents(state.modalRefs.root);
    updateFooterUI();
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
        state.animating = false;
        updateModalContent();
      }, 160);
    } else {
      state.panel = panel;
      updateModalContent();
    }
  }

  function bindPerElementEvents(root) {
    bindDropdowns(root, (name, value) => {
      saveSettings({ [name]: value });
      showToast("Settings saved");
    });

    root.querySelectorAll('[data-setting]').forEach((el) => {
      const key = el.dataset.setting;
      const event = el.type === "checkbox" ? "change" : "change";
      el.addEventListener(event, () => {
        const value = el.type === "checkbox" ? el.checked : el.value;
        saveSettings({ [key]: value });
        showToast("Settings saved");
      });
    });

    root.querySelector('[data-action="search"]')?.addEventListener("input", (e) => {
      const value = e.target.value;
      if (state.searchTimer) clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(() => {
        state.search = value;
        state.renderLimit = getRuntimeConfig().listChunk;
        invalidateFilterCache();
        updateListPanel();
      }, getRuntimeConfig().searchDebounceMs);
    });

    bindListEvents(root);

    // Close dropdown menus on outside click
    document.addEventListener("click", (e) => {
      if (!e.target.closest("[data-dropdown]")) {
        document.querySelectorAll(".igsa-dropdown__menu.is-open").forEach((m) => m.classList.remove("is-open"));
      }
    });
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

  function loadFabPosition() {
    try {
      const raw = localStorage.getItem(STORAGE.FAB_POS);
      if (!raw) return null;
      const pos = JSON.parse(raw);
      if (typeof pos?.x === "number" && typeof pos?.y === "number") return pos;
    } catch { /* ignore */ }
    return null;
  }

  function saveFabPosition(x, y) {
    try { localStorage.setItem(STORAGE.FAB_POS, JSON.stringify({ x, y })); } catch { /* ignore */ }
  }

  function clampFabPosition(x, y, el) {
    const margin = 10;
    const maxX = Math.max(margin, window.innerWidth - el.offsetWidth - margin);
    const maxY = Math.max(margin, window.innerHeight - el.offsetHeight - margin);
    return {
      x: Math.min(Math.max(margin, x), maxX),
      y: Math.min(Math.max(margin, y), maxY),
    };
  }

  function applyFabPosition(fab, x, y) {
    const pos = clampFabPosition(x, y, fab);
    fab.style.left = `${pos.x}px`;
    fab.style.top = `${pos.y}px`;
    fab.style.right = "auto";
    fab.style.bottom = "auto";
    return pos;
  }

  function setupFabDrag(fab) {
    let dragging = false;
    let moved = false;
    let clickTarget = null;
    let startX = 0, startY = 0, originX = 0, originY = 0;
    let lastPos = null, saveTimer = null;

    const queueSave = (x, y) => {
      lastPos = { x, y };
      if (saveTimer) return;
      saveTimer = setTimeout(() => {
        saveTimer = null;
        if (lastPos) saveFabPosition(lastPos.x, lastPos.y);
      }, getRuntimeConfig().fabSaveThrottleMs);
    };

    fab.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      dragging = true;
      moved = false;
      clickTarget = e.target;
      startX = e.clientX;
      startY = e.clientY;
      originX = fab.offsetLeft;
      originY = fab.offsetTop;
      fab.classList.add("is-dragging");
      fab.setPointerCapture(e.pointerId);
    });

    fab.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
      const pos = applyFabPosition(fab, originX + dx, originY + dy);
      queueSave(pos.x, pos.y);
    });

    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      fab.classList.remove("is-dragging");
      fab.releasePointerCapture(e.pointerId);
      if (!moved && clickTarget) {
        if (clickTarget.closest(".igsa-launcher__close")) {
          fab.style.display = "none";
        } else {
          openModal();
        }
      }
      if (lastPos) saveFabPosition(lastPos.x, lastPos.y);
    };

    fab.addEventListener("pointerup", endDrag);
    fab.addEventListener("pointercancel", endDrag);
    window.addEventListener("resize", () => applyFabPosition(fab, fab.offsetLeft, fab.offsetTop));
  }

  function createFloatingButton() {
    let fab = document.getElementById(FAB_ID);
    if (fab) return fab;

    fab = document.createElement("div");
    fab.id = FAB_ID;
    fab.className = "igsa-launcher igsa-launcher--fab";
    fab.title = "Unfold — Instagram Follower Analytics";
    fab.innerHTML = `
      <button type="button" class="igsa-launcher__body" aria-label="Open Unfold">
        <span class="igsa-launcher__glow" aria-hidden="true"></span>
        <span class="igsa-launcher__icon">${launcherIcon()}</span>
        <span class="igsa-launcher__text">Unfold</span>
      </button>
      <button type="button" class="igsa-launcher__close" aria-label="Dismiss">✕</button>
    `;
    document.body.appendChild(fab);
    setupFabDrag(fab);

    const saved = loadFabPosition();
    if (saved) requestAnimationFrame(() => applyFabPosition(fab, saved.x, saved.y));
    return fab;
  }

  function applyPlacement() {
    injectStyles();
    const show = shouldShowLauncher();
    const f = createFloatingButton();
    f.style.display = show ? "flex" : "none";
  }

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

    const css = `\n      :root {
        --igsa-brand-primary: #7c5cff;
        --igsa-success: #4ade80;
        --igsa-warning: #fbbf24;
        --igsa-danger: #f87171;
        --igsa-info: #38bdf8;
        --igsa-neutral: #9ca3af;
        --igsa-bg: #0c0e14;
        --igsa-surface: rgba(255, 255, 255, 0.03);
        --igsa-surface-2: rgba(255, 255, 255, 0.05);
        --igsa-border: rgba(255, 255, 255, 0.05);
        --igsa-text: #ffffff;
        --igsa-ease: cubic-bezier(0.16, 1, 0.3, 1);
      }

      #${ROOT_ID} { font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif; }
      
      #${ROOT_ID} .igsa-overlay {
        position: fixed; inset: 0; z-index: 999999;
        display: grid; place-items: center;
        background: rgba(0, 0, 0, 0.6); backdrop-filter: blur(8px);
        opacity: 0; transition: opacity .28s var(--igsa-ease);
      }
      #${ROOT_ID} .igsa-overlay.is-visible { opacity: 1; }
      
      #${ROOT_ID} .igsa-modal {
        width: 1000px; max-width: 95vw; height: 85vh;
        display: flex; flex-direction: row; overflow: hidden;
        border-radius: 16px; border: 1px solid var(--igsa-border);
        background: var(--igsa-bg); color: var(--igsa-text);
        box-shadow: 0 24px 48px rgba(0,0,0,0.4);
        opacity: 0; animation: igsa-fade-in .28s var(--igsa-ease) forwards;
      }

      /* Sidebar */
      #${ROOT_ID} .igsa-sidebar {
        width: 240px; border-right: 1px solid var(--igsa-border);
        display: flex; flex-direction: column; background: rgba(0,0,0,0.2);
      }
      #${ROOT_ID} .igsa-sidebar__brand { padding: 24px 20px; }
      #${ROOT_ID} .igsa-eyebrow { margin: 0 0 2px; font-size: 11px; text-transform: uppercase; letter-spacing: .14em; color: var(--igsa-neutral); }
      #${ROOT_ID} h2 { margin: 0; font-size: 20px; font-weight: 700; }
      #${ROOT_ID} .igsa-sub { margin: 4px 0 0; color: var(--igsa-neutral); font-size: 13px; }
      
      #${ROOT_ID} .igsa-sidebar__nav { flex: 1; padding: 0 12px; display: flex; flex-direction: column; gap: 4px; overflow-y: auto; }
      #${ROOT_ID} .igsa-nav-item {
        all: unset; box-sizing: border-box; cursor: pointer;
        padding: 10px 12px; border-radius: 8px; font-size: 14px; font-weight: 500;
        color: var(--igsa-neutral); transition: all .2s;
        position: relative;
      }
      #${ROOT_ID} .igsa-nav-item:hover { color: var(--igsa-text); background: var(--igsa-surface); }
      #${ROOT_ID} .igsa-nav-item.is-active { color: var(--igsa-text); background: var(--igsa-surface-2); font-weight: 600; }
      #${ROOT_ID} .igsa-sidebar__bottom { padding: 12px; border-top: 1px solid var(--igsa-border); }

      /* Main Area */
      #${ROOT_ID} .igsa-main { flex: 1; display: flex; flex-direction: column; overflow: hidden; position: relative; }
      #${ROOT_ID} .igsa-main__head {
        display: flex; justify-content: space-between; align-items: center;
        padding: 24px 32px 16px; border-bottom: 1px solid var(--igsa-border);
      }
      #${ROOT_ID} .igsa-modal__actions { display: flex; align-items: center; gap: 8px; }
      #${ROOT_ID} .igsa-modal__body { flex: 1; overflow-y: auto; padding: 24px 32px; display: flex; flex-direction: column; }
      
      /* Buttons */
      #${ROOT_ID} .igsa-btn {
        all: unset; box-sizing: border-box; cursor: pointer;
        padding: 8px 14px; border-radius: 8px; font-size: 13px; font-weight: 500;
        background: var(--igsa-surface); border: 1px solid var(--igsa-border);
        transition: transform .2s var(--igsa-ease), background .2s var(--igsa-ease);
      }
      #${ROOT_ID} .igsa-btn:hover:not(:disabled) { background: var(--igsa-surface-2); transform: translateY(-1px); }
      #${ROOT_ID} .igsa-btn--primary { background: var(--igsa-text); color: var(--igsa-bg); font-weight: 600; border: none; }
      #${ROOT_ID} .igsa-btn--primary:hover:not(:disabled) { background: #e5e7eb; }
      #${ROOT_ID} .igsa-icon-btn {
        all: unset; cursor: pointer; width: 36px; height: 36px; border-radius: 8px;
        display: grid; place-items: center; background: var(--igsa-surface); border: 1px solid var(--igsa-border);
        transition: background .2s;
      }
      #${ROOT_ID} .igsa-icon-btn:hover { background: var(--igsa-surface-2); }

      /* Hero Insights */
      #${ROOT_ID} .igsa-hero {
        display: flex; flex-direction: column; padding: 24px; border-radius: 12px;
        background: linear-gradient(135deg, rgba(124,92,255,0.1), transparent);
        border: 1px solid rgba(124,92,255,0.2); margin-bottom: 24px;
      }
      #${ROOT_ID} .igsa-hero-title { font-size: 14px; color: var(--igsa-brand-primary); font-weight: 600; text-transform: uppercase; letter-spacing: .05em; margin-bottom: 8px; }
      #${ROOT_ID} .igsa-hero-value { font-size: 36px; font-weight: 700; display: flex; align-items: baseline; gap: 12px; }
      #${ROOT_ID} .igsa-hero-badge { font-size: 14px; padding: 4px 8px; border-radius: 6px; font-weight: 600; }
      #${ROOT_ID} .igsa-hero-badge.excellent { background: rgba(74,222,128,0.15); color: var(--igsa-success); }
      #${ROOT_ID} .igsa-hero-badge.poor { background: rgba(248,113,113,0.15); color: var(--igsa-danger); }
      #${ROOT_ID} .igsa-hero-sub { margin-top: 8px; color: var(--igsa-neutral); font-size: 13px; }

      /* Stats Grid */
      #${ROOT_ID} .igsa-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-bottom: 24px; }
      #${ROOT_ID} .igsa-stat {
        padding: 16px; border-radius: 12px; background: var(--igsa-surface); border: 1px solid var(--igsa-border);
        display: flex; flex-direction: column; gap: 8px; transition: transform .2s, border-color .2s; cursor: pointer;
      }
      #${ROOT_ID} .igsa-stat:hover { transform: translateY(-2px); border-color: rgba(255,255,255,0.15); }
      #${ROOT_ID} .igsa-stat-label { font-size: 13px; color: var(--igsa-neutral); font-weight: 500; }
      #${ROOT_ID} .igsa-stat-val { font-size: 24px; font-weight: 600; }

      /* User Row */
      #${ROOT_ID} .igsa-user {
        display: flex; align-items: center; padding: 12px; gap: 16px;
        border-bottom: 1px solid var(--igsa-border); text-decoration: none; color: var(--igsa-text);
        animation: igsa-fade-up .2s var(--igsa-ease) forwards; opacity: 0;
      }
      #${ROOT_ID} .igsa-user:hover { background: var(--igsa-surface); }
      #${ROOT_ID} .igsa-user img { width: 44px; height: 44px; border-radius: 50%; object-fit: cover; }
      #${ROOT_ID} .igsa-user__info { display: flex; flex-direction: column; gap: 4px; flex: 1; }
      #${ROOT_ID} .igsa-user__name-row { display: flex; align-items: center; gap: 8px; }
      #${ROOT_ID} .igsa-user__username { font-weight: 600; font-size: 14px; }
      #${ROOT_ID} .igsa-user__fullname { font-size: 13px; color: var(--igsa-neutral); }
      #${ROOT_ID} .igsa-badges { display: flex; gap: 6px; }
      #${ROOT_ID} .igsa-badge {
        display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; border-radius: 4px;
        font-size: 11px; font-weight: 600; background: var(--igsa-surface-2); color: var(--igsa-neutral);
      }
      #${ROOT_ID} .igsa-badge.verified { color: var(--igsa-info); background: rgba(56,189,248,0.1); }
      #${ROOT_ID} .igsa-badge.private { color: var(--igsa-warning); background: rgba(251,191,36,0.1); }

      /* Toolbar */
      #${ROOT_ID} .igsa-toolbar { display: flex; gap: 12px; margin-bottom: 16px; }
      #${ROOT_ID} .igsa-input {
        flex: 1; background: var(--igsa-surface); border: 1px solid var(--igsa-border);
        padding: 10px 14px; border-radius: 8px; color: var(--igsa-text); font-size: 14px;
      }
      #${ROOT_ID} .igsa-input:focus { outline: none; border-color: var(--igsa-text); }

      /* Command Palette */
      #${ROOT_ID} .igsa-cmd-overlay {
        position: absolute; inset: 0; background: rgba(0,0,0,0.5); z-index: 100;
        display: flex; justify-content: center; align-items: flex-start; padding-top: 10vh;
        backdrop-filter: blur(4px);
      }
      #${ROOT_ID} .igsa-cmd-palette {
        width: 500px; background: var(--igsa-bg); border: 1px solid var(--igsa-border);
        border-radius: 12px; box-shadow: 0 24px 48px rgba(0,0,0,0.6); overflow: hidden;
      }
      #${ROOT_ID} .igsa-cmd-input {
        width: 100%; border: none; background: transparent; padding: 16px;
        font-size: 16px; color: var(--igsa-text); border-bottom: 1px solid var(--igsa-border);
      }
      #${ROOT_ID} .igsa-cmd-input:focus { outline: none; }
      #${ROOT_ID} .igsa-cmd-results { padding: 8px; max-height: 300px; overflow-y: auto; }
      #${ROOT_ID} .igsa-cmd-group { padding: 8px 12px; font-size: 11px; text-transform: uppercase; color: var(--igsa-neutral); font-weight: 600; }
      #${ROOT_ID} .igsa-cmd-item {
        width: 100%; text-align: left; padding: 12px; border-radius: 6px; background: transparent;
        border: none; color: var(--igsa-text); cursor: pointer; font-size: 14px; display: block;
      }
      #${ROOT_ID} .igsa-cmd-item:hover { background: var(--igsa-surface-2); }

      @keyframes igsa-fade-in { from { opacity: 0; transform: scale(0.98); } to { opacity: 1; transform: scale(1); } }
      @keyframes igsa-fade-up { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
      
      #${ROOT_ID} .igsa-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; flex: 1; text-align: center; color: var(--igsa-neutral); height: 100%; min-height: 200px; }
      #${ROOT_ID} .igsa-empty h3 { color: var(--igsa-text); margin-bottom: 8px; font-size: 16px; }
      #${ROOT_ID} .igsa-empty p { font-size: 14px; max-width: 320px; line-height: 1.5; }

      /* Settings */
      #${ROOT_ID} .igsa-settings h3 { margin-top: 24px; margin-bottom: 12px; font-size: 14px; color: var(--igsa-neutral); text-transform: uppercase; font-weight: 600; letter-spacing: 0.05em; }
      #${ROOT_ID} .igsa-field { display: flex; justify-content: space-between; align-items: center; padding: 12px 0; border-bottom: 1px solid var(--igsa-border); }
      #${ROOT_ID} .igsa-toast {
        margin: 0 0 10px; padding: 10px 12px; border-radius: 8px; font-size: 13px;
        background: rgba(34,197,94,0.12); border: 1px solid rgba(34,197,94,0.28); color: var(--igsa-success);
        opacity: 0; transform: translateY(6px); transition: all .25s var(--igsa-ease);
      }
      #${ROOT_ID} .igsa-toast.is-visible { opacity: 1; transform: translateY(0); }

      /* FAB */
      #${FAB_ID} { position: fixed; bottom: 24px; right: 24px; z-index: 999998; display: flex; align-items: center; gap: 12px; }
      #${FAB_ID} .igsa-launcher__body {
        all: unset; display: flex; align-items: center; gap: 10px; padding: 10px 20px 10px 10px;
        background: rgba(17,19,27,.72); border: 1px solid rgba(255,255,255,.14);
        border-radius: 999px; cursor: pointer; color: #fff;
        backdrop-filter: blur(18px) saturate(160%); box-shadow: 0 10px 40px rgba(0,0,0,.35);
        transition: transform .25s var(--igsa-ease), box-shadow .25s var(--igsa-ease);
      }
      #${FAB_ID} .igsa-launcher__body:hover { transform: translateY(-2px) scale(1.02); }
      #${FAB_ID} .igsa-launcher__icon { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; background: linear-gradient(135deg, rgba(124,92,255,.35), rgba(34,211,238,.18)); }
      #${FAB_ID} .igsa-launcher__text { font-size: 14px; font-weight: 650; }
\n`;
    css.id = "igsa-styles";
    css.textContent = `
      :root {
        --igsa-bg: #0b0d12;
        --igsa-surface: rgba(18, 20, 28, 0.92);
        --igsa-surface-2: rgba(255,255,255,0.04);
        --igsa-border: rgba(255,255,255,0.08);
        --igsa-text: #f4f7fb;
        --igsa-muted: #98a2b3;
        --igsa-primary: #7c5cff;
        --igsa-primary-2: #22d3ee;
        --igsa-shadow: 0 24px 80px rgba(0,0,0,.55);
        --igsa-ease: cubic-bezier(.22,1,.36,1);
      }

      .igsa-launcher {
        all: unset;
        box-sizing: border-box;
        cursor: pointer;
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      }

      #${FAB_ID} {
        position: fixed; right: 22px; bottom: 22px; z-index: 999990;
        display: none; align-items: center; gap: 6px;
        touch-action: none; user-select: none;
        animation: igsa-fab-in .5s var(--igsa-ease);
      }
      #${FAB_ID}.is-dragging .igsa-launcher__body { cursor: grabbing; transform: scale(1.04); }
      #${FAB_ID}.is-bg-active .igsa-launcher__body {
        box-shadow: 0 0 20px rgba(124,92,255,.4), 0 16px 48px rgba(124,92,255,.28);
        animation: igsa-fab-pulse 2s var(--igsa-ease) infinite;
      }
      #${FAB_ID} .igsa-launcher__body {
        all: unset; cursor: pointer; position: relative; box-sizing: border-box; outline: none;
        display: flex; align-items: center; gap: 10px;
        min-height: 52px; padding: 0 18px 0 14px; border-radius: 999px;
        color: #fff; background: rgba(17,19,27,.72);
        border: 1px solid rgba(255,255,255,.14);
        backdrop-filter: blur(18px) saturate(160%);
        box-shadow: 0 10px 40px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.08);
        transition: transform .25s var(--igsa-ease), box-shadow .25s var(--igsa-ease);
      }
      #${FAB_ID} .igsa-launcher__body:hover { transform: translateY(-2px) scale(1.02); box-shadow: 0 16px 48px rgba(124,92,255,.28); }
      #${FAB_ID} .igsa-launcher__glow {
        position: absolute; inset: -1px; border-radius: inherit; z-index: -1;
        background: linear-gradient(135deg, rgba(124,92,255,.55), rgba(34,211,238,.35));
        filter: blur(10px); opacity: .75;
      }
      #${FAB_ID} .igsa-launcher__icon {
        width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center;
        background: linear-gradient(135deg, rgba(124,92,255,.35), rgba(34,211,238,.18));
        border: 1px solid rgba(255,255,255,.12);
      }
      #${FAB_ID} .igsa-launcher__text { font-size: 14px; font-weight: 650; letter-spacing: .01em; }
      #${FAB_ID} .igsa-launcher__close {
        all: unset; cursor: pointer; width: 36px; height: 36px; border-radius: 50%; flex-shrink: 0;
        display: grid; place-items: center; font-size: 16px; color: rgba(255,255,255,.5);
        background: rgba(17,19,27,.72); border: 1px solid rgba(255,255,255,.14);
        backdrop-filter: blur(18px) saturate(160%);
        box-shadow: 0 10px 40px rgba(0,0,0,.35);
        transition: background .2s var(--igsa-ease), color .2s var(--igsa-ease);
      }
      #${FAB_ID} .igsa-launcher__close:hover { color: #fff; background: rgba(255,255,255,.1); }

      #${ROOT_ID} .igsa-overlay {
        position: fixed; inset: 0; z-index: 999999;
        display: grid;
        background: linear-gradient(180deg, rgba(24,27,38,.98), rgba(12,14,20,.98));
        opacity: 0; transition: opacity .28s var(--igsa-ease);
      }
      #${ROOT_ID} .igsa-overlay.is-visible { opacity: 1; }
      #${ROOT_ID} .igsa-modal {
        width: 100%; height: 100vh;
        display: flex; flex-direction: column; overflow: hidden;
        border-radius: 0; border: none;
        color: var(--igsa-text);
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
        opacity: 0; animation: igsa-fade-in .28s var(--igsa-ease) forwards;
        transition: none;
      }
      #${ROOT_ID} .igsa-modal--bg { border-color: rgba(124,92,255,.35); }

      #${ROOT_ID} .igsa-modal__head {
        display: flex; justify-content: space-between; gap: 12px;
        padding: 24px 20px 12px; border-bottom: 1px solid var(--igsa-border);
      }
      #${ROOT_ID} .igsa-eyebrow { margin: 0 0 2px; font-size: 11px; text-transform: uppercase; letter-spacing: .14em; color: var(--igsa-muted); }
      #${ROOT_ID} h2 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -.02em; }
      #${ROOT_ID} .igsa-sub { margin: 4px 0 0; color: var(--igsa-muted); font-size: 13px; }
      #${ROOT_ID} .igsa-modal__actions { display: flex; gap: 8px; align-items: center; }
      #${ROOT_ID} .igsa-icon-btn {
        all: unset; cursor: pointer; width: 44px; height: 44px; border-radius: 14px;
        display: grid; place-items: center; background: var(--igsa-surface-2); border: 1px solid var(--igsa-border);
        transition: background .2s var(--igsa-ease);
      }
      #${ROOT_ID} .igsa-icon-btn:hover { background: rgba(255,255,255,.08); }
      #${ROOT_ID} .igsa-icon-btn:active { transform: scale(.95); }
      #${ROOT_ID} .igsa-modal__body {
        flex: 1; padding: 16px 20px 20px; overflow: hidden;\n        display: flex; flex-direction: column;
        transition: opacity .18s var(--igsa-ease), transform .18s var(--igsa-ease);
      }
      #${ROOT_ID} .igsa-modal__body.is-exiting { opacity: 0; transform: translateX(-8px); }
      #${ROOT_ID} .igsa-modal__body::-webkit-scrollbar { width: 6px; }
      #${ROOT_ID} .igsa-modal__body::-webkit-scrollbar-track { background: transparent; }
      #${ROOT_ID} .igsa-modal__body::-webkit-scrollbar-thumb { background: rgba(255,255,255,.12); border-radius: 999px; }
      #${ROOT_ID} .igsa-modal__body::-webkit-scrollbar-thumb:hover { background: rgba(255,255,255,.2); }

      #${ROOT_ID} .igsa-modal__bg-notice {
        padding: 10px 22px; font-size: 12px; text-align: center;
        background: rgba(124,92,255,.1); border-top: 1px solid rgba(124,92,255,.2);
        color: #b8b0ff; letter-spacing: .02em;
      }

      #${ROOT_ID} .igsa-loading { text-align: center; padding: 12px 4px 8px; }
      #${ROOT_ID} .igsa-loading__ring { position: relative; width: 120px; height: 120px; margin: 0 auto 10px; }
      #${ROOT_ID} .igsa-loading__ring svg { width: 100%; height: 100%; transform: rotate(-90deg); }
      #${ROOT_ID} .igsa-loading__ring circle { fill: none; stroke: rgba(255,255,255,.08); stroke-width: 8; }
      #${ROOT_ID} .igsa-loading__arc { stroke-width: 8; stroke-linecap: round; stroke-dasharray: 326; transition: stroke-dashoffset .35s var(--igsa-ease); }
      #${ROOT_ID} .igsa-loading--compute .igsa-loading__phase { animation: igsa-pulse 1.2s ease-in-out infinite; }
      #${ROOT_ID} .igsa-loading__fill--compute {
        background: linear-gradient(90deg, var(--igsa-primary), var(--igsa-primary-2), var(--igsa-primary));
        background-size: 200% 100%;
        animation: igsa-shimmer 1.5s ease-in-out infinite;
      }
      #${ROOT_ID} .igsa-loading__pct {
        position: absolute; inset: 0; display: grid; place-items: center;
        font-size: 28px; font-weight: 700;
      }
      #${ROOT_ID} .igsa-loading__phase { margin: 0 0 12px; font-size: 15px; color: var(--igsa-muted); }
      #${ROOT_ID} .igsa-loading__bar {
        height: 8px; border-radius: 999px; background: rgba(255,255,255,.06); overflow: hidden; margin-bottom: 16px;
      }
      #${ROOT_ID} .igsa-loading__fill {
        height: 100%; border-radius: inherit;
        background: linear-gradient(90deg, var(--igsa-primary), var(--igsa-primary-2));
        transition: width .35s var(--igsa-ease);
      }
      #${ROOT_ID} .igsa-loading__tracks { display: grid; gap: 12px; text-align: left; }
      #${ROOT_ID} .igsa-track__head { display: flex; justify-content: space-between; font-size: 13px; color: var(--igsa-muted); margin-bottom: 6px; }
      #${ROOT_ID} .igsa-track__bar { height: 6px; border-radius: 999px; background: rgba(255,255,255,.06); overflow: hidden; }
      #${ROOT_ID} .igsa-track__fill { height: 100%; border-radius: inherit; transition: width .35s var(--igsa-ease); }
      #${ROOT_ID} .igsa-track__fill--blue { background: linear-gradient(90deg, #3b82f6, #60a5fa); }
      #${ROOT_ID} .igsa-track__fill--violet { background: linear-gradient(90deg, #8b5cf6, #c084fc); }

      #${ROOT_ID} .igsa-loading__meta {
        margin: 14px 0 0; display: flex; justify-content: center; gap: 6px;
        font-size: 12px; color: #667085; align-items: center; flex-wrap: wrap;
      }
      #${ROOT_ID} .igsa-throttled { color: #fbbf24; }
      #${ROOT_ID} .igsa-bg-badge { color: #7c5cff; font-weight: 600; animation: igsa-pulse 1.5s ease-in-out infinite; }
      #${ROOT_ID} .igsa-btn--ghost-sm {
        cursor: pointer; padding: 6px 12px; border-radius: 8px; font-size: 12px;
        background: rgba(255,255,255,.06); border: 1px solid var(--igsa-border);
        color: var(--igsa-muted); transition: background .2s;
      }
      #${ROOT_ID} .igsa-btn--ghost-sm:hover { background: rgba(255,255,255,.1); }

      #${ROOT_ID} .igsa-cache-banner {
        display: flex; align-items: center; justify-content: space-between; gap: 12px;
        padding: 12px 14px; margin-bottom: 14px; border-radius: 14px;
        background: rgba(124,92,255,.12); border: 1px solid rgba(124,92,255,.25);
        font-size: 13px; color: #d9d6ff;
        animation: igsa-fade-in .35s var(--igsa-ease);
      }

      #${ROOT_ID} .igsa-stats {
        display: grid; grid-template-columns: repeat(auto-fit, minmax(108px, 1fr));
        gap: 6px; margin-bottom: 8px;
      }
      #${ROOT_ID} .igsa-stat {
        all: unset; box-sizing: border-box; cursor: pointer;
        padding: 10px 8px; border-radius: 16px;
        background: var(--igsa-surface-2); border: 1px solid var(--igsa-border);
        display: flex; flex-direction: column; gap: 4px;
        transition: transform .2s var(--igsa-ease), border-color .2s var(--igsa-ease), background .2s var(--igsa-ease);
      }
      #${ROOT_ID} .igsa-stat:hover { transform: translateY(-2px); border-color: rgba(255,255,255,.16); }
      #${ROOT_ID} .igsa-stat.is-active {
        background: rgba(124,92,255,.14); border-color: rgba(124,92,255,.45);
        box-shadow: inset 0 0 0 1px rgba(124,92,255,.15);
      }
      #${ROOT_ID} .igsa-stat__value { font-size: 22px; font-weight: 700; line-height: 1; }
      #${ROOT_ID} .igsa-stat__label { font-size: 11px; color: var(--igsa-muted); }

      #${ROOT_ID} .igsa-toolbar { display: grid; gap: 10px; margin-bottom: 12px; }
      #${ROOT_ID} .igsa-toolbar__actions { display: flex; gap: 8px; flex-wrap: wrap; }
      #${ROOT_ID} .igsa-input {
        width: 100%; box-sizing: border-box;
        background: rgba(255,255,255,.04); border: 1px solid var(--igsa-border);
        border-radius: 12px; color: var(--igsa-text); padding: 11px 12px; font-size: 14px; outline: none;
        transition: border-color .2s var(--igsa-ease), box-shadow .2s var(--igsa-ease);
      }
      #${ROOT_ID} .igsa-input:focus {
        border-color: rgba(124,92,255,.55); box-shadow: 0 0 0 3px rgba(124,92,255,.15);
      }
      #${ROOT_ID} .igsa-btn {
        all: unset; box-sizing: border-box; cursor: pointer;
        padding: 10px 14px; border-radius: 12px; font-size: 13px; font-weight: 600;
        background: rgba(255,255,255,.06); border: 1px solid var(--igsa-border);
        transition: transform .2s var(--igsa-ease), background .2s var(--igsa-ease);
      }
      #${ROOT_ID} .igsa-btn:hover:not(:disabled) { background: rgba(255,255,255,.1); transform: translateY(-1px); }
      #${ROOT_ID} .igsa-btn:disabled { opacity: .45; cursor: not-allowed; }
      #${ROOT_ID} .igsa-btn--primary { background: linear-gradient(135deg, #7c5cff, #5b8cff); border-color: transparent; color: #fff; }
      #${ROOT_ID} .igsa-btn--ghost { width: calc(100% - 8px); margin: 10px 4px 4px; text-align: center; display: block; }
      #${ROOT_ID} .igsa-btn--danger { background: rgba(239,68,68,.12); border-color: rgba(239,68,68,.35); color: #fecaca; }
      #${ROOT_ID} .igsa-btn--sm { padding: 8px 12px; font-size: 12px; }

      #${ROOT_ID} .igsa-toast {
        margin: 0 0 10px; padding: 10px 12px; border-radius: 12px; font-size: 13px;
        background: rgba(34,197,94,.12); border: 1px solid rgba(34,197,94,.28); color: #bbf7d0;
        opacity: 0; transform: translateY(6px); transition: all .25s var(--igsa-ease);
      }
      #${ROOT_ID} .igsa-toast.is-visible { opacity: 1; transform: translateY(0); }

      #${ROOT_ID} .igsa-list {
        border: 1px solid var(--igsa-border); border-radius: 16px; overflow: hidden;
        flex: 1; overflow-y: auto; background: rgba(0,0,0,.12);
      }
      #${ROOT_ID} .igsa-list::-webkit-scrollbar { width: 6px; }
      #${ROOT_ID} .igsa-list::-webkit-scrollbar-track { background: transparent; }
      #${ROOT_ID} .igsa-list::-webkit-scrollbar-thumb { background: rgba(255,255,255,.12); border-radius: 999px; }
      #${ROOT_ID} .igsa-list::-webkit-scrollbar-thumb:hover { background: rgba(255,255,255,.2); }
      #${ROOT_ID} .igsa-user {
        display: flex; gap: 10px; align-items: center; padding: 10px 14px;
        text-decoration: none; color: inherit; border-bottom: 1px solid rgba(255,255,255,.05);
        transition: background .2s var(--igsa-ease);
      }
      #${ROOT_ID} .igsa-user:hover { background: rgba(255,255,255,.04); }
      #${ROOT_ID} .igsa-user:last-child { border-bottom: none; }
      #${ROOT_ID} .igsa-user.is-loading { opacity: .5; }
      #${ROOT_ID} .igsa-user.is-expanded + .igsa-user__expand { display: flex; }
      #${ROOT_ID} .igsa-user__avatar { width: 42px; height: 42px; border-radius: 50%; object-fit: cover; background: rgba(255,255,255,.06); flex-shrink: 0; }
      #${ROOT_ID} .igsa-user__name { font-weight: 650; font-size: 14px; }
      #${ROOT_ID} .igsa-user__fullname { font-size: 12px; color: var(--igsa-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      #${ROOT_ID} .igsa-user__top { display: flex; align-items: center; gap: 6px; }
      #${ROOT_ID} .igsa-user__badge { font-size: 11px; }
      #${ROOT_ID} .igsa-user__body { min-width: 0; flex: 1; }

      #${ROOT_ID} .igsa-user__info {
        all: unset; cursor: pointer; width: 28px; height: 28px; border-radius: 8px; flex-shrink: 0;
        display: grid; place-items: center; opacity: 0; color: var(--igsa-muted);
        transition: opacity .2s var(--igsa-ease), background .2s var(--igsa-ease);
      }
      #${ROOT_ID} .igsa-user:hover .igsa-user__info { opacity: 1; }
      #${ROOT_ID} .igsa-user__info:hover { background: rgba(255,255,255,.06); color: #fff; }
      #${ROOT_ID} .igsa-user.is-loading .igsa-user__info { opacity: .5; }
      #${ROOT_ID} .igsa-user__expand {
        display: none; padding: 8px 14px 10px 66px; font-size: 12px; color: var(--igsa-muted);
        background: rgba(0,0,0,.15); border-bottom: 1px solid rgba(255,255,255,.05);
        gap: 6px; flex-wrap: wrap;
      }
      #${ROOT_ID} .igsa-divider { color: rgba(255,255,255,.15); }

      #${ROOT_ID} .igsa-overview { display: grid; gap: 12px; padding: 8px 4px 4px; }
      #${ROOT_ID} .igsa-hero {
        padding: 18px; border-radius: 18px;
        background: linear-gradient(135deg, rgba(124,92,255,.18), rgba(34,211,238,.08));
        border: 1px solid rgba(124,92,255,.22);
      }
      #${ROOT_ID} .igsa-hero__label { font-size: 12px; color: var(--igsa-muted); text-transform: uppercase; letter-spacing: .12em; }
      #${ROOT_ID} .igsa-hero__value { font-size: 44px; font-weight: 800; line-height: 1; margin-top: 4px; }
      #${ROOT_ID} .igsa-hero__value span { font-size: 24px; color: var(--igsa-muted); margin-left: 2px; }
      #${ROOT_ID} .igsa-hero__sub { margin-top: 8px; color: var(--igsa-muted); font-size: 13px; }
      #${ROOT_ID} .igsa-insights { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
      #${ROOT_ID} .igsa-insight {
        padding: 12px; border-radius: 14px; background: var(--igsa-surface-2); border: 1px solid var(--igsa-border); text-align: center;
      }
      #${ROOT_ID} .igsa-insight span { display: block; font-size: 20px; font-weight: 700; }
      #${ROOT_ID} .igsa-insight small { color: var(--igsa-muted); font-size: 11px; }

      #${ROOT_ID} .igsa-settings h3 { margin: 18px 0 10px; font-size: 12px; text-transform: uppercase; letter-spacing: .12em; color: var(--igsa-muted); }
      #${ROOT_ID} .igsa-settings h3:first-child { margin-top: 4px; }
      #${ROOT_ID} .igsa-field { display: grid; gap: 8px; margin-bottom: 12px; font-size: 14px; }
      #${ROOT_ID} .igsa-check { display: flex; align-items: center; gap: 10px; margin: 8px 0 14px; font-size: 14px; }
      #${ROOT_ID} .igsa-settings__note { margin: 0 0 12px; font-size: 13px; color: var(--igsa-muted); }

      #${ROOT_ID} .igsa-empty, #${ROOT_ID} .igsa-error { text-align: center; padding: 36px 12px; color: var(--igsa-muted); }
      #${ROOT_ID} .igsa-empty--hero p { margin-bottom: 14px; }
      #${ROOT_ID} .igsa-error__actions { margin-top: 14px; }
      #${ROOT_ID} .igsa-footer { margin-top: 12px; text-align: center; font-size: 12px; color: #667085; }

      /* ─── Notices ──────────────────────────────────────────────────── */
      #${ROOT_ID} .igsa-notices { display: grid; gap: 8px; margin-bottom: 14px; }
      #${ROOT_ID} .igsa-notice {
        display: flex; align-items: center; gap: 8px;
        padding: 10px 12px; border-radius: 12px; font-size: 13px;
        animation: igsa-fade-in .3s var(--igsa-ease);
      }
      #${ROOT_ID} .igsa-notice--info { background: rgba(96,165,250,.1); border: 1px solid rgba(96,165,250,.2); color: #bfdbfe; }
      #${ROOT_ID} .igsa-notice--warn { background: rgba(251,191,36,.1); border: 1px solid rgba(251,191,36,.2); color: #fde68a; }
      #${ROOT_ID} .igsa-notice--error { background: rgba(248,113,113,.1); border: 1px solid rgba(248,113,113,.2); color: #fecaca; }
      #${ROOT_ID} .igsa-notice--success { background: rgba(74,222,128,.1); border: 1px solid rgba(74,222,128,.2); color: #bbf7d0; }
      #${ROOT_ID} .igsa-notice__icon { flex-shrink: 0; font-size: 14px; }
      #${ROOT_ID} .igsa-notice__text { flex: 1; }

      /* ─── Custom Dropdown ──────────────────────────────────────────── */
      #${ROOT_ID} .igsa-dropdown { position: relative; }
      #${ROOT_ID} .igsa-dropdown__trigger {
        width: 100%; display: flex; align-items: center; justify-content: space-between;
        background: rgba(255,255,255,.04); border: 1px solid var(--igsa-border);
        border-radius: 12px; color: var(--igsa-text); padding: 11px 12px; font-size: 14px; cursor: pointer;
        box-sizing: border-box; outline: none; transition: border-color .2s var(--igsa-ease);
      }
      #${ROOT_ID} .igsa-dropdown__trigger:hover,
      #${ROOT_ID} .igsa-dropdown__trigger:focus { border-color: rgba(124,92,255,.55); }
      #${ROOT_ID} .igsa-dropdown__value { flex: 1; text-align: left; }
      #${ROOT_ID} .igsa-dropdown__arrow {
        flex-shrink: 0; color: var(--igsa-muted);
        transition: transform .2s var(--igsa-ease);
      }
      #${ROOT_ID} .igsa-dropdown__menu {
        display: none; position: absolute; z-index: 20; top: calc(100% + 4px); left: 0; right: 0;
        background: #1a1d2e; border: 1px solid var(--igsa-border); border-radius: 12px;
        overflow: hidden; box-shadow: 0 12px 40px rgba(0,0,0,.4);
      }
      #${ROOT_ID} .igsa-dropdown__menu.is-open { display: block; }
      #${ROOT_ID} .igsa-dropdown__option {
        display: block; width: 100%; padding: 10px 12px; text-align: left; font-size: 14px;
        background: transparent; border: none; color: var(--igsa-text); cursor: pointer;
        transition: background .15s var(--igsa-ease);
      }
      #${ROOT_ID} .igsa-dropdown__option:hover { background: rgba(255,255,255,.08); }
      #${ROOT_ID} .igsa-dropdown__option.is-selected { color: var(--igsa-primary); font-weight: 600; }

      #${ROOT_ID} .igsa-error__actions { margin-top: 14px; }

      @keyframes igsa-fab-in { from { opacity: 0; transform: translateY(10px) scale(.95); } to { opacity: 1; transform: none; } }
      @keyframes igsa-fade-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
      @keyframes igsa-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .4; } }
      @keyframes igsa-shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

      @keyframes igsa-fab-pulse {
        0%, 100% { box-shadow: 0 0 20px rgba(124,92,255,.4), 0 16px 48px rgba(124,92,255,.28); }
        50% { box-shadow: 0 0 30px rgba(124,92,255,.6), 0 16px 48px rgba(124,92,255,.4); }
      }

      /* Tablet+ */
      @media (min-width: 640px) {
        #${FAB_ID} .igsa-launcher__text { display: inline; }
        #${ROOT_ID} .igsa-modal__head { padding: 64px 28px 16px; gap: 16px; }
        #${ROOT_ID} .igsa-modal__body { padding: 20px 28px 28px; }
        #${ROOT_ID} h2 { font-size: 24px; }
      }

      /* Desktop+ */
      @media (min-width: 1024px) {
        #${ROOT_ID} .igsa-modal__head { padding: 68px 32px 16px; }
        #${ROOT_ID} .igsa-modal__body { padding: 24px 32px 32px; }
        #${ROOT_ID} h2 { font-size: 26px; }
        #${ROOT_ID} .igsa-stat__value { font-size: 26px; }
        #${ROOT_ID} .igsa-input { padding: 13px 14px; }
        #${ROOT_ID} .igsa-btn { padding: 12px 16px; }
      }

      /* Welcome overlay */
      #unfold-welcome {
        position: fixed; inset: 0; z-index: 9999999;
        display: grid; place-items: center; padding: 20px;
        background: rgba(3,5,10,.75); backdrop-filter: blur(12px);
        opacity: 0; transition: opacity .35s var(--igsa-ease);
      }
      #unfold-welcome.is-visible { opacity: 1; }
      #unfold-welcome__card {
        width: min(520px, 100%); max-height: 90vh; overflow-y: auto;
        background: linear-gradient(180deg, rgba(24,27,38,.98), rgba(12,14,20,.98));
        border-radius: 20px; border: 1px solid var(--igsa-border);
        padding: 32px 28px; color: var(--igsa-text);
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
        box-shadow: 0 20px 60px rgba(0,0,0,.5);
      }
      #unfold-welcome__card h1 { margin: 0 0 4px; font-size: 26px; font-weight: 800; letter-spacing: -.03em; }
      #unfold-welcome__card .igsa-sub { margin: 0 0 24px; }
      #unfold-welcome__card h2 { margin: 20px 0 8px; font-size: 15px; font-weight: 700; text-transform: uppercase; letter-spacing: .08em; color: var(--igsa-muted); }
      #unfold-welcome__card p { margin: 0 0 8px; font-size: 14px; line-height: 1.6; color: rgba(255,255,255,.72); }
      #unfold-welcome__card ul { margin: 4px 0 12px; padding: 0; list-style: none; }
      #unfold-welcome__card li { padding: 6px 0 6px 24px; font-size: 14px; color: rgba(255,255,255,.72); position: relative; }
      #unfold-welcome__card li::before { content: "✓"; position: absolute; left: 0; color: #4ade80; font-weight: 700; }
      #unfold-welcome__card .igsa-btn { margin-top: 20px; width: 100%; }
      #unfold-welcome__card .igsa-btn--primary {
        background: linear-gradient(135deg, #7c5cff, #5b8cff); border: none; color: #fff;
        cursor: pointer; padding: 14px 20px; border-radius: 14px; font-size: 15px; font-weight: 600;
        transition: opacity .2s, transform .2s;
      }
      #unfold-welcome__card .igsa-btn--primary:hover { opacity: .85; transform: translateY(-1px); }
      #unfold-welcome__card::-webkit-scrollbar { width: 6px; }
      #unfold-welcome__card::-webkit-scrollbar-track { background: transparent; }
      #unfold-welcome__card::-webkit-scrollbar-thumb { background: rgba(255,255,255,.12); border-radius: 999px; }

      /* Journal UI */
      .igsa-journal-timeline { padding: 16px; }
      .igsa-journal-entry { margin-bottom: 24px; padding-bottom: 24px; border-bottom: 1px solid var(--igsa-border); }
      .igsa-journal-entry:last-child { border-bottom: none; margin-bottom: 0; padding-bottom: 0; }
      .igsa-journal-date { font-weight: 600; font-size: 15px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center; }
      .igsa-journal-changes { display: flex; flex-direction: column; gap: 16px; }
      .igsa-journal-group-title { font-size: 13px; font-weight: 700; margin-bottom: 8px; text-transform: uppercase; letter-spacing: .05em; }
      .igsa-text-green { color: #4ade80; }
      .igsa-text-red { color: #f87171; }
      .igsa-text-blue { color: #60a5fa; }
      .igsa-text-orange { color: #fb923c; }
      .igsa-journal-users { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 8px; }
      .igsa-j-user { 
        display: flex; align-items: center; gap: 8px; padding: 6px; 
        background: rgba(255,255,255,.03); border-radius: 8px; text-decoration: none; color: var(--igsa-text); 
        transition: background .2s; font-size: 13px; font-weight: 500;
      }
      .igsa-j-user:hover { background: rgba(255,255,255,.08); }
      .igsa-j-user img { width: 24px; height: 24px; border-radius: 50%; object-fit: cover; }

      /* Mobile: FAB text hidden */
      #${FAB_ID} .igsa-launcher__text { display: none; }
    `;
    const styleEl = document.createElement("style");
    styleEl.id = "igsa-styles";
    styleEl.textContent = css;
    document.head.appendChild(styleEl);

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.innerHTML = `<defs><linearGradient id="igsaGrad" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#7c5cff"/><stop offset="100%" stop-color="#22d3ee"/></linearGradient></defs>`;
    document.body.appendChild(svg);
  }

