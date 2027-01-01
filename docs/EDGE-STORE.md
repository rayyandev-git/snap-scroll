# SnapScroll for Microsoft Edge (100% Free Auto-Updates!)

**Microsoft Edge** supports Chrome Manifest V3 natively — so **SnapScroll** runs out of the box with zero feature loss, **AND** publishing on **Microsoft Edge Add-ons** is **$0 FREE** (unlike Chrome Web Store's $5 fee) and gives users **true silent automatic updates**!

## Option A: Load Immediately in Edge (Unpacked)
1. Open Microsoft Edge and go to `edge://extensions/`
2. Enable **Developer mode** (left sidebar toggle).
3. Click **Load unpacked**.
4. Select the `SnapScroll` folder.
5. Pin **SnapScroll** to your Edge toolbar!

## Option B: Publish to Edge Add-ons Store (FREE — Silent Auto-Updates!)
1. Run `.\build-edge.ps1` in PowerShell to create a clean store-ready ZIP (`SnapScroll-Edge-v1.2.0.zip`) on your Desktop.
2. Go to **https://partner.microsoft.com/dashboard/microsoftedge/public/login** (free Microsoft account).
3. Click **Create new extension** and upload `SnapScroll-Edge-v1.2.0.zip`.
4. Fill in:
   - **Name:** `SnapScroll — Private Full-Page Capture`
   - **Category:** Productivity
   - **Privacy Policy:** 100% local processing; zero URL tracking, zero analytics, no external data collection.
   - **Icon:** `icons/icon128.png`
5. Submit for review! Once approved, **every Edge user gets silent automatic updates** whenever you upload a newer version ZIP!
