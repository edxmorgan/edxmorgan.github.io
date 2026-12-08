const { test } = require("node:test");
const assert = require("node:assert/strict");
const { parse, difference } = require("./compare.js");
test("reads split follower exports and normalizes usernames", () => {
  const followers = new Set([
    ...parse([{ string_list_data: [{ value: "ALICE" }] }], "followers"),
    ...parse({ relationships_followers: [{ string_list_data: [{ value: "bob" }] }] }, "followers")
  ]);
  const following = parse({ relationships_following: [
    { title: "alice" }, { title: "Bob" }, { title: "carol" }, { title: "carol" }
  ] }, "following");
  assert.deepEqual(difference(followers, following), ["carol"]);
});
test("supports profile URLs and old string-list following format", () => {
  assert.deepEqual([...parse({ relationships_following: [
    { string_list_data: [{ href: "https://www.instagram.com/_u/example.user/" }] },
    { string_list_data: [{ value: "other_user" }] }
  ] }, "following")], ["example.user", "other_user"]);
});
test("rejects wrong export types and malformed accounts", () => {
  assert.throws(() => parse({ relationships_following: [] }, "followers"));
  assert.throws(() => parse([{ title: "<script>" }], "followers"));
  assert.throws(() => parse([{ string_list_data: [{ href: "https://evil.example/alice" }] }], "followers"));
});
test("handles empty lists", () => {
  assert.deepEqual(difference(parse([], "followers"), parse({ relationships_following: [] }, "following")), []);
});
