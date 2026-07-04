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

  function exportFullReportCsv() {
    if (!state.result) return;
    const { followers, followings, counts } = state.result;
    const headers = "category,username,full_name,id,profile_url,is_verified,is_private";

    const followerSet = new Set();
    const followingSet = new Set();
    for (let i = 0; i < followers.length; i++) followerSet.add(followers[i].username);
    for (let i = 0; i < followings.length; i++) followingSet.add(followings[i].username);

    function getList(tab) {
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

    const sections = [
      ["followers", getList("followers")],
      ["following", getList("followings")],
      ["dont_follow_back", getList("dontFollowMeBack")],
      ["i_dont_follow_back", getList("iDontFollowBack")],
      ["mutual", getList("mutual")],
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
          <header class="igsa-modal__head">
            <div>
              <p class="igsa-eyebrow">Instagram</p>
              <h2></h2>
              <p class="igsa-sub" hidden></p>
            </div>
            <div class="igsa-modal__actions"></div>
          </header>
          <div class="igsa-modal__body"></div>
        </div>
      </div>`;

    _overlayEl = root.querySelector(".igsa-overlay");
    _modalEl = root.querySelector(".igsa-modal");
    _headerH2 = _modalEl.querySelector("h2");
    _headerSub = _modalEl.querySelector(".igsa-sub");
    _headerActions = _modalEl.querySelector(".igsa-modal__actions");
    _bodyEl = _modalEl.querySelector(".igsa-modal__body");

    requestAnimationFrame(() => {
      if (_overlayEl) _overlayEl.classList.add("is-visible");
    });

    // One persistent delegated handler for all [data-action] clicks
    _overlayEl.addEventListener("click", (e) => {
      if (e.target === _overlayEl) {
        closeModal();
        return;
      }
      const target = e.target.closest("[data-action]");
      if (!target) return;
      const action = target.dataset.action;
      switch (action) {
        case "close":
          closeModal();
          break;
        case "settings":
          switchPanel("settings", true);
          break;
        case "back":
          switchPanel("main", true);
          break;
        case "analyze":
        case "reanalyze":
        case "retry":
          runAnalysis();
          break;
        case "bg-run":
          runAnalysisBg();
          break;
        case "copy":
          copyActiveList();
          break;
        case "csv-list":
          exportActiveListCsv();
          break;
        case "csv-all":
          exportFullReportCsv();
          break;
        case "clear-cache":
          (async () => {
            await clearStorage();
            state.result = null;
            state.fromCache = false;
            showToast("Saved data cleared");
            state.panel = "main";
            updateModalContent();
          })();
          break;
        case "load-more":
          state.renderLimit += getRuntimeConfig().listChunk;
          updateListPanel();
          break;
        case "tab":
          state.activeTab = target.dataset.tab;
          state.search = "";
          state.renderLimit = getRuntimeConfig().listChunk;
          invalidateFilterCache();
          if (state.modalRefs?.searchEl) state.modalRefs.searchEl.value = "";
          updateModalContent();
          break;
        case "profile":
          e.preventDefault();
          const row = target.closest(".igsa-user");
          if (row) {
            if (row.classList.contains("is-expanded")) {
              row.classList.remove("is-expanded");
              row.nextElementSibling?.classList.contains("igsa-user__expand") && row.nextElementSibling.remove();
            } else {
              expandProfileRow(row, target.dataset.username);
            }
          }
          break;
      }
    });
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
    const accountLabel = state.result?.account?.username || state.account?.username || "";

    // Update header
    _headerH2.textContent = isSettings ? "Settings" : state.bgRunning ? "Analyzing…" : "Unfold";
    if (!isSettings && accountLabel) {
      _headerSub.textContent = `@${accountLabel}`;
      _headerSub.hidden = false;
    } else {
      _headerSub.hidden = true;
    }

    _headerActions.innerHTML = `
      ${!isSettings
        ? `<button type="button" class="igsa-icon-btn" data-action="settings" title="Settings">⚙</button>`
        : `<button type="button" class="igsa-icon-btn" data-action="back" title="Back">←</button>`}
      <button type="button" class="igsa-icon-btn" data-action="close" title="Close">✕</button>`;

    // Update body
    const bodyHtml = isSettings ? renderSettings() : renderMainBody();
    if (_bodyEl.innerHTML !== bodyHtml) {
      _bodyEl.innerHTML = bodyHtml;
    }

    // Update modal classes
    _modalEl.classList.toggle("igsa-modal--settings", isSettings);
    _modalEl.classList.toggle("igsa-modal--bg", state.bgRunning);

    // Background notice
    let bgNotice = _modalEl.querySelector(".igsa-modal__bg-notice");
    if (state.bgRunning && state.loading) {
      if (!bgNotice) {
        bgNotice = document.createElement("div");
        bgNotice.className = "igsa-modal__bg-notice";
        _modalEl.appendChild(bgNotice);
      }
      bgNotice.textContent = "Running in background — results will appear when complete";
    } else if (bgNotice) {
      bgNotice.remove();
    }

    // Clear exiting animation
    _bodyEl.classList.remove("is-exiting");

    cacheModalRefs(_rootEl);
    bindPerElementEvents(_rootEl);
  }

  function openModal() {
    state.open = true;
    state.panel = "main";
    state.search = "";
    state.renderLimit = getRuntimeConfig().listChunk;
    invalidateFilterCache();
    ensureModalSkeleton();
    updateModalContent();
  }

  function closeModal() {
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

  function renderUserList() {
    if (state.activeTab === "overview") return renderOverview();
    if (state.activeTab === "journal") return renderJournal();
    const list = getActiveList();
    if (!list.length) return `<div class="igsa-empty">No users found.</div>`;

    const scrollTop = state.scrollTop || 0;
    const viewportHeight = 500;

    let startIndex = Math.floor(scrollTop / ROW_HEIGHT);
    let endIndex = Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT);
    
    startIndex = Math.max(0, startIndex - 8);
    endIndex = Math.min(list.length, endIndex + 8);

    const paddingTop = startIndex * ROW_HEIGHT;
    const paddingBottom = Math.max(0, (list.length - endIndex)) * ROW_HEIGHT;

    const html = new Array(endIndex - startIndex);
    for (let i = startIndex; i < endIndex; i++) {
      html[i - startIndex] = renderUserRow(list[i]);
    }

    return `
      <div class="igsa-scroller" style="padding-top: ${paddingTop}px; padding-bottom: ${paddingBottom}px;">
        ${html.join("")}
      </div>`;
  }

  function updateFooterUI() {
    if (!state.modalRefs?.footerEl || !state.result) return;
    const when = new Date(state.result.analyzedAt).toLocaleString();
    const cacheNote = state.fromCache ? " · cached" : "";
    const speedNote = speedCtrl.throttled ? ` · throttled (${Math.round(speedCtrl.getDelay() / 1000)}s delay)` : "";
    state.modalRefs.footerEl.textContent =
      state.activeTab === "overview"
        ? `Last analyzed ${when}${cacheNote}${speedNote}`
        : `Last analyzed ${when}${cacheNote}${speedNote} · ${formatNumber(getActiveList().length)} shown`;
  }

  function renderProfileExpandHtml(data) {
    const ratio = data.followingCount > 0
      ? (data.followerCount / data.followingCount).toFixed(2) : "–";
    
    let html = `
      <div class="igsa-user__stats-row">
        <span><b>${formatNumber(data.followerCount)}</b> followers</span>
        <span class="igsa-divider">·</span>
        <span><b>${formatNumber(data.followingCount)}</b> following</span>
        <span class="igsa-divider">·</span>
        <span><b>${formatNumber(data.postCount)}</b> posts</span>
        <span class="igsa-divider">·</span>
        <span>Ratio: ${ratio}</span>
      </div>`;

    if (data.biography || data.category || data.externalUrl) {
      html += `<div class="igsa-user__bio-box">`;
      if (data.category) html += `<div class="igsa-user__category">${esc(data.category)}</div>`;
      if (data.biography) html += `<div class="igsa-user__bio">${esc(data.biography).replace(/\n/g, "<br>")}</div>`;
      if (data.externalUrl) html += `<a href="${esc(data.externalUrl)}" target="_blank" rel="noopener" class="igsa-user__url">${esc(data.externalUrl)}</a>`;
      html += `</div>`;
    }
    return `<div class="igsa-user__expand">${html}</div>`;
  }

  function renderUserRow(user) {
    const isExpanded = state.expandedUsername === user.username;
    let expandHtml = "";
    if (isExpanded) {
      const data = _profileCache.get(user.username);
      if (data) expandHtml = renderProfileExpandHtml(data);
    }
    return `
      <a class="igsa-user ${isExpanded ? 'is-expanded' : ''}" href="https://www.instagram.com/${esc(user.username)}/" target="_blank" rel="noopener">
        <img class="igsa-user__avatar" src="${esc(user.profile_pic_url)}" alt="" loading="lazy" onerror="this.style.opacity='0'" />
        <div class="igsa-user__body">
          <div class="igsa-user__top">
            <span class="igsa-user__name">@${esc(user.username)}</span>
            ${user.is_verified ? '<span class="igsa-user__badge" title="Verified">✓</span>' : ""}
            ${user.is_private ? '<span class="igsa-user__badge" title="Private">🔒</span>' : ""}
            <button type="button" class="igsa-user__info" data-action="profile" data-username="${esc(user.username)}" aria-label="Profile details" title="View details"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="5.5"/><path d="M7 7V4.5M7 9.5v.5"/></svg></button>
          </div>
          ${user.full_name ? `<div class="igsa-user__fullname">${esc(user.full_name)}</div>` : ""}
        </div>
      </a>
      ${expandHtml}`;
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

  function renderProfileExpand(row, data) {
    row.classList.remove("is-loading");
    row.classList.add("is-expanded");
    const existing = row.nextElementSibling;
    if (existing?.classList.contains("igsa-user__expand")) existing.remove();
    const div = document.createElement("div");
    div.className = "igsa-user__expand";
    const ratio = data.followingCount > 0
      ? (data.followerCount / data.followingCount).toFixed(2)
      : "–";
    div.innerHTML =
      `<span>${formatNumber(data.followerCount)} followers</span>` +
      `<span class="igsa-divider">·</span>` +
      `<span>${formatNumber(data.followingCount)} following</span>` +
      `<span class="igsa-divider">·</span>` +
      `<span>Ratio ${ratio}</span>`;
    row.after(div);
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
    const rate = counts.followings > 0 ? ((counts.mutual / counts.followings) * 100).toFixed(1) : "0.0";
    return `
      <div class="igsa-overview">
        <div class="igsa-hero">
          <div class="igsa-hero__label">Follow-back rate</div>
          <div class="igsa-hero__value">${rate}<span>%</span></div>
          <div class="igsa-hero__sub">${formatNumber(counts.mutual)} mutual of ${formatNumber(counts.followings)} following</div>
        </div>
        <div class="igsa-insights">
          <div class="igsa-insight"><span>${formatNumber(counts.dontFollowMeBack)}</span><small>Don't follow back</small></div>
          <div class="igsa-insight"><span>${formatNumber(counts.iDontFollowBack)}</span><small>You don't follow</small></div>
          <div class="igsa-insight"><span>${formatNumber(counts.mutual)}</span><small>Mutual</small></div>
        </div>
      </div>`;
  }

  function renderUserList() {
    if (state.activeTab === "overview") return renderOverview();
    const list = getActiveList();
    if (!list.length) return `<div class="igsa-empty">No users found.</div>`;

    const limit = Math.min(list.length, state.renderLimit);
    const html = new Array(limit);
    for (let i = 0; i < limit; i++) html[i] = renderUserRow(list[i]);
    const remaining = list.length - limit;

    return `
      <div class="igsa-users">${html.join("")}</div>
      ${remaining > 0 ? `<button type="button" class="igsa-btn igsa-btn--ghost igsa-load-more" data-action="load-more">Load ${formatNumber(Math.min(getRuntimeConfig().listChunk, remaining))} more · ${formatNumber(remaining)} left</button>` : ""}`;
  }

  // ─── Custom Dropdown ───────────────────────────────────────────────────────

  function renderDropdown(name, options, value, label) {
    const current = options.find((o) => o.value === value) || options[0];
    return `
      <div class="igsa-dropdown" data-dropdown="${name}">
        <button type="button" class="igsa-dropdown__trigger" data-dropdown-trigger="${name}">
          <span class="igsa-dropdown__value">${esc(current.label)}</span>
          <svg class="igsa-dropdown__arrow" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6l3 3 3-3"/></svg>
        </button>
        <div class="igsa-dropdown__menu">
          ${options.map((o) => `
            <button type="button" class="igsa-dropdown__option ${o.value === value ? "is-selected" : ""}" data-dropdown-option="${o.value}">
              ${esc(o.label)}
            </button>`).join("")}
        </div>
      </div>`;
  }

  function bindDropdowns(root, onChange) {
    const containers = root.querySelectorAll("[data-dropdown]");
    if (!containers.length) return;

    containers.forEach((container) => {
      const trigger = container.querySelector("[data-dropdown-trigger]");
      const menu = container.querySelector(".igsa-dropdown__menu");
      const valueEl = container.querySelector(".igsa-dropdown__value");
      const name = container.dataset.dropdown;

      if (!trigger || !menu) return;

      trigger.addEventListener("click", (e) => {
        e.stopPropagation();
        const isOpen = menu.classList.contains("is-open");
        document.querySelectorAll(".igsa-dropdown__menu.is-open").forEach((m) => {
          if (m !== menu) m.classList.remove("is-open");
        });
        menu.classList.toggle("is-open");
      });

      container.querySelectorAll("[data-dropdown-option]").forEach((opt) => {
        opt.addEventListener("click", (e) => {
          e.stopPropagation();
          const val = opt.dataset.dropdownOption;
          const label = opt.textContent;
          valueEl.textContent = label;
          menu.querySelectorAll(".igsa-dropdown__option").forEach((o) => o.classList.remove("is-selected"));
          opt.classList.add("is-selected");
          menu.classList.remove("is-open");
          onChange(name, val);
        });
      });
    });
  }

  // ─── Settings ──────────────────────────────────────────────────────────────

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
    const bodyParts = [];

    if (state.loading) {
      return renderLoading();
    }

    if (state.error) {
      const errHtml = esc(state.error).replace(/\n/g, "<br>");
      bodyParts.push(`<div class="igsa-error"><p>${errHtml}</p><div class="igsa-error__actions"><button type="button" class="igsa-btn igsa-btn--primary" data-action="retry">Try again</button></div></div>`);
      return bodyParts.join("");
    }

    if (!state.result) {
      const notices = getAnalysisConfirmationNotice();
      bodyParts.push(`<div class="igsa-empty igsa-empty--hero"><p>No saved analysis yet.</p>`);
      if (notices && notices.length) {
        bodyParts.push(`<div class="igsa-notices">${notices.map(n => `
          <div class="igsa-notice igsa-notice--${n.type}">
            <span class="igsa-notice__icon">${n.type === "warn" ? "⚠" : "ℹ"}</span>
            <span class="igsa-notice__text">${esc(n.text)}</span>
          </div>`).join("")}</div>`);
      }
      bodyParts.push(`<button type="button" class="igsa-btn igsa-btn--primary" data-action="analyze">Start analysis</button></div>`);
      return bodyParts.join("");
    }

    const { counts } = state.result;
    const isLarge = (counts.followers + counts.followings) > 20000;

    bodyParts.push(`<div class="igsa-notices" data-notices>${renderNotices()}</div>`);

    bodyParts.push(renderStatCards());

    const cached = null;
    bodyParts.push(`<div class="igsa-cache-banner"><span>Last analyzed: ${new Date(state.result.analyzedAt).toLocaleString()}${isLarge ? ' · large dataset' : ''}</span><button type="button" class="igsa-btn igsa-btn--primary igsa-btn--sm" data-action="reanalyze">Re-analyze</button></div>`);

    bodyParts.push(`<div class="igsa-toolbar">
      <input type="search" class="igsa-input" placeholder="Search users…" value="${esc(state.search)}" data-action="search" ${state.activeTab === "overview" ? "disabled" : ""} />
      <div class="igsa-toolbar__actions">
        <button type="button" class="igsa-btn" data-action="copy" ${state.activeTab === "overview" ? "disabled" : ""}>Copy</button>
        <button type="button" class="igsa-btn" data-action="csv-list" ${state.activeTab === "overview" ? "disabled" : ""}>CSV</button>
        <button type="button" class="igsa-btn" data-action="csv-all">Export all</button>
      </div>
    </div>`);

    bodyParts.push(`<p class="igsa-toast" hidden></p>`);
    bodyParts.push(`<div class="igsa-list">${renderUserList()}</div>`);
    bodyParts.push(`<footer class="igsa-footer"></footer>`);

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

    const css = document.createElement("style");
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
        padding: 60px 20px 12px; border-bottom: 1px solid var(--igsa-border);
      }
      #${ROOT_ID} .igsa-eyebrow { margin: 0 0 2px; font-size: 11px; text-transform: uppercase; letter-spacing: .14em; color: var(--igsa-muted); }
      #${ROOT_ID} h2 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -.02em; }
      #${ROOT_ID} .igsa-sub { margin: 4px 0 0; color: var(--igsa-muted); font-size: 13px; }
      #${ROOT_ID} .igsa-modal__actions { display: flex; gap: 8px; }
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
        gap: 10px; margin-bottom: 14px;
      }
      #${ROOT_ID} .igsa-stat {
        all: unset; box-sizing: border-box; cursor: pointer;
        padding: 14px 12px; border-radius: 16px;
        background: var(--igsa-surface-2); border: 1px solid var(--igsa-border);
        display: flex; flex-direction: column; gap: 6px;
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
    document.head.appendChild(css);

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.innerHTML = `<defs><linearGradient id="igsaGrad" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#7c5cff"/><stop offset="100%" stop-color="#22d3ee"/></linearGradient></defs>`;
    document.body.appendChild(svg);
  }
