console.log('##%UNFOLD loaded: analysis.js');
  // ─── Chunked Main-Thread Computation ─────────────────────────────────────

  const CHUNK_SIZE = 5000;

  function chunkedBuildIndex(followers, followings, onChunk) {
    const total = followings.length + followers.length;
    const followerSet = new Set();
    const followingSet = new Set();
    let processed = 0;

    for (let i = 0; i < followers.length; i++) followerSet.add(followers[i].username);
    for (let i = 0; i < followings.length; i++) followingSet.add(followings[i].username);

    const counts = {
      followers: followers.length,
      followings: followings.length,
      mutual: 0,
      dontFollowMeBack: 0,
      iDontFollowBack: 0,
    };

    function processChunk(start) {
      const end = Math.min(start + CHUNK_SIZE, followings.length);
      for (let i = start; i < end; i++) {
        if (followerSet.has(followings[i].username)) counts.mutual++;
        else counts.dontFollowMeBack++;
      }
      processed += end - start;

      if (end < followings.length) {
        onChunk(97 + Math.round((processed / total) * 2));
        setTimeout(() => processChunk(end), 0);
        return;
      }

      processed = 0;
      function processFollowers(start2) {
        const end2 = Math.min(start2 + CHUNK_SIZE, followers.length);
        for (let i = start2; i < end2; i++) {
          if (!followingSet.has(followers[i].username)) counts.iDontFollowBack++;
        }
        processed += end2 - start2;

        if (end2 < followers.length) {
          onChunk(99);
          setTimeout(() => processFollowers(end2), 0);
          return;
        }
        onChunk(100);
      }
      setTimeout(() => processFollowers(0), 0);
    }

    return new Promise((resolve) => {
      if (total < CHUNK_SIZE) {
        for (let i = 0; i < followings.length; i++) {
          if (followerSet.has(followings[i].username)) counts.mutual++;
          else counts.dontFollowMeBack++;
        }
        for (let i = 0; i < followers.length; i++) {
          if (!followingSet.has(followers[i].username)) counts.iDontFollowBack++;
        }
        onChunk(100);
        resolve(counts);
      } else {
        processChunk(0);
        const interval = setInterval(() => {
          if (processed >= total) {
            clearInterval(interval);
            resolve(counts);
          }
        }, 100);
      }
    });
  }



  function buildAnalysisIndexMain(followers, followings) {
    const followerSet = new Set();
    const followingSet = new Set();

    for (let i = 0; i < followers.length; i++) followerSet.add(followers[i].username);
    for (let i = 0; i < followings.length; i++) followingSet.add(followings[i].username);

    const counts = {
      followers: followers.length,
      followings: followings.length,
      mutual: 0,
      dontFollowMeBack: 0,
      iDontFollowBack: 0,
    };

    for (let i = 0; i < followings.length; i++) {
      if (followerSet.has(followings[i].username)) counts.mutual++;
      else counts.dontFollowMeBack++;
    }
    for (let i = 0; i < followers.length; i++) {
      if (!followingSet.has(followers[i].username)) counts.iDontFollowBack++;
    }

    return counts;
  }


  // ─── Analysis ──────────────────────────────────────────────────────────────

  async function runAnalysis() {
    const wasBg = state.bgRunning;
    state.loading = true;
    state.error = "";
    state.fromCache = false;
    state.renderLimit = getRuntimeConfig().listChunk;
    invalidateFilterCache();
    state.modalRefs = null;
    state.fetchProgress = createFetchProgress();
    state.fetchProgress.phase = "resolve";
    if (!wasBg) renderModal(true);

    state.abortController?.abort();
    state.abortController = new AbortController();
    const { signal } = state.abortController;

    try {
      const account = await resolveAccount(signal);
      state.account = account;
      state.fetchProgress.expectedFollowers = account.followerCount;
      state.fetchProgress.expectedFollowing = account.followingCount;
      state.fetchProgress.phase = "fetch";
      updateLoadingUI();

      const cfg = getRuntimeConfig();
      speedCtrl.setBase(cfg.pageDelayMs);

      const existingCache = await getCachedAnalysis(account.username);
      const isIncremental = !!(existingCache && existingCache.followers.length > 0);

      if (existingCache && existingCache.account?.userId) {
        setNotices([
          {
            type: "info",
            text: `Incremental update — will fetch new pages since last analysis (${existingCache.followers.length} followers, ${existingCache.followings.length} followings cached)`,
          },
        ]);
      }

      let followers;
      let followings;
      let followerMaxId = "";
      let followingMaxId = "";

      const cachedMaxIdFollowers = existingCache?.followerMaxId || "";
      const cachedMaxIdFollowing = existingCache?.followingMaxId || "";

      if (cfg.parallelLists) {
        [followers, followings] = await Promise.all([
          fetchRelationshipList(
            account.userId, "followers", trackProgressUpdate, signal,
            isIncremental ? cachedMaxIdFollowers : ""
          ).then((r) => {
            followerMaxId = r.lastMaxId || cachedMaxIdFollowers;
            return (isIncremental && existingCache)
              ? mergeDedup(existingCache.followers, r.users)
              : r.users;
          }),
          fetchRelationshipList(
            account.userId, "following", trackProgressUpdate, signal,
            isIncremental ? cachedMaxIdFollowing : ""
          ).then((r) => {
            followingMaxId = r.lastMaxId || cachedMaxIdFollowing;
            return (isIncremental && existingCache)
              ? mergeDedup(existingCache.followings, r.users)
              : r.users;
          }),
        ]);
      } else {
        const fResult = await fetchRelationshipList(
          account.userId, "followers", trackProgressUpdate, signal,
          isIncremental ? cachedMaxIdFollowers : ""
        );
        followerMaxId = fResult.lastMaxId || cachedMaxIdFollowers;
        followers = (isIncremental && existingCache)
          ? mergeDedup(existingCache.followers, fResult.users)
          : fResult.users;

        const gResult = await fetchRelationshipList(
          account.userId, "following", trackProgressUpdate, signal,
          isIncremental ? cachedMaxIdFollowing : ""
        );
        followingMaxId = gResult.lastMaxId || cachedMaxIdFollowing;
        followings = (isIncremental && existingCache)
          ? mergeDedup(existingCache.followings, gResult.users)
          : gResult.users;
      }

      state.fetchProgress.phase = "compute";
      state.fetchProgress.followers.done = true;
      state.fetchProgress.following.done = true;
      updateLoadingUI();

      let counts;
      counts = await chunkedBuildIndex(followers, followings, (pct) => {
        state.fetchProgress._computePct = pct;
        if (state.modalRefs?.pctEl) state.modalRefs.pctEl.textContent = `${pct}%`;
        if (state.modalRefs?.fillEl) state.modalRefs.fillEl.style.width = `${pct}%`;
      });

      function computeDiff(oldFollowers, oldFollowing, newFollowers, newFollowing) {
        const oldFw = new Set(oldFollowers.map(u => u.username));
        const oldFg = new Set(oldFollowing.map(u => u.username));
        const newFw = new Set(newFollowers.map(u => u.username));
        const newFg = new Set(newFollowing.map(u => u.username));

        return {
          gainedFollowers: newFollowers.filter(u => !oldFw.has(u.username)),
          lostFollowers: oldFollowers.filter(u => !newFw.has(u.username)),
          gainedFollowing: newFollowing.filter(u => !oldFg.has(u.username)),
          lostFollowing: oldFollowing.filter(u => !newFg.has(u.username)),
        };
      }

      const result = {
        account: { username: account.username, userId: account.userId },
        followers,
        followings,
        counts,
        analyzedAt: new Date().toISOString(),
      };

      state.result = result;
      state.fromCache = false;

      const oldCache = await getCachedAnalysis(account.username);

      const cachePayload = {
        version: CACHE_VERSION,
        account: { username: account.username, userId: account.userId },
        followers,
        followings,
        followerMaxId,
        followingMaxId,
        analyzedAt: new Date().toISOString(),
        incremental: true,
      };
      await saveCachedAnalysis(account.username, cachePayload);

      if (oldCache && oldCache.followers && oldCache.followings) {
        const diff = computeDiff(oldCache.followers, oldCache.followings, followers, followings);
        const hasChanges = diff.gainedFollowers.length || diff.lostFollowers.length || diff.gainedFollowing.length || diff.lostFollowing.length;
        if (hasChanges) {
          await appendHistory(account.username, {
            timestamp: cachePayload.analyzedAt,
            diff,
          });
        }
      }

      clearNotices();

      const totalSize = followers.length + followings.length;
      if (totalSize > 15000) {
        setNotices([{
          type: "warn",
          text: `Large dataset (${formatNumber(totalSize)} users) — list navigation may be slower`,
        }]);
      }

      state.fetchProgress.phase = "done";
      state.activeTab = "overview";
      invalidateFilterCache();
    } catch (err) {
      if (err.name === "AbortError") return;
      if (err.message === "429") {
        speedCtrl.hit429();
        state.error = `Rate limited by Instagram. Slowdown applied (now ${Math.round(speedCtrl.getDelay() / 1000)}s between requests). Please try again.`;
        setNotices([{
          type: "error",
          text: `Instagram rate limit hit. ${speedCtrl.total429} total 429s this session.`,
        }]);
      } else {
        state.error = err.message || String(err);
        if (state.settings.debug) {
          const details = [
            `Type: ${err.name || "N/A"}`,
            `URL: ${err.stack?.split("\n")[0] || "N/A"}`,
            `Phase: ${state.fetchProgress.phase}`,
            `Followers: ${state.fetchProgress.followers.count}`,
            `Following: ${state.fetchProgress.following.count}`,
            `Speed: ${speedCtrl.baseDelay}ms base / ${Math.round(speedCtrl.getDelay())}ms current`,
            `429s: ${speedCtrl.total429}`,
          ];
          state.error += `\n\n[Debug]\n${details.join("\n")}`;
        }
      }
    } finally {
      state.loading = false;
      if (!state.bgRunning) {
        renderModal(true);
      } else {
        endBackground();
      }
    }
  }

  function mergeDedup(existing, fresh) {
    if (!fresh.length) return existing;
    const seen = new Set();
    const merged = [];
    for (let i = 0; i < existing.length; i++) {
      if (!seen.has(existing[i].username)) {
        seen.add(existing[i].username);
        merged.push(existing[i]);
      }
    }
    for (let i = 0; i < fresh.length; i++) {
      if (!seen.has(fresh[i].username)) {
        seen.add(fresh[i].username);
        merged.push(fresh[i]);
      }
    }
    return merged;
  }


  // ─── Background Mode ──────────────────────────────────────────────────────

  function startBackground() {
    state.bgRunning = true;
    setBgBadge(true);
    state.bgPromise = new Promise((resolve) => { state.bgResolve = resolve; });
  }

  function endBackground() {
    state.bgRunning = false;
    state.loading = false;
    state.fetchProgress.phase = "done";
    setBgBadge(false);
    if (state.bgResolve) {
      state.bgResolve(state.result);
      state.bgResolve = null;
    }
    state.bgPromise = null;
    if (state.result) {
      if (state.open) {
        clearNotices();
        updateModalContent();
      } else {
        showToast("Analysis complete in background");
      }
    }
  }

  async function runAnalysisBg() {
    startBackground();
    renderModal(true);
    closeModal();
    await runAnalysis();
  }
