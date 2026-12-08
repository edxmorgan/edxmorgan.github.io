const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const source = name => fs.readFileSync(__dirname + "/" + name, "utf8");
test("stale loader produces an update message without ReferenceError", () => {
  const alerts = [];
  const context = vm.createContext({ alert: text => alerts.push(text) });
  vm.runInContext(source("api.js"), context);
  assert.doesNotThrow(() => vm.runInContext(source("panel.js"), context));
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /chrome:\/\/extensions/);
});
test("runtime modules expose browser globals even with a CommonJS shim", () => {
  const context = vm.createContext({ module: { exports: {} } });
  vm.runInContext(source("api.js"), context);
  vm.runInContext(source("store.js"), context);
  assert.equal(typeof context.FollowbackSession.createClient, "function");
  assert.equal(typeof context.FollowbackCache.createStore, "function");
});
test("background waits for modules, verifies readiness, then injects panel", async () => {
  let handler;
  const calls = [];
  const context = vm.createContext({
    console, URL,
    chrome: {
      action: {
        onClicked: { addListener: fn => { handler = fn; } },
        async setBadgeText() {}
      },
      scripting: { async executeScript(args) { calls.push(args.files?.[0] || "readiness"); return [{ result: true }]; } }
    }
  });
  vm.runInContext(source("background.js"), context);
  await handler({ id: 1, url: "https://www.instagram.com/" });
  assert.deepEqual(calls, ["api.js", "store.js", "readiness", "panel.js"]);
});
test("failed readiness check never injects the panel", async () => {
  let handler;
  const calls = [];
  const context = vm.createContext({
    console: { error() {} }, URL,
    chrome: {
      action: {
        onClicked: { addListener: fn => { handler = fn; } },
        async setBadgeText() {}
      },
      scripting: { async executeScript(args) { calls.push(args.files?.[0] || "check-or-message"); return [{ result: false }]; } }
    }
  });
  vm.runInContext(source("background.js"), context);
  await handler({ id: 1, url: "https://www.instagram.com/" });
  assert(!calls.includes("panel.js"));
});
