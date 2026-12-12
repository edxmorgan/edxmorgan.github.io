(function (root) {
  "use strict";
  const CACHE_AGE = 24 * 60 * 60 * 1000;
  const RESUME_AGE = 24 * 60 * 60 * 1000;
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
      const unverifiedEmpty = record.snapshot?.followingCount === 0 && record.snapshot.emptyFollowingVerified !== true;
      const snapshot = !unverifiedEmpty && fresh(record.snapshot?.completedAt, CACHE_AGE) ? record.snapshot : null;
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
      async restriction(accountId) {
        const name = "followback.safety." + key(accountId).slice(PREFIX.length);
        return serialized(async () => {
          const data = await storage.get(name);
          const value = data[name];
          return value && Number.isFinite(value.until) && (value.until > now() || value.needsVerification)
            ? value : null;
        });
      },
      async restrict(accountId, value) {
        const name = "followback.safety." + key(accountId).slice(PREFIX.length);
        await serialized(async () => {
          const data = await storage.get(name);
          const previous = data[name];
          await storage.set({ [name]: {
            until: Math.max(previous?.until || 0, value.until),
            needsVerification: !!(previous?.needsVerification || value.needsVerification),
            kind: previous?.needsVerification ? previous.kind || "unknown" : value.kind || "unknown",
            codes: previous?.needsVerification ? previous.codes || [] : value.codes || []
          } });
        });
      },
      async clearRestriction(accountId) {
        await serialized(() => storage.remove("followback.safety." + key(accountId).slice(PREFIX.length)));
      },
      resumable: pending => fresh(pending?.startedAt, RESUME_AGE)
    };
  }
  function prepareReview(snapshot, random = Math.random) {
    const valid = new Set(snapshot.users.map(user => user.id));
    const previous = snapshot.review || {};
    const order = [...new Set(previous.order || [])].filter(id => valid.has(id));
    const known = new Set(order);
    const added = snapshot.users.map(user => user.id).filter(id => !known.has(id));
    for (let i = added.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [added[i], added[j]] = [added[j], added[i]];
    }
    snapshot.review = {
      order: order.concat(added),
      keptIds: [...new Set(previous.keptIds || [])].filter(id => valid.has(id))
    };
    return snapshot.review;
  }
  function nextReviewUser(snapshot) {
    if (!snapshot) return null;
    const review = prepareReview(snapshot);
    const decided = new Set([...review.keptIds, ...(snapshot.removedIds || [])]);
    const id = review.order.find(id => !decided.has(id));
    return snapshot.users.find(user => user.id === id) || null;
  }
  const api = { createStore, CACHE_AGE, RESUME_AGE, prepareReview, nextReviewUser };
  root.FollowbackCache = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(globalThis);
