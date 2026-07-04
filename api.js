console.log('##%UNFOLD loaded: api.js');

  function getCookiePattern(name) {
    if (!cookiePatternCache.has(name)) {
      cookiePatternCache.set(
        name,
        new RegExp(`(?:^|; )${name.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&")}=([^;]*)`)
      );
    }
    return cookiePatternCache.get(name);
  }

  function getCookie(name) {
    if (typeof document === "undefined" || document.cookie === undefined) return "";
    const match = document.cookie.match(getCookiePattern(name));
    return match ? decodeURIComponent(match[1]) : "";
  }

  async function getCsrfToken() {
    if (typeof document !== "undefined" && document.cookie !== undefined) {
      return getCookie("csrftoken");
    }
    if (typeof chrome !== "undefined" && chrome.cookies) {
      try {
        const cookie = await chrome.cookies.get({url: "https://www.instagram.com", name: "csrftoken"});
        return cookie ? cookie.value : "";
      } catch (err) {
        return "";
      }
    }
    return "";
  }

  function normalizeUsername(value) {
    return String(value ?? "").trim().replace(USERNAME_PREFIX_RE, "").toLowerCase();
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function igFetch(path, options = {}) {
    const method = options.method || "GET";
    const csrfToken = method !== "GET" ? await getCsrfToken() : "";

    const signal = options.signal;

    const response = await fetch(`${API_BASE}${path}`, {
      ...options,
      method,
      credentials: "include",
      signal,
      headers: {
        "x-ig-app-id": IG_APP_ID,
        "x-requested-with": "XMLHttpRequest",
        accept: "application/json",
        ...(method !== "GET" && csrfToken ? { "x-csrftoken": csrfToken } : {}),
        ...(options.headers || {}),
      },
    });

    if (response.status === 429) {
      const waitTime = speedCtrl.hit429();
      throw new Error(`429`);
    }

    if (!response.ok) {
      speedCtrl.hitError();
      throw new Error(`Instagram API error ${response.status}`);
    }

    speedCtrl.ok();

    const data = await response.json();
    if (data?.status === "fail") {
      throw new Error(data.message || "Instagram API request failed");
    }
    return data;
  }

  async function getLoggedInAccount() {
    const data = await igFetch("/accounts/edit/web_form_data/");
    const formData = data.form_data || {};
    const username = normalizeUsername(formData.username);
    const userId = String(
      formData.user_id || formData.username_id || formData.pk || formData.id || ""
    );
    if (!username) throw new Error("Could not detect logged-in account. Please sign in.");
    return { username, userId };
  }

  async function getProfileMeta(username, signal) {
    const data = await igFetch(
      `/users/web_profile_info/?username=${encodeURIComponent(username)}`,
      { signal }
    );
    const user = data?.data?.user;
    if (!user?.id) throw new Error(`User "@${username}" not found.`);
    return {
      userId: String(user.id),
      followerCount: Number(user.edge_followed_by?.count ?? user.follower_count ?? 0) || 0,
      followingCount: Number(user.edge_follow?.count ?? user.following_count ?? 0) || 0,
      postCount: Number(user.edge_owner_to_timeline_media?.count ?? 0) || 0,
      biography: user.biography || "",
      externalUrl: user.external_url || "",
      isBusiness: Boolean(user.is_business_account),
      category: user.category_enum || user.business_category_name || "",
    };
  }

  async function resolveAccount(signal) {
    const loggedIn = await getLoggedInAccount();
    let userId = loggedIn.userId;
    let followerCount = null;
    let followingCount = null;

    if (!userId) {
      const meta = await getProfileMeta(loggedIn.username, signal);
      userId = meta.userId;
      followerCount = meta.followerCount;
      followingCount = meta.followingCount;
    } else {
      try {
        const meta = await getProfileMeta(loggedIn.username, signal);
        followerCount = meta.followerCount;
        followingCount = meta.followingCount;
      } catch {
        // counts optional
      }
    }

    return {
      username: loggedIn.username,
      userId,
      followerCount,
      followingCount,
    };
  }

  function mapApiUser(user) {
    const username = normalizeUsername(user.username);
    if (!username) return null;
    return {
      username,
      full_name: user.full_name || "",
      id: String(user.pk || user.id || user.pk_id || ""),
      profile_pic_url: user.profile_pic_url || "",
      is_verified: Boolean(user.is_verified),
      is_private: Boolean(user.is_private),
    };
  }

  async function fetchRelationshipList(userId, type, onProgress, signal, cachedMaxId) {
    const cfg = getRuntimeConfig();
    const users = [];
    const seen = new Set();
    let maxId = cachedMaxId || "";
    let page = 0;
    let lastMaxId = "";

    while (true) {
      page += 1;
      const params = new URLSearchParams({ count: String(cfg.pageSize) });
      if (maxId) params.set("max_id", maxId);

      await sleep(speedCtrl.getDelay());

      const data = await igFetch(`/friendships/${userId}/${type}/?${params}`, { signal });
      const pageUsers = data.users;
      if (pageUsers?.length) {
        for (let i = 0; i < pageUsers.length; i++) {
          const mapped = mapApiUser(pageUsers[i]);
          if (!mapped || seen.has(mapped.username)) continue;
          seen.add(mapped.username);
          users.push(mapped);
        }
      }

      const done = !data.next_max_id;
      lastMaxId = data.next_max_id || "";
      onProgress?.({ type, count: users.length, page, done });

      if (done) break;
      maxId = data.next_max_id;
    }

    return { users, lastMaxId };
  }