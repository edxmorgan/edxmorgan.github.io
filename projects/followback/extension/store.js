(function (root) {
  "use strict";
  const CACHE_AGE = 24 * 60 * 60 * 1000;
  const RESUME_AGE = 60 * 60 * 1000;
  const PREFIX = "followback.v1.";
  function createStore(storage, now = Date.now) {
    const serialized = operation => root.navigator?.locks
      ? root.navigator.locks.request("followback-cache-storage", operation)
      : operation();
    const key = accountId => {
      if (!/^\d+$/.test(accountId)) throw new Error("Invalid cache account.");
      return PREFIX + accountId;
    };
    const fresh = (date, age) => Number.isFinite(date) && date <= now() && now() - date < age;
    const clean = record => {
      if (!record || record.version !== 1) return null;
      const snapshot = fresh(record.snapshot?.completedAt, CACHE_AGE) ? record.snapshot : null;
      const pending = fresh(record.pending?.startedAt, RESUME_AGE) ? record.pending : null;
      return snapshot || pending ? { ...record, snapshot, pending } : null;
    };
    return {
      async load(accountId) {
        return serialized(async () => {
          const wanted = key(accountId);
          const all = await storage.get(null);
          let result = null;
          for (const [name, value] of Object.entries(all)) {
            if (!name.startsWith(PREFIX)) continue;
            const record = clean(value);
            if (!record || name !== PREFIX + record.accountId) await storage.remove(name);
            else {
              if (JSON.stringify(record) !== JSON.stringify(value)) await storage.set({ [name]: record });
              if (name === wanted) result = record;
            }
          }
          return result || { version: 1, accountId, snapshot: null, pending: null };
        });
      },
      async save(record) {
        await serialized(() => storage.set({ [key(record.accountId)]: { ...record, version: 1 } }));
      },
      async clear(accountId) { await serialized(() => storage.remove(key(accountId))); },
      resumable: pending => fresh(pending?.startedAt, RESUME_AGE)
    };
  }
  const api = { createStore, CACHE_AGE, RESUME_AGE };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FollowbackCache = api;
})(globalThis);
