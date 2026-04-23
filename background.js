// Bionic Reader — background event page
// Handles the keyboard command and popup message, then injects Readability
// and content.js into the active tab. Safe to re-trigger: content.js is
// idempotent and Readability is only injected once per tab.

browser.commands.onCommand.addListener(async (command) => {
  if (command === "toggle-reader") {
    const tab = await activeTab();
    if (tab) await toggleReader(tab.id);
  }
});

browser.runtime.onMessage.addListener(async (msg) => {
  if (msg && msg.type === "toggle-reader") {
    const tab = await activeTab();
    if (tab) await toggleReader(tab.id);
  }
});

async function activeTab() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function toggleReader(tabId) {
  try {
    // Only inject Readability once per tab. Isolated-world globals persist
    // across script injections in the same tab until navigation.
    const probe = await browser.scripting.executeScript({
      target: { tabId },
      func: () => typeof Readability !== "undefined"
    });
    const hasReadability = probe && probe[0] && probe[0].result === true;

    if (!hasReadability) {
      await browser.scripting.executeScript({
        target: { tabId },
        files: ["vendor/Readability.js"]
      });
    }

    // content.js is always re-executed. It checks for an existing overlay and
    // toggles accordingly.
    await browser.scripting.executeScript({
      target: { tabId },
      files: ["content.js"]
    });
  } catch (err) {
    // chrome://, about:, view-source: and the add-ons page block injection.
    // Nothing we can do there, but log it for debugging.
    console.warn("[Bionic Reader] injection failed:", err && err.message);
  }
}
