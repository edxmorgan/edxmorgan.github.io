(function () {
  "use strict";
  const Session = globalThis.FollowbackSession, Cache = globalThis.FollowbackCache;
  if (!Session?.createClient || !Cache?.nextReviewUser || !globalThis.chrome?.storage?.local) {
    alert("Reload Followback in chrome://extensions, then refresh Instagram.");
    return;
  }
  if (document.getElementById("followback-session-panel")) return;
  const host = document.createElement("div");
  host.id = "followback-session-panel";
  host.style.cssText = "position:fixed;inset:12px 12px 12px auto;width:min(420px,calc(100vw - 24px));z-index:2147483647;color-scheme:light;";
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = `
    *{box-sizing:border-box}section{height:100%;overflow:auto;background:#fff;color:#222;border:1px solid #ccc;border-radius:4px;padding:20px;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
    header,.controls,.actions{display:flex;gap:10px;align-items:center;flex-wrap:wrap}header{justify-content:space-between}h1{font-size:20px;margin:0}h2{font-size:18px;margin:12px 0 4px;font-weight:500;overflow-wrap:anywhere}p{margin:10px 0;color:#666}input{font:inherit;width:100%;padding:6px 8px;border:1px solid #bbb;border-radius:3px;margin:12px 0}button[aria-pressed=true]{background:#eee;border-color:#666}
    button{font:inherit;font-size:13px;background:#fff;color:#222;border:1px solid #bbb;border-radius:3px;padding:6px 10px;cursor:pointer}button:disabled{opacity:.45;cursor:default}button:hover{background:#f5f5f5}a{color:inherit;text-underline-offset:3px}button:focus-visible,a:focus-visible{outline:2px solid #666;outline-offset:3px}
    .review{text-align:center;margin:16px 0}.photo{width:min(260px,100%);aspect-ratio:1;margin:auto;background:#f5f5f5;display:grid;place-items:center;border-radius:4px;overflow:hidden}.photo img{width:100%;height:100%;object-fit:cover}.photo span{font-size:13px;color:#666}.actions{margin-top:14px;flex-wrap:nowrap}.actions button{flex:1;min-height:46px;font-size:15px}.actions .unfollow{color:#a02323;border-color:#d4a1a1}.message{font-size:13px;overflow-wrap:anywhere}.muted{font-size:12px;color:#666}.full-name{min-height:21px;overflow-wrap:anywhere}.tools{text-align:center;margin-top:12px}.accounts{list-style:none;padding:0;margin:0}.accounts li{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 0;border-bottom:1px solid #eee}.accounts img{width:36px;height:36px;object-fit:cover;border-radius:3px}.accounts a{flex:1;min-width:100px;overflow-wrap:anywhere}.accounts .message{flex-basis:100%}[hidden]{display:none!important}
  `;
  const make = (tag, text, parent) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (parent) parent.append(element);
    return element;
  };
  shadow.append(style);
  const panel = make("section", "", shadow);
  panel.setAttribute("role", "region");
  panel.setAttribute("aria-label", "Followback");
  const header = make("header", "", panel);
  make("h1", "Followback", header);
  make("small", "1.4.3", header);
  const close = make("button", "Close", header);
  const controls = make("div", "", panel);
  controls.className = "controls";
  const scan = make("button", "Scan my account", controls);
  const resume = make("button", "Resume scan", controls);
  resume.hidden = true;
  const stop = make("button", "Stop", controls);
  const clear = make("button", "Clear cache", controls);
  const status = make("p", "Loading local cache...", panel);
  status.className = "message";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const safety = make("p", "", panel);
  safety.className = "message";
  safety.setAttribute("role", "status");
  const verified = make("button", "I completed Instagram's check", panel);
  verified.hidden = true;
  const freshness = make("p", "", panel);
  freshness.className = "muted";
  const results = make("div", "", panel);
  results.hidden = true;
  const count = make("p", "", results);
  count.className = "muted";
  const modes = make("div", "", results);
  modes.className = "controls";
  modes.setAttribute("role", "group");
  modes.setAttribute("aria-label", "Results view");
  const reviewMode = make("button", "Review", modes);
  const listMode = make("button", "List", modes);
  const review = make("div", "", results);
  review.className = "review";
  const frame = make("div", "", review);
  frame.className = "photo";
  const image = make("img", "", frame);
  image.width = image.height = 260;
  image.referrerPolicy = "no-referrer";
  const fallback = make("span", "Loading photo...", frame);
  const nameHeading = make("h2", "", review);
  const profileLink = make("a", "", nameHeading);
  profileLink.target = "_blank";
  profileLink.rel = "noopener noreferrer";
  const fullName = make("p", "", review);
  fullName.className = "full-name";
  const message = make("p", "", review);
  message.className = "message";
  const photoRetry = make("button", "Reload photo", review);
  const actions = make("div", "", review);
  actions.className = "actions";
  const keep = make("button", "Keep", actions);
  const unfollow = make("button", "Unfollow", actions);
  unfollow.className = "unfollow";
  const finished = make("p", "All accounts reviewed.", results);
  const tools = make("div", "", results);
  tools.className = "tools";
  const revisit = make("button", "Review kept accounts", tools);
  const listView = make("div", "", results);
  const search = make("input", "", listView);
  search.type = "search";
  search.placeholder = "Search usernames";
  search.setAttribute("aria-label", "Search usernames");
  const list = make("ul", "", listView);
  list.className = "accounts";
  const pagination = make("div", "", listView);
  pagination.className = "controls";
  const previous = make("button", "Previous", pagination);
  const pageLabel = make("span", "", pagination);
  const next = make("button", "Next", pagination);
  const store = Cache.createStore(chrome.storage.local);
  let view = "review", listPage = 0;
  const newClient = () => Session.createClient({
    fetcher: fetch.bind(globalThis), cookie: () => document.cookie,
    beforeRequest: ensureAllowed, onRestriction: pauseRequests,
    native: user => Session.nativeConfig(document, async (url, options) => {
      await ensureAllowed();
      const response = await fetch(url, options);
      if ([401, 403, 429].includes(response.status)) await pauseRequests({ status: response.status, retryAfter: response.headers.get("retry-after") });
      return response;
    },
      performance.getEntriesByType("resource").map(resource => resource.name), user.username),
    claim: () => { try { return sessionStorage.getItem("www-claim-v2") || ""; } catch (_) { return ""; } }
  });
  let client = newClient(), record = null, controller = null, busy = true;
  let current = null, operation = null, photoPending = null, cooldownUntil = 0;
  let restriction = null, safetyTimer = null, reviewPhotoTimer = null;
  const photoErrors = new Map(), attemptedPhotos = new Set(), sessionRemoved = new Set();
  const accountId = client.sessionAccountId();
  function paused() { return !!restriction && (restriction.until > Date.now() || restriction.needsVerification); }
  function pauseMessage() {
    const detail = restriction?.codes?.length ? " API codes: " + restriction.codes.join(", ") + "." : "";
    const reason = restriction?.until > Date.now()
      ? "Requests paused until " + new Date(restriction.until).toLocaleString() + "."
      : ["login", "challenge"].includes(restriction?.kind)
        ? "Requests paused. Complete Instagram's login or security check."
        : "Requests paused after a refused or unconfirmed request. A security challenge was not confirmed. Check Instagram before continuing.";
    return reason + detail + " Cached results and Keep remain available.";
  }
  async function ensureAllowed() {
    checkAccount();
    if (!host.isConnected) throw new DOMException("Panel closed.", "AbortError");
    restriction = await store.restriction(accountId);
    if (paused()) {
      render();
      const error = new Error(pauseMessage());
      error.code = "FOLLOWBACK_PAUSED";
      throw error;
    }
  }
  async function pauseRequests({ status: code, retryAfter, kind = code === 429 ? "rate_limit" : code === 401 ? "login" : "access_denied", codes = [] }) {
    const seconds = Number(retryAfter);
    const headerTime = retryAfter ? (Number.isFinite(seconds) ? Date.now() + Math.max(0, seconds) * 1000 : Date.parse(retryAfter)) : 0;
    const cooldown = kind === "rate_limit" || kind === "action_block";
    restriction = { until: cooldown ? Math.max(Date.now() + 3600000, headerTime || 0) : Date.now(), needsVerification: !cooldown, kind, codes };
    await store.restrict(accountId, restriction);
    restriction = await store.restriction(accountId);
    render();
  }
  function checkAccount() {
    if (!accountId || client.sessionAccountId() !== accountId) throw new Error("Instagram account changed or logged out. Close and reopen Followback.");
  }
  async function locked(work) {
    checkAccount();
    return navigator.locks.request("followback-" + accountId, { ifAvailable: true }, lock => {
      if (!lock) throw new Error("Followback is working in another tab. Stop that scan first.");
      return work();
    });
  }
  function mergeRemoved() {
    if (record?.snapshot) record.snapshot.removedIds = [...new Set([...(record.snapshot.removedIds || []), ...sessionRemoved])];
  }
  function settle() {
    busy = false;
    cooldownUntil = Date.now() + 650;
    render();
    setTimeout(() => { if (host.isConnected) render(); }, 660);
  }
  function render() {
    clearTimeout(reviewPhotoTimer);
    if (restriction && !paused()) { restriction = null; client = newClient(); }
    scan.disabled = resume.disabled = clear.disabled = busy || !record || !!photoPending;
    scan.disabled ||= paused(); resume.disabled ||= paused();
    safety.textContent = paused() ? pauseMessage() : "";
    safety.hidden = !paused();
    verified.hidden = !restriction?.needsVerification;
    verified.textContent = ["login", "challenge"].includes(restriction?.kind) ? "I completed Instagram's check" : "I checked Instagram";
    verified.disabled = busy || !!photoPending || restriction?.until > Date.now();
    clearTimeout(safetyTimer);
    if (restriction?.until > Date.now()) safetyTimer = setTimeout(() => { if (host.isConnected) render(); }, Math.min(2147483647, restriction.until - Date.now() + 50));
    stop.disabled = (!busy && !photoPending) || !controller;
    scan.textContent = record?.snapshot || record?.pending ? "Refresh from start" : "Scan my account";
    resume.hidden = !store.resumable(record?.pending);
    results.hidden = !record?.snapshot;
    if (!record?.snapshot) { freshness.textContent = ""; current = null; return; }
    mergeRemoved();
    const snapshot = record.snapshot;
    const queue = Cache.prepareReview(snapshot);
    current = Cache.nextReviewUser(snapshot);
    const removed = new Set(snapshot.removedIds);
    const kept = new Set(queue.keptIds.filter(id => !removed.has(id)));
    const remaining = snapshot.users.filter(user => !removed.has(user.id) && !kept.has(user.id)).length;
    count.textContent = remaining + " remaining · " + kept.size + " kept · " + removed.size + " unfollowed";
    freshness.textContent = "Scan: " + new Date(snapshot.completedAt).toLocaleString() + ". Saved in this browser.";
    reviewMode.disabled = listMode.disabled = busy || !!photoPending;
    reviewMode.setAttribute("aria-pressed", String(view === "review"));
    listMode.setAttribute("aria-pressed", String(view === "list"));
    review.hidden = view !== "review" || !current;
    finished.hidden = view !== "review" || !!current;
    tools.hidden = view !== "review";
    listView.hidden = view !== "list";
    revisit.hidden = !kept.size;
    revisit.disabled = busy || !!photoPending;
    if (view === "list") {
      const query = search.value.trim().replace(/^@/, "").toLowerCase();
      const filtered = snapshot.users.filter(user => user.username.includes(query));
      const pages = Math.max(1, Math.ceil(filtered.length / 25));
      listPage = Math.min(listPage, pages - 1);
      list.replaceChildren();
      const visible = filtered.slice(listPage * 25, (listPage + 1) * 25);
      for (const user of visible) {
        const row = make("li", "", list);
        const url = Session.photoUrl(user.photoUrl);
        const avatar = make("span", user.username.charAt(0).toUpperCase(), row);
        avatar.style.cssText = "width:36px;height:36px;flex-shrink:0;display:grid;place-items:center;background:#f5f5f5;border-radius:3px;font-size:13px;color:#666;overflow:hidden";
        avatar.setAttribute("aria-label", "Profile picture of @" + user.username);
        if (url && !photoErrors.has(user.id)) {
          avatar.textContent = "";
          const thumbnail = make("img", "", avatar);
          thumbnail.src = url; thumbnail.alt = ""; thumbnail.referrerPolicy = "no-referrer";
          thumbnail.onerror = () => {
            avatar.textContent = user.username.charAt(0).toUpperCase();
            if (!photoErrors.has(user.id)) {
              photoErrors.set(user.id, "Photo unavailable.");
              if (host.isConnected) render();
            }
          };
        }
        const link = make("a", "@" + user.username, row);
        link.href = "https://www.instagram.com/" + encodeURIComponent(user.username) + "/";
        link.target = "_blank"; link.rel = "noopener noreferrer";
        if (kept.has(user.id)) make("small", "Kept", row);
        const pending = busy && operation?.id === user.id && operation.pending;
        const action = make("button", removed.has(user.id) ? "Unfollowed" : pending ? "Unfollowing..." : "Unfollow", row);
        action.disabled = busy || !!photoPending || removed.has(user.id) || Date.now() < cooldownUntil;
        action.disabled ||= paused();
        action.addEventListener("click", () => decide("unfollow", user));
        if (!url || photoErrors.has(user.id)) {
          const reload = make("button", "Load photo", row);
          reload.disabled = busy || !!photoPending || paused();
          reload.addEventListener("click", () => loadPhoto(user));
          if (photoErrors.has(user.id)) {
            const note = make("span", photoErrors.get(user.id), row);
            note.className = "message";
          }
        }
        if (operation?.id === user.id) {
          const note = make("span", operation.message, row);
          note.className = "message"; note.setAttribute("role", operation.error ? "alert" : "status");
        }
      }
      if (!filtered.length) make("li", "No matching usernames.", list);
      pageLabel.textContent = (listPage + 1) + " / " + pages;
      previous.disabled = listPage === 0;
      next.disabled = listPage + 1 >= pages;
      return;
    }
    if (!current) return;
    const user = current;
    profileLink.textContent = "@" + user.username;
    profileLink.href = "https://www.instagram.com/" + encodeURIComponent(user.username) + "/";
    fullName.textContent = user.fullName || "";
    image.alt = "Profile picture of @" + user.username;
    const url = Session.photoUrl(user.photoUrl);
    if (image.dataset.account !== user.id || image.getAttribute("src") !== url) {
      image.dataset.account = user.id;
      image.hidden = true;
      fallback.hidden = false;
      fallback.textContent = url ? "Loading photo..." : "Photo unavailable";
      image.onload = () => {
        if (current?.id !== user.id) return;
        photoErrors.delete(user.id);
        image.hidden = false; fallback.hidden = true;
        photoRetry.hidden = true;
      };
      image.onerror = () => {
        if (current?.id !== user.id) return;
        photoErrors.set(user.id, "Photo unavailable. Reload it or open the profile.");
        image.hidden = true; fallback.hidden = false;
        fallback.textContent = "Photo unavailable";
        if (host.isConnected) render();
      };
      if (url) image.src = url; else image.removeAttribute("src");
    }
    const isLoading = photoPending === user.id;
    keep.disabled = unfollow.disabled = busy || !!photoPending || Date.now() < cooldownUntil;
    unfollow.disabled ||= paused();
    unfollow.textContent = busy && operation?.id === user.id && operation.pending ? "Unfollowing..." : "Unfollow";
    message.textContent = operation?.id === user.id ? operation.message : isLoading ? "Loading profile..." : photoErrors.get(user.id) || "";
    message.setAttribute("role", operation?.id === user.id && operation.error ? "alert" : "status");
    photoRetry.hidden = !!url && !photoErrors.has(user.id);
    photoRetry.disabled = busy || !!photoPending || paused();
    if ((!url || photoErrors.has(user.id)) && !attemptedPhotos.has(user.id) && !busy && !photoPending && !paused()) {
      fallback.textContent = "Loading photo...";
      photoRetry.hidden = true;
      reviewPhotoTimer = setTimeout(() => {
        if (view === "review" && current?.id === user.id) loadPhoto(user);
      }, 250);
    }
  }
  async function loadPhoto(user) {
    if (busy || photoPending || paused() || !host.isConnected || (view === "review" && current?.id !== user.id)) return;
    photoPending = user.id;
    attemptedPhotos.add(user.id);
    controller = new AbortController();
    photoErrors.delete(user.id);
    if (image.dataset.account === user.id) image.removeAttribute("src");
    render();
    try {
      await locked(async () => {
        client.bindAccount(accountId);
        const details = await client.profile(user, controller.signal);
        if (!details.photoUrl) throw new Error("No profile picture is available. Open the profile to check.");
        record = await store.load(accountId);
        const saved = record.snapshot?.users.find(item => item.id === user.id);
        if (saved) {
          photoErrors.delete(user.id);
          Object.assign(saved, details);
          mergeRemoved();
          await store.save(record);
        }
      });
    } catch (error) {
      photoErrors.set(user.id, error.message);
      if (/restricted|Requests stopped|login|account changed|logged out|HTTP|fetch|network/i.test(error.message)) {
        status.textContent = error.message;
      }
    }
    finally { photoPending = null; controller = null; if (host.isConnected) render(); }
  }
  async function decide(kind, selected = current) {
    if (busy || photoPending || !selected || Date.now() < cooldownUntil || (kind === "unfollow" && paused())) return;
    const user = selected, fromReview = view === "review";
    busy = true;
    operation = { id: user.id, pending: true, message: kind === "keep" ? "Saving..." : "Preparing Instagram's native unfollow request..." };
    render();
    try {
      await locked(async () => {
        record = await store.load(accountId);
        mergeRemoved();
        if (!record.snapshot?.users.some(item => item.id === user.id) ||
            record.snapshot.removedIds.includes(user.id) ||
            (fromReview && Cache.nextReviewUser(record.snapshot)?.id !== user.id)) {
          throw new Error("The review changed in another tab. Review this account again.");
        }
        if (kind === "keep") {
          record.snapshot.review.keptIds.push(user.id);
          try { await store.save(record); }
          catch (error) {
            record.snapshot.review.keptIds = record.snapshot.review.keptIds.filter(id => id !== user.id);
            throw error;
          }
          status.textContent = "Kept @" + user.username + ".";
        } else {
          client.bindAccount(accountId);
          await client.unfollow(user);
          sessionRemoved.add(user.id);
          mergeRemoved();
          status.textContent = "Unfollowed @" + user.username + ".";
          try { await store.save(record); }
          catch (_) { status.textContent += " Could not save the cache; check this profile before retrying."; }
        }
        operation = null;
      });
    } catch (error) {
      operation = { id: user.id, error: true, message: error.message };
      status.textContent = error.message;
    } finally { settle(); }
  }
  async function run(shouldResume) {
    if (busy || photoPending || paused()) return;
    busy = true;
    operation = null;
    controller = new AbortController();
    render();
    try {
      await locked(async () => {
        record = await store.load(accountId);
        if (shouldResume && !store.resumable(record.pending)) throw new Error("The paused scan expired. Start a fresh scan.");
        client = newClient();
        const account = await client.identify(controller.signal);
        checkAccount();
        if (!shouldResume) {
          record.pending = { startedAt: Date.now(), followers: null, following: null };
          await store.save(record);
        }
        const pending = record.pending;
        const progress = (kind, size) => { status.textContent = "Reading " + kind + ": " + size + " accounts. Progress saved."; };
        status.textContent = shouldResume ? "Resuming saved scan..." : "Starting a fresh scan...";
        const read = (kind, requiredIds) => client.connections(kind, controller.signal, progress, {
          checkpoint: pending[kind],
          requiredIds,
          onCheckpoint: async checkpoint => { checkAccount(); pending[kind] = checkpoint; await store.save(record); }
        });
        const following = await read("following");
        const followers = following.size ? await read("followers", new Set(following.keys())) : new Map();
        if (controller.signal.aborted) throw new DOMException("Stopped.", "AbortError");
        record.snapshot = {
          users: Session.compare(followers, following), removedIds: [],
          followersCount: pending.followers?.done ? followers.size : null, followingCount: following.size,
          emptyFollowingVerified: following.size === 0,
          startedAt: pending.startedAt, completedAt: Date.now()
        };
        Cache.prepareReview(record.snapshot);
        record.pending = null;
        await store.save(record);
        photoErrors.clear();
        attemptedPhotos.clear();
        status.textContent = (account.username ? "@" + account.username : "Your signed-in account") + " · Compared " + following.size + " followed accounts.";
      });
    } catch (error) {
      status.textContent = error.name === "AbortError" ? "Scan paused. Resume uses the last saved page." : error.message;
      if (record?.pending) status.textContent += " Progress saved for 24 hours.";
    } finally { busy = false; controller = null; render(); }
  }
  scan.addEventListener("click", () => run(false));
  resume.addEventListener("click", () => run(true));
  stop.addEventListener("click", () => controller?.abort());
  keep.addEventListener("click", () => decide("keep"));
  unfollow.addEventListener("click", () => decide("unfollow"));
  async function setView(value) {
    if (busy || photoPending) return;
    busy = true; render();
    try {
      await locked(async () => {
        record = await store.load(accountId); mergeRemoved();
        record.view = value;
        await store.save(record);
        view = value;
      });
    } catch (error) { status.textContent = error.message; }
    finally { busy = false; render(); }
  }
  reviewMode.addEventListener("click", () => setView("review"));
  listMode.addEventListener("click", () => setView("list"));
  search.addEventListener("input", () => { listPage = 0; render(); });
  previous.addEventListener("click", () => { listPage--; render(); });
  next.addEventListener("click", () => { listPage++; render(); });
  photoRetry.addEventListener("click", () => { if (current) loadPhoto(current); });
  revisit.addEventListener("click", async () => {
    if (busy || photoPending) return;
    busy = true; render();
    try {
      await locked(async () => {
        record = await store.load(accountId); mergeRemoved();
        record.snapshot.review = null;
        Cache.prepareReview(record.snapshot);
        await store.save(record);
        operation = null;
        status.textContent = "Kept accounts are back in the review queue.";
      });
    } catch (error) { status.textContent = error.message; }
    finally { settle(); }
  });
  clear.addEventListener("click", async () => {
    if (busy || photoPending) return;
    busy = true; render();
    try {
      await locked(async () => {
        await store.clear(accountId);
        record = { version: 1, accountId, snapshot: null, pending: null };
        sessionRemoved.clear();
        attemptedPhotos.clear(); photoErrors.clear();
        status.textContent = "This account's cached results and saved scan are cleared.";
      });
    } catch (error) { status.textContent = error.message; }
    finally { busy = false; render(); }
  });
  verified.addEventListener("click", async () => {
    if (busy || photoPending || restriction?.until > Date.now()) return;
    busy = true; render();
    try {
      await locked(async () => {
        const saved = await store.restriction(accountId);
        if (saved?.until > Date.now()) { restriction = saved; return; }
        await store.clearRestriction(accountId);
        restriction = null; client = newClient();
        status.textContent = "Ready. Resume when you choose.";
      });
    } catch (error) { status.textContent = error.message; }
    finally { busy = false; render(); }
  });
  close.addEventListener("click", () => { controller?.abort(); clearTimeout(safetyTimer); clearTimeout(reviewPhotoTimer); host.remove(); });
  document.documentElement.append(host);
  render();
  (async () => {
    try {
      await locked(async () => {
        record = await store.load(accountId);
        restriction = await store.restriction(accountId);
        view = record.view === "list" ? "list" : "review";
        if (record.snapshot) { Cache.prepareReview(record.snapshot); await store.save(record); }
      });
      checkAccount();
      status.textContent = record.snapshot ? "Reviewing cached results." : "Scan your account to compare connections.";
      if (record.pending) status.textContent += " A paused scan is available.";
    } catch (error) { status.textContent = error.message; }
    finally { busy = false; render(); }
  })();
})();
