# Mobile Control Center Pro

A professional Windows desktop dashboard for controlling multiple Android phones over USB & Wi-Fi (`ADB` + `scrcpy`), managing A-to-Z video uploads (Facebook Reels/Video, TikTok, YouTube Shorts), caption/hashtag presets, and isolated PC browser profiles — with built-in **GitHub Auto-Update**.

## Features
- **Multi-Mobile Manager:** Auto-detect USB & Wi-Fi phones, live battery %, custom nicknames, 1-click **Launch / Relaunch / Stop**, bulk multi-device actions, wireless pairing & USB-to-Wi-Fi switch.
- **Video Upload Manager (A to Z):** Drag-and-drop video library with built-in preview player, title/page/caption/hashtags editor, status tracking (`Draft -> Sent -> Uploaded`), and 1-click push to one or multiple phones (auto-scans Gallery, copies caption to clipboard, and opens Facebook/TikTok/Meta Business Suite).
- **Caption & Hashtag Presets:** Save and reuse hashtag & caption templates in 1 click.
- **PC Multi-Profile Launcher:** Launch isolated Chrome/Edge windows for multiple Facebook/creator profiles.
- **Automatic GitHub Updates:** Automatically checks and pulls updates from GitHub when launching on any PC, plus an in-app **Check & Update** button.

## Quick Setup on Any New Windows PC
1. Clone this repository:
   ```bat
   git clone https://github.com/sahin7872/mobile-control-center.git
   cd mobile-control-center
   ```
2. Double-click **`Install_On_New_PC.bat`** (auto-installs Node.js & scrcpy via `winget` if missing).
3. Double-click **`Start_Control_Center.bat`** to open **Mobile Control Center Pro**.

## Pushing Updates from Master PC
Whenever you make changes on your main PC, double-click **`Push_Update.bat`**. All other PCs will receive the update automatically next time they launch **`Start_Control_Center.bat`** or click **Update** inside the dashboard.

## Privacy Note
Personal browser profile cookies (`Facebook_Clones/Profiles/`), uploaded videos (`control-center/uploads/`), screenshots (`control-center/screenshots/`), and local device history (`control-center/data/`) are excluded via `.gitignore` and never uploaded to GitHub.
