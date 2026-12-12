const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createClient, compare, nativeConfig, operationId } = require("./api.js");
const native = async () => ({ docId: "111", dtsg: "test-dtsg", lsd: "test-lsd" });
function setup(responses, options = {}) {
  const calls = [];
  let cookieValue = "ds_user_id=100; csrftoken=test-only";
  const client = createClient({
    cookie: () => cookieValue,
    claim: () => "test-claim",
    native,
    pause: async () => {},
    fetcher: async (url, options) => {
      calls.push({ url, ...options });
      const response = responses.shift();
      if (!response) throw new Error("Unexpected request");
      return { status: response.http || 200, ok: !response.http, json: async () => response };
    },
    ...options
  });
  return { client, calls, setCookie: value => { cookieValue = value; } };
}
const identity = { status: "ok", form_data: { username: "owner", user_id: "100" } };
test("accepts nested identity and missing optional username", async () => {
  for (const [response, username] of [
    [{ status: "ok", form_data: { user: { username: "Owner", pk: "100" } } }, "owner"],
    [{ status: "ok", user: { username: "Owner", pk: "100" } }, "owner"],
    [{ status: "ok", form_data: {} }, null],
    [{ status: "ok" }, null]
  ]) {
    const { client, calls } = setup([response, { status: "ok", users: [] }, { status: "ok", user: { pk: "100", follower_count: 0 } }]);
    assert.deepEqual(await client.identify(), { id: "100", username });
    await client.connections("followers");
    assert.match(calls[1].url, /friendships\/100\/followers/);
  }
});
test("rejects an identity that contradicts the signed-in account", async () => {
  const { client } = setup([{ status: "ok", form_data: { user: { pk: "999", username: "other" } } }]);
  await assert.rejects(client.identify(), /could not be verified/);
});
test("identifies self, paginates completely, and compares numeric IDs", async () => {
  const { client, calls } = setup([
    identity,
    { status: "ok", users: [{ pk: "1", username: "renamed" }], next_max_id: "page2" },
    { status: "ok", users: [{ pk: "2", username: "friend" }] },
    { status: "ok", users: [{ pk: "1", username: "other_name" }, { pk: "3", username: "nonmutual" }] }
  ]);
  await client.identify();
  const followers = await client.connections("followers");
  const following = await client.connections("following");
  assert.deepEqual(compare(followers, following), [{ id: "3", username: "nonmutual", fullName: "", photoUrl: "" }]);
  assert.match(calls[2].url, /max_id=page2/);
  assert.equal(new URL(calls[1].url).searchParams.get("count"), "25");
  assert.equal(new URL(calls[3].url).searchParams.get("count"), "100");
  assert.equal(new URL(calls[3].url).searchParams.has("order"), false);
  assert(calls.every(call => call.method === "GET" && call.credentials === "include"));
});
test("rejects truncated lists and repeated cursors", async () => {
  for (const responses of [
    [{ status: "ok", users: [], has_more: true }],
    [{ status: "ok", users: [], next_max_id: "same" }, { status: "ok", users: [], next_max_id: "same" }]
  ]) {
    const { client } = setup([identity, ...responses]);
    await client.identify();
    await assert.rejects(client.connections("followers"), /part of the list|repeated a page/);
  }
});
test("accepts the last page of a large list when has_more is false", async () => {
  const { client } = setup([identity, { status: "ok", users: [{ pk: "1", username: "friend" }], big_list: true, has_more: false }]);
  await client.identify();
  assert.equal((await client.connections("followers")).size, 1);
});
test("rejects lists Instagram explicitly limits", async () => {
  const { client } = setup([identity, { status: "ok", users: [], has_more: false, should_limit_list_of_followers: true }]);
  await client.identify();
  await assert.rejects(client.connections("followers"), /limiting/);
});
test("rate limits stop further requests without retry", async () => {
  const { client, calls } = setup([identity, { http: 429 }]);
  await client.identify();
  await assert.rejects(client.connections("followers"), /restricted/);
  await assert.rejects(client.connections("following"), /stopped/);
  assert.equal(calls.length, 2);
});
test("unfollow requires explicit call and verified server response", async () => {
  const { client, calls } = setup([identity, { data: { xdt_destroy_friendship: { id: "123", friendship_status: { following: false } } } }]);
  await client.identify();
  assert.equal(calls.length, 1);
  await client.unfollow({ id: "123", username: "example" });
  assert.equal(calls[1].method, "POST");
  assert.equal(calls[1].url, "https://www.instagram.com/api/graphql");
  const body = new URLSearchParams(calls[1].body);
  assert.equal(body.get("doc_id"), "111");
  assert.equal(JSON.parse(body.get("variables")).target_user_id, "123");
  assert.equal(calls[1].headers["X-CSRFToken"], "test-only");
  assert.equal(calls[1].headers["X-IG-WWW-Claim"], "test-claim");
  assert.equal(calls[1].headers["X-ASBD-ID"], "359341");
});
test("cached account binding sends only the requested unfollow, no profile lookup", async () => {
  const { client, calls } = setup([{ data: { xdt_destroy_friendship: { id: "123", friendship_status: { following: false } } } }]);
  client.bindAccount("100");
  await client.unfollow({ id: "123", username: "example" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "POST");
  assert.throws(() => client.bindAccount("999"), /changed/);
});
test("HTML mutation response is an unconfirmed action and is never retried", async () => {
  let calls = 0;
  const client = createClient({
    cookie: () => "ds_user_id=100; csrftoken=test-only", pause: async () => {},
    native,
    fetcher: async () => { calls++; return { ok: true, status: 200, text: async () => "<html>Unexpected page</html>" }; }
  });
  client.bindAccount("100");
  await assert.rejects(client.unfollow({ id: "123" }), /no confirmation/);
  assert.equal(calls, 1);
});
test("account switches and missing CSRF block writes", async () => {
  const { client, calls, setCookie } = setup([identity]);
  await client.identify();
  setCookie("ds_user_id=999; csrftoken=test-only");
  await assert.rejects(client.unfollow({ id: "123" }), /changed/);
  setCookie("ds_user_id=100");
  await assert.rejects(client.unfollow({ id: "123" }), /CSRF/);
  assert.equal(calls.length, 1);
});
test("cancellation prevents requests and failed unfollows aren't marked successful", async () => {
  const { client, calls } = setup([identity, { data: { xdt_destroy_friendship: { friendship_status: { following: true } } } }]);
  await client.identify();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(client.connections("followers", controller.signal), { name: "AbortError" });
  assert.equal(calls.length, 1);
  await assert.rejects(client.unfollow({ id: "123" }), /did not confirm/);
});
test("resumes at the last saved cursor after a network failure", async () => {
  const first = setup([identity,
    { status: "ok", users: [{ pk: "1", username: "first" }], next_max_id: "page2" },
    { http: 500 }
  ]);
  await first.client.identify();
  let saved;
  await assert.rejects(first.client.connections("followers", undefined, undefined, {
    onCheckpoint: state => { saved = structuredClone(state); }
  }), /HTTP 500/);
  assert.equal(saved.cursor, "page2");
  assert.equal(saved.done, false);
  const resumed = setup([identity, { status: "ok", users: [{ pk: "2", username: "second" }], has_more: false }]);
  await resumed.client.identify();
  const users = await resumed.client.connections("followers", undefined, undefined, {
    checkpoint: saved, onCheckpoint: state => { saved = structuredClone(state); }
  });
  assert.deepEqual([...users.keys()], ["1", "2"]);
  assert.equal(new URL(resumed.calls[1].url).searchParams.get("max_id"), "page2");
  assert.equal(saved.done, true);
});
test("completed checkpoint avoids refetching that list", async () => {
  const { client, calls } = setup([identity]);
  await client.identify();
  const users = await client.connections("followers", undefined, undefined, {
    checkpoint: { users: [{ id: "1", username: "friend" }], cursor: "", seen: [], done: true }
  });
  assert.equal(users.size, 1);
  assert.equal(calls.length, 1);
});
test("extracts operation identifiers without executing page code", async () => {
  const source = '__d("usePolarisUnfollowMutation_instagramRelayOperation",[],function(a,b,c,d,e){e.exports="123456"},null);';
  assert.equal(operationId(source), "123456");
  assert.equal(operationId('__d("usePolarisUnfollowMutation_facebookRelayOperation",[],function(a){a.exports=98765},null);'), "98765");
  const script = { textContent: JSON.stringify({ define: [
    ["DTSGInitialData", [], { token: "test-dtsg" }],
    ["LSD", [], { token: "test-lsd" }],
    ["SiteData", [], { client_revision: 5, comet_env: 7, haste_session: "build.session", hsi: "123", __spin_r: 5, __spin_b: "trunk", __spin_t: 1234 }]
  ] }) };
  const doc = { querySelectorAll: () => [script], scripts: [{ textContent: source }] };
  const config = await nativeConfig(doc, () => { throw new Error("No fetch expected"); });
  assert.equal(config.docId, "123456");
  assert.equal(config.dtsg, "test-dtsg");
  assert.equal(config.revision, 5);
  assert.deepEqual(config.requestParams, { __comet_req: "7", __hs: "build.session", __hsi: "123", __spin_r: "5", __spin_b: "trunk", __spin_t: "1234" });
});
test("loads unfollow metadata from a profile without replacing current session tokens", async () => {
  const original = globalThis.DOMParser;
  const tokens = token => [{ textContent: JSON.stringify({ define: [
    ["DTSGInitialData", [], { token }], ["LSD", [], { token }]
  ] }) }];
  globalThis.DOMParser = class {
    parseFromString() {
      return { querySelectorAll: () => tokens("other-session"), scripts: [{ src: "https://static.cdninstagram.com/native.js", textContent: "" }] };
    }
  };
  const calls = [];
  try {
    const config = await nativeConfig({ querySelectorAll: () => tokens("current-session"), scripts: [] }, async (url, options) => {
      calls.push({ url, options });
      return { ok: true, status: 200, text: async () => url.endsWith(".js")
        ? '__d("usePolarisUnfollowMutation_instagramRelayOperation",[],function(a){a.exports="123"},null);' : "<html></html>" };
    }, [], "friend");
    assert.equal(config.docId, "123");
    assert.equal(config.dtsg, "current-session");
    assert.equal(config.lsd, "current-session");
    assert.equal(calls[0].url, "https://www.instagram.com/friend/");
    assert.equal(calls[0].options.credentials, "include");
    assert.equal(calls[1].options.credentials, "omit");
    assert(calls.every(call => !call.options.method || call.options.method === "GET"));
  } finally { globalThis.DOMParser = original; }
});
test("refuses missing native session metadata before any mutation", async () => {
  await assert.rejects(nativeConfig({ querySelectorAll: () => [] }, () => {}), /session data/);
  const { client, calls } = setup([{ data: { xdt_destroy_friendship: { id: "999", friendship_status: { following: false } } } }]);
  client.bindAccount("100");
  await assert.rejects(client.unfollow({ id: "123" }), /did not confirm/);
  assert.equal(calls.length, 1);
});
test("retains profile pictures and names, and enriches an older cached account", async () => {
  const { client } = setup([identity,
    { status: "ok", users: [{ pk: "1", username: "friend", full_name: "Friend Name", profile_pic_url: "https://scontent.cdninstagram.com/photo.jpg" }] },
    { status: "ok", users: [{ id: "1", username: "friend", full_name: "Friend Name", profile_pic_url_hd: "https://scontent.cdninstagram.com/large.jpg" }] }
  ]);
  await client.identify();
  const user = (await client.connections("following")).get("1");
  assert.equal(user.fullName, "Friend Name");
  assert.equal(user.photoUrl, "https://scontent.cdninstagram.com/photo.jpg");
  assert.equal((await client.profile({ id: "1", username: "friend" })).photoUrl, "https://scontent.cdninstagram.com/large.jpg");
});
test("rejects non-Instagram picture URLs and mismatched profile identities", async () => {
  const { photoUrl } = require("./api.js");
  for (const value of ["javascript:alert(1)", "https://cdninstagram.com.evil.test/a", "http://scontent.cdninstagram.com/a", "https://evil.test/a"]) assert.equal(photoUrl(value), "");
  const { client } = setup([identity, { status: "ok", users: [{ id: "999" }] }, { status: "ok", user: { pk: "999" } }]);
  await client.identify();
  await assert.rejects(client.profile({ id: "1", username: "friend" }), /different profile/);
});
test("missing following search result falls back to the exact numeric profile", async () => {
  const { client, calls } = setup([{ status: "ok", users: [] }, {
    status: "ok", user: { pk: "1", username: "renamed", full_name: "Friend", hd_profile_pic_url_info: { url: "https://scontent.cdninstagram.com/new.jpg" } }
  }]);
  client.bindAccount("100");
  const result = await client.profile({ id: "1", username: "friend" });
  assert.equal(result.photoUrl, "https://scontent.cdninstagram.com/new.jpg");
  assert.equal(result.username, "renamed");
  assert.match(calls[1].url, /users\/1\/info\//);
  assert(calls.every(call => call.method === "GET"));
});
test("photo rate limits stop further requests without retries", async () => {
  const { client, calls } = setup([{ status: "ok", users: [] }, { http: 429 }]);
  client.bindAccount("100");
  await assert.rejects(client.profile({ id: "1", username: "friend" }), /restricted/);
  await assert.rejects(client.profile({ id: "1", username: "friend" }), /Requests stopped/);
  assert.equal(calls.length, 2);
});
test("stops followers once every followed ID is confirmed without marking the list complete", async () => {
  const { client, calls } = setup([{ status: "ok", users: [{ pk: "1", username: "friend" }], next_max_id: "more" }]);
  client.bindAccount("100");
  let checkpoint;
  const followers = await client.connections("followers", undefined, undefined, {
    requiredIds: new Set(["1"]), onCheckpoint: value => { checkpoint = value; }
  });
  assert.equal(followers.size, 1);
  assert.equal(calls.length, 1);
  assert.equal(checkpoint.done, false);
  await client.connections("followers", undefined, undefined, { checkpoint, requiredIds: new Set(["1"]) });
  assert.equal(calls.length, 1);
});
test("reads remaining follower pages when any followed ID is unconfirmed", async () => {
  const { client, calls } = setup([
    { status: "ok", users: [{ pk: "1", username: "friend" }], next_max_id: "more" },
    { status: "ok", users: [] }
  ]);
  client.bindAccount("100");
  const followers = await client.connections("followers", undefined, undefined, { requiredIds: new Set(["1", "2"]) });
  assert.equal(calls.length, 2);
  assert.equal(compare(followers, new Map([["2", { id: "2", username: "other" }]])).length, 1);
});
test("restarts a sorted following cursor before using the compatible list query", async () => {
  const { client, calls } = setup([{ status: "ok", users: [{ pk_id: "1", username: "friend" }] }]);
  client.bindAccount("100");
  await client.connections("following", undefined, undefined, { checkpoint: { users: [], cursor: "old", seen: ["old"], done: false } });
  assert.equal(new URL(calls[0].url).searchParams.has("max_id"), false);
});
test("empty lists require a matching account and independently verified zero count", async () => {
  for (const kind of ["following", "followers"]) {
    const field = kind === "following" ? "following_count" : "follower_count";
    for (const user of [{ pk: "100", [field]: 12 }, { pk: "999", [field]: 0 }, { pk: "100" }]) {
      const { client, calls } = setup([{ status: "ok", users: [] }, { status: "ok", user }]);
      client.bindAccount("100");
      let checkpoint = null;
      await assert.rejects(client.connections(kind, undefined, undefined, { onCheckpoint: value => { checkpoint = value; } }), /empty .* list/);
      assert.equal(checkpoint, null);
      assert.equal(calls.length, 2);
    }
    const { client } = setup([{ status: "ok", users: [] }, { status: "ok", user: { pk: "100", [field]: 0 } }]);
    client.bindAccount("100");
    assert.equal((await client.connections(kind)).size, 0);
  }
});
test("old empty completed checkpoints cannot bypass zero-count verification", async () => {
  const { client } = setup([{ status: "ok", user: { pk: "100", following_count: 10 } }]);
  client.bindAccount("100");
  await assert.rejects(client.connections("following", undefined, undefined, { checkpoint: { users: [], done: true } }), /empty following list/);
});
test("a restriction during empty-list verification is persisted without retries", async () => {
  const restrictions = [];
  const { client, calls } = setup([{ status: "ok", users: [] }, { http: 429 }], { onRestriction: value => { restrictions.push(value); } });
  client.bindAccount("100");
  await assert.rejects(client.connections("following"), /restricted/);
  await assert.rejects(client.connections("following"), /Requests stopped/);
  assert.equal(calls.length, 2);
  assert.equal(restrictions[0].status, 429);
});
test("persistent request guard runs before native metadata or any network write", async () => {
  let metadata = 0;
  const { client, calls } = setup([], {
    beforeRequest: async () => { throw new Error("Persisted cooldown"); },
    native: async () => { metadata++; return native(); }
  });
  client.bindAccount("100");
  await assert.rejects(client.unfollow({ id: "1" }), /Persisted cooldown/);
  await assert.rejects(client.profile({ id: "1", username: "friend" }), /Persisted cooldown/);
  assert.equal(metadata, 0);
  assert.equal(calls.length, 0);
});
test("reports restrictions to durable storage before returning an error", async () => {
  const restrictions = [];
  const { client, calls } = setup([{ http: 429 }], { onRestriction: async value => { restrictions.push(value); } });
  client.bindAccount("100");
  await assert.rejects(client.connections("following"), /restricted/);
  assert.equal(restrictions[0].status, 429);
  await assert.rejects(client.unfollow({ id: "1" }), /Requests stopped/);
  assert.equal(calls.length, 1);
});
test("unknown GraphQL failures are not presented as security challenges", async () => {
  const restrictions = [];
  const { client, calls } = setup([{ errors: [{ code: 12345, message: "Internal failure: PRIVATE_TEST_TOKEN" }] }], {
    onRestriction: value => { restrictions.push(value); }
  });
  client.bindAccount("100");
  await assert.rejects(client.unfollow({ id: "123" }), error => {
    assert.match(error.message, /API codes: 12345/);
    assert.match(error.message, /does not confirm/);
    assert(!error.message.includes("PRIVATE_TEST_TOKEN"));
    return true;
  });
  assert.equal(restrictions[0].kind, "api_error");
  assert.deepEqual(restrictions[0].codes, ["12345"]);
  await assert.rejects(client.unfollow({ id: "123" }), /Requests stopped/);
  assert.equal(calls.length, 1);
});
test("distinguishes explicit challenges from temporary action blocks", async () => {
  for (const [body, kind] of [
    [{ status: "fail", message: "challenge_required", checkpoint_url: "/challenge/" }, "challenge"],
    [{ status: "fail", message: "login_required" }, "login"],
    [{ status: "fail", message: "feedback_required" }, "action_block"],
    [{ errors: [{ message: "We limit how often you can do certain things" }] }, "action_block"]
  ]) {
    const restrictions = [];
    const { client, calls } = setup([body], { onRestriction: value => { restrictions.push(value); } });
    client.bindAccount("100");
    await assert.rejects(client.unfollow({ id: "123" }));
    assert.equal(restrictions[0].kind, kind);
    assert.equal(calls.length, 1);
  }
});
test("HTTP 403 alone is not evidence of a security challenge", async () => {
  const restrictions = [];
  const { client } = setup([{ http: 403 }], { onRestriction: value => { restrictions.push(value); } });
  client.bindAccount("100");
  await assert.rejects(client.connections("following"), /restricted/);
  assert.equal(restrictions[0].kind, "access_denied");
});
test("unfollow includes current native build fields without allowing target or token overrides", async () => {
  const { client, calls } = setup([{ data: { xdt_destroy_friendship: { id: "123", friendship_status: { following: false } } } }], {
    native: async () => ({ ...await native(), revision: 5, requestParams: {
      __comet_req: "7", __hs: "build.session", __hsi: "1234", __spin_r: "5", __spin_b: "trunk", __spin_t: "123456",
      av: "999", fb_dtsg: "wrong", variables: JSON.stringify({ target_user_id: "999" }), doc_id: "999"
    } })
  });
  client.bindAccount("100");
  await client.unfollow({ id: "123", username: "friend" });
  assert.equal(calls.length, 1);
  const body = new URLSearchParams(calls[0].body);
  assert.equal(body.get("__comet_req"), "7");
  assert.equal(body.get("__spin_r"), "5");
  assert.equal(body.get("__spin_b"), "trunk");
  assert.equal(body.get("__spin_t"), "123456");
  assert.equal(body.get("__hs"), "build.session");
  assert.equal(body.get("__hsi"), "1234");
  assert.equal(body.get("av"), "100");
  assert.equal(body.get("fb_dtsg"), "test-dtsg");
  assert.equal(body.get("doc_id"), "111");
  assert.equal(JSON.parse(body.get("variables")).target_user_id, "123");
});
test("accepts the alternate native response only with an explicit matching confirmation", async () => {
  for (const [id, following, succeeds] of [["123", false, true], ["999", false, false], ["123", true, false]]) {
    const { client, calls } = setup([{ data: { xdt_instagram_api__v1__friendships__unfollow__update: { id, friendship_status: { following } } } }]);
    client.bindAccount("100");
    if (succeeds) await client.unfollow({ id: "123" });
    else await assert.rejects(client.unfollow({ id: "123" }), /did not confirm/);
    assert.equal(calls.length, 1);
  }
});
