const { app, BrowserWindow, globalShortcut, ipcMain, screen, Tray, Menu, nativeImage, desktopCapturer, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { exec, execSync, spawn } = require('child_process');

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
const userDataPath = app.getPath('userData');
const configPath = path.join(userDataPath, 'config.json');

// Use user-specific Documents folder for output (avoids permission issues)
let appRoot;
if (app.isPackaged) {
  const docsDir = app.getPath('documents');
  appRoot = path.join(docsDir, 'FlowTec');
} else {
  appRoot = __dirname;
}

const screenshotsDir = path.join(appRoot, 'Screenshots');
const pcScreenshotsDir = path.join(appRoot, 'PC Screenshots');
const recordingsDir = path.join(appRoot, 'Recordings');
const thumbsDir = path.join(recordingsDir, '.thumbs');
const framesDir = path.join(appRoot, 'Frames');

// Ensure directories exist with error handling
[screenshotsDir, pcScreenshotsDir, recordingsDir, thumbsDir, framesDir].forEach(d => {
  try {
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
    // Verify write permission
    fs.accessSync(d, fs.constants.W_OK);
  } catch (e) {
    console.error(`Cannot create/access directory ${d}: ${e.message}`);
  }
});

// ── Config ─────────────────────────────────────────────────────────────────
const defaultConfig = {
  screenshotHotkey: 'Alt+PrintScreen',
  recordingHotkey: 'Alt+F9',
  videoFramesHotkey: 'Alt+F10',
  selectedDisplay: 0,
  micEnabled: false,
  systemAudioEnabled: true,
  sendToClaudeDesktop: true,
  sendToClaudeCMD: false,
  sendToClaudePS: false
};

const allowedConfigKeys = Object.keys(defaultConfig);

let config = { ...defaultConfig };

function loadConfig() {
  try {
    if (fs.existsSync(configPath)) {
      const data = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      // Only merge known keys to prevent prototype pollution
      for (const key of allowedConfigKeys) {
        if (key in data) config[key] = data[key];
      }
    }
  } catch (e) {
    config = { ...defaultConfig };
  }
}

function saveConfig() {
  try {
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  } catch (e) {
    console.error(`Failed to save config: ${e.message}`);
  }
}

// ── Path Validation ───────────────────────────────────────────────────────
const allowedDirs = [screenshotsDir, pcScreenshotsDir, recordingsDir, thumbsDir, framesDir];

function isPathAllowed(filePath) {
  const resolved = path.resolve(filePath);
  return allowedDirs.some(dir => resolved.startsWith(dir + path.sep) || resolved === dir);
}

// ── Mouse Button Helpers ──────────────────────────────────────────────────
// Mouse button names used in config (matches renderer.js)
const MOUSE_BUTTONS = ['MouseRight', 'MouseMiddle', 'MouseX1', 'MouseX2'];
// VK codes for GetAsyncKeyState polling
const MOUSE_VK = { MouseRight: 0x02, MouseMiddle: 0x04, MouseX1: 0x05, MouseX2: 0x06 };
const MOD_VK = { Ctrl: 0x11, Alt: 0x12, Shift: 0x10 };

function isMouseHotkey(hotkey) {
  return MOUSE_BUTTONS.some(b => hotkey.includes(b));
}

// ── State ──────────────────────────────────────────────────────────────────
let mainWindow = null;
let tray = null;
let forceQuit = false;
let isRecording = false;
let ffmpegProcess = null;
let screenshotCount = 0;
let recordingCount = 0;
let mousePoller = null; // persistent PowerShell process for mouse hotkeys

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

  // Fix #15: macOS close should hide, but allow quit via app.quit()
  mainWindow.on('close', (e) => {
    if (process.platform === 'darwin' && !forceQuit) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function showWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
  } else {
    createWindow();
  }
}

// ── Tray ───────────────────────────────────────────────────────────────────
function createTray() {
  const iconPath = path.join(__dirname, 'assets', 'icon.png');
  // Fix #23: handle missing icon gracefully
  let icon;
  try {
    icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
    if (icon.isEmpty()) throw new Error('Empty icon');
  } catch (e) {
    console.error('Tray icon failed, using default');
    return;
  }

  tray = new Tray(icon);

  const contextMenu = Menu.buildFromTemplate([
    // Fix #5: null-safe window show
    { label: 'Show FlowTec', click: () => showWindow() },
    { type: 'separator' },
    { label: 'Quit', click: () => { app.quit(); } }
  ]);

  tray.setToolTip('FlowTec Screen Capture Suite');
  tray.setContextMenu(contextMenu);
  tray.on('click', () => showWindow());
}

// ── Screenshot ─────────────────────────────────────────────────────────────
async function takeScreenshot() {
  try {
    // Fix #11: hide window before capture to avoid capturing itself
    const wasVisible = mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible();
    if (wasVisible) mainWindow.hide();
    await new Promise(r => setTimeout(r, 150));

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

    // Fix #12: match source by display_id instead of array index
    let source = sources.find(s => s.display_id === String(targetDisplay.id)) || sources[0];

    if (!source) {
      sendLog('Screenshot failed: no screen source found');
      if (wasVisible) showWindow();
      return;
    }

    const image = source.thumbnail;
    const pngBuffer = image.toPNG();

    // Save as ss.png (overwrite)
    const ssPath = path.join(screenshotsDir, 'ss.png');
    try {
      fs.writeFileSync(ssPath, pngBuffer);
    } catch (writeErr) {
      sendLog(`Failed to save ss.png: ${writeErr.message}`);
    }

    // Save timestamped copy
    const timestamp = formatTimestamp();
    const pcPath = path.join(pcScreenshotsDir, `screenshot_${timestamp}.png`);
    try {
      fs.writeFileSync(pcPath, pngBuffer);
    } catch (writeErr) {
      sendLog(`Failed to save timestamped screenshot: ${writeErr.message}`);
    }

    screenshotCount++;
    sendLog(`Screenshot captured`);
    // Fix #6: null-safe webContents.send
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('screenshot-taken', { count: screenshotCount });
      mainWindow.webContents.send('refresh-gallery');
    }

    // Restore window before Claude integration (Claude needs to become foreground)
    if (wasVisible) showWindow();

    // Try Claude Code integration
    sendToClaudeCode();

  } catch (err) {
    sendLog(`Screenshot error: ${err.message}`);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
  }
}

