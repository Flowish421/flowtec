const { app, BrowserWindow, globalShortcut, ipcMain, screen, Tray, Menu, nativeImage, desktopCapturer, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { execSync, spawn } = require('child_process');

// Bundled ffmpeg — works on all platforms without installing anything
let ffmpegStatic;
try {
  ffmpegStatic = require('ffmpeg-static');
  // In packaged app, fix the path from asar to unpacked
  if (app.isPackaged && ffmpegStatic.includes('app.asar')) {
    ffmpegStatic = ffmpegStatic.replace('app.asar', 'app.asar.unpacked');
  }
} catch (e) {
  ffmpegStatic = null;
}

// ── Paths ──────────────────────────────────────────────────────────────────
const userDataPath = path.join(app.getPath('userData'));
const configPath = path.join(userDataPath, 'config.json');

// Directories (relative to app location for portability)
let appRoot;
if (app.isPackaged) {
  appRoot = path.dirname(app.getPath('exe'));
} else {
  appRoot = __dirname;
}

const screenshotsDir = path.join(appRoot, 'Screenshots');
const pcScreenshotsDir = path.join(appRoot, 'PC Screenshots');
const recordingsDir = path.join(appRoot, 'Recordings');
const thumbsDir = path.join(recordingsDir, '.thumbs');

// Ensure directories exist
[screenshotsDir, pcScreenshotsDir, recordingsDir, thumbsDir].forEach(d => {
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
});

// ── Config ─────────────────────────────────────────────────────────────────
const defaultConfig = {
  screenshotHotkey: 'Alt+PrintScreen',
  recordingHotkey: 'Alt+F9',
  selectedDisplay: 0,
  micEnabled: false,
  systemAudioEnabled: true
};

let config = { ...defaultConfig };

function loadConfig() {
  try {
    if (fs.existsSync(configPath)) {
      const data = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      config = { ...defaultConfig, ...data };
    }
  } catch (e) {
    config = { ...defaultConfig };
  }
}

function saveConfig() {
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
}

// ── State ──────────────────────────────────────────────────────────────────
let mainWindow = null;
let tray = null;
let isRecording = false;
let ffmpegProcess = null;
let screenshotCount = 0;
let recordingCount = 0;

// ── Window ─────────────────────────────────────────────────────────────────
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 800,
    height: 600,
    minWidth: 700,
    minHeight: 550,
    backgroundColor: '#141414',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    show: false
  });

  mainWindow.loadFile('index.html');
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('close', (e) => {
    if (process.platform === 'darwin') {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

// ── Tray ───────────────────────────────────────────────────────────────────
function createTray() {
  const iconPath = path.join(__dirname, 'assets', 'icon.png');
  const icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  tray = new Tray(icon);

  const contextMenu = Menu.buildFromTemplate([
    { label: 'Show FlowTec', click: () => mainWindow.show() },
    { type: 'separator' },
    { label: 'Quit', click: () => { app.quit(); } }
  ]);

  tray.setToolTip('FlowTec Screen Capture Suite');
  tray.setContextMenu(contextMenu);
  tray.on('click', () => mainWindow.show());
}

// ── Screenshot ─────────────────────────────────────────────────────────────
async function takeScreenshot() {
  try {
    const displays = screen.getAllDisplays();
    const targetDisplay = displays[config.selectedDisplay] || displays[0];
    const { bounds } = targetDisplay;
    const scaleFactor = targetDisplay.scaleFactor || 1;

    const thumbWidth = Math.floor(bounds.width * scaleFactor);
    const thumbHeight = Math.floor(bounds.height * scaleFactor);

    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: thumbWidth, height: thumbHeight }
    });

    // Find matching source for selected display
    let source = sources[config.selectedDisplay] || sources[0];

    if (!source) {
      sendLog('Screenshot failed: no screen source found');
      return;
    }

    const image = source.thumbnail;
    const pngBuffer = image.toPNG();

    // Save as ss.png (overwrite)
    const ssPath = path.join(screenshotsDir, 'ss.png');
    fs.writeFileSync(ssPath, pngBuffer);

    // Save timestamped copy
    const timestamp = formatTimestamp();
    const pcPath = path.join(pcScreenshotsDir, `screenshot_${timestamp}.png`);
    fs.writeFileSync(pcPath, pngBuffer);

    screenshotCount++;
    sendLog(`Screenshot captured`);
    mainWindow.webContents.send('screenshot-taken', { count: screenshotCount });
    mainWindow.webContents.send('refresh-gallery');

    // Try Claude Code integration
    sendToClaudeCode();

  } catch (err) {
    sendLog(`Screenshot error: ${err.message}`);
  }
}

