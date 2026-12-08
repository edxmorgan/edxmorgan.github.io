(function (root) {
  "use strict";
  function createClient({ fetcher, cookie, claim = () => "", pause = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
    let account = null, blocked = false, lastRequest = 0;
    let updatedClaim = "";
    const webSession = root.crypto?.randomUUID?.().replace(/-/g, "").match(/.{6}/g)?.slice(0, 3).join(":");
    const cookies = key => {
      const part = cookie().split(";").map(value => value.trim()).find(value => value.startsWith(key + "="));
      return part ? decodeURIComponent(part.slice(key.length + 1)) : "";
    };
    const id = value => /^\d+$/.test(String(value || "")) ? String(value) : null;
    function checkSession() {
      if (!account || cookies("ds_user_id") !== account.id) throw new Error("Instagram account changed or logged out. Reload Instagram and scan again.");
    }
    async function request(path, { signal, method = "GET", body } = {}) {
      if (blocked) throw new Error("Requests stopped. Resolve the Instagram challenge or restriction before reloading this tab.");
      if (signal?.aborted) throw new DOMException("Scan stopped.", "AbortError");
      const wait = 1500 - (Date.now() - lastRequest);
      if (wait > 0) await pause(wait);
      if (signal?.aborted) throw new DOMException("Scan stopped.", "AbortError");
      if (account) checkSession();
      const headers = {
        "X-IG-App-ID": "936619743392459", "X-Requested-With": "XMLHttpRequest",
        "X-ASBD-ID": "359341", "X-IG-WWW-Claim": updatedClaim || claim() || "0"
      };
      if (webSession) headers["X-Web-Session-ID"] = webSession;
      if (method === "POST") {
        const csrf = cookies("csrftoken");
        if (!csrf) throw new Error("Instagram's CSRF cookie is unavailable. Reload Instagram.");
        headers["X-CSRFToken"] = csrf;
        headers["Content-Type"] = "application/x-www-form-urlencoded";
      }
      lastRequest = Date.now();
      const response = await fetcher("https://www.instagram.com/api/v1/" + path, {
        method, headers, body, signal, credentials: "include", redirect: "error"
      });
      const receivedClaim = response.headers?.get("x-ig-set-www-claim");
      if (receivedClaim) updatedClaim = receivedClaim;
      if ([401, 403, 429].includes(response.status)) {
        blocked = true;
        throw new Error("Instagram requires a login check or has restricted requests. Scan stopped; open Instagram to resolve it.");
      }
      if (!response.ok) throw new Error("Instagram returned HTTP " + response.status + ". No complete results are available.");
      let data;
      try {
        data = response.text
          ? JSON.parse((await response.text()).replace(/^\s*for\s*\(;;\);\s*/, ""))
          : await response.json();
      } catch (_) {
        throw new Error(method === "POST"
          ? "Instagram returned no confirmation for this unfollow. Open the profile to check before retrying."
          : "Instagram did not return account data. Open Instagram and check your login.");
      }
      if (data.status !== "ok" || data.challenge || data.checkpoint_url || data.require_login) {
        blocked = true;
        throw new Error("Instagram refused the request. Resolve any login or account check before trying again.");
      }
      if (account) checkSession();
      return data;
    }
    async function identify(signal) {
      const sessionId = id(cookies("ds_user_id"));
      if (!sessionId) throw new Error("Log into Instagram in this tab first.");
      const data = await request("accounts/edit/web_form_data/", { signal });
      if (id(cookies("ds_user_id")) !== sessionId) throw new Error("Instagram account changed while detecting your session. Scan again.");
      const candidates = [data.form_data?.user, data.form_data, data.user, data.data?.user].filter(Boolean);
      let username = null;
      for (const user of candidates) {
        const userId = id(user.user_id || user.username_id || user.pk || user.id);
        if (userId && userId !== sessionId) throw new Error("The active Instagram account could not be verified.");
        const name = typeof user.username === "string" ? user.username.toLowerCase() : "";
        if (/^[a-z0-9._]{1,30}$/.test(name)) username = name;
      }
      // The session cookie selects the account; the username is only a display label.
      account = { id: sessionId, username };
      return account;
    }
    function bindAccount(expectedId) {
      if (!id(expectedId) || id(cookies("ds_user_id")) !== expectedId) {
        throw new Error("Instagram account changed or logged out. Close and reopen Followback.");
      }
      account = { id: expectedId, username: null };
    }
    async function connections(kind, signal, progress, { checkpoint, onCheckpoint } = {}) {
      checkSession();
      if (!["followers", "following"].includes(kind)) throw new Error("Unsupported connection list.");
      const users = new Map((checkpoint?.users || []).map(user => [user.id, user]));
      const seen = new Set(checkpoint?.seen || []);
      if (checkpoint?.done) return users;
      let cursor = checkpoint?.cursor || "";
      for (let page = seen.size; page < 10000; page++) {
        const params = new URLSearchParams({ count: kind === "following" ? "100" : "50" });
        if (cursor) params.set("max_id", cursor);
        const data = await request("friendships/" + account.id + "/" + kind + "/?" + params, { signal });
        if (data.should_limit_list_of_followers === true || data.should_limit_list_of_followings === true) {
          throw new Error("Instagram is limiting the visible connection list. No incomplete comparison was made.");
        }
        if (!Array.isArray(data.users)) throw new Error("Instagram's list format changed. Scan stopped.");
        for (const user of data.users) {
          const userId = id(user.pk || user.id);
          const username = String(user.username || "").toLowerCase();
          if (!userId || !/^[a-z0-9._]{1,30}$/.test(username)) throw new Error("Instagram returned an incomplete account entry.");
          users.set(userId, { id: userId, username });
        }
        const next = data.next_max_id == null ? "" : String(data.next_max_id);
        if (!next) {
          if (data.has_more || data.more_available || (data.big_list && data.has_more !== false && data.more_available !== false)) {
            throw new Error("Instagram returned only part of the list. No comparison was made.");
          }
        }
        if (next && seen.has(next)) throw new Error("Instagram repeated a page. No comparison was made.");
        if (next) seen.add(next);
        await onCheckpoint?.({ users: [...users.values()], cursor: next, seen: [...seen], done: !next });
        progress?.(kind, users.size);
        if (!next) return users;
        cursor = next;
      }
      throw new Error("Connection list exceeded the scan limit. No comparison was made.");
    }
    async function unfollow(user, signal) {
      checkSession();
      const targetId = id(user.id);
      if (!targetId || targetId === account.id) throw new Error("Invalid target account.");
      const data = await request("friendships/destroy/" + targetId + "/", {
        method: "POST", signal,
        body: new URLSearchParams({ user_id: targetId, container_module: "profile" }).toString()
      });
      if (data.friendship_status?.following !== false) throw new Error("Instagram did not confirm the unfollow. Check the profile before trying again.");
    }
    return { identify, bindAccount, connections, unfollow, sessionAccountId: () => id(cookies("ds_user_id")) };
  }
  function compare(followers, following) {
    return [...following.values()].filter(user => !followers.has(user.id))
      .sort((a, b) => a.username.localeCompare(b.username));
  }
  const api = { createClient, compare };
  root.FollowbackSession = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(globalThis);
