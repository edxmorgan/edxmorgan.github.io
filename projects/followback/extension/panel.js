(function () {
  "use strict";
  if (!globalThis.FollowbackSession?.createClient || !globalThis.FollowbackCache?.createStore ||
      !globalThis.chrome?.storage?.local) {
    alert("Followback needs an extension reload. Open chrome://extensions, click Reload on Followback, then refresh Instagram. Approve the storage permission if prompted.");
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
    header,.controls,li,.pager{display:flex;gap:10px;align-items:center;flex-wrap:wrap}header{justify-content:space-between}h1{font-size:20px;margin:0}p{margin:12px 0;color:#666}
    button,input{font:inherit;font-size:13px;background:#fff;color:#222;border:1px solid #bbb;border-radius:3px;padding:5px 8px}button{cursor:pointer}button:disabled{opacity:.45;cursor:default}button:hover{background:#f5f5f5}input{width:100%;margin:10px 0}a{color:inherit;text-underline-offset:3px}button:focus-visible,input:focus-visible,a:focus-visible{outline:2px solid #666;outline-offset:3px}
    ul{list-style:none;padding:0;margin:12px 0}li{padding:10px 0;border-bottom:1px solid #eee}li a{flex:1;min-width:150px;overflow-wrap:anywhere}.row-status{flex-basis:100%;font-size:12px;color:#666}.pager{font-size:12px}small{font-size:12px;color:#666}[hidden]{display:none!important}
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
  make("small", "1.2.0", header);
  const close = make("button", "Close", header);
  make("p", "Connection lists are cached locally in this browser for up to 24 hours. No passwords or login cookies are stored.", panel);
  const controls = make("div", "", panel);
  controls.className = "controls";
  const scan = make("button", "Scan my account", controls);
  const resume = make("button", "Resume scan", controls);
  resume.hidden = true;
  const stop = make("button", "Stop", controls);
  const clear = make("button", "Clear cache", controls);
  const status = make("p", "Loading local cache...", panel);
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const freshness = make("p", "", panel);
  const results = make("div", "", panel);
  results.hidden = true;
  const count = make("p", "", results);
  make("small", "Cached results are a snapshot. Clicking Unfollow changes your Instagram account immediately.", results);
  const search = make("input", "", results);
  search.type = "search";
  search.placeholder = "Search usernames";
  search.setAttribute("aria-label", "Search usernames");
  const list = make("ul", "", results);
  const pager = make("div", "", results);
  pager.className = "pager";
  const previous = make("button", "Previous", pager);
  const pageLabel = make("span", "", pager);
  const next = make("button", "Next", pager);
  const store = globalThis.FollowbackCache.createStore(chrome.storage.local);
  const newClient = () => globalThis.FollowbackSession.createClient({
    fetcher: fetch.bind(globalThis), cookie: () => document.cookie,
    native: () => globalThis.FollowbackSession.nativeConfig(document, fetch.bind(globalThis),
      performance.getEntriesByType("resource").map(resource => resource.name)),
    claim: () => { try { return sessionStorage.getItem("www-claim-v2") || ""; } catch (_) { return ""; } }
  });
  let client = newClient(), record = null, controller = null, page = 0, busy = true, operation = null;
  const accountId = client.sessionAccountId();
  const PAGE_SIZE = 25;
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
  function render() {
    scan.disabled = resume.disabled = clear.disabled = busy || !record;
    stop.disabled = !busy || !controller;
    scan.textContent = record?.snapshot || record?.pending ? "Refresh from start" : "Scan my account";
    resume.hidden = !store.resumable(record?.pending);
    results.hidden = !record?.snapshot;
    if (!record?.snapshot) { freshness.textContent = ""; return; }
    const snapshot = record.snapshot;
    freshness.textContent = "Cached scan: " + new Date(snapshot.completedAt).toLocaleString() + ". Refresh to check changes.";
    const removed = new Set(snapshot.removedIds);
    const query = search.value.trim().replace(/^@/, "").toLowerCase();
    const filtered = snapshot.users.filter(user => user.username.includes(query));
    const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    page = Math.min(page, pages - 1);
    list.replaceChildren();
    for (const user of filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)) {
      const row = make("li", "", list);
      const link = make("a", "@" + user.username, row);
      link.href = "https://www.instagram.com/" + encodeURIComponent(user.username) + "/";
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      const pending = operation?.id === user.id && operation.pending;
      const button = make("button", removed.has(user.id) ? "Unfollowed" : pending ? "Unfollowing..." : "Unfollow", row);
      button.disabled = busy || removed.has(user.id);
      button.addEventListener("click", () => unfollow(user));
      if (operation?.id === user.id) {
        const message = make("span", operation.message, row);
        message.className = "row-status";
        message.setAttribute("role", operation.error ? "alert" : "status");
      }
    }
    if (!filtered.length) make("li", snapshot.users.length ? "No matching usernames." : "Everyone you follow appears in this followers snapshot.", list);
    count.textContent = snapshot.users.length + " not following back · " + removed.size + " unfollowed";
    pageLabel.textContent = (page + 1) + " / " + pages;
    previous.disabled = page === 0;
    next.disabled = page + 1 >= pages;
  }
  async function unfollow(user) {
    if (busy) return;
    busy = true;
    operation = { id: user.id, pending: true, message: "Preparing Instagram's native unfollow request..." };
    render();
    try {
      await locked(async () => {
        record = await store.load(accountId);
        if (!record.snapshot?.users.some(item => item.id === user.id)) throw new Error("This snapshot changed. Review the latest list.");
        if (record.snapshot.removedIds.includes(user.id)) throw new Error("Already unfollowed in this cache.");
        client.bindAccount(accountId);
        await client.unfollow(user);
        record.snapshot.removedIds.push(user.id);
        operation = { id: user.id, message: "Instagram confirmed this unfollow." };
        status.textContent = "Unfollowed @" + user.username + ".";
        try { await store.save(record); }
        catch (_) { status.textContent += " Could not save this action to the cache. Check the profile before retrying."; }
      });
    } catch (error) {
      operation = { id: user.id, error: true, message: error.message };
      status.textContent = error.message;
    }
    finally { busy = false; render(); }
  }
  async function run(shouldResume) {
    if (busy) return;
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
        const label = account.username ? "@" + account.username : "Your signed-in account";
        const progress = (kind, size) => { status.textContent = "Reading " + kind + ": " + size + " accounts. Progress saved."; };
        status.textContent = shouldResume ? "Resuming saved scan..." : "Starting a fresh scan...";
        const read = kind => client.connections(kind, controller.signal, progress, {
          checkpoint: pending[kind],
          onCheckpoint: async checkpoint => {
            checkAccount();
            pending[kind] = checkpoint;
            await store.save(record);
          }
        });
        const followers = await read("followers");
        const following = await read("following");
        if (controller.signal.aborted) throw new DOMException("Stopped.", "AbortError");
        record.snapshot = {
          users: FollowbackSession.compare(followers, following), removedIds: [],
          followersCount: followers.size, followingCount: following.size,
          startedAt: pending.startedAt, completedAt: Date.now()
        };
        record.pending = null;
        await store.save(record);
        page = 0;
        search.value = "";
        status.textContent = label + " · " + followers.size + " followers · " + following.size + " following. Scan saved.";
      });
    } catch (error) {
      status.textContent = error.name === "AbortError" ? "Scan paused. Resume uses the last saved page." : error.message;
      if (record?.pending) status.textContent += " Saved progress can be resumed for one hour.";
    } finally { busy = false; controller = null; render(); }
  }
  scan.addEventListener("click", () => run(false));
  resume.addEventListener("click", () => run(true));
  stop.addEventListener("click", () => controller?.abort());
  clear.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    render();
    try {
      await locked(async () => {
        await store.clear(accountId);
        record = { version: 1, accountId, snapshot: null, pending: null };
        list.replaceChildren();
        status.textContent = "This account's cached results and saved scan are cleared.";
      });
    } catch (error) { status.textContent = error.message; }
    finally { busy = false; render(); }
  });
  close.addEventListener("click", () => { controller?.abort(); host.remove(); });
  search.addEventListener("input", () => { page = 0; render(); });
  previous.addEventListener("click", () => { page--; render(); });
  next.addEventListener("click", () => { page++; render(); });
  document.documentElement.append(host);
  render();
  (async () => {
    try {
      checkAccount();
      record = await store.load(accountId);
      checkAccount();
      status.textContent = record.snapshot ? "Loaded cached results without contacting Instagram." : "Scan your account to compare connections.";
      if (record.pending) status.textContent += " A paused scan is available.";
    } catch (error) { status.textContent = error.message; }
    finally { busy = false; render(); }
  })();
})();
