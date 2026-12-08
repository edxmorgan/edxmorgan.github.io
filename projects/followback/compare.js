(function (root) {
  "use strict";
  function username(value) {
    if (typeof value !== "string") return null;
    const name = value.trim().replace(/^@/, "").toLowerCase();
    return /^[a-z0-9._]{1,30}$/.test(name) ? name : null;
  }
  function parse(data, kind) {
    let entries;
    if (kind === "followers") {
      entries = Array.isArray(data) ? data : data?.relationships_followers;
    } else {
      entries = data?.relationships_following;
    }
    if (!Array.isArray(entries)) throw new Error("This is not a recognized " + kind + " JSON export.");
    const names = new Set();
    for (const entry of entries) {
      const values = Array.isArray(entry?.string_list_data) ? entry.string_list_data : [];
      const value = values.map(item => username(item?.value)).find(Boolean);
      const title = username(entry?.title);
      let linkName = null;
      for (const item of values) {
        try {
          const url = new URL(item.href);
          if (url.protocol === "https:" && /^(www\.)?instagram\.com$/.test(url.hostname)) {
            const parts = url.pathname.split("/").filter(Boolean);
            linkName = username(parts[0] === "_u" ? parts[1] : parts[0]);
            if (linkName) break;
          }
        } catch (_) { /* Some exports omit profile URLs. */ }
      }
      const name = value || title || linkName;
      if (!name) throw new Error("An account entry has no valid username. Check the export files.");
      names.add(name);
    }
    return names;
  }
  function difference(followers, following) {
    return [...following].filter(name => !followers.has(name)).sort();
  }
  const api = { parse, difference };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Followback = api;
})(globalThis);
