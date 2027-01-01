# SnapScroll — Private Full-Page Capture

A fast, privacy-first Chrome Extension (Manifest V3) built as an open, local alternative to GoFullPage.

## Privacy First
- **Zero URL reading / Zero tracking:** Does **NOT** request `tabs`, `history`, `webNavigation`, or `<all_urls>` permissions.
- **On-demand only:** Uses `activeTab` + `scripting` strictly when you click capture, pick a color, or press a shortcut.
- **100% local processing:** All image stitching, cropping, annotations, non-destructive blur/redaction, compression, and PDF exports happen inside your browser.
- **No background network calls:** Even the **Check for Updates** button in Settings runs *only* when you manually click it.
- **Optional local history:** Stored locally in IndexedDB (capped at 30 captures, WebP-compressed). Saving page URLs is **OFF by default**. (Website domain is saved in the separate lightweight Color History *only* when you explicitly pick a color.)

## Features
- **Full Page Capture (`Alt+Shift+1`)** — Auto-scroll, live preview inside the GSAP scanner, hides sticky/fixed headers & scrollbars, cancelable floating pill, auto-scales ultra-tall pages.
- **Visible Area Capture (`Alt+Shift+2`)** — Instant snapshot of the current viewport.
- **Region / Area Capture (`Alt+Shift+3`)** — Drag-to-select overlay with live dimensions (`Esc` to cancel).
- **Chat / Scroll Area Capture** — Hover & click any inner scrollable chatbot (ChatGPT, Claude, Intercom, modals, sidebars) to capture the entire conversation cleanly.
- **Live Color Picker (9×9 Loupe)** — Pixel-accurate magnifying glass loupe to copy exact `#HEX` / `RGB` from any page, with a separate lightweight Color History drawer.
- **Studio Editor** — Pan, Zoom (`Fit`, `100%`, `Ctrl+Scroll`), Crop, Move/Rotate/Resize/Duplicate/Arrange shapes, Arrow styles (`Straight`, `Dashed`, `Double`, `Curved`), inline word-wrapping Text Box, Step Callouts (`1, 2, 3` auto-renumbering), Emoji/Sticker quick-stamp (`1–8` keys), 2× Magnifier Lens, Pixel Ruler, Eyedropper, Image/Logo Overlay, Spotlight Focus, Non-Destructive Blur (click to **Unblur**!), optional Auto-Blur (default OFF), Watermark, Smart Center Snap Guides, and Pin floating window.
- **Browser Mockup Frames & Social Studio** — 7 gradients + custom wallpaper upload, padding, roundness, macOS header, shadow, Headline/Footer strip, 1-click presets, and **`IG 4:5`, `IG 1:1`, `Story 9:16`, `X/YT 16:9`**.
- **Export Options** — PNG, JPEG, WebP, **PDF** (Auto-fit, A4, Letter with optional page number footer), **Instagram Carousel Auto-Slicer**, Copy Image, Copy Base64.
- **Image Compressor** — Offline batch compressor with custom Quality %, Target Size (`KB`) auto-tuner, Max Width resize, and interactive Before/After split slider.
- **Local History & Tags** — Filter by `Work`, `Bugs`, `Design`, `Other`, search, reopen, merge multiple captures side-by-side/vertically, or export combined PDF.
- **100% GSAP Animations** — Local bundled `lib/gsap.min.js`, zero CSS transitions/keyframes.

## How to Install in Chrome & Microsoft Edge
1. Open Chrome (`chrome://extensions/`) **or** Microsoft Edge (`edge://extensions/`).
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this folder: `SnapScroll`
5. Pin **SnapScroll** to your toolbar and enjoy private captures!

> **Microsoft Edge Add-ons Store ($0 FREE Auto-Updates):** See **[docs/EDGE-STORE.md](docs/EDGE-STORE.md)** and run `.\build-edge.ps1` to generate a clean store-ready ZIP package.

![How to install SnapScroll in Chrome — Developer mode toggle & Load unpacked guide](docs/install-guide.png)

## How to Update
- **If you used `git clone`:**
  ```bash
  git pull
  ```
  Then go to `chrome://extensions/` and click **Reload (↻)** on SnapScroll.
- **If you downloaded a ZIP:**
  Open **Settings → Updates & Version → Check for Updates** inside SnapScroll. When a newer release is available, download the ZIP, replace the folder contents, and click **Reload (↻)** in `chrome://extensions/`.

## Customizing Safely (Developers & AI Agents)
- If you customize SnapScroll with **Antigravity, Claude Code, Codex, Cursor**, or by hand, read **[AGENTS.md](AGENTS.md)** first!
- Work on your own branch (`git checkout -b my-custom`) so future updates can be merged with `git fetch upstream && git merge upstream/main` without losing your customizations.
- If an upstream update includes a feature you already built yourself, merge selectively: keep the cleaner version of that one feature (removing duplicates) and accept all other new upstream features.
- User settings (`chrome.storage.local`) and local history (`IndexedDB`) are merge-safe and preserved across updates.
- Follow **SemVer** for releases (`v1.0.x` patch fixes, `v1.x.0` minor features, `v2.0.0` breaking changes).
