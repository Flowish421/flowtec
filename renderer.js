// ── State ───────────────────────────────────────────────────────────────
let currentPanel = 'home';
let bindTarget = null; // 'screenshot' or 'recording' or 'videoframes'
let deleteTargetPath = null;

// ── Toast Notification ─────────────────────────────────────────────────
const toastEl = document.getElementById('toast');
let toastTimer = null;

function showToast(message, type = 'success') {
  if (toastTimer) clearTimeout(toastTimer);
  const icons = { success: '\u2713', danger: '\u2715', info: '\u25CF' };
  toastEl.innerHTML = `<span class="toast-icon ${type}">${icons[type] || icons.info}</span>${message}`;
  toastEl.className = 'toast';
  toastTimer = setTimeout(() => {
    toastEl.classList.add('toast-out');
    setTimeout(() => { toastEl.classList.add('hidden'); }, 300);
  }, 2500);
}

// ── Delete Modal ───────────────────────────────────────────────────────
const deleteModal = document.getElementById('delete-modal');
const deleteFilenameEl = document.getElementById('delete-filename');

document.getElementById('delete-confirm').addEventListener('click', async () => {
  if (deleteTargetPath) {
    const result = await window.api.deleteFile(deleteTargetPath);
    if (result.success) {
      showToast('File deleted', 'danger');
      if (currentPanel === 'images') loadImages();
      if (currentPanel === 'videos') loadVideos();
    } else {
      showToast('Delete failed: ' + result.error, 'danger');
    }
    deleteTargetPath = null;
  }
  deleteModal.classList.add('hidden');
});

document.getElementById('delete-cancel').addEventListener('click', () => {
  deleteTargetPath = null;
  deleteModal.classList.add('hidden');
});

function confirmDelete(filePath, fileName) {
  deleteTargetPath = filePath;
  deleteFilenameEl.textContent = fileName;
  deleteModal.classList.remove('hidden');
}

// ── Navigation ─────────────────────────────────────────────────────────
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const panel = btn.dataset.panel;
    switchPanel(panel);
  });
});

function switchPanel(name) {
  currentPanel = name;

  // Update nav buttons
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  // Fix #18: null-safe panel switch
  const btn = document.querySelector(`.nav-btn[data-panel="${name}"]`);
  if (btn) btn.classList.add('active');

  // Show panel
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  const panel = document.getElementById(`panel-${name}`);
  if (panel) panel.classList.add('active');

  // Load data when switching to galleries
  if (name === 'images') loadImages();
  if (name === 'videos') loadVideos();
}

// ── Home Panel ─────────────────────────────────────────────────────────
async function updateHome() {
  const config = await window.api.getConfig();
  const state = await window.api.getState();
  const displays = await window.api.getDisplays();

  document.getElementById('ss-hotkey').textContent = config.screenshotHotkey;
  document.getElementById('rec-hotkey').textContent = config.recordingHotkey;
  document.getElementById('vr-hotkey').textContent = config.videoFramesHotkey;

  const d = displays[config.selectedDisplay] || displays[0];
  if (d) {
    document.getElementById('display-info').textContent =
      `Display ${d.index + 1} — ${d.width}x${d.height}${d.primary ? ' (Primary)' : ''}`;
  }

  // Fix #19: always show both counts
  document.getElementById('counters').textContent =
    `${state.screenshotCount} screenshots, ${state.recordingCount} recordings`;

  updateRecordingUI(state.recording);
}

function updateRecordingUI(recording) {
  const statusEl = document.getElementById('status-value');
  const recBtn = document.getElementById('btn-record');

  if (recording) {
    statusEl.innerHTML = '<span class="status-dot recording"></span>Recording';
    recBtn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="1"/></svg> Stop Recording';
  } else {
    statusEl.innerHTML = '<span class="status-dot ready"></span>Ready';
    recBtn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4" fill="currentColor"/></svg> Start Recording';
  }
}

// Quick action buttons
document.getElementById('btn-screenshot').addEventListener('click', () => {
  window.api.takeScreenshot();
});

