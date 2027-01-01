# SnapScroll — Private Capture Studio, Focus Tracker & Web Toolkit

**v1.5.6** — An all-in-one, **100% local & privacy-first** Chrome / Microsoft Edge extension (Manifest V3) combining full-page & chat screenshots, an annotation & mockup studio, instant on-page text copying, offline image compression, a color picker loupe, storage monitor, and a calm local Focus & Productivity dashboard.

## 100% Local & Privacy First
- **Zero cloud / Zero telemetry:** Every screenshot, annotation, color pick, focus stat, Reel count, and YouTube log stays strictly on your device (`IndexedDB` + `chrome.storage.local`). **Zero data ever leaves your browser.**
- **Scoped permissions only:**
  - `activeTab` + `scripting` + `downloads` — on-demand page capture, copy text crop, ruler, CSV export, and saving files.
  - `tabs` + `idle` + `alarms` — local Focus timer, active/inactive tab counts, and smart video-aware idle detection (can be paused anytime in 1 click).
  - Targeted `host_permissions` (`youtube.com`, `instagram.com`, `facebook.com`, `tiktok.com`, `web.whatsapp.com`, `discord.com`, `messenger.com`) — for Reels/Shorts counters, video duration/ranking, and chat *time only* (**never reads chat messages or DMs**).
- **No background network calls:** Even **Check for Updates** in Settings runs *only* when you manually click it.
- **Auto-cleanup built in:** Local captures cap at 30 WebP-compressed items and Focus logs auto-prune after 30 days.

## Everything SnapScroll Does

### 📸 Capture & Instant Web Tools
- **Full Page Capture (`Alt+Shift+1`)** — Auto-scroll with live preview inside the GSAP scanner, hides sticky headers & scrollbars, cancelable floating pill, and auto-scales ultra-tall pages.
- **Visible Area (`Alt+Shift+2`)** & **Region / Area (`Alt+Shift+3`)** — Fast viewport or drag-to-select screenshots with live dimensions (`Esc` to cancel).
- **Chat / Scroll Area Capture** — Hover & click any inner scrollable container (ChatGPT, Claude, Intercom, modals, sidebars) to capture the full conversation cleanly.
- **Instant On-Page Copy Text (Crop)** — Drag over any text on a webpage to **auto-copy** immediately in reading order, with an inline editable preview (`Copy All` / `Copy Selected`) — no need to open the editor!
- **Live Color Picker (9×9 Loupe)** — Pixel-accurate magnifying loupe to copy `#HEX` / `RGB` from any page, with a separate lightweight Color History drawer.
- **Live Ruler & Table → CSV** — Measure spacing directly on live pages or export any HTML table to CSV in one click.

### 🎨 Studio Editor & Social Mockups
- **Smooth GSAP Quick Tour** — First-time 5-step spotlight walkthrough (including auto-opening the hidden `⋯` tools menu) with `Next →`, `← Back`, `Skip`, keyboard support, and **Replay Quick Tour** in Settings.
- **Full Vector Annotation Engine** — Pan, Zoom (`Fit`, `100%`, `Ctrl+Scroll`), Crop, Move/Rotate/Resize/Duplicate (`Ctrl+D`)/Arrange shapes, Arrow styles (`Straight`, `Dashed`, `Double`, `Curved`), inline word-wrapping Text Box, auto-renumbering Step Callouts (`① ② ③`), Emoji/Sticker quick-stamp (`1–8` keys), **Copy Text from Image (`X`)**, 2× Magnifier Lens (`L`), Pixel Ruler (`U`), Eyedropper (`I`), Spotlight (`M`), Image/Logo Overlay, Non-Destructive Blur (click to **Unblur**), optional Auto-Blur (default OFF), Watermark, Smart Center Snap Guides, Command Palette (`⌘K`), and Pin floating window.
- **Browser Mockup Frames & Social Studio** — 7 gradients + custom wallpaper upload, padding, roundness, macOS header, shadow, Headline/Footer strip, 1-click presets, and **`IG 4:5`, `IG 1:1`, `Story 9:16`, `X/YT 16:9`**.
- **Exports** — PNG, JPEG, WebP, offline **PDF** (Auto-fit, A4, Letter w/ optional page footer), **Instagram Carousel Auto-Slicer**, Copy Image, Copy Base64.

### 🎯 Local Focus & Productivity Tracker
- **Daily Focus Score (`0–100`) & Live Timer** — Calm Opal/RescueTime-style dashboard with live `HH:MM:SS` tracking pill, scope switcher (`Entire Browser` / `This Window`), popup quick `⏸ / ▶` toggle, **7-Day Focus Trend + Streak**, and Boredom & Switch Flow.
- **Separate YouTube Ranking (`0–100`)** — Tracks long videos & Shorts instantly with duration, watch %, channel, and 4 buckets: **Edu (Productive)**, **Neutral**, **Music** (counted as non-productive dopamine consumption), and **Timepass (Distraction)** — with 1-click category re-tagging.
- **Reels & Loops Tracking (IG, FB, TikTok & YT Shorts)** — Exact URL-ID tracking (`/reels/<ID>/`, `/reel/<ID>/`) with grouped **1 Reel = 1 Row**, **`N× watched`** badge, loop/replay detection, watch time, timestamps, and smart ratings (`Worth it`, `Dopamine Loop`, `Music Hit`, `Timepass`, `Neutral`).
- **Draggable 5s Live Cartoon Counter Pill** — Ultra-lightweight (~2 KB inline SVG, zero video files) floating buddy on Instagram/Facebook/TikTok/YT Shorts that reacts to your daily Reels limit, bounces for 5s on each new reel, and remembers where you dragged it.
- **Custom Site Rules & Smart Video Idle** — Click any site pill in **Top Sites Today** to re-tag & save rules; active playing videos prevent false idle pauses.

### 🗜️ Compress, History & Live Resource Monitor
- **Offline Image Compressor** — Batch compress with custom Quality %, Target Size (`KB`) auto-tuner, Max Width resize, and interactive Before/After split slider.
- **Local Capture History & Details Inspector** — Filter by `Work`, `Bugs`, `Design`, `Other`, search, merge multiple captures, export combined PDF, 2-shot pixel diff, editable metadata JSON, and an **Other Captures** filmstrip with clean side arrows (`‹` / `›`, no ugly scrollbar).
- **Storage & Live Extension Monitor** — Track SnapScroll's own storage (`MB`/quota), JS heap RAM, and event-loop responsiveness with one-click cleanup.
- **100% GSAP Animations** — Local bundled `lib/gsap.min.js`, zero CSS transitions/keyframes.

## How to Install in Chrome & Microsoft Edge
1. Open Chrome (`chrome://extensions/`) **or** Microsoft Edge (`edge://extensions/`).
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this folder: `SnapScroll`
5. Pin **SnapScroll** to your toolbar and enjoy!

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
- User settings (`chrome.storage.local`) and local history (`IndexedDB`) are merge-safe and preserved across updates.
- Follow **SemVer** for releases (`v1.x.x`).