// ── Claude Code Integration ────────────────────────────────────────────────
function sendToClaudeCode() {
  if (!config.sendToClaudeDesktop && !config.sendToClaudeCMD && !config.sendToClaudePS) return;

  const platform = process.platform;

  if (platform === 'win32') {
    sendToClaudeWindows();
  } else if (platform === 'darwin') {
    sendToClaudeMac();
  } else {
    sendToClaudeLinux();
  }
}

// Windows: write a .ps1 temp file and execute it (avoids quote/escape issues)
function sendToClaudeWindows() {
  const os = require('os');
  const scriptPath = path.join(os.tmpdir(), 'flowtec_claude_send.ps1');

  // Build target blocks
  const targets = [];

  if (config.sendToClaudeDesktop) {
    targets.push(`
$allTerms = @('cmd','powershell','pwsh','WindowsTerminal','mintty','ConEmu','ConEmu64')
$desk = Get-Process | Where-Object {
  $_.MainWindowTitle -like '*Claude*' -and $_.MainWindowHandle -ne 0 -and $allTerms -notcontains $_.ProcessName
} | Select-Object -First 1
if ($desk) { Send-SS $desk.MainWindowHandle; [Console]::WriteLine('desktop') }
`);
  }

  if (config.sendToClaudeCMD) {
    targets.push(`
$cmdWin = Get-Process -Name cmd -ErrorAction SilentlyContinue | Where-Object {
  $_.MainWindowHandle -ne 0
} | Select-Object -First 1
if ($cmdWin) { Send-SS $cmdWin.MainWindowHandle; [Console]::WriteLine('cmd') }
`);
  }

  if (config.sendToClaudePS) {
    targets.push(`
$psNames = @('powershell','pwsh','WindowsTerminal')
$psWin = Get-Process | Where-Object {
  $_.MainWindowHandle -ne 0 -and $psNames -contains $_.ProcessName
} | Select-Object -First 1
if ($psWin) { Send-SS $psWin.MainWindowHandle; [Console]::WriteLine('ps') }
`);
  }

  if (targets.length === 0) return;

  const ps1 = `Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class W {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
}
'@

function Send-SS($hwnd) {
  [W]::ShowWindow($hwnd, 9)
  Start-Sleep -Milliseconds 200
  [W]::SetForegroundWindow($hwnd)
  Start-Sleep -Milliseconds 400
  $capsOn = [System.Windows.Forms.Control]::IsKeyLocked([System.Windows.Forms.Keys]::CapsLock)
  if ($capsOn) { [W]::keybd_event(0x14,0,0,[UIntPtr]::Zero); [W]::keybd_event(0x14,0,2,[UIntPtr]::Zero) }
  [System.Windows.Forms.SendKeys]::SendWait('ss')
  Start-Sleep -Milliseconds 80
  [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
  if ($capsOn) { [W]::keybd_event(0x14,0,0,[UIntPtr]::Zero); [W]::keybd_event(0x14,0,2,[UIntPtr]::Zero) }
}

${targets.join('\n')}
[Console]::Out.Flush()
`;

  try {
    fs.writeFileSync(scriptPath, ps1);
  } catch (e) {
    sendLog(`Failed to write Claude send script: ${e.message}`);
    return;
  }

  exec(`powershell -NoProfile -ExecutionPolicy Bypass -File "${scriptPath}"`, { timeout: 8000 }, (err, stdout) => {
    // Clean up temp file
    try { fs.unlinkSync(scriptPath); } catch (e) {}
    if (!stdout) {
      if (err) sendLog(`Claude send error: ${err.message.slice(0, 100)}`);
      return;
    }
    const result = stdout.trim();
    if (result.includes('desktop')) sendLog('Screenshot -> Claude Desktop');
    if (result.includes('cmd')) sendLog('Screenshot -> Claude CMD');
    if (result.includes('ps')) sendLog('Screenshot -> Claude PowerShell');
  });
}

