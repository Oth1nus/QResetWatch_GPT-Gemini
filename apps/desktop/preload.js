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
  onOpenSettings: (callback) => subscribe('settings:open', callback),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  setWindowMode: (mode) => ipcRenderer.invoke('window:mode', mode),
  resizeHeight: (drawerOpen) => ipcRenderer.invoke('window:resize', drawerOpen),
  openExternal: (url) => ipcRenderer.invoke('link:open', url),
  pickAvatar: (target) => ipcRenderer.invoke('avatar:pick', target),
  saveCustomAvatar: (target, dataUrl) => ipcRenderer.invoke('avatar:saveDropped', target, dataUrl),
  resetCustomAvatar: (target) => ipcRenderer.invoke('avatar:reset', target),
  minimizeToTray: () => ipcRenderer.invoke('window:hide'),
  toggleAlwaysOnTop: () => ipcRenderer.invoke('window:pin'),
  toggleClickThrough: () => ipcRenderer.invoke('window:clickThrough')
});
