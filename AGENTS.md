# AGENTS.md — AI Agent Guide for SnapScroll

This file is written for AI coding agents (**Antigravity, Claude Code, Codex, Cursor, Copilot**, etc.) and human contributors modifying **SnapScroll**. Follow these rules to keep changes clean, privacy-safe, lightweight, and easy to merge with future upstream releases.

---

## 1. Architecture & File Map

| Path | Responsibility |
|---|---|
| `manifest.json` | MV3 config, permissions (`activeTab`, `scripting`, `storage`, `downloads`), shortcuts (`Alt+Shift+1/2/3`) |
| `lib/gsap.min.js` | Locally bundled GSAP 3.12.5 (**do NOT replace with CDN**) |
| `src/shared/storage.js` | `chrome.storage.local` settings (merge-safe!), IndexedDB captures (max 30, WebP), separate `colorHistory` (max 50) |
| `src/shared/pdf.js` | Pure-JS offline PDF 1.4 generator (Auto-fit, A4, Letter, optional page footer) |
| `src/background/service-worker.js` | On-demand capture coordinator (full-page, visible, region, element/chat, color picker) |
| `src/content/capture.js` | Injected on-demand ONLY: scrolling, sticky-header hiding, floating cancel pill, region overlay, scrollable element picker, 9×9 magnifying loupe color picker, optional sensitive-text detector |
| `src/popup/*` | Popup UI, live GSAP scanner preview, Privacy Audit, separate Color History drawer |
| `src/editor/*` | Studio Editor (vector `annotations[]` objects, word-wrapped inline text, mockup frames, carousel slicer), Image Compressor (w/ Before/After slider), History (tags + merge + combined PDF), Settings (w/ manual GitHub release check) |

---

## 2. Non-Negotiable Core Rules

1. **Privacy First:**
   - **NEVER** add `tabs`, `history`, `webNavigation`, `<all_urls>`, or any host permissions to `manifest.json`.
   - **NEVER** add background network calls, analytics, or telemetry. (The GitHub update check in Settings runs *only* on explicit user click.)
   - Keep `savePageUrl: false` and `autoBlur: false` as defaults.
2. **GSAP-Only Animations:**
   - **DO NOT** add CSS `transition:`, `@keyframes`, or `animation:` rules in `popup.css` or `editor.css`.
   - Use the locally bundled `lib/gsap.min.js` for all motion.
3. **Keep It Lightweight (Low-End Devices):**
   - Do **NOT** snapshot `mainCtx.getImageData()` in `pushUndo()` for vector annotation edits — use `pushUndo(true)` **only** for destructive pixel operations (`Crop`, etc.).
   - Debounce history saves and keep IndexedDB records compact (`image/webp`).
   - Do **NOT** bundle large WASM/ML binaries or heavy frameworks into the core extension.
4. **Update-Safe Storage Schema:**
   - Never rename or delete existing keys in `DEFAULT_SETTINGS` (`src/shared/storage.js`) — only **add** new keys with safe defaults so `{ ...DEFAULT_SETTINGS, ...saved }` preserves user preferences across updates.
   - If modifying IndexedDB stores, increment `DB_VERSION` and handle migration safely inside `onupgradeneeded`.

---

## 3. How to Add Customizations Without Breaking Future Updates

1. **Work on a dedicated Git branch** (never edit `main` directly if you plan to pull upstream updates):
   ```bash
   git checkout -b my-custom
   ```
2. **Keep changes modular & additive:**
   - Prefer adding new helper functions instead of rewriting large existing blocks.
   - Wrap experimental UI behind clear settings defaults (`enabled: false`).
   - Keep commit messages small and descriptive (one feature per commit).
3. **When pulling an upstream update (`git fetch upstream && git merge upstream/main`):**
   - **If you already implemented a feature that upstream also added (duplicate feature):**
     1. Compare **your implementation** vs **upstream's implementation** on the conflicting hunks.
     2. Choose the **cleaner/safer version** (or keep yours if it fits your workflow better) and **explicitly remove the duplicate** so both don't run twice.
     3. **Keep all other new upstream features** untouched.
     4. Test the merged result thoroughly before committing.
   - **Never** blindly run `git checkout --theirs .` (wipes your customizations) or `git checkout --ours .` (ignores new upstream fixes/features).

---

## 4. Verification Checklist (Run Before Committing)

```powershell
# 1. Verify JS syntax on every script
Get-ChildItem -Path ".\src" -Recurse -Filter "*.js" | ForEach-Object { node --check $_.FullName }

# 2. Verify zero CSS transitions / keyframes
Select-String -Path ".\src\popup\popup.css",".\src\editor\editor.css" -Pattern "transition:|@keyframes|animation:"

# 3. Verify manifest has no privacy-invasive permissions
Get-Content ".\manifest.json" -Raw | ConvertFrom-Json | Select-Object name, version, permissions, host_permissions
```

All checks must pass cleanly. Report clearly what was changed and what could not be verified live in Chrome.