function sendToClaudeMac() {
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
  exec(`osascript -e '${script.replace(/'/g, "'\\''")}'`, { timeout: 5000 }, (err, stdout) => {
    if (stdout && stdout.trim() === 'sent') sendLog('Screenshot -> Claude');
  });
}

function sendToClaudeLinux() {
  exec('xdotool search --name "Claude" | head -1', { timeout: 3000 }, (err, stdout) => {
    const wid = stdout && stdout.trim();
    if (wid) {
      exec(`xdotool windowactivate ${wid} && sleep 0.4 && xdotool type "ss" && sleep 0.08 && xdotool key Return`, { timeout: 5000 }, () => {
        sendLog('Screenshot -> Claude');
      });
    }
  });
}

// ── Screen Recording ───────────────────────────────────────────────────────
let killTimer = null;

function startRecording() {
  if (isRecording) return;

  // Verify write permission before starting
  try {
    fs.accessSync(recordingsDir, fs.constants.W_OK);
  } catch (e) {
    sendLog(`Cannot write to recordings directory: ${e.message}`);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('recording-status', { recording: false, error: 'No write permission' });
    }
    return;
  }

  const ffmpegPath = findFfmpeg();
  if (!ffmpegPath) {
    sendLog('ffmpeg not found — recording requires ffmpeg');
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('recording-status', { recording: false, error: 'ffmpeg not found' });
    }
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

  // Drain stdout/stderr to prevent buffer deadlock
  if (ffmpegProcess.stdout) {
    ffmpegProcess.stdout.on('data', () => {});
  }
  if (ffmpegProcess.stderr) {
    ffmpegProcess.stderr.on('data', (data) => {
      const msg = data.toString().trim();
      if (msg.toLowerCase().includes('error')) {
        sendLog(`ffmpeg: ${msg.slice(0, 200)}`);
      }
    });
  }

  // Fix #14: only count successful recordings
  ffmpegProcess.on('close', (code) => {
    if (killTimer) { clearTimeout(killTimer); killTimer = null; }
    isRecording = false;
    ffmpegProcess = null;
    if (code === 0) {
      recordingCount++;
      sendLog('Recording saved');
      generateVideoThumb(outputFile);
    } else {
      sendLog(`Recording ended (exit code ${code})`);
      // Clean up failed file
      try { if (fs.existsSync(outputFile)) fs.unlinkSync(outputFile); } catch (e) {}
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('recording-status', { recording: false, count: recordingCount });
      mainWindow.webContents.send('refresh-gallery');
    }
  });

  ffmpegProcess.on('error', (err) => {
    if (killTimer) { clearTimeout(killTimer); killTimer = null; }
    sendLog(`Recording error: ${err.message}`);
    isRecording = false;
    ffmpegProcess = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('recording-status', { recording: false, error: err.message });
    }
  });

  isRecording = true;
  sendLog(`Recording started (Display ${config.selectedDisplay + 1})`);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('recording-status', { recording: true });
  }
}

