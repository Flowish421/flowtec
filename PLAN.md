# FlowTec Cross-Platform Rewrite — Implementation Plan

## Overview
Rewrite the FlowTec Screenshot Tool from PowerShell/WinForms (Windows-only) to Electron (Windows + macOS + Linux).

**Output:** `Screenshot tool/electron-app/` — a self-contained Electron app.

---

## Phase 1: Project Scaffold & Main Process

### Tasks
1. Initialize npm project with `electron`, `electron-builder` as dependencies
2. Create `main.js` — Electron main process:
   - BrowserWindow (800x600, min 700x550, dark frame)
   - System tray with context menu (Show/Hide, Quit)
   - IPC handlers (scaffold, fill in later phases)
   - `app.getPath('userData')` for config storage
   - Load `index.html`
3. Create `preload.js` — expose IPC bridge via `contextBridge`
4. Create `index.html` — empty shell loading `renderer.js` and `styles.css`
5. Create `package.json` with electron-builder config for Win/Mac/Linux

### Files to Create
```
electron-app/
├── package.json
├── main.js
├── preload.js
├── index.html
├── renderer.js
├── styles.css
└── assets/
    └── icon.png (copy from parent)
```

### Verification
- `npm start` opens a dark window with tray icon
- Window respects min size, is resizable

---

## Phase 2: UI — Dark Theme & Navigation

### Tasks
1. Build sidebar (60px wide) with nav items: Home, Images, Videos, Settings, Log
2. Build header bar (60px tall) with "FlowTec" title + "Screen Capture Suite" subtitle
3. Build panel switching system (click nav → show/hide panels)
4. Style everything to match exact color palette:
   - Background: #141414, Sidebar: #101014, Cards: #1A1A1A
   - Accent: #BFF83E, Text: #FFFFFF / #888888 / #666666
   - Fonts: system-ui (Segoe UI on Win, SF Pro on Mac, sans-serif on Linux)
5. Active nav indicator (left accent bar)
6. Logo in sidebar top (40x40)

### Key CSS Variables
```css
--bg: #141414;
--sidebar: #101014;
--card: #1A1A1A;
--accent: #BFF83E;
--text: #FFFFFF;
--text-secondary: #888888;
--text-muted: #666666;
--danger: #E53935;
--divider: #282828;
```

### Verification
- All 5 panels switch correctly
- Colors/fonts match original
- Responsive on resize

---

## Phase 3: Screenshot Capture

### Tasks
1. In main process: register global shortcut `Alt+PrintScreen` (default)
2. On trigger:
   - Use `desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1920, height: 1080 } })` to get screen capture
   - For higher quality: use screen MediaStream + canvas to capture full resolution
   - Save as PNG to `Screenshots/ss.png` (overwrite)
   - Also save timestamped copy to `PC Screenshots/screenshot_YYYY-MM-DD_HH-mm-ss.png`
   - Play beep sound (800Hz, 80ms) via Web Audio API
3. Update home panel counter
4. Add log entry: `[HH:mm:ss] Screenshot captured`
5. Send IPC to renderer to refresh gallery

### Cross-Platform Notes
- `desktopCapturer` works on all platforms
- On macOS: needs Screen Recording permission (prompt automatic)
- On Linux/Wayland: may need PipeWire; X11 works directly

### Verification
- Hotkey captures correct screen
- PNG saved to both locations
- Beep plays
- Log updates

---

## Phase 4: Screen Recording (ffmpeg)

### Tasks
1. Detect ffmpeg in PATH (`which ffmpeg` / `where ffmpeg`)
2. Build platform-specific ffmpeg command:

**Windows:**
```
ffmpeg -f gdigrab -framerate 15 -offset_x X -offset_y Y -video_size WxH -i desktop ...
```

**macOS:**
```
ffmpeg -f avfoundation -framerate 15 -i "SCREEN_INDEX:AUDIO_INDEX" ...
```

**Linux:**
```
ffmpeg -f x11grab -framerate 15 -video_size WxH -i :0.0+X,Y ...
```

3. Common output args: `-c:v libx264 -pix_fmt yuv420p -preset ultrafast -crf 23`
4. Audio: enumerate devices with `navigator.mediaDevices.enumerateDevices()`
5. Start/stop via global shortcut `Alt+F9`:
   - Start: spawn ffmpeg child process with stdin pipe
   - Stop: write `q` to stdin
