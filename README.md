# FlowTec — Screen Capture Suite

Cross-platform screenshot & screen recording tool with AI integration.

## Download

Get the latest release for your platform: [Releases](https://github.com/Flowish421/flowtec/releases)

### macOS — "App is damaged" fix

macOS blocks unsigned apps downloaded from the internet. After downloading, open **Terminal** and run:

```bash
xattr -cr ~/Downloads/FlowTec.app
```

Then open the app normally. This only needs to be done once.

> If you moved the app to `/Applications` first, run `xattr -cr /Applications/FlowTec.app` instead.

## Quick Start (Development)

```bash
npm install
npm start
```

## Features

- **Screenshot capture** with configurable global hotkey
- **Screen recording** with ffmpeg (bundled, zero install)
- **Video frame extraction** — extract 8 frames from recordings for AI analysis
- **Mouse button binding** — bind any mouse button (Right, Middle, X1, X2) as hotkey
- **Multi-monitor live preview** — see all screens in real-time, click to select
- **Image & video gallery** with thumbnails, drag & drop, and delete
- **Toast notifications** for all actions
- **Claude Code integration** — auto-sends screenshots and video frames to Claude
  - Claude Desktop App
  - Claude in CMD
  - Claude in PowerShell / Windows Terminal
- **Dark theme UI** with glassmorphism and smooth animations

## Hotkeys

| Action | Default | Description |
|--------|---------|-------------|
| Screenshot | `Alt + PrintScreen` | Capture screen + send to Claude |
| Recording | `Alt + F9` | Toggle start/stop recording |
| Video Frames | `Alt + F10` | Toggle: record, then stop + extract frames + send to Claude |

All hotkeys support keyboard keys and mouse buttons. Configurable in Settings.

## Claude Integration

FlowTec can automatically send captures to Claude:

| Target | What it finds |
|--------|--------------|
| Claude Desktop | Claude desktop app window |
| Claude in CMD | Any open cmd.exe |
| Claude in PowerShell | PowerShell / Windows Terminal |

When a screenshot is taken, FlowTec types `ss` + Enter in the target window.
When video frames are extracted, it types `vr` + Enter.

## Building

```bash
# Windows
npm run build:win

# macOS (build on Mac)
npm run build:mac

# Linux
npm run build:linux
```

## Requirements

- [Node.js](https://nodejs.org/) v18+
- ffmpeg is bundled automatically (ffmpeg-static)

## Tech Stack

- Electron 33
- ffmpeg-static (bundled)
- electron-builder (packaging)
- Pure HTML/CSS/JS (no framework)

## License

MIT