function stopRecording() {
  if (!isRecording || !ffmpegProcess) return;

  const proc = ffmpegProcess;

  try {
    proc.stdin.write('q');
    proc.stdin.end();
  } catch (e) {
    sendLog(`Stop error: ${e.message}`);
    // stdin broken — force kill immediately and reset state
    try { proc.kill('SIGTERM'); } catch (k) {}
    isRecording = false;
    ffmpegProcess = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('recording-status', { recording: false });
    }
    return;
  }

  // Fallback kill after 10 seconds — always reset state
  killTimer = setTimeout(() => {
    if (proc && !proc.killed) {
      sendLog('ffmpeg did not exit gracefully — force stopping');
      try { proc.kill('SIGTERM'); } catch (e) {}
      // Ensure state is reset even if close event doesn't fire
      setTimeout(() => {
        if (isRecording) {
          isRecording = false;
          ffmpegProcess = null;
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('recording-status', { recording: false });
          }
        }
      }, 2000);
    }
  }, 10000);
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
    execSync(`"${ffmpegPath}" -y -i "${videoPath}" -vframes 1 -vf scale=160:-1 "${thumbPath}"`, {
      timeout: 10000,
      stdio: ['pipe', 'pipe', 'pipe']
    });
  } catch (e) {
    sendLog(`Thumbnail failed: ${e.message.slice(0, 100)}`);
  }
}

function findFfmpeg() {
  // 1. Use bundled ffmpeg-static first
  if (ffmpegStatic && fs.existsSync(ffmpegStatic)) {
    return ffmpegStatic;
  }

  // 2. Check for ffmpeg next to the executable (portable bundle)
  if (app.isPackaged) {
    const exeDir = path.dirname(app.getPath('exe'));
    const candidates = [
      path.join(exeDir, 'ffmpeg.exe'),
      path.join(exeDir, 'ffmpeg'),
      path.join(exeDir, 'resources', 'ffmpeg.exe'),
      path.join(exeDir, 'resources', 'ffmpeg'),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) return candidate;
    }
  }

  // 3. Fallback to system ffmpeg
  try {
    const cmd = process.platform === 'win32' ? 'where ffmpeg' : 'which ffmpeg';
    const result = execSync(cmd, { timeout: 3000 }).toString().trim().split('\n')[0].trim();
    if (result && fs.existsSync(result)) return result;
  } catch (e) {
    // not in PATH
  }

  return null;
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

// Fix #17: detect MIME type from extension
const mimeMap = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.bmp': 'image/bmp' };

function sendLog(msg) {
  const time = new Date().toLocaleTimeString('en-GB', { hour12: false });
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('log', `[${time}] ${msg}`);
  }
}

