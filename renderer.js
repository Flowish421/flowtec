// ── State ───────────────────────────────────────────────────────────────
let currentPanel = 'home';
let bindTarget = null; // 'screenshot' or 'recording'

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
  document.querySelector(`.nav-btn[data-panel="${name}"]`).classList.add('active');

  // Show panel
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  document.getElementById(`panel-${name}`).classList.add('active');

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

  const d = displays[config.selectedDisplay] || displays[0];
  if (d) {
    document.getElementById('display-info').textContent =
      `Display ${d.index + 1} — ${d.width}x${d.height}${d.primary ? ' (Primary)' : ''}`;
  }

  document.getElementById('counters').textContent =
    `${state.screenshotCount} screenshots, ${state.recordingCount} recordings`;

  updateRecordingUI(state.recording);
}

function updateRecordingUI(recording) {
  const statusEl = document.getElementById('status-value');
  const recBtn = document.getElementById('btn-record');

  if (recording) {
    statusEl.textContent = 'RECORDING';
    statusEl.style.color = 'var(--danger)';
    recBtn.textContent = 'Stop Recording';
  } else {
    statusEl.textContent = 'Ready';
    statusEl.style.color = 'var(--accent)';
    recBtn.textContent = 'Start Recording';
  }
}

// Quick action buttons
document.getElementById('btn-screenshot').addEventListener('click', () => {
  window.api.takeScreenshot();
});

document.getElementById('btn-record').addEventListener('click', () => {
  window.api.toggleRecording();
});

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

    const imgEl = document.createElement('img');
    const dataUrl = await window.api.getImageData(img.path);
    if (dataUrl) imgEl.src = dataUrl;
    imgEl.alt = img.name;

    const name = document.createElement('div');
    name.className = 'card-name';
    name.textContent = img.name.length > 20 ? img.name.slice(0, 20) + '...' : img.name;

    card.appendChild(imgEl);
    card.appendChild(name);
    card.addEventListener('click', () => window.api.openFile(img.path));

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

    card.appendChild(thumbContainer);
    card.appendChild(meta);
    card.appendChild(name);
    card.addEventListener('click', () => window.api.openFile(vid.path));

    grid.appendChild(card);
  }
}

// ── Settings ───────────────────────────────────────────────────────────
async function loadSettings() {
  const config = await window.api.getConfig();
  const displays = await window.api.getDisplays();

  // Display select
  const select = document.getElementById('display-select');
  select.innerHTML = '';
  displays.forEach(d => {
    const opt = document.createElement('option');
    opt.value = d.index;
    opt.textContent = `Display ${d.index + 1} — ${d.width}x${d.height}${d.primary ? ' (Primary)' : ''}`;
    if (d.index === config.selectedDisplay) opt.selected = true;
    select.appendChild(opt);
  });

  select.addEventListener('change', async () => {
    await window.api.saveConfig({ selectedDisplay: parseInt(select.value) });
    updateHome();
  });

  // Audio checkboxes
  document.getElementById('mic-check').checked = config.micEnabled;
  document.getElementById('audio-check').checked = config.systemAudioEnabled;

  document.getElementById('mic-check').addEventListener('change', (e) => {
    window.api.saveConfig({ micEnabled: e.target.checked });
  });

  document.getElementById('audio-check').addEventListener('change', (e) => {
    window.api.saveConfig({ systemAudioEnabled: e.target.checked });
  });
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

function openBindModal(target) {
  bindTarget = target;
  bindDetected.textContent = 'Waiting...';
  bindModal.classList.remove('hidden');

  // Listen for key press
  const handler = (e) => {
    e.preventDefault();
    e.stopPropagation();

    const parts = [];
    if (e.ctrlKey) parts.push('Ctrl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');
    if (e.metaKey) parts.push('Super');

    const key = keyNameMap[e.key] || e.key;
    // Skip if only modifier pressed
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;

    parts.push(key);
    const accelerator = parts.join('+');

    bindDetected.textContent = accelerator;
    document.removeEventListener('keydown', handler, true);

    // Save after delay
    setTimeout(async () => {
      const configKey = target === 'screenshot' ? 'screenshotHotkey' : 'recordingHotkey';
      await window.api.saveConfig({ [configKey]: accelerator });
      bindModal.classList.add('hidden');
      updateHome();
      updateHotkeyDisplay();
    }, 400);
  };

  document.addEventListener('keydown', handler, true);
}

document.getElementById('bind-cancel').addEventListener('click', () => {
  bindModal.classList.add('hidden');
});

document.getElementById('btn-bind-ss').addEventListener('click', () => openBindModal('screenshot'));
document.getElementById('btn-bind-rec').addEventListener('click', () => openBindModal('recording'));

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

async function updateHotkeyDisplay() {
  const config = await window.api.getConfig();
  document.getElementById('ss-custom-key').textContent =
    config.screenshotHotkey === 'Alt+PrintScreen' ? 'None' : config.screenshotHotkey;
  document.getElementById('rec-custom-key').textContent =
    config.recordingHotkey === 'Alt+F9' ? 'None' : config.recordingHotkey;
}

// ── Log Panel ──────────────────────────────────────────────────────────
const logOutput = document.getElementById('log-output');

function addLog(msg) {
  logOutput.textContent += msg + '\n';
  logOutput.scrollTop = logOutput.scrollHeight;
}

// ── Beep Sound ─────────────────────────────────────────────────────────
function beep(freq, duration) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = freq;
    gain.gain.value = 0.3;
    osc.start();
    setTimeout(() => {
      osc.stop();
      ctx.close();
    }, duration);
  } catch (e) {}
}

// ── IPC Event Listeners ────────────────────────────────────────────────
window.api.onLog((msg) => {
  addLog(msg);
});

window.api.onScreenshotTaken((data) => {
  beep(800, 80);
  document.getElementById('counters').textContent =
    `${data.count} screenshots`;
  if (currentPanel === 'images') loadImages();
});

window.api.onRecordingStatus((data) => {
  updateRecordingUI(data.recording);
  if (data.recording) {
    beep(600, 100);
    setTimeout(() => beep(800, 100), 150);
  } else {
    beep(400, 200);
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
  await loadSettings();
  await updateHotkeyDisplay();
}

init();