6. Save to `Recordings/recording_YYYY-MM-DD_HH-mm-ss.mp4`
7. Generate thumbnail after stop: `ffmpeg -y -i video.mp4 -vframes 1 -vf scale=160:-1 thumb.png`
8. Beep: start=600+800Hz, stop=400Hz

### Verification
- Recording starts/stops on all 3 OS
- MP4 plays correctly
- Thumbnail generated
- Audio captured when enabled

---

## Phase 5: Image & Video Galleries

### Tasks
1. **Image Gallery:**
   - Scan `Screenshots/` and `PC Screenshots/` for `*.png`
   - Generate thumbnails (120x80) using canvas or sharp
   - Display in FlowLayoutPanel-style grid (CSS flexbox wrap)
   - Card: 130x120, dark bg #0A0A0F, filename below (max 18 chars)
   - Click → open with system default app (`shell.openPath()`)
2. **Video Gallery:**
   - Scan `Recordings/` for `*.mp4`
   - Load thumbnails from `.thumbs/` (generate if missing)
   - Card: 130x120, play overlay triangle, file size + date metadata
   - Click → open with system default app
3. Auto-refresh when new files appear (fs.watch)

### Verification
- All images/videos appear as thumbnails
- Clicking opens in system viewer
- New captures appear immediately

---

## Phase 6: Settings Panel

### Tasks
1. **Hotkey Binding Cards:**
   - Screenshot hotkey card: show current binding, Bind/Remove buttons
   - Recording hotkey card: same
   - Bind flow: modal dialog, listen for keydown, display detected key, save
   - Use `globalShortcut.unregister()` + `register()` to swap
   - Store in config.json (`app.getPath('userData')/config.json`)
2. **Display Selection:**
   - Dropdown populated from `screen.getAllDisplays()`
   - Show: "Display N — WxH (Primary)" format
3. **Audio Options:**
   - Mic checkbox + System Audio checkbox
   - Enumerate audio devices for mic selection
4. **Persist all settings** to config.json

### Config Schema
```json
{
  "screenshotHotkey": "Alt+PrintScreen",
  "recordingHotkey": "Alt+F9",
  "selectedDisplay": 0,
  "micEnabled": false,
  "systemAudioEnabled": true,
  "micDeviceId": null
}
```

### Verification
- Hotkeys re-bind correctly
- Settings persist across restart
- Display list accurate

---

## Phase 7: Claude Code Integration & Log Panel

### Tasks
1. **Claude Code Integration (cross-platform):**
   - Use `child_process.execSync` to find Claude Code window:
     - Windows: `powershell "Get-Process | Where-Object {$_.MainWindowTitle -like '*Claude*'}"`
     - macOS: `osascript -e 'tell app "System Events" to name of every process whose name contains "Claude"'`
     - Linux: `xdotool search --name "Claude"`
   - Simulate typing "ss" + Enter:
     - Windows: PowerShell `SendKeys`
     - macOS: `osascript` with keystroke commands
     - Linux: `xdotool type "ss" && xdotool key Return`
   - Fallback: if Claude not found, just save screenshot silently
2. **Log Panel:**
   - Monospace text area (Cascadia Code / Menlo / monospace)
   - Green text (#BFF83E) on dark bg (#1A1A1A)
   - Format: `[HH:mm:ss] message`
   - Auto-scroll to bottom

### Verification
- Claude Code receives "ss" on all platforms (where Claude is installed)
- Log shows all events with timestamps

---

## Phase 8: Packaging & Distribution

### Tasks
1. Configure electron-builder in package.json:
```json
{
  "build": {
    "appId": "com.flowtec.screentool",
    "productName": "FlowTec",
    "directories": { "output": "dist" },
    "win": { "target": ["portable", "nsis"], "icon": "assets/icon.png" },
    "mac": { "target": ["dmg", "zip"], "icon": "assets/icon.png", "category": "public.app-category.utilities" },
    "linux": { "target": ["AppImage", "deb"], "icon": "assets/icon.png", "category": "Utility" }
  }
}
```
2. Add npm scripts: `start`, `build`, `build:win`, `build:mac`, `build:linux`
3. Test build on current platform (Windows)
4. Create a simple README with install instructions

### Verification
- `npm run build` produces distributable
- App launches from built package
- All features work in packaged mode

---

## Execution Order
Phase 1 → Phase 2 → Phase 3 → Phase 4 → Phase 5 → Phase 6 → Phase 7 → Phase 8

Each phase builds on the previous. Phases 3-7 can partially overlap since they're feature-based.
