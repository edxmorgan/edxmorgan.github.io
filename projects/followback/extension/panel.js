(function () {
  "use strict";
  if (document.getElementById("followback-session-panel")) return;
  const host = document.createElement("div");
  host.id = "followback-session-panel";
  host.style.cssText = "position:fixed;inset:12px 12px 12px auto;width:min(420px,calc(100vw - 24px));z-index:2147483647;color-scheme:light;";
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = `
    *{box-sizing:border-box}section{height:100%;overflow:auto;background:#fff;color:#222;border:1px solid #ccc;border-radius:4px;padding:20px;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
    header,.controls,.filters,li,.pager{display:flex;gap:10px;align-items:center;flex-wrap:wrap}header{justify-content:space-between}h1{font-size:20px;margin:0}p{margin:12px 0;color:#666}
    button,input{font:inherit;font-size:13px;background:#fff;color:#222;border:1px solid #bbb;border-radius:3px;padding:5px 8px}button{cursor:pointer}button:disabled{opacity:.45;cursor:default}button:hover{background:#f5f5f5}input{width:100%;margin:10px 0}a{color:inherit;text-underline-offset:3px}button:focus-visible,input:focus-visible,a:focus-visible{outline:2px solid #666;outline-offset:3px}
    ul{list-style:none;padding:0;margin:12px 0}li{padding:10px 0;border-bottom:1px solid #eee}li a{flex:1;min-width:150px;overflow-wrap:anywhere}.pager{font-size:12px}small{font-size:12px;color:#666}[hidden]{display:none!important}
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
  make("small", "1.0.1", header);
  const close = make("button", "Close", header);
  make("p", "Uses your active Instagram session. Account lists stay in this tab.", panel);
  const controls = make("div", "", panel);
  controls.className = "controls";
  const scan = make("button", "Scan my account", controls);
  const stop = make("button", "Stop", controls);
  stop.disabled = true;
  const status = make("p", "Scan your followers and following to compare.", panel);
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const results = make("div", "", panel);
  results.hidden = true;
  const count = make("p", "", results);
  make("small", "Each Unfollow asks for confirmation and changes your Instagram account. Instagram may restrict requests; no automatic retries or bulk actions.", results);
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
  let controller = null, users = [], page = 0, busy = false, client = null;
  const removed = new Set();
  const PAGE_SIZE = 25;
  function render() {
    const query = search.value.trim().replace(/^@/, "").toLowerCase();
    const filtered = users.filter(user => user.username.includes(query));
    const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    page = Math.min(page, pages - 1);
    list.replaceChildren();
    for (const user of filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)) {
      const row = make("li", "", list);
      const link = make("a", "@" + user.username, row);
      link.href = "https://www.instagram.com/" + encodeURIComponent(user.username) + "/";
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      const button = make("button", removed.has(user.id) ? "Unfollowed" : "Unfollow", row);
      button.disabled = busy || removed.has(user.id);
      button.addEventListener("click", async () => {
        if (busy || !confirm("Unfollow @" + user.username + " on Instagram?")) return;
        busy = true;
        scan.disabled = true;
        render();
        try {
          await client.unfollow(user);
          removed.add(user.id);
          status.textContent = "Unfollowed @" + user.username + ".";
        } catch (error) {
          status.textContent = error.message;
        } finally {
          busy = false;
          scan.disabled = false;
          render();
        }
      });
    }
    if (!filtered.length) make("li", users.length ? "No matching usernames." : "Everyone you follow appears in your followers list.", list);
    count.textContent = users.length + " not following back · " + removed.size + " unfollowed";
    pageLabel.textContent = (page + 1) + " / " + pages;
    previous.disabled = page === 0;
    next.disabled = page + 1 >= pages;
  }
  scan.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    scan.disabled = true;
    stop.disabled = false;
    results.hidden = true;
    users = [];
    removed.clear();
    controller = new AbortController();
    client = FollowbackSession.createClient({ fetcher: fetch.bind(globalThis), cookie: () => document.cookie });
    const progress = (kind, size) => { status.textContent = "Reading " + kind + ": " + size + " accounts..."; };
    try {
      const account = await client.identify(controller.signal);
      const label = account.username ? "@" + account.username : "Your signed-in account";
      status.textContent = "Scanning " + label + "...";
      const followers = await client.connections("followers", controller.signal, progress);
      const following = await client.connections("following", controller.signal, progress);
      users = FollowbackSession.compare(followers, following);
      page = 0;
      search.value = "";
      results.hidden = false;
      status.textContent = label + " · " + followers.size + " followers · " + following.size + " following. Results reflect this scan.";
      render();
    } catch (error) {
      status.textContent = error.name === "AbortError" ? "Scan stopped. No partial comparison is shown." : error.message;
    } finally {
      busy = false;
      scan.disabled = false;
      stop.disabled = true;
      render();
    }
  });
  stop.addEventListener("click", () => controller?.abort());
  close.addEventListener("click", () => { controller?.abort(); host.remove(); });
  search.addEventListener("input", () => { page = 0; render(); });
  previous.addEventListener("click", () => { page--; render(); });
  next.addEventListener("click", () => { page++; render(); });
  document.documentElement.append(host);
})();