document.getElementById('btn-record').addEventListener('click', () => {
  window.api.toggleRecording();
});

// ── Monitor Preview ─────────────────────────────────────────────────
const monitorGrid = document.getElementById('monitor-grid');
let monitorRefreshInterval = null;

async function loadMonitorPreviews() {
  const monitors = await window.api.getMonitorPreviews();
  monitorGrid.innerHTML = '';

  for (const mon of monitors) {
    const card = document.createElement('div');
    card.className = 'monitor-card' + (mon.selected ? ' selected' : '');

    // Badge (Primary / Selected)
    const badge = document.createElement('div');
    badge.className = 'monitor-badge';
    badge.textContent = mon.selected ? 'Active' : mon.primary ? 'Primary' : `Display ${mon.index + 1}`;

    // Thumbnail
    const thumb = document.createElement('img');
    thumb.className = 'monitor-thumb';
    if (mon.thumbnail) thumb.src = mon.thumbnail;
    thumb.alt = `Display ${mon.index + 1}`;

    // Info bar
    const info = document.createElement('div');
    info.className = 'monitor-info';
    const label = document.createElement('span');
    label.className = 'monitor-label';
    label.textContent = `Display ${mon.index + 1}`;
    const res = document.createElement('span');
    res.className = 'monitor-res';
    res.textContent = `${mon.width}x${mon.height}`;
    info.appendChild(label);
    info.appendChild(res);

    card.appendChild(badge);
    card.appendChild(thumb);
    card.appendChild(info);

    // Click to select
    card.addEventListener('click', async () => {
      await window.api.saveConfig({ selectedDisplay: mon.index });
      showToast(`Display ${mon.index + 1} selected`, 'info');
      updateHome();
      loadMonitorPreviews();
    });

    monitorGrid.appendChild(card);
  }
}

// Refresh button
document.getElementById('btn-refresh-monitors').addEventListener('click', () => {
  loadMonitorPreviews();
});

// Auto-refresh previews every 3 seconds when on home panel
function startMonitorRefresh() {
  if (monitorRefreshInterval) return;
  monitorRefreshInterval = setInterval(() => {
    if (currentPanel === 'home') loadMonitorPreviews();
  }, 3000);
}

function stopMonitorRefresh() {
  if (monitorRefreshInterval) {
    clearInterval(monitorRefreshInterval);
    monitorRefreshInterval = null;
  }
}

// ── Image Gallery ──────────────────────────────────────────────────────
async function loadImages() {
  const images = await window.api.getImages();
  const grid = document.getElementById('images-grid');
  const empty = document.getElementById('images-empty');

  grid.innerHTML = '';

  if (images.length === 0) {
    empty.style.display = 'block';
    return;
  }

  empty.style.display = 'none';

  for (const img of images) {
    const card = document.createElement('div');
    card.className = 'gallery-card';
    card.draggable = true;

    // Delete button
    const delBtn = document.createElement('button');
    delBtn.className = 'card-delete';
    delBtn.innerHTML = '\u2715';
    delBtn.title = 'Delete';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      confirmDelete(img.path, img.name);
    });

    const imgEl = document.createElement('img');
    const dataUrl = await window.api.getImageData(img.path);
    if (dataUrl) imgEl.src = dataUrl;
    imgEl.alt = img.name;

    const name = document.createElement('div');
    name.className = 'card-name';
    name.textContent = img.name.length > 20 ? img.name.slice(0, 20) + '...' : img.name;

    card.appendChild(delBtn);
    card.appendChild(imgEl);
    card.appendChild(name);
    card.addEventListener('click', () => window.api.openFile(img.path));

    // Drag & drop
    card.addEventListener('dragstart', (e) => {
      e.preventDefault();
      card.classList.add('dragging');
      window.api.startDrag(img.path);
      setTimeout(() => card.classList.remove('dragging'), 200);
    });

    grid.appendChild(card);
  }
}

