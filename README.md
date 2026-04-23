# Bionic Reader (Firefox)

A Firefox extension that extracts the article content from the current page
(using Mozilla's Readability library) and presents it in a reader-mode
overlay with bionic-style letter-head bolding applied throughout.

Code, form controls, math, URLs, and `pre/code/kbd/samp/var/tt` blocks are
left untouched so they stay legible.

## Install (local dev)

Requires Firefox 142 or later (for MV3 `data_collection_permissions` support).

Two options.

### Option A — web-ext (recommended for iteration)

```
npm install -g web-ext
cd bionic-reader
web-ext run
```

That launches a fresh Firefox profile with the extension loaded. It
auto-reloads when you edit files.

### Option B — Temporary Add-on

1. Open Firefox.
2. Go to `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on...**
4. Select `bionic-reader/manifest.json`.

The extension stays loaded until you restart Firefox.

## Use

- Click the toolbar icon, then **Transform this page**.
- Or press **Alt+Shift+B** (customizable at `about:addons` → gear icon →
  Manage Extension Shortcuts).
- Press **Esc** or click outside the sheet to close.

Popup controls: intensity (30-60%), theme (paper / neutral / night),
font size.

## How it works

1. **Background event page** listens for the toolbar popup message or the
   keyboard command, then injects `vendor/Readability.js` (once per tab)
   and `content.js` (idempotent, toggles on each run) into the active tab.
2. **content.js** clones the DOM, runs Readability to extract the article,
   then renders an overlay inside a Shadow DOM so the host page's CSS
   cannot bleed in.
3. It walks the extracted article with a TreeWalker, skips any text inside
   code/form/math elements or inside anything with `contenteditable="true"`,
   leaves URLs alone, and wraps the first ~45% of each letter run in `<b>`.
4. Settings live in `browser.storage.local`.

## Permissions

- `activeTab` — so we can only touch the tab when you explicitly trigger us.
- `scripting` — to inject Readability + content.js on demand.
- `storage` — to remember your intensity/theme/size choices.

No host permissions, no background data collection, no network calls.
Readability runs entirely client-side.

## Known limitations

- **Pages Readability doesn't understand.** Homepages, dashboards, single-
  page apps with no article-shaped content: you'll see a toast saying we
  couldn't extract an article. This is working as intended.
- **Privileged pages.** Firefox blocks content scripts on
  `about:`, `chrome:`, `view-source:`, the add-ons page, and AMO. Nothing
  we can do.
- **Images behind auth.** If the original article serves images with
  cookies/auth, the overlay will display them fine because we render
  inside the same document, not an iframe.
- **Dynamic content.** Readability snapshots the DOM at the moment you
  trigger the extension. If the page streams more content after, you'll
  need to re-trigger to pick it up.
- **Bolding artifacts on CJK and Arabic.** The current regex bolds only
  `[A-Za-z]+` runs. Other scripts pass through unbolded. Extending to
  Unicode letter classes is a few-line change if you need it (`\p{L}+`
  with the `u` flag).

## Files

```
manifest.json           MV3 manifest
background.js           Event page (command + message handler, injection)
content.js              Reader extraction + bionic + Shadow DOM overlay
popup/popup.html        Toolbar popup
popup/popup.css         Popup styles
popup/popup.js          Popup controller
icons/icon.svg          Toolbar icon
vendor/Readability.js   Mozilla Readability (Apache 2.0)
vendor/LICENSE          Readability license text
```

## License

This extension's own code: MIT (or whatever you want — it's yours).
`vendor/Readability.js` is Apache 2.0, licensed by Arc90 Inc / Mozilla.
See `vendor/LICENSE`.
