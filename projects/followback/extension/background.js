chrome.action.onClicked.addListener(async tab => {
  if (!tab.id) return;
  if (!tab.url || new URL(tab.url).origin !== "https://www.instagram.com") {
    await chrome.tabs.create({ url: "https://www.instagram.com/" });
    return;
  }
  try {
    const target = { tabId: tab.id };
    for (const file of ["api.js", "store.js"]) {
      await chrome.scripting.executeScript({ target, files: [file] });
    }
    const loaded = await chrome.scripting.executeScript({
      target,
      func: () => Boolean(globalThis.FollowbackSession?.createClient &&
        globalThis.FollowbackCache?.createStore && globalThis.chrome?.storage?.local)
    });
    if (!loaded[0]?.result) throw new Error("Followback's modules or storage permission are unavailable.");
    await chrome.scripting.executeScript({ target, files: ["panel.js"] });
    await chrome.action.setBadgeText({ tabId: tab.id, text: "" });
  } catch (error) {
    console.error("Followback could not open. Reload Instagram and try again.", error);
    await chrome.action.setBadgeText({ tabId: tab.id, text: "!" });
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => alert("Followback needs an extension reload. Open chrome://extensions, click Reload on Followback, then refresh Instagram. If prompted, approve the storage permission.")
      });
    } catch (_) { /* The tab may have navigated while opening the panel. */ }
  }
});
