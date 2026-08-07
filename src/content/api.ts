import { API_BASE, IG_APP_ID, USERNAME_PREFIX_RE, cookiePatternCache } from "../shared/constants";
import { speedCtrl, state, getRuntimeConfig } from "./state";
import type { User } from "./state";

function getCookiePattern(name: string): RegExp {
  if (!cookiePatternCache.has(name)) {
    cookiePatternCache.set(
      name,
      new RegExp(`(?:^|; )${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}=([^;]*)`)
    );
  }
  return cookiePatternCache.get(name)!;
}

function getCookie(name: string): string {
  if (typeof document === "undefined" || document.cookie === undefined) return "";
  const match = document.cookie.match(getCookiePattern(name));
  return match ? decodeURIComponent(match[1]) : "";
}

async function getCsrfToken(): Promise<string> {
  if (typeof document !== "undefined" && document.cookie !== undefined) {
    return getCookie("csrftoken");
  }
  if (typeof chrome !== "undefined" && chrome.cookies) {
    try {
      const cookie = await chrome.cookies.get({ url: "https://www.instagram.com", name: "csrftoken" });
      return cookie ? cookie.value : "";
    } catch {
      return "";
    }
  }
  return "";
}

function normalizeUsername(value: unknown): string {
  return String(value ?? "").trim().replace(USERNAME_PREFIX_RE, "").toLowerCase();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function igFetch(path: string, options: RequestInit & { signal?: AbortSignal } = {}): Promise<any> {
  const method = options.method || "GET";
  const csrfToken = method !== "GET" ? await getCsrfToken() : "";

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    method,
    credentials: "include",
    signal: options.signal,
    headers: {
      "x-ig-app-id": IG_APP_ID,
      "x-requested-with": "XMLHttpRequest",
      accept: "application/json",
      ...(method !== "GET" && csrfToken ? { "x-csrftoken": csrfToken } : {}),
      ...(options.headers || {}),
    },
  });

  if (response.status === 429) {
    speedCtrl.hit429();
    throw new Error("429");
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

export async function getLoggedInAccount() {
  const data = await igFetch("/accounts/edit/web_form_data/");
  const formData = data.form_data || {};
  const username = normalizeUsername(formData.username);
  const userId = String(
    formData.user_id || formData.username_id || formData.pk || formData.id || ""
  );
  if (!username) throw new Error("Could not detect logged-in account. Please sign in.");
  return { username, userId };
}

export async function getProfileMeta(username: string, signal?: AbortSignal) {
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

export async function resolveAccount(signal?: AbortSignal) {
  const loggedIn = await getLoggedInAccount();
  let userId = loggedIn.userId;
  let followerCount: number | null = null;
  let followingCount: number | null = null;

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

function mapApiUser(user: any): User | null {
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

export async function fetchRelationshipList(
  userId: string,
  type: string,
  onProgress?: (u: { type: string; count: number; page: number; done: boolean }) => void,
  signal?: AbortSignal,
  cachedMaxId?: string
): Promise<{ users: User[]; lastMaxId: string }> {
  const cfg = getRuntimeConfig();
  const users: User[] = [];
  const seen = new Set<string>();
  let maxId = cachedMaxId || "";
  let page = 0;

  while (true) {
    page += 1;
    const params = new URLSearchParams({ count: String(cfg.pageSize) });
    if (maxId) params.set("max_id", maxId);

    await sleep(speedCtrl.getDelay());

    const data = await igFetch(`/friendships/${userId}/${type}/?${params}`, { signal });
    const pageUsers = data.users;
    if (pageUsers?.length) {
      for (const raw of pageUsers) {
        const mapped = mapApiUser(raw);
        if (!mapped || seen.has(mapped.username)) continue;
        seen.add(mapped.username);
        users.push(mapped);
      }
    }

    const done = !data.next_max_id;
    onProgress?.({ type, count: users.length, page, done });

    if (done) break;
    maxId = data.next_max_id;
  }

  return { users, lastMaxId: maxId };
}