// ── Claude Code Integration ────────────────────────────────────────────────
function sendToClaudeCode() {
  const platform = process.platform;
  try {
    if (platform === 'win32') {
      // Find Claude Code window and send "ss" + Enter
      const ps = `
        Add-Type -AssemblyName System.Windows.Forms
        $procs = Get-Process | Where-Object { $_.MainWindowTitle -like '*Claude*' -and $_.MainWindowHandle -ne 0 }
        if ($procs) {
          $hwnd = $procs[0].MainWindowHandle
          Add-Type @'
            using System;
            using System.Runtime.InteropServices;
            public class WinAPI {
              [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
              [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
            }
'@
          [WinAPI]::ShowWindow($hwnd, 9)
          Start-Sleep -Milliseconds 200
          [WinAPI]::SetForegroundWindow($hwnd)
          Start-Sleep -Milliseconds 400
          [System.Windows.Forms.SendKeys]::SendWait('ss')
          Start-Sleep -Milliseconds 80
          [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
          Write-Output 'sent'
        }
      `;
      const result = execSync(`powershell -NoProfile -Command "${ps.replace(/"/g, '\\"')}"`, { timeout: 5000 }).toString().trim();
      if (result === 'sent') sendLog('Screenshot -> Claude Code');
    } else if (platform === 'darwin') {
      const script = `
        tell application "System Events"
          set claudeProcs to every process whose name contains "Claude"
          if (count of claudeProcs) > 0 then
            set frontmost of item 1 of claudeProcs to true
            delay 0.4
            keystroke "ss"
            delay 0.08
            keystroke return
            return "sent"
          end if
        end tell
      `;
      const result = execSync(`osascript -e '${script.replace(/'/g, "'\\''")}'`, { timeout: 5000 }).toString().trim();
      if (result === 'sent') sendLog('Screenshot -> Claude Code');
    } else {
      // Linux - xdotool
      try {
        const wid = execSync('xdotool search --name "Claude" | head -1', { timeout: 3000 }).toString().trim();
        if (wid) {
          execSync(`xdotool windowactivate ${wid} && sleep 0.4 && xdotool type "ss" && sleep 0.08 && xdotool key Return`, { timeout: 5000 });
          sendLog('Screenshot -> Claude Code');
        }
      } catch (e) {
        // xdotool not installed or Claude not found
      }
    }
  } catch (e) {
    // Claude Code not found — silent fail
  }
}

// ── Screen Recording ───────────────────────────────────────────────────────
function startRecording() {
  if (isRecording) return;

  const ffmpegPath = findFfmpeg();
  if (!ffmpegPath) {
    sendLog('ffmpeg not found in PATH');
    mainWindow.webContents.send('recording-status', { recording: false, error: 'ffmpeg not found' });
    return;
  }

  const displays = screen.getAllDisplays();
  const target = displays[config.selectedDisplay] || displays[0];
  const { bounds } = target;
  const timestamp = formatTimestamp();
  const outputFile = path.join(recordingsDir, `recording_${timestamp}.mp4`);

  const args = buildFfmpegArgs(bounds, outputFile);

  ffmpegProcess = spawn(ffmpegPath, args, {
    stdin: 'pipe',
    stdio: ['pipe', 'pipe', 'pipe']
  });

  ffmpegProcess.on('close', (code) => {
    isRecording = false;
    ffmpegProcess = null;
    recordingCount++;
    sendLog('Recording stopped');
    mainWindow.webContents.send('recording-status', { recording: false, count: recordingCount });
    mainWindow.webContents.send('refresh-gallery');

    // Generate thumbnail
    generateVideoThumb(outputFile);
  });

  ffmpegProcess.on('error', (err) => {
    sendLog(`Recording error: ${err.message}`);
    isRecording = false;
    ffmpegProcess = null;
    mainWindow.webContents.send('recording-status', { recording: false });
  });

  isRecording = true;
  sendLog(`Recording started (Display ${config.selectedDisplay + 1})`);
  mainWindow.webContents.send('recording-status', { recording: true });
}

