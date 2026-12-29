const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, value) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('resetWatch', {
  getState: () => ipcRenderer.invoke('state:get'),
  refresh: () => ipcRenderer.invoke('snapshot:refresh'),
  onSnapshot: (callback) => subscribe('snapshot:changed', callback),
  onQuota: (callback) => subscribe('quota:changed', callback),
  onSettings: (callback) => subscribe('settings:changed', callback),
  onPanelTab: (callback) => subscribe('panel:tab', callback),
  onPanelState: (callback) => subscribe('panel:state', callback),
  onOpacityPreview: (callback) => subscribe('opacity:preview', callback),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  setWindowMode: (mode) => ipcRenderer.invoke('window:mode', mode),
  dragStart: () => ipcRenderer.invoke('window:dragStart'),
  dragMove: () => ipcRenderer.invoke('window:dragMove'),
  dragEnd: () => ipcRenderer.invoke('window:dragEnd'),
  raiseWindow: () => ipcRenderer.invoke('window:raise'),
  openPanel: (tab) => ipcRenderer.invoke('panel:open', tab),
  closePanel: () => ipcRenderer.invoke('panel:close'),
  previewOpacity: (opacity) => ipcRenderer.invoke('opacity:preview', opacity),
  previewScale: (scale) => ipcRenderer.invoke('scale:preview', scale),
  openExternal: (url) => ipcRenderer.invoke('link:open', url),
  pickAvatar: (target) => ipcRenderer.invoke('avatar:pick', target),
  saveCustomAvatar: (target, dataUrl) => ipcRenderer.invoke('avatar:saveDropped', target, dataUrl),
  resetCustomAvatar: (target) => ipcRenderer.invoke('avatar:reset', target),
  minimizeToTray: () => ipcRenderer.invoke('window:hide'),
  toggleAlwaysOnTop: () => ipcRenderer.invoke('window:pin'),
  toggleClickThrough: () => ipcRenderer.invoke('window:clickThrough')
});
