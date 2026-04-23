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

browser.runtime.onMessage.addListener(async (msg, sender) => {
  // Only accept messages from this extension.
  if (sender.id !== browser.runtime.id) return;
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
      func: () => typeof Readability !== "undefined",
      world: "ISOLATED"
    });
    const hasReadability = probe && probe[0] && probe[0].result === true;

    if (!hasReadability) {
      await browser.scripting.executeScript({
        target: { tabId },
        files: ["vendor/Readability.js"],
        world: "ISOLATED"
      });
    }

    // content.js is always re-executed. It checks for an existing overlay and
    // toggles accordingly.
    await browser.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
      world: "ISOLATED"
    });
  } catch (err) {
    // chrome://, about:, view-source: and the add-ons page block injection.
    // Try to show a toast on the page; if that also fails, there's nothing
    // more we can do.
    console.warn("[Bionic Reader] injection failed:", err && err.message);
    try {
      await browser.scripting.executeScript({
        target: { tabId },
        func: (message) => {
          const host = document.createElement("div");
          host.style.cssText =
            "all:initial;position:fixed;top:16px;right:16px;z-index:2147483647;font-family:system-ui,sans-serif";
          const shadow = host.attachShadow({ mode: "open" });
          const box = document.createElement("div");
          box.textContent = message;
          box.style.cssText =
            "background:#1a1510;color:#f6f1e4;padding:10px 14px;border-radius:4px;font-size:13px;" +
            "box-shadow:0 8px 24px rgba(0,0,0,0.3);max-width:320px;line-height:1.4";
          shadow.append(box);
          document.documentElement.appendChild(host);
          setTimeout(() => host.remove(), 3800);
        },
        args: ["Bionic Reader can\u2019t run on this page."]
      });
    } catch {
      // Page blocks all injection — nothing more to do.
    }
  }
}