function stopRecording() {
  if (!isRecording || !ffmpegProcess) return;
  try {
    ffmpegProcess.stdin.write('q');
    ffmpegProcess.stdin.end();
    // Fallback kill after 10 seconds
    setTimeout(() => {
      if (ffmpegProcess) {
        ffmpegProcess.kill('SIGKILL');
      }
    }, 10000);
  } catch (e) {
    sendLog(`Stop error: ${e.message}`);
  }
}

function toggleRecording() {
  if (isRecording) {
    stopRecording();
  } else {
    startRecording();
  }
}

function buildFfmpegArgs(bounds, outputFile) {
  const platform = process.platform;
  const args = [];

  if (platform === 'win32') {
    args.push('-f', 'gdigrab', '-framerate', '15',
      '-offset_x', String(bounds.x), '-offset_y', String(bounds.y),
      '-video_size', `${bounds.width}x${bounds.height}`,
      '-i', 'desktop');
  } else if (platform === 'darwin') {
    // avfoundation — screen index matches display index
    const screenIdx = String(config.selectedDisplay + 1);
    const audioArg = config.systemAudioEnabled ? ':0' : '';
    args.push('-f', 'avfoundation', '-framerate', '15',
      '-i', `${screenIdx}${audioArg}`);
  } else {
    // x11grab for Linux
    const display = process.env.DISPLAY || ':0.0';
    args.push('-f', 'x11grab', '-framerate', '15',
      '-video_size', `${bounds.width}x${bounds.height}`,
      '-i', `${display}+${bounds.x},${bounds.y}`);
  }

  // Audio (mic) — platform-specific
  if (config.micEnabled) {
    if (platform === 'win32') {
      args.push('-f', 'dshow', '-i', 'audio=Microphone');
    } else if (platform === 'linux') {
      args.push('-f', 'pulse', '-i', 'default');
    }
    // macOS mic handled via avfoundation audio index
  }

  // Output settings
  args.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-preset', 'ultrafast', '-crf', '23', '-y', outputFile);

  return args;
}

function generateVideoThumb(videoPath) {
  const ffmpegPath = findFfmpeg();
  if (!ffmpegPath) return;

  const baseName = path.basename(videoPath, '.mp4');
  const thumbPath = path.join(thumbsDir, `${baseName}.png`);

  try {
    execSync(`"${ffmpegPath}" -y -i "${videoPath}" -vframes 1 -vf scale=160:-1 "${thumbPath}"`, { timeout: 10000 });
  } catch (e) {
    // Thumbnail generation failed silently
  }
}

function findFfmpeg() {
  // 1. Use bundled ffmpeg-static first
  if (ffmpegStatic && fs.existsSync(ffmpegStatic)) {
    return ffmpegStatic;
  }
  // 2. Fallback to system ffmpeg
  try {
    const cmd = process.platform === 'win32' ? 'where ffmpeg' : 'which ffmpeg';
    return execSync(cmd, { timeout: 3000 }).toString().trim().split('\n')[0].trim();
  } catch (e) {
    return null;
  }
}

