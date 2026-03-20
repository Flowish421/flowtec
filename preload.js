const { contextBridge, ipcRenderer } = require('electron');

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

  // State
  getState: () => ipcRenderer.invoke('get-state'),

  // Events from main
  onLog: (cb) => ipcRenderer.on('log', (_, msg) => cb(msg)),
  onScreenshotTaken: (cb) => ipcRenderer.on('screenshot-taken', (_, data) => cb(data)),
  onRecordingStatus: (cb) => ipcRenderer.on('recording-status', (_, data) => cb(data)),
  onRefreshGallery: (cb) => ipcRenderer.on('refresh-gallery', () => cb())
});
