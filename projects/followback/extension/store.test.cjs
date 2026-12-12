const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createStore, CACHE_AGE, RESUME_AGE } = require("./store.js");
const { prepareReview, nextReviewUser } = require("./store.js");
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
test("expires paused scans after 24 hours, preserving newer completed results", async () => {
  const f = fixture();
  await f.store.save({ accountId: "100", snapshot: { completedAt: f.now() }, pending: { startedAt: f.now() } });
  f.advance(3600000);
  await f.store.save({ accountId: "100", snapshot: { completedAt: f.now() }, pending: { startedAt: f.now() - 3600000 } });
  f.advance(RESUME_AGE - 3600000);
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
test("shuffles once, preserves the queue, and excludes decided accounts", () => {
  const snapshot = { users: [{id:"1"},{id:"2"},{id:"3"}], removedIds: [] };
  const review = prepareReview(snapshot, () => 0);
  assert.deepEqual(review.order, ["2","3","1"]);
  const order = [...review.order];
  prepareReview(snapshot, () => { throw new Error("Existing queue must not reshuffle"); });
  assert.deepEqual(snapshot.review.order, order);
  assert.equal(nextReviewUser(snapshot).id, "2");
  snapshot.review.keptIds.push("2");
  assert.equal(nextReviewUser(snapshot).id, "3");
  snapshot.removedIds.push("3");
  assert.equal(nextReviewUser(snapshot).id, "1");
  snapshot.review.keptIds.push("1");
  assert.equal(nextReviewUser(snapshot), null);
});
test("review queue survives storage and can revisit kept accounts without reviving unfollows", async () => {
  const f = fixture();
  const snapshot = { completedAt:f.now(), users:[{id:"1"},{id:"2"}], removedIds:["1"], review:{order:["1","2"],keptIds:["2"]} };
  await f.store.save({accountId:"100",snapshot,pending:null});
  const saved = (await f.store.load("100")).snapshot;
  assert.equal(nextReviewUser(saved), null);
  saved.review = null;
  prepareReview(saved);
  assert.equal(nextReviewUser(saved).id, "2");
});
test("cooldowns survive cache clearing and are isolated by account", async () => {
  const f = fixture();
  await f.store.restrict("100", { until: f.now() + 3600000, needsVerification: false });
  await f.store.clear("100");
  await f.store.load("100");
  assert.equal((await f.store.restriction("100")).until, f.now() + 3600000);
  assert.equal(await f.store.restriction("200"), null);
  await f.store.restrict("100", { until: f.now() + 1000, needsVerification: false });
  assert.equal((await f.store.restriction("100")).until, f.now() + 3600000);
  f.advance(3600000);
  assert.equal(await f.store.restriction("100"), null);
});
test("verification checks remain paused until explicitly acknowledged", async () => {
  const f = fixture();
  await f.store.restrict("100", { until: f.now(), needsVerification: true });
  f.advance(CACHE_AGE * 2);
  await f.store.load("100");
  assert.equal((await f.store.restriction("100")).needsVerification, true);
  await f.store.clearRestriction("100");
  assert.equal(await f.store.restriction("100"), null);
});
test("discards legacy false-zero results but retains independently verified empty results", async () => {
  const f = fixture();
  await f.store.save({ accountId: "100", snapshot: { completedAt: f.now(), followingCount: 0, users: [] } });
  assert.equal((await f.store.load("100")).snapshot, null);
  await f.store.save({ accountId: "100", snapshot: { completedAt: f.now(), followingCount: 0, emptyFollowingVerified: true, users: [] } });
  assert((await f.store.load("100")).snapshot);
});
test("retains the refusal category and safe diagnostic codes across cache clearing", async () => {
  const f = fixture();
  await f.store.restrict("100", { until: f.now(), needsVerification: true, kind: "api_error", codes: ["12345"] });
  await f.store.clear("100");
  const saved = await f.store.restriction("100");
  assert.equal(saved.kind, "api_error");
  assert.deepEqual(saved.codes, ["12345"]);
});