// ── Video Gallery ──────────────────────────────────────────────────────
async function loadVideos() {
  const videos = await window.api.getVideos();
  const grid = document.getElementById('videos-grid');
  const empty = document.getElementById('videos-empty');

  grid.innerHTML = '';

  if (videos.length === 0) {
    empty.style.display = 'block';
    return;
  }

  empty.style.display = 'none';

  for (const vid of videos) {
    const card = document.createElement('div');
    card.className = 'gallery-card';
    card.draggable = true;

    // Delete button
    const delBtn = document.createElement('button');
    delBtn.className = 'card-delete';
    delBtn.innerHTML = '\u2715';
    delBtn.title = 'Delete';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      confirmDelete(vid.path, vid.name);
    });

    const thumbContainer = document.createElement('div');
    thumbContainer.className = 'video-thumb-container';

    const imgEl = document.createElement('img');
    if (vid.thumbPath) {
      const dataUrl = await window.api.getImageData(vid.thumbPath);
      if (dataUrl) imgEl.src = dataUrl;
    }
    imgEl.alt = vid.name;

    const playOverlay = document.createElement('div');
    playOverlay.className = 'play-overlay';

    thumbContainer.appendChild(imgEl);
    thumbContainer.appendChild(playOverlay);

    const meta = document.createElement('div');
    meta.className = 'video-meta';

    const sizeMB = (vid.size / (1024 * 1024)).toFixed(1);
    const date = new Date(vid.modified);
    const dateStr = `${String(date.getMonth()+1).padStart(2,'0')}/${String(date.getDate()).padStart(2,'0')} ${String(date.getHours()).padStart(2,'0')}:${String(date.getMinutes()).padStart(2,'0')}`;

    meta.innerHTML = `<span>${sizeMB} MB</span><span>${dateStr}</span>`;

    const name = document.createElement('div');
    name.className = 'card-name';
    name.textContent = vid.name.length > 18 ? vid.name.slice(0, 18) + '...' : vid.name;

    card.appendChild(delBtn);
    card.appendChild(thumbContainer);
    card.appendChild(meta);
    card.appendChild(name);
    card.addEventListener('click', () => window.api.openFile(vid.path));

    // Drag & drop
    card.addEventListener('dragstart', (e) => {
      e.preventDefault();
      card.classList.add('dragging');
      window.api.startDrag(vid.path);
      setTimeout(() => card.classList.remove('dragging'), 200);
    });

    grid.appendChild(card);
  }
}

// ── Settings ───────────────────────────────────────────────────────────
// Fix #9: add event listeners once, outside loadSettings
const displaySelect = document.getElementById('display-select');
const micCheck = document.getElementById('mic-check');
const audioCheck = document.getElementById('audio-check');
const claudeDesktopCheck = document.getElementById('claude-desktop-check');
const claudeCmdCheck = document.getElementById('claude-cmd-check');
const claudePsCheck = document.getElementById('claude-ps-check');

displaySelect.addEventListener('change', async () => {
  await window.api.saveConfig({ selectedDisplay: parseInt(displaySelect.value) });
  updateHome();
});

micCheck.addEventListener('change', (e) => {
  window.api.saveConfig({ micEnabled: e.target.checked });
});

audioCheck.addEventListener('change', (e) => {
  window.api.saveConfig({ systemAudioEnabled: e.target.checked });
});

claudeDesktopCheck.addEventListener('change', (e) => {
  window.api.saveConfig({ sendToClaudeDesktop: e.target.checked });
});

claudeCmdCheck.addEventListener('change', (e) => {
  window.api.saveConfig({ sendToClaudeCMD: e.target.checked });
});

claudePsCheck.addEventListener('change', (e) => {
  window.api.saveConfig({ sendToClaudePS: e.target.checked });
});