// ── Hotkey Registration ────────────────────────────────────────────────────
function registerHotkeys() {
  globalShortcut.unregisterAll();
  stopMousePoller();

  const ssIsMouse = isMouseHotkey(config.screenshotHotkey);
  const recIsMouse = isMouseHotkey(config.recordingHotkey);
  const vrIsMouse = isMouseHotkey(config.videoFramesHotkey);

  // Register keyboard hotkeys via Electron API
  if (!ssIsMouse) {
    try {
      globalShortcut.register(config.screenshotHotkey, () => takeScreenshot());
    } catch (e) {
      sendLog(`Failed to bind screenshot hotkey: ${config.screenshotHotkey}`);
    }
  }

  if (!recIsMouse) {
    try {
      globalShortcut.register(config.recordingHotkey, () => toggleRecording());
    } catch (e) {
      sendLog(`Failed to bind recording hotkey: ${config.recordingHotkey}`);
    }
  }

  if (!vrIsMouse) {
    try {
      globalShortcut.register(config.videoFramesHotkey, () => toggleVideoFrames());
    } catch (e) {
      sendLog(`Failed to bind video frames hotkey: ${config.videoFramesHotkey}`);
    }
  }

  // Start mouse poller if any hotkey uses a mouse button
  if (ssIsMouse || recIsMouse || vrIsMouse) {
    startMousePoller();
  }
}

// ── Video Frame Extraction ────────────────────────────────────────────────
// Toggle: first press = start recording, second press = stop + extract frames + send to Claude
let vrRecording = false;

function toggleVideoFrames() {
  if (!vrRecording) {
    // Start recording
    if (isRecording) {
      sendLog('Already recording — stop first');
      return;
    }
    startRecording();
    vrRecording = true;
    sendLog('Video Frames: recording started — press again to stop & send');
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('recording-status', { recording: true });
    }
  } else {
    // Stop recording, then extract frames and send to Claude
    vrRecording = false;
    stopRecording();
    // Wait for ffmpeg to finish writing the file, then extract
    sendLog('Video Frames: stopping — extracting frames...');
    waitForRecordingDone(() => {
      extractVideoFrames();
    });
  }
}

function waitForRecordingDone(callback) {
  // Poll until isRecording becomes false (ffmpeg closed)
  let checks = 0;
  const interval = setInterval(() => {
    checks++;
    if (!isRecording || checks > 100) { // max 10 seconds
      clearInterval(interval);
      // Small extra delay to ensure file is flushed
      setTimeout(callback, 500);
    }
  }, 100);
}

