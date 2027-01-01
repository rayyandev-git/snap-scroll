# SnapScroll — Private Full-Page Capture

A fast, privacy-first Chrome Extension (Manifest V3) built as an open, local alternative to GoFullPage.

## Privacy First
- **Zero URL reading / Zero tracking:** Does **NOT** request `tabs`, `history`, `webNavigation`, or `<all_urls>` permissions.
- **On-demand only:** Uses `activeTab` + `scripting` strictly when you click capture or press a shortcut.
- **100% offline & local:** All image stitching, cropping, annotations, blur redaction, and PDF exports happen inside your browser. Zero external servers or analytics.
- **Optional local history:** Stored locally in IndexedDB. Saving page URLs is **OFF by default**.

## Features
- **Full Page Capture** (`Alt+Shift+P`) — Smart auto-scroll, hides sticky/fixed headers after slice 1, hides scrollbars, rate-limit safe, auto-scales ultra-tall pages.
- **Visible Area Capture** (`Alt+Shift+V`) — Instant snapshot of current viewport.
- **Region / Area Capture** (`Alt+Shift+S`) — Drag-to-select overlay with live dimensions (`Esc` to cancel).
- **Capture Delay** — `0s`, `3s`, or `5s` countdown ring.
- **Studio Editor** — Pan, Zoom (`Fit`, `100%`, `Ctrl+Scroll`), Crop, Arrow, Rectangle, Ellipse, Pen, Highlighter, **Blur / Pixelate**, Text, Undo/Redo.
- **Export Options** — PNG, JPEG, WebP, **PDF** (Auto-fit, A4, Letter), and Copy to Clipboard.
- **Local History Gallery** — Search, reopen in editor, quick download, delete.
- **Dark & Light Themes** — Powered by GSAP-only animations (`lib/gsap.min.js` bundled locally).

## How to Install in Chrome
1. Open Chrome and go to `chrome://extensions/`
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select this folder: `C:\Users\rayya\Desktop\SnapScroll`
5. Pin **SnapScroll** to your toolbar and enjoy private full-page captures!