async function loadSettings() {
  const config = await window.api.getConfig();
  const displays = await window.api.getDisplays();

  // Display select — rebuild options only
  displaySelect.innerHTML = '';
  displays.forEach(d => {
    const opt = document.createElement('option');
    opt.value = d.index;
    opt.textContent = `Display ${d.index + 1} — ${d.width}x${d.height}${d.primary ? ' (Primary)' : ''}`;
    if (d.index === config.selectedDisplay) opt.selected = true;
    displaySelect.appendChild(opt);
  });

  // Audio checkboxes
  micCheck.checked = config.micEnabled;
  audioCheck.checked = config.systemAudioEnabled;

  // Claude integration
  claudeDesktopCheck.checked = config.sendToClaudeDesktop !== false;
  claudeCmdCheck.checked = config.sendToClaudeCMD === true;
  claudePsCheck.checked = config.sendToClaudePS === true;
}

// ── Hotkey Binding ─────────────────────────────────────────────────────
const bindModal = document.getElementById('bind-modal');
const bindDetected = document.getElementById('bind-detected');

// Key name mapping
const keyNameMap = {
  'F1': 'F1', 'F2': 'F2', 'F3': 'F3', 'F4': 'F4', 'F5': 'F5', 'F6': 'F6',
  'F7': 'F7', 'F8': 'F8', 'F9': 'F9', 'F10': 'F10', 'F11': 'F11', 'F12': 'F12',
  'PrintScreen': 'PrintScreen', 'ScrollLock': 'Scrolllock', 'Pause': 'Pause',
  'Insert': 'Insert', 'Home': 'Home', 'End': 'End',
  'PageUp': 'PageUp', 'PageDown': 'PageDown',
  'Delete': 'Delete', 'Backspace': 'Backspace',
  'Space': 'Space', 'Enter': 'Return', 'Escape': 'Escape',
  'Tab': 'Tab', 'ArrowUp': 'Up', 'ArrowDown': 'Down',
  'ArrowLeft': 'Left', 'ArrowRight': 'Right'
};

let activeKeyHandler = null;
let activeMouseHandler = null;
let activeContextHandler = null;

// Mouse button name mapping (button index -> name)
const mouseButtonMap = {
  1: 'MouseMiddle',
  2: 'MouseRight',
  3: 'MouseX1',
  4: 'MouseX2'
};

function cleanupBindListeners() {
  if (activeKeyHandler) {
    document.removeEventListener('keydown', activeKeyHandler, true);
    activeKeyHandler = null;
  }
  if (activeMouseHandler) {
    document.removeEventListener('mousedown', activeMouseHandler, true);
    activeMouseHandler = null;
  }
  if (activeContextHandler) {
    document.removeEventListener('contextmenu', activeContextHandler, true);
    activeContextHandler = null;
  }
}

function finishBind(accelerator, target) {
  cleanupBindListeners();
  bindDetected.textContent = accelerator;

  setTimeout(async () => {
    const configKey = target === 'screenshot' ? 'screenshotHotkey' : target === 'recording' ? 'recordingHotkey' : 'videoFramesHotkey';
    await window.api.saveConfig({ [configKey]: accelerator });
    bindModal.classList.add('hidden');
    updateHome();
    updateHotkeyDisplay();
  }, 500);
}

function openBindModal(target) {
  bindTarget = target;
  bindDetected.textContent = 'Press any key or mouse button...';
  bindModal.classList.remove('hidden');
  cleanupBindListeners();

  // Keyboard listener
  const keyHandler = (e) => {
    e.preventDefault();
    e.stopPropagation();

    const parts = [];
    if (e.ctrlKey) parts.push('Ctrl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');
    if (e.metaKey) parts.push('Super');

    const key = keyNameMap[e.key] || e.key;
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;

    parts.push(key);
    finishBind(parts.join('+'), target);
  };

  // Mouse listener (Right, Middle, X1, X2 — NOT left click)
  const mouseHandler = (e) => {
    const btnName = mouseButtonMap[e.button];
    if (!btnName) return; // left click (0) ignored

    e.preventDefault();
    e.stopPropagation();

    const parts = [];
    if (e.ctrlKey) parts.push('Ctrl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');
    parts.push(btnName);

    finishBind(parts.join('+'), target);
  };

  // Prevent context menu from right-click during binding
  const contextHandler = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };

  activeKeyHandler = keyHandler;
  activeMouseHandler = mouseHandler;
  activeContextHandler = contextHandler;
  document.addEventListener('keydown', keyHandler, true);
  document.addEventListener('mousedown', mouseHandler, true);
  document.addEventListener('contextmenu', contextHandler, true);
}

