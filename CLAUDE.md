# FlowTec — Screen Capture Suite

## Overview
FlowTec is a cross-platform Electron app for screenshot capture, screen recording, and Claude Code integration. Built for Windows, macOS, and Linux.

**Path:** `C:\Users\ahmed\Desktop\Alida\Tools-Agents\Flows Claude Tools\Screenshot tool\electron-app\`
**GitHub:** `https://github.com/Flowish421/flowtec.git`
**Version:** 2.2.0

## Architecture

```
electron-app/
  main.js          — Electron main process (hotkeys, capture, ffmpeg, Claude integration)
  preload.js       — IPC bridge (contextBridge)
  renderer.js      — UI logic (panels, gallery, bindings, toasts, monitor preview)
  index.html       — App shell (sidebar nav, 5 panels, modals)
  styles.css       — Full dark theme (design tokens, animations, glassmorphism)
  assets/icon.png  — App icon
  package.json     — Electron 33 + ffmpeg-static + electron-builder
```

## Commands

```bash
npm install        # Install dependencies
npm start          # Run in dev mode (npx electron .)
npm run build:win  # Build Windows installer
npm run build:mac  # Build macOS dmg
npm run build:linux # Build Linux AppImage
```

## Features

### 3 Hotkeys (all bindable to keyboard or mouse buttons)
| Hotkey | Default | Action |
|--------|---------|--------|
| Screenshot | Alt+PrintScreen | Capture screen, save ss.png, send "ss" to Claude |
| Recording | Alt+F9 | Toggle start/stop screen recording (ffmpeg) |
| Video Frames | Alt+F10 | Toggle: 1st press=record, 2nd press=stop+extract 8 frames+send "vr" to Claude |

### Mouse Button Binding
- Bind any mouse button: Right, Middle, X1 (back), X2 (forward)
- Combine with modifiers: Alt+MouseX1, Ctrl+MouseRight, etc.
- Detection via persistent PowerShell process polling GetAsyncKeyState (temp .ps1 file)

### Claude Integration (3 targets, independently toggleable)
| Target | Process Detection |
|--------|------------------|
| Claude Desktop | Non-terminal window with "Claude" in title |
| Claude in CMD | cmd.exe (any open window) |
| Claude in PowerShell | powershell.exe / pwsh.exe / WindowsTerminal.exe (any open window) |

- Sends "ss" (screenshot) or "vr" (video frames) + Enter via PowerShell SendKeys
- Handles Caps Lock toggle (same as original PS version)
- Uses temp .ps1 files executed with `-File` (avoids escape issues with inline `-Command`)

### Multi-Monitor Live Preview
- Home panel shows live thumbnails of all connected displays
- Auto-refreshes every 3 seconds
- Click to select which monitor to capture
- Shows resolution, primary badge, active indicator

### Gallery (Images + Videos)
- Thumbnails for all screenshots and recordings
- **Delete**: X button on hover, confirmation modal
- **Drag & Drop**: Drag files from gallery to other apps (uses Electron startDrag)
- **Open**: Click to open in system default viewer

### Toast Notifications
- Bottom-right popup (2.5s auto-dismiss)
- Types: success (green), info (purple), danger (red)
- Triggers: screenshot, recording start/stop, delete, display select

### Screen Recording
- ffmpeg-based (bundled via ffmpeg-static, zero install)
- Platform-specific capture: gdigrab (Win), avfoundation (Mac), x11grab (Linux)
- Mic + system audio options
- Auto-generates video thumbnails
- yuv420p pixel format for Windows compatibility

## Design
- Dark theme: #08080c background, #6c5ce7 purple accent gradient
- Glassmorphism: backdrop-filter blur, subtle glass overlays
- Sidebar: 68px, gradient active indicator with glow
- Gradient text header, version badge pill
- Smooth animations: spring easing, panel transitions, breathing status dots
- Custom scrollbars, checkboxes, select dropdowns
- Accessible: prefers-reduced-motion support, focus-visible outlines

## Security
- **Path validation**: All IPC file operations restricted to app directories (isPathAllowed)
- **Config whitelist**: Only known keys accepted (prevents prototype pollution)
- **Context isolation**: nodeIntegration=false, contextBridge IPC only
- **No arbitrary exec**: File paths validated before shell.openPath

## Key Technical Decisions
- PowerShell scripts written to temp .ps1 files (stdin pipe + here-strings don't work reliably)
- [Console]::WriteLine + Flush used instead of Write-Output (buffering issues)
- Mouse polling via GetAsyncKeyState at 30ms intervals (Electron globalShortcut doesn't support mouse)
- Single AudioContext reused for all beep sounds (prevents WebAudio leak)
- IPC listeners replaced per channel in preload (prevents accumulation on HMR)
- forceQuit flag for macOS close vs quit distinction

## Config
Stored at `%APPDATA%/flowtec/config.json`:
```json
{
  "screenshotHotkey": "Alt+PrintScreen",
  "recordingHotkey": "Alt+F9",
  "videoFramesHotkey": "Alt+F10",
  "selectedDisplay": 0,
  "micEnabled": false,
  "systemAudioEnabled": true,
  "sendToClaudeDesktop": true,
  "sendToClaudeCMD": false,
  "sendToClaudePS": false
}
```

## Claude Commands
| Command | Triggered by | Action |
|---------|-------------|--------|
| `ss` | Screenshot hotkey | Claude reads `Screenshots/ss.png` |
| `vr` | Video Frames hotkey (2nd press) | Claude reads `Frames/frame_1.png` through `frame_8.png` |
