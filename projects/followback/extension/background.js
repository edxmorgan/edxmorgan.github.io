chrome.action.onClicked.addListener(async tab => {
  if (!tab.id) return;
  if (!tab.url || new URL(tab.url).origin !== "https://www.instagram.com") {
    await chrome.tabs.create({ url: "https://www.instagram.com/" });
    return;
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["api.js", "store.js", "panel.js"]
    });
  } catch (error) {
    console.error("Followback could not open. Reload Instagram and try again.", error);
  }
});