document.getElementById('bind-cancel').addEventListener('click', () => {
  cleanupBindListeners();
  bindModal.classList.add('hidden');
});

document.getElementById('btn-bind-ss').addEventListener('click', () => openBindModal('screenshot'));
document.getElementById('btn-bind-rec').addEventListener('click', () => openBindModal('recording'));
document.getElementById('btn-bind-vr').addEventListener('click', () => openBindModal('videoframes'));

document.getElementById('btn-unbind-ss').addEventListener('click', async () => {
  await window.api.saveConfig({ screenshotHotkey: 'Alt+PrintScreen' });
  updateHome();
  updateHotkeyDisplay();
});

document.getElementById('btn-unbind-rec').addEventListener('click', async () => {
  await window.api.saveConfig({ recordingHotkey: 'Alt+F9' });
  updateHome();
  updateHotkeyDisplay();
});

document.getElementById('btn-unbind-vr').addEventListener('click', async () => {
  await window.api.saveConfig({ videoFramesHotkey: 'Alt+F10' });
  updateHome();
  updateHotkeyDisplay();
});

async function updateHotkeyDisplay() {
  const config = await window.api.getConfig();
  document.getElementById('ss-custom-key').textContent =
    config.screenshotHotkey === 'Alt+PrintScreen' ? 'None' : config.screenshotHotkey;
  document.getElementById('rec-custom-key').textContent =
    config.recordingHotkey === 'Alt+F9' ? 'None' : config.recordingHotkey;
  document.getElementById('vr-custom-key').textContent =
    config.videoFramesHotkey === 'Alt+F10' ? 'None' : config.videoFramesHotkey;
}

// ── Log Panel ──────────────────────────────────────────────────────────
const logOutput = document.getElementById('log-output');

function addLog(msg) {
  logOutput.textContent += msg + '\n';
  logOutput.scrollTop = logOutput.scrollHeight;
}

// ── Beep Sound ─────────────────────────────────────────────────────────
// Fix #7: reuse a single AudioContext to prevent leaks
let audioCtx = null;

function beep(freq, duration) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.frequency.value = freq;
    gain.gain.value = 0.3;
    osc.start();
    osc.stop(audioCtx.currentTime + duration / 1000);
  } catch (e) {}
}

// ── IPC Event Listeners ────────────────────────────────────────────────
window.api.onLog((msg) => {
  addLog(msg);
});

// Fix #19: fetch full state to show both screenshot and recording counts
window.api.onScreenshotTaken(async (data) => {
  beep(800, 80);
  showToast('Screenshot captured', 'success');
  const state = await window.api.getState();
  document.getElementById('counters').textContent =
    `${state.screenshotCount} screenshots, ${state.recordingCount} recordings`;
  if (currentPanel === 'images') loadImages();
});

window.api.onRecordingStatus((data) => {
  updateRecordingUI(data.recording);
  if (data.recording) {
    beep(600, 100);
    setTimeout(() => beep(800, 100), 150);
    showToast('Recording started', 'info');
  } else {
    beep(400, 200);
    showToast('Recording saved', 'success');
    if (data.count !== undefined) {
      window.api.getState().then(state => {
        document.getElementById('counters').textContent =
          `${state.screenshotCount} screenshots, ${state.recordingCount} recordings`;
      });
    }
    if (currentPanel === 'videos') loadVideos();
  }
});

window.api.onRefreshGallery(() => {
  if (currentPanel === 'images') loadImages();
  if (currentPanel === 'videos') loadVideos();
});

// ── Init ───────────────────────────────────────────────────────────────
async function init() {
  await updateHome();
  await loadMonitorPreviews();
  await loadSettings();
  await updateHotkeyDisplay();
  startMonitorRefresh();
}

init();
