// Run with Playwright installed: node projects/followback/tests/browser.cjs
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "../extension");
const photo = fs.readFileSync(path.resolve(__dirname, "../../../images/edward-morgan.jpg"));
const users = ["alice", "bob", "carol"].map((username, index) => ({ id: String(index + 1), username }));
const key = "followback.v1.100", safetyKey = "followback.safety.100";
async function fixture(browser, handler, seeded = true) {
  const data = seeded ? { [key]: { version: 1, accountId: "100", view: "list", pending: null,
    snapshot: { completedAt: Date.now(), startedAt: Date.now(), users: structuredClone(users), removedIds: [], review: { order: users.map(user => user.id), keptIds: [] } } } } : {};
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addCookies([{ name: "ds_user_id", value: "100", domain: "www.instagram.com", path: "/" }]);
  await context.exposeFunction("cacheGet", () => structuredClone(data));
  await context.exposeFunction("cacheSet", value => Object.assign(data, structuredClone(value)));
  await context.exposeFunction("cacheRemove", name => { delete data[name]; });
  await context.addInitScript(() => {
    window.chrome = { storage: { local: { get: () => cacheGet(), set: value => cacheSet(value), remove: name => cacheRemove(name) } } };
  });
  const calls = [];
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    assert.equal(request.method(), "GET", "No account-changing requests are allowed in these tests");
    if (url.hostname === "scontent.cdninstagram.com") return url.pathname === "/expired.jpg"
      ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ contentType: "image/jpeg", body: photo });
    if (url.pathname.startsWith("/api/")) {
      calls.push(url);
      const result = handler(url, calls);
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(result.body), status: result.status || 200, headers: result.headers });
    }
    return route.fulfill({ contentType: "text/html", body: "<!doctype html><html><body></body></html>" });
  });
  const page = await context.newPage(), errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("dialog", () => { throw new Error("Unexpected popup"); });
  await page.goto("https://www.instagram.com/");
  const open = async () => {
    for (const name of ["api.js", "store.js", "panel.js"]) await page.addScriptTag({ content: fs.readFileSync(path.join(root, name), "utf8") });
    await page.locator("#followback-session-panel").getByRole("button", { name: "Clear cache", exact: true }).waitFor();
    await page.waitForFunction(() => !document.querySelector("#followback-session-panel").shadowRoot.querySelectorAll("button")[0].disabled);
  };
  await open();
  return { context, page, panel: page.locator("#followback-session-panel"), data, calls, open, errors };
}
(async () => {
  const macChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || (fs.existsSync(macChrome) ? macChrome : undefined) });
  try {
    const f = await fixture(browser, url => {
      assert(url.pathname.includes("/following/"));
      const user = users.find(value => value.username === url.searchParams.get("query"));
      return { body: { status: "ok", users: [{ pk: user.id, username: user.username, profile_pic_url: "https://scontent.cdninstagram.com/photo.jpg" }] } };
    });
    await f.panel.getByRole("searchbox").waitFor();
    await f.page.waitForTimeout(500);
    assert.equal(f.calls.length, 0);
    await f.panel.getByRole("button", { name: "Load photo", exact: true }).first().click();
    await f.page.waitForFunction(() => {
      const img = document.querySelector("#followback-session-panel").shadowRoot.querySelector(".accounts img");
      return img?.complete && img.naturalWidth > 0;
    });
    assert.equal(f.calls.length, 1);
    await f.panel.getByRole("button", { name: "Review", exact: true }).click();
    await f.panel.locator(".review:visible").waitFor();
    await f.panel.getByRole("button", { name: "Keep", exact: true }).click();
    await f.panel.getByRole("status").filter({ hasText: "Kept @" }).waitFor();
    await f.page.waitForFunction(() => {
      const img = document.querySelector("#followback-session-panel").shadowRoot.querySelector(".photo img");
      return img.dataset.account === "2" && !img.hidden && img.complete && img.naturalWidth > 0;
    });
    assert.equal(f.calls.length, 2);
    await f.panel.getByRole("button", { name: "Close", exact: true }).click();
    await f.open();
    await f.panel.locator(".review:visible").waitFor();
    await f.page.waitForTimeout(400);
    assert.equal(f.calls.length, 2);
    await f.panel.getByRole("button", { name: "List", exact: true }).click();
    await f.panel.getByRole("searchbox").waitFor();
    await f.page.screenshot({ path: "/tmp/followback-minimal-requests-mobile.png" });
    await f.page.setViewportSize({ width: 1100, height: 900 });
    await f.page.waitForTimeout(150);
    await f.page.screenshot({ path: "/tmp/followback-minimal-requests-desktop.png" });
    assert.deepEqual(f.errors, []);
    await f.context.close();

    const expired = await fixture(browser, url => ({ body: { status: "ok", users: [{ pk: "1", username: "alice", profile_pic_url: "https://scontent.cdninstagram.com/fresh.jpg" }] } }));
    await expired.panel.getByRole("button", { name: "Close", exact: true }).click();
    expired.data[key].view = "review";
    expired.data[key].snapshot.users[0].photoUrl = "https://scontent.cdninstagram.com/expired.jpg";
    await expired.open();
    await expired.page.waitForFunction(() => {
      const img = document.querySelector("#followback-session-panel").shadowRoot.querySelector(".photo img");
      return img.src.endsWith("fresh.jpg") && !img.hidden && img.naturalWidth > 0;
    });
    assert.equal(expired.calls.length, 1);
    await expired.page.waitForTimeout(500);
    assert.equal(expired.calls.length, 1);
    assert.deepEqual(expired.errors, []);
    await expired.context.close();

    const failed = await fixture(browser, url => url.pathname.includes("/following/")
      ? { body: { status: "ok", users: [] } }
      : { body: { status: "ok", user: { pk: "1", username: "alice" } } });
    await failed.panel.getByRole("button", { name: "Review", exact: true }).click();
    await failed.panel.getByRole("button", { name: "List", exact: true }).click();
    await failed.page.waitForTimeout(400);
    assert.equal(failed.calls.length, 0);
    await failed.panel.getByRole("button", { name: "Review", exact: true }).click();
    await failed.panel.getByText("No profile picture is available. Open the profile to check.", { exact: true }).waitFor();
    await failed.page.waitForTimeout(600);
    assert.equal(failed.calls.length, 2);
    assert(await failed.panel.getByRole("button", { name: "Reload photo", exact: true }).isVisible());
    assert.deepEqual(failed.errors, []);
    await failed.context.close();

    for (const status of [429, 403]) {
      const r = await fixture(browser, () => ({ status, headers: status === 429 ? { "Retry-After": "7200" } : {}, body: {} }));
      await r.panel.getByRole("searchbox").waitFor();
      await r.panel.getByRole("button", { name: "Load photo", exact: true }).first().click();
      await r.panel.getByRole("status").filter({ hasText: "Requests paused" }).waitFor();
      assert.equal(r.calls.length, 1);
      assert(r.data[safetyKey]);
      if (status === 429) assert(r.data[safetyKey].until > Date.now() + 7100000);
      await r.panel.getByRole("button", { name: "Review", exact: true }).click();
      await r.panel.getByRole("button", { name: "Keep", exact: true }).click();
      await r.panel.getByRole("status").filter({ hasText: "Kept @" }).waitFor();
      assert(await r.panel.getByRole("button", { name: "Unfollow", exact: true }).isDisabled());
      await r.panel.getByRole("button", { name: "Close", exact: true }).click();
      await r.page.reload();
      await r.open();
      await r.panel.getByRole("status").filter({ hasText: "Requests paused" }).waitFor();
      assert.equal(r.calls.length, 1);
      await r.panel.getByRole("button", { name: "Clear cache", exact: true }).click();
      await r.panel.getByRole("status").filter({ hasText: "cached results and saved scan are cleared" }).waitFor();
      assert(r.data[safetyKey]);
      assert(await r.panel.getByRole("button", { name: "Scan my account", exact: true }).isDisabled());
      if (status === 403) {
        await r.panel.getByRole("button", { name: "I checked Instagram", exact: true }).click();
        await r.panel.getByRole("status").filter({ hasText: "Ready." }).waitFor();
        assert.equal(r.data[safetyKey], undefined);
      }
      assert.equal(r.calls.length, 1);
      assert.deepEqual(r.errors, []);
      await r.context.close();
    }

    for (const [body, kind, button] of [
      [{ status: "fail", message: "feedback_required" }, "action_block", null],
      [{ status: "fail", message: "challenge_required" }, "challenge", "I completed Instagram's check"],
      [{ status: "fail", errors: [{ code: 12345, message: "Internal failure PRIVATE_TEST_TOKEN" }] }, "api_error", "I checked Instagram"]
    ]) {
      const refusal = await fixture(browser, () => ({ body }));
      await refusal.panel.getByRole("searchbox").waitFor();
      const snapshot = structuredClone(refusal.data[key].snapshot);
      await refusal.panel.getByRole("button", { name: "Load photo", exact: true }).first().click();
      await refusal.panel.getByRole("status").filter({ hasText: "Requests paused" }).waitFor();
      assert.equal(refusal.data[safetyKey].kind, kind);
      assert.deepEqual(refusal.data[key].snapshot, snapshot);
      if (button) await refusal.panel.getByRole("button", { name: button, exact: true }).waitFor();
      else assert.equal(await refusal.panel.getByRole("button", { name: "I completed Instagram's check", exact: true }).count(), 0);
      if (kind === "api_error") {
        const text = await refusal.panel.getByRole("region", { name: "Followback" }).textContent();
        assert(text.includes("12345"));
        assert(!text.includes("PRIVATE_TEST_TOKEN"));
      }
      await refusal.panel.getByRole("button", { name: "Close", exact: true }).click();
      await refusal.open();
      await refusal.panel.getByRole("status").filter({ hasText: "Requests paused" }).waitFor();
      assert.equal(refusal.calls.length, 1);
      assert.deepEqual(refusal.errors, []);
      await refusal.context.close();
    }

    for (const empty of [false, true]) {
      const s = await fixture(browser, url => {
        if (url.pathname.includes("web_form_data")) return { body: { status: "ok", form_data: {} } };
        if (url.pathname === "/api/v1/users/100/info/") return { body: { status: "ok", user: { pk: "100", following_count: 0 } } };
        if (url.pathname.includes("/following/")) return { body: { status: "ok", users: empty ? [] : users.map(user => ({ pk: user.id, username: user.username, profile_pic_url: "https://scontent.cdninstagram.com/" + user.id + ".jpg" })) } };
        assert(url.pathname.includes("/followers/"));
        return { body: { status: "ok", users: users.map(user => ({ pk: user.id, username: user.username })), next_max_id: "unneeded-page" } };
      }, false);
      await s.panel.getByRole("button", { name: "Scan my account", exact: true }).click();
      await s.panel.getByRole("status").filter({ hasText: "Compared" }).waitFor();
      assert.equal(s.calls.length, 3);
      assert.equal(s.data[key].snapshot.users.length, 0);
      assert.equal(s.data[key].snapshot.followersCount, null);
      assert.equal(s.data[key].pending, null);
      assert(s.calls[1].pathname.includes("/following/"));
      assert.equal(s.calls[1].searchParams.has("order"), false);
      assert.equal(s.calls[1].searchParams.get("count"), "100");
      assert.deepEqual(s.errors, []);
      await s.context.close();
    }
    const emptyResponse = await fixture(browser, url => {
      if (url.pathname.includes("web_form_data")) return { body: { status: "ok", form_data: {} } };
      if (url.pathname.includes("/following/")) return { body: { status: "ok", users: [] } };
      assert.equal(url.pathname, "/api/v1/users/100/info/");
      return { body: { status: "ok", user: { pk: "100", following_count: 300 } } };
    });
    await emptyResponse.panel.getByRole("searchbox").waitFor();
    const previousSnapshot = structuredClone(emptyResponse.data[key].snapshot);
    await emptyResponse.panel.getByRole("button", { name: "Refresh from start", exact: true }).click();
    await emptyResponse.panel.getByRole("status").filter({ hasText: "empty following list" }).waitFor();
    assert.deepEqual(emptyResponse.data[key].snapshot, previousSnapshot);
    assert.equal(emptyResponse.data[key].pending.following, null);
    assert.equal(emptyResponse.calls.length, 3);
    assert.equal(await emptyResponse.panel.locator(".accounts li").count(), 3);
    assert.deepEqual(emptyResponse.errors, []);
    await emptyResponse.context.close();
    let denied = false;
    const resumed = await fixture(browser, url => {
      if (url.pathname.includes("web_form_data")) return { body: { status: "ok", form_data: {} } };
      if (url.pathname.includes("/following/")) {
        if (!url.searchParams.has("max_id")) return { body: { status: "ok", users: [{ pk: "1", username: "alice" }], next_max_id: "second" } };
        assert.equal(url.searchParams.get("max_id"), "second");
        if (!denied) { denied = true; return { status: 429, body: {} }; }
        return { body: { status: "ok", users: [{ pk: "2", username: "bob" }] } };
      }
      return { body: { status: "ok", users: [{ pk: "1", username: "alice" }, { pk: "2", username: "bob" }] } };
    }, false);
    await resumed.panel.getByRole("button", { name: "Scan my account", exact: true }).click();
    await resumed.panel.getByRole("status").filter({ hasText: "Requests paused" }).waitFor();
    assert.equal(resumed.data[key].pending.following.cursor, "second");
    await resumed.panel.getByRole("button", { name: "Close", exact: true }).click();
    await resumed.page.reload();
    await resumed.open();
    await resumed.panel.getByRole("status").filter({ hasText: "Requests paused" }).waitFor();
    const beforeResume = resumed.calls.length;
    await resumed.page.evaluate(() => { const original = Date.now; Date.now = () => original() + 7200000; });
    await resumed.panel.getByRole("button", { name: "Close", exact: true }).click();
    await resumed.open();
    await resumed.panel.getByRole("button", { name: "Resume scan", exact: true }).click();
    await resumed.panel.getByRole("status").filter({ hasText: "Compared" }).waitFor();
    assert.equal(resumed.calls.length, beforeResume + 3);
    assert.equal(resumed.calls.filter(url => url.pathname.includes("/following/") && !url.searchParams.has("max_id")).length, 1);
    assert.equal(resumed.data[key].pending, null);
    assert.deepEqual(resumed.errors, []);
    await resumed.context.close();
    console.log("Browser checks passed: automatic Review photos, no List API lookups, verified empty scans, false-zero rejection preserves previous results, cached views, local Keep during restrictions, persisted cooldown, Retry-After, early scan completion, and checkpoint resume. All requests mocked; no live account changes.");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