function extractVideoFrames() {
  const ffmpegPath = findFfmpeg();
  if (!ffmpegPath) {
    sendLog('ffmpeg not found — cannot extract frames');
    return;
  }

  // Find the most recent .mp4
  if (!fs.existsSync(recordingsDir)) {
    sendLog('No recordings folder');
    return;
  }
  const videos = fs.readdirSync(recordingsDir)
    .filter(f => /\.mp4$/i.test(f))
    .map(f => ({ name: f, path: path.join(recordingsDir, f), mtime: fs.statSync(path.join(recordingsDir, f)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);

  if (videos.length === 0) {
    sendLog('No recordings found');
    return;
  }

  const latestVideo = videos[0];
  sendLog(`Extracting frames: ${latestVideo.name}`);

  // Clear old frames
  try {
    const oldFrames = fs.readdirSync(framesDir).filter(f => /^frame_\d+\.png$/.test(f));
    for (const f of oldFrames) fs.unlinkSync(path.join(framesDir, f));
  } catch (e) {}

  // Extract 8 evenly spaced frames using ffmpeg
  try {
    const durationCmd = `"${ffmpegPath}" -i "${latestVideo.path}" 2>&1`;
    exec(durationCmd, { timeout: 5000 }, (err, stdout, stderr) => {
      const output = (stdout || '') + (stderr || '');
      const match = output.match(/Duration:\s*(\d+):(\d+):(\d+\.\d+)/);
      let duration = 10; // fallback
      if (match) {
        duration = parseInt(match[1]) * 3600 + parseInt(match[2]) * 60 + parseFloat(match[3]);
      }

      const frameCount = 8;
      const interval = Math.max(duration / (frameCount + 1), 0.1);

      // Extract frames
      const frameArgs = [];
      for (let i = 1; i <= frameCount; i++) {
        const time = (interval * i).toFixed(2);
        frameArgs.push(`"${ffmpegPath}" -y -ss ${time} -i "${latestVideo.path}" -vframes 1 -vf scale=1280:-1 "${path.join(framesDir, `frame_${i}.png`)}"`);
      }

      const cmd = frameArgs.join(' && ');
      exec(cmd, { timeout: 30000 }, (err2) => {
        const created = fs.readdirSync(framesDir).filter(f => /^frame_\d+\.png$/.test(f)).length;
        sendLog(`Extracted ${created} frames from ${latestVideo.name}`);

        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('frames-extracted', { count: created, video: latestVideo.name });
          mainWindow.webContents.send('refresh-gallery');
        }

        // Send "vr" to Claude
        sendVrToClaude();
      });
    });
  } catch (e) {
    sendLog(`Frame extraction error: ${e.message}`);
  }
}

// Send "vr" command to Claude (same logic as "ss" but types "vr")
function sendVrToClaude() {
  if (!config.sendToClaudeDesktop && !config.sendToClaudeCMD && !config.sendToClaudePS) return;
  if (process.platform !== 'win32') return;

  const os = require('os');
  const scriptPath = path.join(os.tmpdir(), 'flowtec_claude_vr.ps1');

  const targets = [];

  if (config.sendToClaudeDesktop) {
    targets.push(`
$allTerms = @('cmd','powershell','pwsh','WindowsTerminal','mintty','ConEmu','ConEmu64')
$desk = Get-Process | Where-Object {
  $_.MainWindowTitle -like '*Claude*' -and $_.MainWindowHandle -ne 0 -and $allTerms -notcontains $_.ProcessName
} | Select-Object -First 1
if ($desk) { Send-Cmd $desk.MainWindowHandle; [Console]::WriteLine('desktop') }
`);
  }

  if (config.sendToClaudeCMD) {
    targets.push(`
$cmdWin = Get-Process -Name cmd -ErrorAction SilentlyContinue | Where-Object {
  $_.MainWindowHandle -ne 0
} | Select-Object -First 1
if ($cmdWin) { Send-Cmd $cmdWin.MainWindowHandle; [Console]::WriteLine('cmd') }
`);
  }

  if (config.sendToClaudePS) {
    targets.push(`
$psNames = @('powershell','pwsh','WindowsTerminal')
$psWin = Get-Process | Where-Object {
  $_.MainWindowHandle -ne 0 -and $psNames -contains $_.ProcessName
} | Select-Object -First 1
if ($psWin) { Send-Cmd $psWin.MainWindowHandle; [Console]::WriteLine('ps') }
`);
  }

  if (targets.length === 0) return;

  const ps1 = `Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class W {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
}
'@

function Send-Cmd($hwnd) {
  [W]::ShowWindow($hwnd, 9)
  Start-Sleep -Milliseconds 200
  [W]::SetForegroundWindow($hwnd)
  Start-Sleep -Milliseconds 400
  $capsOn = [System.Windows.Forms.Control]::IsKeyLocked([System.Windows.Forms.Keys]::CapsLock)
  if ($capsOn) { [W]::keybd_event(0x14,0,0,[UIntPtr]::Zero); [W]::keybd_event(0x14,0,2,[UIntPtr]::Zero) }
  [System.Windows.Forms.SendKeys]::SendWait('vr')
  Start-Sleep -Milliseconds 80
  [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
  if ($capsOn) { [W]::keybd_event(0x14,0,0,[UIntPtr]::Zero); [W]::keybd_event(0x14,0,2,[UIntPtr]::Zero) }
}

${targets.join('\n')}
[Console]::Out.Flush()
`;

  try {
    fs.writeFileSync(scriptPath, ps1);
  } catch (e) { return; }

  exec(`powershell -NoProfile -ExecutionPolicy Bypass -File "${scriptPath}"`, { timeout: 8000 }, (err, stdout) => {
    try { fs.unlinkSync(scriptPath); } catch (e) {}
    if (!stdout) return;
    const result = stdout.trim();
    if (result.includes('desktop') || result.includes('cmd') || result.includes('ps')) {
      sendLog('Frames -> Claude');
    }
  });
}

// ── Mouse Button Global Hotkey (Windows) ──────────────────────────────────
// Writes a temp .ps1 script that polls GetAsyncKeyState for mouse buttons
// + modifier keys, then spawns it as a persistent process.
let mousePollerScript = null;

function startMousePoller() {
  if (process.platform !== 'win32') {
    sendLog('Mouse hotkeys only supported on Windows');
    return;
  }

  // Build the list of combos we need to watch
  const watchButtons = [];
  if (isMouseHotkey(config.screenshotHotkey)) watchButtons.push(config.screenshotHotkey);
  if (isMouseHotkey(config.recordingHotkey)) watchButtons.push(config.recordingHotkey);
  if (isMouseHotkey(config.videoFramesHotkey)) watchButtons.push(config.videoFramesHotkey);
  if (watchButtons.length === 0) return;

  // Build the PowerShell combo array string: @('MouseX1','Alt+MouseRight')
  const comboArray = watchButtons.map(b => `'${b}'`).join(',');

  // Write .ps1 to temp file (avoids stdin here-string issues)
  const os = require('os');
  const scriptPath = path.join(os.tmpdir(), 'flowtec_mousepoller.ps1');
  const ps1 = `Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class FTMouse {
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
}
'@
$btnVK = @{ MouseRight=0x02; MouseMiddle=0x04; MouseX1=0x05; MouseX2=0x06 }
$modVK = @{ Ctrl=0x11; Alt=0x12; Shift=0x10 }
$lastDown = @{}
$combos = @(${comboArray})
foreach ($c in $combos) { $lastDown[$c] = $false }
while ($true) {
  foreach ($combo in $combos) {
    $parts = $combo -split '\\+'
    $btn = $parts[$parts.Length - 1]
    if (-not $btnVK.ContainsKey($btn)) { continue }
    $btnPressed = ([FTMouse]::GetAsyncKeyState($btnVK[$btn]) -band 0x8000) -ne 0
    $allMods = $true
    if ($parts.Length -gt 1) {
      for ($i = 0; $i -lt $parts.Length - 1; $i++) {
        $m = $parts[$i]
        if ($modVK.ContainsKey($m)) {
          if (([FTMouse]::GetAsyncKeyState($modVK[$m]) -band 0x8000) -eq 0) { $allMods = $false }
        }
      }
    }
    $active = $btnPressed -and $allMods
    if ($active -and (-not $lastDown[$combo])) {
      [Console]::WriteLine($combo)
      [Console]::Out.Flush()
    }
    $lastDown[$combo] = $active
  }
  Start-Sleep -Milliseconds 30
}
`;
  try {
    fs.writeFileSync(scriptPath, ps1);
  } catch (e) {
    sendLog(`Failed to write mouse poller script: ${e.message}`);
    return;
  }
  mousePollerScript = scriptPath;

  mousePoller = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
    stdio: ['pipe', 'pipe', 'pipe']
  });

  let buffer = '';
  mousePoller.stdout.on('data', (data) => {
    buffer += data.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop();
    for (const line of lines) {
      const combo = line.trim();
      if (!combo) continue;
      if (combo === config.screenshotHotkey) takeScreenshot();
      else if (combo === config.recordingHotkey) toggleRecording();
      else if (combo === config.videoFramesHotkey) toggleVideoFrames();
    }
  });

  mousePoller.stderr.on('data', () => {}); // drain
  mousePoller.on('close', () => { mousePoller = null; });

  sendLog(`Mouse hotkey active: ${watchButtons.join(', ')}`);
}

