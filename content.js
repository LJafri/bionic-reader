// Bionic Reader — content script.
// Idempotent: on each injection, toggles overlay. Uses Shadow DOM for style
// isolation from the host page. Readability is assumed to already be present
// (injected by background.js before this script in the isolated world).

(() => {
  const HOST_ATTR = "data-bionic-reader";
  const VALID_THEMES = new Set(["paper", "neutral", "night"]);
  const VALID_SIZES = new Set(["small", "medium", "large"]);

  // ---------- Toggle ----------
  // Discover existing overlay via data attribute (no fixed ID to reduce
  // fingerprinting surface). If present, close and return.
  const existing = document.querySelector(`[${HOST_ATTR}]`);
  if (existing) {
    closeOverlay(existing);
    return;
  }

  // ---------- Extract article ----------
  let article = null;
  try {
    const docClone = document.cloneNode(true);
    article = new Readability(docClone).parse();
  } catch (err) {
    console.error("[Bionic Reader] Readability threw:", err);
  }

  if (!article || !article.content) {
    showToast("Bionic Reader couldn't find a readable article on this page.");
    return;
  }

  // ---------- Settings then render ----------
  browser.storage.local
    .get({ intensity: 0.45, theme: "paper", fontSize: "medium" })
    .then((settings) => {
      // Validate theme and fontSize against whitelists.
      const theme = VALID_THEMES.has(settings.theme) ? settings.theme : "paper";
      const fontSize = VALID_SIZES.has(settings.fontSize) ? settings.fontSize : "medium";
      const validSettings = { intensity: settings.intensity, theme, fontSize };

      const { host } = renderOverlay(article, validSettings);

      // Store previous overflow for restoration on close.
      const prevOverflow = document.documentElement.style.overflow;
      host.setAttribute(HOST_ATTR, "");
      host.setAttribute("data-prev-overflow", prevOverflow || "");
      document.documentElement.appendChild(host);
      document.documentElement.style.overflow = "hidden";

      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          const h = document.querySelector(`[${HOST_ATTR}]`);
          if (h) {
            e.stopPropagation();
            closeOverlay(h);
          }
        }
      }, true);
    });


  // ---------- Close helper ----------
  function closeOverlay(host) {
    const prevOverflow = host.getAttribute("data-prev-overflow");
    host.remove();
    document.documentElement.style.overflow = prevOverflow ?? "";
  }


  // ================= Helpers =================

  function renderOverlay(article, settings) {
    const host = document.createElement("div");
    // No fixed ID — discovered via data attribute to reduce fingerprinting.
    host.style.cssText = [
      "all: initial",
      "position: fixed",
      "inset: 0",
      "z-index: 2147483647",
      "display: block",
      "pointer-events: auto"
    ].join(";");

    const shadow = host.attachShadow({ mode: "open" });

    const scrim = document.createElement("div");
    scrim.className = "scrim";
    scrim.setAttribute("data-theme", settings.theme);
    scrim.setAttribute("data-size", settings.fontSize);

    const sheet = document.createElement("article");
    sheet.className = "sheet";

    const closeBtn = document.createElement("button");
    closeBtn.className = "close";
    closeBtn.setAttribute("aria-label", "Close reader");
    closeBtn.textContent = "\u00d7";

    const kicker = document.createElement("div");
    kicker.className = "kicker";
    kicker.textContent = (article.siteName || location.hostname || "").toUpperCase();

    const title = document.createElement("h1");
    title.className = "title";
    title.textContent = article.title || "";

    const byline = document.createElement("div");
    byline.className = "byline";
    const bylineBits = [];
    if (article.byline) bylineBits.push(article.byline);
    if (article.length) {
      const mins = Math.max(1, Math.round(article.length / 1100));
      bylineBits.push(`${mins} min read`);
    }
    byline.textContent = bylineBits.join("  \u00b7  ");

    const content = document.createElement("div");
    content.className = "content";

    // Parse Readability HTML into a detached fragment, apply bionic, then
    // append. No innerHTML on the live document.
    const fragment = parseHtmlToFragment(article.content);
    stripUnwanted(fragment);
    applyBionicToFragment(fragment, settings.intensity);
    content.appendChild(fragment);

    sheet.append(closeBtn, kicker, title, byline, content);
    scrim.append(sheet);

    const style = document.createElement("style");
    style.textContent = READER_CSS;

    shadow.append(style, scrim);

    const doClose = () => {
      const h = document.querySelector(`[${HOST_ATTR}]`);
      if (h) closeOverlay(h);
    };
    closeBtn.addEventListener("click", doClose);
    scrim.addEventListener("click", (e) => {
      if (e.target === scrim) doClose();
    });

    return { host };
  }

  function parseHtmlToFragment(htmlString) {
    // Parse via DOMParser into a detached document, then move the body
    // children into a fragment. Scripts in the parsed document are inert
    // (DOMParser explicitly disables script execution) and this avoids the
    // innerHTML lint warning even though the input is Readability-sanitized.
    const parsed = new DOMParser().parseFromString(htmlString, "text/html");
    const frag = document.createDocumentFragment();
    while (parsed.body.firstChild) frag.appendChild(parsed.body.firstChild);
    return frag;
  }

  function stripUnwanted(fragment) {
    // Remove dangerous elements (Readability already strips most, belt-and-braces).
    fragment
      .querySelectorAll("script, style, noscript, iframe, object, embed, base, form")
      .forEach((n) => n.remove());

    // Neutralize inline event handlers.
    fragment.querySelectorAll("*").forEach((el) => {
      for (const name of [...el.getAttributeNames()]) {
        if (name.startsWith("on")) el.removeAttribute(name);
      }
    });

    // Sanitize dangerous URI schemes in links and media.
    const dangerousUri = /^\s*(javascript|data|vbscript):/i;
    fragment
      .querySelectorAll("[href], [src], [action], [formaction], [xlink\\:href]")
      .forEach((el) => {
        for (const attr of ["href", "src", "action", "formaction"]) {
          const val = el.getAttribute(attr);
          if (val && dangerousUri.test(val)) el.removeAttribute(attr);
        }
        const xlink = el.getAttributeNS("http://www.w3.org/1999/xlink", "href");
        if (xlink && dangerousUri.test(xlink)) {
          el.removeAttributeNS("http://www.w3.org/1999/xlink", "href");
        }
      });
  }


  // ---------- Bionic bolding ----------
  //
  // Skip set: elements whose text should stay untouched. Code, form controls,
  // math, and anything explicitly editable.
  const SKIP_TAGS = new Set([
    "CODE", "PRE", "KBD", "SAMP", "VAR", "TT",
    "SCRIPT", "STYLE", "NOSCRIPT",
    "INPUT", "TEXTAREA", "SELECT", "OPTION", "BUTTON",
    "MATH", "SVG"
  ]);

  function isInSkipTree(textNode) {
    let el = textNode.parentElement;
    while (el) {
      if (SKIP_TAGS.has(el.tagName)) return true;
      if (el.getAttribute && el.getAttribute("contenteditable") === "true") return true;
      el = el.parentElement;
    }
    return false;
  }

  function applyBionicToFragment(root, intensity) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        if (isInSkipTree(node)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const targets = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) targets.push(n);

    for (const textNode of targets) {
      const replacement = bionicTextNode(textNode.nodeValue, intensity);
      textNode.replaceWith(replacement);
    }
  }

  function bionicTextNode(text, intensity) {
    const frag = document.createDocumentFragment();
    const urlRe = /\bhttps?:\/\/\S+/g;

    let cursor = 0;
    let m;
    while ((m = urlRe.exec(text)) !== null) {
      if (m.index > cursor) appendWordRuns(frag, text.slice(cursor, m.index), intensity);
      frag.appendChild(document.createTextNode(m[0]));
      cursor = m.index + m[0].length;
    }
    if (cursor < text.length) appendWordRuns(frag, text.slice(cursor), intensity);
    return frag;
  }

  function appendWordRuns(frag, text, intensity) {
    const letterRun = /[A-Za-z]+/g;
    let cursor = 0;
    let m;
    while ((m = letterRun.exec(text)) !== null) {
      if (m.index > cursor) frag.appendChild(document.createTextNode(text.slice(cursor, m.index)));
      const word = m[0];
      const bc = boldCount(word.length, intensity);
      const b = document.createElement("b");
      b.textContent = word.slice(0, bc);
      frag.appendChild(b);
      if (bc < word.length) frag.appendChild(document.createTextNode(word.slice(bc)));
      cursor = m.index + m[0].length;
    }
    if (cursor < text.length) frag.appendChild(document.createTextNode(text.slice(cursor)));
  }

  function boldCount(n, intensity) {
    // Short words get fixed counts because the ratio gets ugly at small n.
    if (n <= 2) return 1;
    if (n <= 4) return 2;
    if (n <= 6) return 3;
    // For 7+ the slider takes effect. Clamp to [1, n-1] so the whole word
    // is never bolded.
    const ratio = Math.max(0.3, Math.min(0.6, Number(intensity) || 0.45));
    return Math.max(3, Math.min(n - 1, Math.round(n * ratio)));
  }


  // ---------- Toast (fallback when Readability fails) ----------

  function showToast(message) {
    const host = document.createElement("div");
    host.style.cssText = [
      "all: initial",
      "position: fixed",
      "top: 16px",
      "right: 16px",
      "z-index: 2147483647",
      "font-family: system-ui, sans-serif"
    ].join(";");
    const shadow = host.attachShadow({ mode: "open" });
    const box = document.createElement("div");
    box.textContent = message;
    box.style.cssText = [
      "background: #1a1510",
      "color: #f6f1e4",
      "padding: 10px 14px",
      "border-radius: 4px",
      "font-size: 13px",
      "box-shadow: 0 8px 24px rgba(0,0,0,0.3)",
      "max-width: 320px",
      "line-height: 1.4"
    ].join(";");
    shadow.append(box);
    document.documentElement.appendChild(host);
    setTimeout(() => host.remove(), 3800);
  }


  // ---------- Reader CSS (inlined into shadow root) ----------

  const READER_CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }

    .scrim {
      position: fixed; inset: 0;
      display: grid;
      place-items: start center;
      overflow-y: auto;
      background: rgba(10, 8, 6, 0.65);
      backdrop-filter: blur(2px);
      font-family: "Newsreader", "Iowan Old Style", "Charter", Georgia, "Times New Roman", serif;
      animation: fade-in 160ms ease-out;
    }

    @keyframes fade-in {
      from { opacity: 0; }
      to   { opacity: 1; }
    }

    .sheet {
      position: relative;
      width: min(760px, calc(100% - 2rem));
      margin: 2.25rem 0 4rem;
      padding: 3rem 3rem 4rem;
      border-radius: 3px;
      box-shadow: 0 24px 70px rgba(0, 0, 0, 0.5);
      line-height: 1.7;
    }

    /* Themes */
    .scrim[data-theme="paper"] .sheet {
      background:
        radial-gradient(900px 400px at 0% 0%, rgba(233, 217, 176, 0.35) 0%, transparent 55%),
        #f7f1e4;
      color: #1a1510;
    }
    .scrim[data-theme="paper"] b { color: #000; }

    .scrim[data-theme="neutral"] .sheet {
      background: #ffffff;
      color: #1a1a1a;
    }
    .scrim[data-theme="neutral"] b { color: #000; }

    .scrim[data-theme="night"] .sheet {
      background: #141210;
      color: #e5ddce;
    }
    .scrim[data-theme="night"] b { color: #ffffff; }
    .scrim[data-theme="night"] .byline,
    .scrim[data-theme="night"] .kicker { color: #b9ad98; }

    .close {
      position: absolute;
      top: 1rem; right: 1rem;
      width: 34px; height: 34px;
      background: transparent;
      border: 1px solid currentColor;
      color: inherit;
      border-radius: 999px;
      font: inherit;
      font-size: 20px;
      line-height: 1;
      cursor: pointer;
      opacity: 0.4;
      transition: opacity 150ms ease;
    }
    .close:hover { opacity: 1; }

    .kicker {
      font-family: "Fraunces", Georgia, serif;
      font-weight: 700;
      font-size: 0.72rem;
      letter-spacing: 0.22em;
      color: #8a7558;
      margin-bottom: 0.4rem;
    }

    .title {
      font-family: "Fraunces", "Newsreader", Georgia, serif;
      font-weight: 800;
      font-size: clamp(1.7rem, 4vw, 2.5rem);
      line-height: 1.08;
      letter-spacing: -0.02em;
      margin: 0 0 0.6rem;
      padding-right: 2.5rem;
    }

    .byline {
      font-family: "Newsreader", Georgia, serif;
      font-style: italic;
      font-size: 0.95rem;
      color: #8a7558;
      border-bottom: 1px solid rgba(120, 100, 70, 0.25);
      padding-bottom: 1rem;
      margin-bottom: 2rem;
    }

    .content { font-size: 1.08rem; }
    .scrim[data-size="small"]  .content { font-size: 0.98rem; }
    .scrim[data-size="large"]  .content { font-size: 1.2rem; }

    .content p, .content li {
      margin: 0 0 1rem;
    }
    .content h1, .content h2, .content h3, .content h4 {
      font-family: "Fraunces", Georgia, serif;
      letter-spacing: -0.01em;
      margin: 2rem 0 0.6rem;
      line-height: 1.2;
    }
    .content h2 { font-size: 1.4rem; }
    .content h3 { font-size: 1.15rem; }
    .content h4 { font-size: 1.02rem; text-transform: uppercase; letter-spacing: 0.08em; color: currentColor; opacity: 0.75; }

    .content a {
      color: inherit;
      text-decoration: underline;
      text-decoration-thickness: 1px;
      text-underline-offset: 3px;
      text-decoration-color: rgba(120, 100, 70, 0.6);
    }
    .content a:hover { text-decoration-color: currentColor; }

    .content img, .content video {
      max-width: 100%;
      height: auto;
      border-radius: 2px;
      margin: 1.2rem 0;
    }
    .content figure { margin: 1.4rem 0; }
    .content figcaption {
      font-size: 0.88rem;
      font-style: italic;
      opacity: 0.75;
      margin-top: 0.4rem;
      text-align: center;
    }

    .content blockquote {
      border-left: 3px solid rgba(120, 100, 70, 0.4);
      padding: 0.2rem 0 0.2rem 1rem;
      margin: 1.2rem 0;
      font-style: italic;
      opacity: 0.92;
    }

    .content pre, .content code, .content kbd, .content samp {
      font-family: "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace;
    }
    .content code {
      background: rgba(120, 100, 70, 0.15);
      padding: 1px 5px;
      border-radius: 2px;
      font-size: 0.88em;
    }
    .content pre {
      background: rgba(120, 100, 70, 0.12);
      padding: 1rem;
      border-radius: 3px;
      overflow-x: auto;
      font-size: 0.88em;
      line-height: 1.55;
      margin: 1.2rem 0;
    }
    .content pre code { background: transparent; padding: 0; font-size: 1em; }
    .scrim[data-theme="night"] .content code,
    .scrim[data-theme="night"] .content pre { background: rgba(255, 255, 255, 0.06); }

    .content ul, .content ol {
      padding-left: 1.5rem;
      margin: 0 0 1rem;
    }

    .content hr {
      border: none;
      border-top: 1px solid rgba(120, 100, 70, 0.3);
      margin: 2rem 0;
    }

    .content table {
      border-collapse: collapse;
      margin: 1.2rem 0;
      font-size: 0.95em;
    }
    .content th, .content td {
      border: 1px solid rgba(120, 100, 70, 0.3);
      padding: 0.5rem 0.7rem;
      text-align: left;
    }

    b {
      font-weight: 700;
      letter-spacing: inherit;
    }

    @media (max-width: 600px) {
      .sheet { padding: 1.8rem 1.3rem 2.5rem; margin: 1rem 0 2rem; }
      .close { top: 0.6rem; right: 0.6rem; }
    }
  `;
})();
