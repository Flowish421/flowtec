const { contextBridge, ipcRenderer } = require('electron');

// Fix #8: track listeners for cleanup
const listeners = new Map();

function addListener(channel, cb) {
  // Remove previous listener for this channel to prevent accumulation
  if (listeners.has(channel)) {
    ipcRenderer.removeListener(channel, listeners.get(channel));
  }
  const handler = (_, ...args) => cb(...args);
  listeners.set(channel, handler);
  ipcRenderer.on(channel, handler);
}

contextBridge.exposeInMainWorld('api', {
  // Config
  getConfig: () => ipcRenderer.invoke('get-config'),
  saveConfig: (cfg) => ipcRenderer.invoke('save-config', cfg),

  // Displays
  getDisplays: () => ipcRenderer.invoke('get-displays'),

  // Gallery
  getImages: () => ipcRenderer.invoke('get-images'),
  getVideos: () => ipcRenderer.invoke('get-videos'),
  getImageData: (path) => ipcRenderer.invoke('get-image-data', path),

  // Actions
  takeScreenshot: () => ipcRenderer.invoke('take-screenshot'),
  toggleRecording: () => ipcRenderer.invoke('toggle-recording'),
  openFile: (path) => ipcRenderer.invoke('open-file', path),
  openFolder: (path) => ipcRenderer.invoke('open-folder', path),
  deleteFile: (path) => ipcRenderer.invoke('delete-file', path),
  startDrag: (path) => ipcRenderer.invoke('start-drag', path),

  // Monitors
  getMonitorPreviews: () => ipcRenderer.invoke('get-monitor-previews'),

  // State
  getState: () => ipcRenderer.invoke('get-state'),

  // Events from main — each channel only allows one listener (prevents leaks)
  onLog: (cb) => addListener('log', cb),
  onScreenshotTaken: (cb) => addListener('screenshot-taken', cb),
  onRecordingStatus: (cb) => addListener('recording-status', cb),
  onRefreshGallery: (cb) => addListener('refresh-gallery', cb)
});