function stopMousePoller() {
  if (mousePoller && !mousePoller.killed) {
    try { mousePoller.kill(); } catch (e) {}
    mousePoller = null;
  }
  // Clean up temp script
  if (mousePollerScript) {
    try { fs.unlinkSync(mousePollerScript); } catch (e) {}
    mousePollerScript = null;
  }
}

// ── IPC Handlers ───────────────────────────────────────────────────────────
function setupIPC() {
  ipcMain.handle('get-config', () => config);

  // Fix #3: only merge known config keys (prevent prototype pollution)
  ipcMain.handle('save-config', (_, newConfig) => {
    if (!newConfig || typeof newConfig !== 'object') return config;
    for (const key of allowedConfigKeys) {
      if (key in newConfig) config[key] = newConfig[key];
    }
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
  ipcMain.handle('extract-frames', () => toggleVideoFrames());

  // Fix #2: validate file paths before opening
  ipcMain.handle('open-file', (_, filePath) => {
    if (!isPathAllowed(filePath)) return;
    shell.openPath(filePath);
  });

  ipcMain.handle('open-folder', (_, folderPath) => {
    if (!isPathAllowed(folderPath)) return;
    shell.openPath(folderPath);
  });

  // Fix #1: validate path + Fix #17: correct MIME type
  ipcMain.handle('get-image-data', (_, filePath) => {
    if (!isPathAllowed(filePath)) return null;
    try {
      const ext = path.extname(filePath).toLowerCase();
      const mime = mimeMap[ext] || 'image/png';
      const buf = fs.readFileSync(filePath);
      return `data:${mime};base64,${buf.toString('base64')}`;
    } catch (e) {
      return null;
    }
  });

  ipcMain.handle('delete-file', (_, filePath) => {
    if (!isPathAllowed(filePath)) return { success: false, error: 'Path not allowed' };
    try {
      fs.unlinkSync(filePath);
      // Also delete thumbnail if it's a video
      if (filePath.endsWith('.mp4')) {
        const baseName = path.basename(filePath, '.mp4');
        const thumbPath = path.join(thumbsDir, `${baseName}.png`);
        try { if (fs.existsSync(thumbPath)) fs.unlinkSync(thumbPath); } catch (e) {}
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  ipcMain.handle('start-drag', (event, filePath) => {
    if (!isPathAllowed(filePath)) return;
    if (!fs.existsSync(filePath)) return;
    event.sender.startDrag({
      file: filePath,
      icon: nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 32, height: 32 })
    });
  });

  // Live monitor previews — returns base64 thumbnails for all screens
  ipcMain.handle('get-monitor-previews', async () => {
    try {
      const displays = screen.getAllDisplays();
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 320, height: 180 }
      });
      return displays.map((d, i) => {
        const source = sources.find(s => s.display_id === String(d.id)) || sources[i];
        let thumb = null;
        if (source) {
          thumb = source.thumbnail.toDataURL();
        }
        return {
          index: i,
          width: d.bounds.width,
          height: d.bounds.height,
          x: d.bounds.x,
          y: d.bounds.y,
          primary: d.bounds.x === 0 && d.bounds.y === 0,
          selected: i === config.selectedDisplay,
          thumbnail: thumb
        };
      });
    } catch (e) {
      return [];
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
  sendLog(`Video Frames: ${config.videoFramesHotkey}`);

  // Fix #16: null-safe activate handler
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else showWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    if (isRecording) stopRecording();
    app.quit();
  }
});

// Fix #15: set forceQuit flag before quitting on macOS
app.on('before-quit', () => { forceQuit = true; });

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopMousePoller();
  if (killTimer) { clearTimeout(killTimer); killTimer = null; }
  if (ffmpegProcess && !ffmpegProcess.killed) {
    try { ffmpegProcess.kill('SIGTERM'); } catch (e) {}
  }
  isRecording = false;
  ffmpegProcess = null;
});
