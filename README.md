# FlowTec - Screen Capture Suite

Cross-platform screenshot & screen recording tool.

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

### Requirements
- [Node.js](https://nodejs.org/) (v18 or newer)
- [ffmpeg](https://ffmpeg.org/download.html) (for screen recording)

### Install & Run
```bash
npm install
npm start
```

That's it! The app will open.

## Features
- **Screenshot capture** with configurable global hotkey (default: Alt+PrintScreen)
- **Screen recording** with ffmpeg (default: Alt+F9)
- **Image & video gallery** with thumbnails
- **Dark theme** UI (Medal.tv-inspired)
- **Claude Code integration** — auto-sends screenshots to Claude
- Works on **Windows**, **macOS**, and **Linux**

## Hotkeys
| Action | Default Hotkey |
|--------|---------------|
| Screenshot | Alt + PrintScreen |
| Start/Stop Recording | Alt + F9 |

Hotkeys can be customized in Settings.

## Building for Distribution

```bash
# Windows
npm run build:win

# macOS (must be built on a Mac)
npm run build:mac

# Linux
npm run build:linux
```

## ffmpeg Installation

### Windows
Download from https://ffmpeg.org/download.html and add to PATH.

### macOS
```bash
brew install ffmpeg
```

### Linux
```bash
sudo apt install ffmpeg
```
