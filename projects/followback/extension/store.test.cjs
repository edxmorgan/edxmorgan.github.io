const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createStore, CACHE_AGE, RESUME_AGE } = require("./store.js");
function fixture() {
  let now = 10 * CACHE_AGE;
  const data = {};
  const storage = {
    async get() { return structuredClone(data); },
    async set(values) { Object.assign(data, structuredClone(values)); },
    async remove(key) { delete data[key]; }
  };
  return { store: createStore(storage, () => now), data, now: () => now, advance: ms => { now += ms; } };
}
test("caches separate accounts and clears only the selected account", async () => {
  const f = fixture();
  for (const accountId of ["100", "200"]) await f.store.save({
    accountId, snapshot: { completedAt: f.now(), users: [], removedIds: ["1"] }, pending: null
  });
  assert.equal((await f.store.load("100")).accountId, "100");
  assert.deepEqual((await f.store.load("200")).snapshot.removedIds, ["1"]);
  await f.store.clear("100");
  assert.equal((await f.store.load("100")).snapshot, null);
  assert((await f.store.load("200")).snapshot);
});
test("expires paused scans after one hour, preserving completed results", async () => {
  const f = fixture();
  await f.store.save({ accountId: "100", snapshot: { completedAt: f.now() }, pending: { startedAt: f.now() } });
  f.advance(RESUME_AGE);
  const loaded = await f.store.load("100");
  assert.equal(loaded.pending, null);
  assert(loaded.snapshot);
  assert.equal(f.data["followback.v1.100"].pending, null);
});
test("purges expired results for every account", async () => {
  const f = fixture();
  await f.store.save({ accountId: "100", snapshot: { completedAt: f.now() }, pending: null });
  await f.store.save({ accountId: "200", snapshot: { completedAt: f.now() }, pending: null });
  f.advance(CACHE_AGE);
  assert.equal((await f.store.load("100")).snapshot, null);
  assert.deepEqual(f.data, {});
});
test("discards unknown cache versions and wrong account keys", async () => {
  const f = fixture();
  f.data["followback.v1.100"] = { version: 9, accountId: "100" };
  f.data["followback.v1.200"] = { version: 1, accountId: "100", snapshot: { completedAt: f.now() } };
  await f.store.load("100");
  assert.deepEqual(f.data, {});
});
