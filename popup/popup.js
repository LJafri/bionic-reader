// Bionic Reader — popup controller.

const toggleBtn     = document.getElementById("toggle");
const intensityEl   = document.getElementById("intensity");
const intensityVal  = document.getElementById("intensity-val");
const themeEl       = document.getElementById("theme");
const sizeEl        = document.getElementById("fontSize");

const DEFAULTS = { intensity: 0.45, theme: "paper", fontSize: "medium" };

init();

async function init() {
  const s = await browser.storage.local.get(DEFAULTS);
  const pct = Math.round(clamp(Number(s.intensity) || DEFAULTS.intensity, 0.3, 0.6) * 100);
  intensityEl.value = String(pct);
  intensityVal.textContent = `${pct}%`;
  themeEl.value = s.theme || DEFAULTS.theme;
  sizeEl.value = s.fontSize || DEFAULTS.fontSize;

  intensityEl.addEventListener("input", onIntensity);
  themeEl.addEventListener("change", () => save({ theme: themeEl.value }));
  sizeEl.addEventListener("change", () => save({ fontSize: sizeEl.value }));
  toggleBtn.addEventListener("click", onToggle);
}

function onIntensity() {
  const pct = Number(intensityEl.value);
  intensityVal.textContent = `${pct}%`;
  save({ intensity: pct / 100 });
}

async function onToggle() {
  try {
    await browser.runtime.sendMessage({ type: "toggle-reader" });
  } catch (err) {
    console.error("[Bionic Reader] toggle failed:", err);
  } finally {
    window.close();
  }
}

function save(patch) {
  const allowed = {};
  if ("intensity" in patch) allowed.intensity = clamp(Number(patch.intensity) || 0.45, 0.3, 0.6);
  if ("theme" in patch && ["paper", "neutral", "night"].includes(patch.theme)) allowed.theme = patch.theme;
  if ("fontSize" in patch && ["small", "medium", "large"].includes(patch.fontSize)) allowed.fontSize = patch.fontSize;
  if (Object.keys(allowed).length) browser.storage.local.set(allowed);
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}