// ── Gallery Data ───────────────────────────────────────────────────────────
function getImages() {
  const images = [];
  for (const dir of [screenshotsDir, pcScreenshotsDir]) {
    if (!fs.existsSync(dir)) continue;
    const files = fs.readdirSync(dir).filter(f => /\.(png|jpg|jpeg|gif|bmp)$/i.test(f));
    for (const file of files) {
      const fullPath = path.join(dir, file);
      try {
        const stat = fs.statSync(fullPath);
        images.push({
          name: file,
          path: fullPath,
          size: stat.size,
          modified: stat.mtimeMs
        });
      } catch (e) {}
    }
  }
  return images.sort((a, b) => b.modified - a.modified);
}

function getVideos() {
  if (!fs.existsSync(recordingsDir)) return [];
  const files = fs.readdirSync(recordingsDir).filter(f => /\.mp4$/i.test(f));
  return files.map(file => {
    const fullPath = path.join(recordingsDir, file);
    const baseName = path.basename(file, '.mp4');
    const thumbPath = path.join(thumbsDir, `${baseName}.png`);
    try {
      const stat = fs.statSync(fullPath);
      return {
        name: file,
        path: fullPath,
        thumbPath: fs.existsSync(thumbPath) ? thumbPath : null,
        size: stat.size,
        modified: stat.mtimeMs
      };
    } catch (e) {
      return null;
    }
  }).filter(Boolean).sort((a, b) => b.modified - a.modified);
}

// ── Helpers ────────────────────────────────────────────────────────────────
function formatTimestamp() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

function pad(n) { return String(n).padStart(2, '0'); }

function sendLog(msg) {
  const time = new Date().toLocaleTimeString('en-GB', { hour12: false });
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('log', `[${time}] ${msg}`);
  }
}

// ── Hotkey Registration ────────────────────────────────────────────────────
function registerHotkeys() {
  globalShortcut.unregisterAll();

  try {
    globalShortcut.register(config.screenshotHotkey, () => takeScreenshot());
  } catch (e) {
    sendLog(`Failed to bind screenshot hotkey: ${config.screenshotHotkey}`);
  }

  try {
    globalShortcut.register(config.recordingHotkey, () => toggleRecording());
  } catch (e) {
    sendLog(`Failed to bind recording hotkey: ${config.recordingHotkey}`);
  }
}

// ── IPC Handlers ───────────────────────────────────────────────────────────
function setupIPC() {
  ipcMain.handle('get-config', () => config);

  ipcMain.handle('save-config', (_, newConfig) => {
    config = { ...config, ...newConfig };
    saveConfig();
    registerHotkeys();
    return config;
  });

  ipcMain.handle('get-displays', () => {
    return screen.getAllDisplays().map((d, i) => ({
      index: i,
      width: d.bounds.width,
      height: d.bounds.height,
      primary: d.bounds.x === 0 && d.bounds.y === 0
    }));
  });

  ipcMain.handle('get-images', () => getImages());
  ipcMain.handle('get-videos', () => getVideos());

  ipcMain.handle('take-screenshot', () => takeScreenshot());
  ipcMain.handle('toggle-recording', () => toggleRecording());

  ipcMain.handle('open-file', (_, filePath) => {
    shell.openPath(filePath);
  });

  ipcMain.handle('open-folder', (_, folderPath) => {
    shell.openPath(folderPath);
  });

  ipcMain.handle('get-image-data', (_, filePath) => {
    try {
      const buf = fs.readFileSync(filePath);
      return `data:image/png;base64,${buf.toString('base64')}`;
    } catch (e) {
      return null;
    }
  });

  ipcMain.handle('get-state', () => ({
    recording: isRecording,
    screenshotCount,
    recordingCount
  }));
}

// ── App Lifecycle ──────────────────────────────────────────────────────────
app.whenReady().then(() => {
  loadConfig();
  createWindow();
  createTray();
  setupIPC();
  registerHotkeys();

  sendLog('FlowTec started');
  sendLog(`Screenshot: ${config.screenshotHotkey}`);
  sendLog(`Recording: ${config.recordingHotkey}`);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else mainWindow.show();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    if (isRecording) stopRecording();
    app.quit();
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (isRecording) stopRecording();
});
