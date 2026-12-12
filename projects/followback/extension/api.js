(function (root) {
  "use strict";
  const operationIds = new WeakMap();
  function refusal(data = {}, status = 200) {
    const errors = Array.isArray(data?.errors) ? data.errors : [];
    const text = [data?.message, data?.error_type, data?.feedback_message,
      ...errors.map(error => error?.message)].filter(value => typeof value === "string").join(" ").toLowerCase();
    const codes = [...new Set([data?.error_code, ...errors.map(error => error?.code)]
      .map(value => String(value ?? "")).filter(value => /^\d{1,16}$/.test(value)))];
    const kind = status === 429 ? "rate_limit"
      : data?.require_login || status === 401 || /login_required|not logged in/.test(text) ? "login"
      : data?.challenge || data?.checkpoint_url || /challenge_required|checkpoint_required/.test(text) ? "challenge"
      : /feedback_required|rate_limit|please wait|try again later|temporarily blocked|we limit how often/.test(text) ? "action_block"
      : status === 403 ? "access_denied" : "api_error";
    return { status, kind, codes };
  }
  function photoUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password &&
        /(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(url.hostname) ? url.href : "";
    } catch (_) { return ""; }
  }
  function operationId(source) {
    const marker = /__d\(\s*["']usePolarisUnfollowMutation_(?:instagram|facebook)RelayOperation["']/;
    const match = marker.exec(source);
    const start = match?.index ?? -1;
    if (start < 0) return null;
    const end = source.indexOf("__d(", start + match[0].length);
    return source.slice(start, end < 0 ? start + 2000 : end).match(/exports\s*=\s*["']?(\d+)["']?/)?.[1] || null;
  }
  async function nativeConfig(document, fetcher, resources = [], username = "") {
    const modules = {};
    const extraSources = [];
    let inlineId = null;
    function collect(doc, sessionModules) {
      for (const script of doc.querySelectorAll('script[type="application/json"]')) {
        let data;
        try { data = JSON.parse(script.textContent); } catch (_) { continue; }
        const stack = [data];
        while (stack.length) {
          const value = stack.pop();
          if (!value || typeof value !== "object") continue;
          if (Array.isArray(value) && ["DTSGInitialData", "LSD", "SiteData"].includes(value[0]) &&
              value[2] && typeof value[2] === "object" && sessionModules) modules[value[0]] = value[2];
          if (Array.isArray(value) && /^usePolarisUnfollowMutation_(instagram|facebook)RelayOperation$/.test(value[0]) &&
              /^\d+$/.test(String(value[2]))) inlineId = String(value[2]);
          if (value.type === "js" && typeof value.src === "string") extraSources.push(value.src);
          for (const child of Object.values(value)) if (child && typeof child === "object") stack.push(child);
        }
      }
    }
    collect(document, true);
    if (!modules.DTSGInitialData?.token || !modules.LSD?.token) {
      throw new Error("Instagram's native session data is unavailable. Refresh Instagram and reopen Followback.");
    }
    let docId = operationIds.get(document) || inlineId;
    if (!docId) {
      for (const script of document.scripts) {
        docId = operationId(script.textContent || "");
        if (docId) break;
      }
    }
    const profileSources = [];
    if (!docId && /^[a-z0-9._]{1,30}$/i.test(username) && root.DOMParser) {
      const response = await fetcher("https://www.instagram.com/" + encodeURIComponent(username) + "/", {
        credentials: "include", redirect: "error", signal: AbortSignal.timeout(15000)
      });
      if ([401, 403, 429].includes(response.status)) throw new Error("Instagram restricted the profile lookup. Resolve the restriction before trying again.");
      if (response.ok) {
        const profile = new root.DOMParser().parseFromString(await response.text(), "text/html");
        collect(profile, false);
        docId = inlineId;
        for (const script of profile.scripts) {
          docId ||= operationId(script.textContent || "");
          if (script.src) profileSources.push(script.src);
        }
      }
    }
    if (!docId) {
      const urls = [...new Set(profileSources.concat(resources.slice().reverse(), [...document.scripts].map(script => script.src), extraSources))];
      let next = 0;
      const deadline = Date.now() + 25000;
      const scan = async () => {
        while (next < urls.length && !docId && Date.now() < deadline) {
          const raw = urls[next++];
          let url;
          try { url = new URL(raw); } catch (_) { continue; }
          if (url.protocol !== "https:" || !/(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(url.hostname) ||
              !/\.js$/.test(url.pathname)) continue;
          try {
            const response = await fetcher(url.href, { credentials: "omit", cache: "force-cache", signal: AbortSignal.timeout(8000) });
            if (response.ok) {
              const found = operationId(await response.text());
              if (found) docId = found;
            }
          } catch (error) {
            if (error.code === "FOLLOWBACK_PAUSED") throw error;
            continue;
          }
        }
      };
      await Promise.all([scan(), scan(), scan()]);
    }
    if (!docId) throw new Error("Instagram's unfollow metadata could not be loaded. Refresh Instagram and try again.");
    operationIds.set(document, docId);
    const site = modules.SiteData || {};
    const requestParams = {};
    for (const [target, key] of Object.entries({
      __comet_req: "comet_env", __hs: "haste_session", __hsi: "hsi",
      __spin_r: "__spin_r", __spin_b: "__spin_b", __spin_t: "__spin_t"
    })) {
      const value = site[key];
      if (["string", "number"].includes(typeof value) && String(value).length <= 2048) requestParams[target] = String(value);
    }
    return { docId, dtsg: modules.DTSGInitialData.token, lsd: modules.LSD.token, revision: site.client_revision, requestParams };
  }
  function createClient({ fetcher, cookie, native, claim = () => "", beforeRequest = async () => {}, onRestriction = async () => {}, pause = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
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
    async function request(path, { signal, method = "GET", body, graphql = false, extraHeaders = {} } = {}) {
      if (blocked) throw new Error("Requests stopped. Resolve the Instagram challenge or restriction before reloading this tab.");
      await beforeRequest();
      if (signal?.aborted) throw new DOMException("Scan stopped.", "AbortError");
      const wait = 3000 - (Date.now() - lastRequest);
      if (wait > 0) await pause(wait);
      if (signal?.aborted) throw new DOMException("Scan stopped.", "AbortError");
      if (account) checkSession();
      await beforeRequest();
      const headers = {
        "X-IG-App-ID": "936619743392459", "X-Requested-With": "XMLHttpRequest",
        "X-ASBD-ID": "359341", "X-IG-WWW-Claim": updatedClaim || claim() || "0"
      };
      if (webSession) headers["X-Web-Session-ID"] = webSession;
      Object.assign(headers, extraHeaders);
      if (method === "POST") {
        const csrf = cookies("csrftoken");
        if (!csrf) throw new Error("Instagram's CSRF cookie is unavailable. Reload Instagram.");
        headers["X-CSRFToken"] = csrf;
        headers["Content-Type"] = "application/x-www-form-urlencoded";
      }
      lastRequest = Date.now();
      const response = await fetcher(graphql ? "https://www.instagram.com/api/graphql" : "https://www.instagram.com/api/v1/" + path, {
        method, headers, body, signal, credentials: "include", redirect: "error"
      });
      const receivedClaim = response.headers?.get("x-ig-set-www-claim");
      if (receivedClaim) updatedClaim = receivedClaim;
      if ([401, 403, 429].includes(response.status)) {
        blocked = true;
        let body;
        try { body = response.text ? JSON.parse((await response.text()).replace(/^\s*for\s*\(;;\);\s*/, "")) : await response.json(); } catch (_) { body = {}; }
        const reason = refusal(body, response.status);
        await onRestriction({ ...reason, retryAfter: response.headers?.get("retry-after") });
        throw new Error(reason.kind === "login" || reason.kind === "challenge"
          ? "Instagram requires a login or security check. Requests stopped."
          : "Instagram restricted this request (HTTP " + response.status + "). Requests stopped; no automatic retry.");
      }
      if (!response.ok) throw new Error("Instagram returned HTTP " + response.status + ". No complete results are available.");
      let data;
      try {
        data = response.text
          ? JSON.parse((await response.text()).replace(/^\s*for\s*\(;;\);\s*/, ""))
          : await response.json();
      } catch (_) {
        blocked = true;
        await onRestriction({ status: 200, kind: "unconfirmed", codes: [] });
        throw new Error(method === "POST"
          ? "Instagram returned no confirmation for this unfollow. Open the profile to check before retrying."
          : "Instagram did not return account data. Open Instagram and check your login.");
      }
      if (data.status === "fail" || (!graphql && data.status !== "ok") || data.errors?.length ||
          data.challenge || data.checkpoint_url || data.require_login) {
        blocked = true;
        const reason = refusal(data);
        await onRestriction(reason);
        const detail = reason.codes.length ? " (API codes: " + reason.codes.join(", ") + ")" : "";
        throw new Error(reason.kind === "login" || reason.kind === "challenge"
          ? "Instagram requires a login or security check" + detail + ". Requests stopped."
          : reason.kind === "action_block" ? "Instagram temporarily blocked this action" + detail + ". Requests paused; no automatic retry."
          : "Instagram refused this request" + detail + ". This does not confirm a login or security challenge. Check the profile before retrying.");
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
    async function connections(kind, signal, progress, { checkpoint, onCheckpoint, requiredIds } = {}) {
      checkSession();
      if (!["followers", "following"].includes(kind)) throw new Error("Unsupported connection list.");
      if (kind === "following" && checkpoint && !checkpoint.done && checkpoint.order !== "default") checkpoint = null;
      const users = new Map((checkpoint?.users || []).map(user => [user.id, user]));
      const seen = new Set(checkpoint?.seen || []);
      // Early completion is safe only when every followed ID is positively matched.
      const allMatched = () => kind === "followers" && requiredIds && [...requiredIds].every(value => users.has(value));
      if (allMatched()) return users;
      const verifyEmpty = async () => {
        if (users.size) return;
        const details = await request("users/" + account.id + "/info/", { signal });
        const user = details.user;
        const count = user?.[kind === "following" ? "following_count" : "follower_count"];
        if (id(user?.pk_id || user?.pk || user?.id) !== account.id || (count !== 0 && count !== "0")) {
          throw new Error("Instagram returned an empty " + kind + " list that could not be verified. No comparison was saved. Check your connections in Instagram before trying again.");
        }
      };
      if (checkpoint?.done) { await verifyEmpty(); return users; }
      let cursor = checkpoint?.cursor || "";
      for (let page = seen.size; page < 10000; page++) {
        if (page > 0 && page % 8 === 0) await pause(15000);
        const params = new URLSearchParams({ count: kind === "following" ? "100" : "25" });
        if (kind === "followers") params.set("search_surface", "follow_list_page");
        if (cursor) params.set("max_id", cursor);
        const data = await request("friendships/" + account.id + "/" + kind + "/?" + params, { signal });
        if (data.should_limit_list_of_followers === true || data.should_limit_list_of_followings === true) {
          throw new Error("Instagram is limiting the visible connection list. No incomplete comparison was made.");
        }
        if (!Array.isArray(data.users)) throw new Error("Instagram's list format changed. Scan stopped.");
        for (const user of data.users) {
          const userId = id(user.pk_id || user.pk || user.id);
          const username = String(user.username || "").toLowerCase();
          if (!userId || !/^[a-z0-9._]{1,30}$/.test(username)) throw new Error("Instagram returned an incomplete account entry.");
          users.set(userId, {
            id: userId, username, fullName: String(user.full_name || ""),
            photoUrl: photoUrl(user.profile_pic_url_hd || user.profile_pic_url)
          });
        }
        const next = data.next_max_id == null ? "" : String(data.next_max_id);
        if (!next) {
          if (data.has_more || data.more_available || (data.big_list && data.has_more !== false && data.more_available !== false)) {
            throw new Error("Instagram returned only part of the list. No comparison was made.");
          }
        }
        if (next && seen.has(next)) throw new Error("Instagram repeated a page. No comparison was made.");
        if (next) seen.add(next);
        if (!next) await verifyEmpty();
        await onCheckpoint?.({ users: [...users.values()], cursor: next, seen: [...seen], done: !next, order: kind === "following" ? "default" : null });
        progress?.(kind, users.size);
        if (!next || allMatched()) return users;
        cursor = next;
      }
      throw new Error("Connection list exceeded the scan limit. No comparison was made.");
    }
    async function unfollow(user, signal) {
      checkSession();
      await beforeRequest();
      if (blocked) throw new Error("Requests stopped. Resolve the Instagram challenge or restriction before reloading this tab.");
      const targetId = id(user.id);
      if (!targetId || targetId === account.id) throw new Error("Invalid target account.");
      if (!native) throw new Error("Native Instagram unfollow support is unavailable. Reload the extension and Instagram.");
      const config = await native(user);
      checkSession();
      const body = new URLSearchParams({
        av: account.id, __user: "0", __a: "1", __d: "www",
        fb_dtsg: config.dtsg, lsd: config.lsd,
        jazoest: "2" + [...config.dtsg].reduce((sum, char) => sum + char.charCodeAt(0), 0),
        fb_api_caller_class: "RelayModern", fb_api_req_friendly_name: "usePolarisUnfollowMutation",
        server_timestamps: "true", doc_id: config.docId,
        variables: JSON.stringify({ target_user_id: targetId, container_module: "profile", nav_chain: "PolarisProfilePostsTabRoot:profilePage:1:via_cold_start" })
      });
      // Only allow native transport fields; account IDs, tokens and variables stay controlled here.
      for (const field of ["__comet_req", "__hs", "__hsi", "__spin_r", "__spin_b", "__spin_t"]) {
        const value = config.requestParams?.[field];
        if (["string", "number"].includes(typeof value) && String(value).length <= 2048) body.set(field, String(value));
      }
      if (config.revision) body.set("__rev", String(config.revision));
      const data = await request("", {
        method: "POST", signal, graphql: true, body: body.toString(),
        extraHeaders: { "X-FB-Friendly-Name": "usePolarisUnfollowMutation", "X-FB-LSD": config.lsd }
      });
      const result = data.data?.xdt_destroy_friendship || data.data?.xdt_instagram_api__v1__friendships__unfollow__update;
      if (result?.friendship_status?.following !== false || (result.id && String(result.id) !== targetId)) {
        throw new Error("Instagram did not confirm the unfollow. Check the profile before trying again.");
      }
    }
    async function profile(user, signal) {
      checkSession();
      if (!id(user.id)) throw new Error("Invalid profile account.");
      const params = new URLSearchParams({ count: "12", query: user.username, search_surface: "follow_list_page" });
      const data = await request("friendships/" + account.id + "/following/?" + params, { signal });
      let profile = data.users?.find(profile => String(profile.pk || profile.id) === user.id);
      const picture = value => photoUrl(value?.hd_profile_pic_url_info?.url || value?.profile_pic_url_hd || value?.profile_pic_url);
      // Following search can omit accounts; numeric IDs remain stable across renames.
      if (!profile || !picture(profile)) {
        const details = await request("users/" + user.id + "/info/", { signal });
        if (String(details.user?.pk || details.user?.id) !== user.id) {
          throw new Error("Instagram returned a different profile. Open the profile or refresh the scan.");
        }
        profile = details.user;
      }
      return {
        ...user, fullName: String(profile.full_name || ""),
        username: /^[a-z0-9._]{1,30}$/i.test(profile.username || "") ? profile.username.toLowerCase() : user.username,
        photoUrl: picture(profile)
      };
    }
    return { identify, bindAccount, connections, unfollow, profile, sessionAccountId: () => id(cookies("ds_user_id")) };
  }
  function compare(followers, following) {
    return [...following.values()].filter(user => !followers.has(user.id))
      .sort((a, b) => a.username.localeCompare(b.username));
  }
  const api = { createClient, compare, nativeConfig, operationId, photoUrl, refusal };
  root.FollowbackSession = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(globalThis);
