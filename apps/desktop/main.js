const { app, BrowserWindow, Menu, Notification, Tray, dialog, globalShortcut, ipcMain, nativeImage, net, screen, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { homedir } = require('node:os');
const { pathToFileURL } = require('node:url');
const { readLocalQuotas } = require('./quota-reader');

const appId = 'com.resetwatch.desktop';
const iconPath = path.join(__dirname, 'assets', 'icons', 'app-icon.png');
const rendererPath = path.join(__dirname, 'renderer', 'index.html');
const rendererUrl = pathToFileURL(rendererPath).href;
const avatarLimit = 12 * 1024 * 1024;
const packs = new Set(['pack1-chibi', 'pack2-purple', 'pack3-zip']);
const targets = new Set(['codex', 'agy']);
const dimensions = { card: { width: 376, height: 568 }, pill: { width: 296, height: 58 } };
const panelSize = { width: 360, height: 548 };
const defaults = {
  windowMode: 'card',
  pinMode: 'desktop',
  clickThrough: false,
  position: null,
  skinPack: 'pack1-chibi',
  opacity: 100,
  scale: 100,
  pollIntervalMinutes: 3,
  characterNames: { codex: 'GPT', agy: 'Gemini' },
  proxyUrl: '',
  notifications: true,
  autoStart: false,
  localCodexHint: false,
  showQuota: true,
  quotaSyncUrl: '',
  quotaSyncToken: '',
  customAvatars: {}
};

let settings;
let cardWindow;
let pillWindow;
let panelWindow;
let currentPanelTab = null;
let activeDrag;
let widgetVisible = !process.argv.includes('--hidden');
let raiseOnShow = false;
const readyWindows = new WeakSet();
let tray;
let shared;
let snapshot = null;
let quota = null;
let quotaRequest;
let quotaPush;
let quotaBins;
let latestRequest = null;
let pollTimer;
let positionTimer;
let quitting = false;
let shortcutRegistered = false;
let sync = { status: 'loading', lastSuccessAt: null };
const avatarImages = {};
const notificationWindows = new Set();

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function avatarPath(target) {
  return path.join(app.getPath('userData'), 'custom-avatars', target + '.png');
}

function webUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url;
  } catch {}
  return null;
}

function settingPatch(patch) {
  const result = {};
  if (!patch || typeof patch !== 'object') return result;
  if (Object.hasOwn(dimensions, patch.windowMode)) result.windowMode = patch.windowMode;
  if (['desktop', 'top'].includes(patch.pinMode)) result.pinMode = patch.pinMode;
  if (packs.has(patch.skinPack)) result.skinPack = patch.skinPack;
  for (const key of ['clickThrough', 'notifications', 'autoStart', 'localCodexHint', 'showQuota']) {
    if (typeof patch[key] === 'boolean') result[key] = patch[key];
  }
  if (Number.isFinite(patch.opacity)) result.opacity = Math.min(100, Math.max(65, Math.round(patch.opacity)));
  if (Number.isFinite(patch.scale)) result.scale = Math.min(135, Math.max(75, Math.round(patch.scale)));
  if (Number.isFinite(patch.pollIntervalMinutes)) {
    result.pollIntervalMinutes = Math.min(1440, Math.max(1, Math.round(patch.pollIntervalMinutes)));
  }
  if (patch.characterNames && typeof patch.characterNames === 'object') {
    result.characterNames = { ...(settings?.characterNames ?? defaults.characterNames) };
    for (const target of targets) {
      if (!Object.hasOwn(patch.characterNames, target)) continue;
      const value = patch.characterNames[target];
      const trimmed = typeof value === 'string' ? [...value.trim()].slice(0, 16).join('').trimEnd() : '';
      result.characterNames[target] = trimmed || defaults.characterNames[target];
    }
  }
  if (typeof patch.proxyUrl === 'string') {
    const value = patch.proxyUrl.trim();
    if (value && !webUrl(value)) throw new Error('代理地址须为有效的 HTTP 或 HTTPS 地址。');
    result.proxyUrl = value;
  }
  if (typeof patch.quotaSyncUrl === 'string') {
    const value = patch.quotaSyncUrl.trim();
    const url = webUrl(value);
    if (value && (url?.protocol !== 'https:' || url.search || url.hash)) {
      throw new Error('请输入有效的 HTTPS Worker 地址，省略查询参数和片段。');
    }
    result.quotaSyncUrl = value.replace(/\/+$/, '');
  }
  if (typeof patch.quotaSyncToken === 'string') {
    const token = patch.quotaSyncToken.trim();
    if (!/^[!-~]{0,2048}$/.test(token)) throw new Error('同步令牌须为有效的 Bearer 令牌。');
    result.quotaSyncToken = token;
  }
  return result;
}

function loadSettings() {
  try {
    const stored = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
    const { position, codexBin, agyBin } = stored;
    settings = { ...defaults, ...settingPatch(stored), customAvatars: {} };
    quotaBins = Object.fromEntries(Object.entries({ codexBin, agyBin })
      .filter(([, bin]) => typeof bin === 'string' && path.isAbsolute(bin)));
    if (Number.isSafeInteger(position?.x) && Number.isSafeInteger(position?.y)) settings.position = position;
    for (const target of targets) {
      if (stored.customAvatars?.[target] !== true) continue;
      const image = nativeImage.createFromPath(avatarPath(target));
      if (!image.isEmpty()) {
        settings.customAvatars[target] = true;
        avatarImages[target] = image.toDataURL();
      }
    }
  } catch {
    settings = { ...defaults, customAvatars: {} };
  }
}

function writeFile(destination, contents) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const temporary = destination + '.tmp';
  fs.writeFileSync(temporary, contents);
  fs.renameSync(temporary, destination);
}

function saveSettings(next = settings) {
  writeFile(settingsPath(), JSON.stringify({ ...next, ...quotaBins }, null, 2));
}

function localCodexStatus() {
  if (!settings.localCodexHint) return false;
  try {
    return fs.statSync(path.join(process.env.USERPROFILE || homedir(), '.codex', 'auth.json')).isFile();
  } catch {
    return false;
  }
}

function clientSettings() {
  const { quotaSyncToken, ...visibleSettings } = settings;
  return { ...visibleSettings, quotaSyncTokenSet: Boolean(quotaSyncToken),
    customAvatars: { ...avatarImages }, localCodexConfigured: localCodexStatus() };
}

function send(channel, value) {
  for (const window of [cardWindow, pillWindow, panelWindow]) {
    if (window && !window.isDestroyed()) window.webContents.send(channel, value);
  }
}

function sendSettings() {
  send('settings:changed', clientSettings());
}

function clientSnapshot() {
  if (!snapshot) return { snapshot, ...sync };
  const now = Date.now();
  const displaySnapshot = { ...snapshot };
  for (const id of targets) {
    const target = snapshot[id];
    displaySnapshot[id] = { ...target, speechBubble: shared.formatTargetSpeechBubble(target, settings.characterNames[id], now) };
  }
  return { snapshot: displaySnapshot, ...sync };
}

function sendSnapshot() {
  send('snapshot:changed', clientSnapshot());
}

function setAutoStart(enabled) {
  if (process.platform !== 'win32') return;
  const portable = app.isPackaged && process.env.PORTABLE_EXECUTABLE_FILE;
  const executable = portable || process.execPath;
  const args = app.isPackaged ? ['--hidden'] : [app.getAppPath(), '--hidden'];
  app.setLoginItemSettings({ openAtLogin: enabled, path: executable, args });
}

function fitPosition(bounds, area = screen.getDisplayMatching(bounds).workArea) {
  return {
    x: Math.max(area.x, Math.min(bounds.x, area.x + area.width - bounds.width)),
    y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - bounds.height))
  };
}

function activeWindow() {
  return settings.windowMode === 'card' ? cardWindow : pillWindow;
}

function scaledSize(view, scale = settings?.scale ?? 100) {
  if (view === 'panel') return panelSize;
  const base = dimensions[view];
  const factor = scale / 100;
  return { width: Math.round(base.width * factor), height: Math.round(base.height * factor) };
}

function viewOfWindow(window) {
  return window === cardWindow ? 'card' : window === pillWindow ? 'pill' : 'panel';
}

function placeWindow(window, x, y, size = scaledSize(viewOfWindow(window))) {
  const nx = Math.round(x);
  const ny = Math.round(y);
  window.setBounds({ x: nx, y: ny, width: size.width, height: size.height });
}

function applyScale(scale = settings.scale) {
  const factor = scale / 100;
  for (const [view, window] of [['card', cardWindow], ['pill', pillWindow]]) {
    if (!window || window.isDestroyed()) continue;
    const size = scaledSize(view, scale);
    const [curX, curY] = window.getPosition();
    const pos = fitPosition({ ...size, x: curX, y: curY });
    window.setMinimumSize(1, 1);
    window.setMaximumSize(4000, 4000);
    window.webContents.setZoomFactor(factor);
    placeWindow(window, pos.x, pos.y, size);
    window.setMinimumSize(size.width, size.height);
    window.setMaximumSize(size.width, size.height);
  }
}

function moveWindow(window, { x, y }) {
  const size = scaledSize(viewOfWindow(window));
  const [curX, curY] = window.getPosition();
  const next = fitPosition({ ...size, x, y });
  if (curX !== next.x || curY !== next.y) placeWindow(window, next.x, next.y, size);
}

function syncWindowPositions() {
  const current = activeWindow();
  for (const window of [cardWindow, pillWindow]) moveWindow(window, current.getBounds());
}

function resetPositionToPrimary() {
  const area = screen.getPrimaryDisplay().workArea;
  const size = scaledSize(settings.windowMode);
  const pos = {
    x: area.x + area.width - size.width - 22,
    y: area.y + area.height - size.height - 22
  };
  for (const window of [cardWindow, pillWindow]) {
    if (window && !window.isDestroyed()) moveWindow(window, pos);
  }
  if (settings.clickThrough) updateSettings({ clickThrough: false });
  showWidget(true);
  rememberPosition();
}

function showActiveWindow() {
  const window = activeWindow();
  if (!widgetVisible || !window || window.isDestroyed()) return;
  if (!readyWindows.has(window) && !raiseOnShow) return;
  window.webContents.setZoomFactor(settings.scale / 100);
  window.showInactive();
  if (raiseOnShow) window.moveTop();
  raiseOnShow = false;
}

function showWidget(raise = false) {
  widgetVisible = true;
  raiseOnShow ||= raise;
  showActiveWindow();
}

function hideWidget() {
  endDrag(activeWindow());
  rememberPosition();
  widgetVisible = false;
  closePanel();
  activeWindow().hide();
}

function applyWindowSettings() {
  const top = settings.pinMode === 'top';
  for (const window of [cardWindow, pillWindow]) {
    window.setAlwaysOnTop(top, 'floating');
    window.setIgnoreMouseEvents(settings.clickThrough, settings.clickThrough ? { forward: true } : undefined);
  }
  panelWindow.setAlwaysOnTop(top, 'floating');
  if (settings.clickThrough) endDrag(activeWindow());
}

function updateSettings(patch) {
  const previous = settings;
  const next = { ...previous, ...settingPatch(patch) };
  saveSettings(next);
  if (previous.windowMode !== next.windowMode) activeDrag = null;
  settings = next;
  if (previous.autoStart !== next.autoStart) setAutoStart(next.autoStart);
  if (previous.scale !== next.scale) applyScale(next.scale);
  if (previous.pinMode !== next.pinMode || previous.clickThrough !== next.clickThrough) applyWindowSettings();
  if (previous.windowMode !== next.windowMode) {
    const oldWindow = previous.windowMode === 'card' ? cardWindow : pillWindow;
    moveWindow(activeWindow(), oldWindow.getBounds());
    oldWindow.hide();
    if (next.windowMode === 'pill') closePanel();
    showWidget();
    rememberPosition();
  }
  if (previous.pollIntervalMinutes !== next.pollIntervalMinutes) schedulePoll();
  if (previous.showQuota !== next.showQuota || previous.quotaSyncUrl !== next.quotaSyncUrl ||
      previous.quotaSyncToken !== next.quotaSyncToken) {
    quotaPush?.abort();
    void refreshQuota();
  }
  if (previous.proxyUrl !== next.proxyUrl) void refresh();
  sendSettings();
  if ([...targets].some((id) => previous.characterNames[id] !== next.characterNames[id])) sendSnapshot();
  rebuildTray();
  return clientSettings();
}

function runAction(action) {
  return () => {
    Promise.resolve().then(action).catch((error) => {
      dialog.showErrorBox('ResetWatch', error.message);
    });
  };
}

function toggleMode() {
  return updateSettings({ windowMode: settings.windowMode === 'card' ? 'pill' : 'card' });
}

function togglePin() {
  return updateSettings({ pinMode: settings.pinMode === 'desktop' ? 'top' : 'desktop' });
}

function toggleClickThrough() {
  return updateSettings({ clickThrough: !settings.clickThrough });
}

function openPanelFromTray(tab) {
  updateSettings({ windowMode: 'card', clickThrough: false });
  showWidget(true);
  openPanel(tab);
}

function rebuildTray() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '立即刷新数据', click: runAction(refresh) },
    { label: settings.windowMode === 'card' ? '切换迷你胶囊' : '切换完整卡片', click: runAction(toggleMode) },
    { label: settings.pinMode === 'desktop' ? '置顶悬浮' : '贴靠桌面', click: runAction(togglePin) },
    {
      label: '鼠标穿透锁定', type: 'checkbox', checked: settings.clickThrough,
      ...(shortcutRegistered ? { accelerator: 'Ctrl+Shift+L' } : {}),
      click: runAction(toggleClickThrough)
    },
    { label: '开机自启动', type: 'checkbox', checked: settings.autoStart, click: runAction(() => updateSettings({ autoStart: !settings.autoStart })) },
    { label: '打开设置 / 切换皮肤', click: runAction(() => openPanelFromTray('settings')) },
    { label: '重置记录', click: runAction(() => openPanelFromTray('history')) },
    { label: '重置窗口到主屏', click: runAction(resetPositionToPrimary) },
    { type: 'separator' },
    { label: '退出 ResetWatch', click: () => app.quit() }
  ]));
}

function rememberPosition() {
  clearTimeout(positionTimer);
  const widget = activeWindow();
  if (!widget || widget.isDestroyed()) return;
  const [x, y] = widget.getPosition();
  if (settings.position?.x === x && settings.position?.y === y) return;
  const next = { ...settings, position: { x, y } };
  try {
    saveSettings(next);
    settings = next;
  } catch (error) {
    console.warn('无法保存 ResetWatch 窗口位置', error.code);
  }
}

function startDrag(window) {
  if (window !== activeWindow() || !widgetVisible || settings.clickThrough) return;
  clearTimeout(positionTimer);
  const pos = window.getPosition();
  activeDrag = {
    window,
    size: scaledSize(viewOfWindow(window)),
    startCursor: screen.getCursorScreenPoint(),
    startPos: pos,
    lastPos: pos
  };
}

function moveDrag(window) {
  if (activeDrag?.window !== window) return;
  const { size, startCursor, startPos, lastPos } = activeDrag;
  const cursor = screen.getCursorScreenPoint();
  const area = screen.getDisplayNearestPoint(cursor).workArea;
  const { x, y } = fitPosition({
    ...size,
    x: startPos[0] + cursor.x - startCursor.x,
    y: startPos[1] + cursor.y - startCursor.y
  }, area);
  if (lastPos[0] !== x || lastPos[1] !== y) {
    activeDrag.lastPos = [x, y];
    placeWindow(window, x, y, size);
  }
}

function endDrag(window) {
  if (!activeDrag || activeDrag.window !== window) return;
  activeDrag = null;
  syncWindowPositions();
  rememberPosition();
}

const webPreferences = {
  preload: path.join(__dirname, 'preload.js'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true
};

function loadView(window, view) {
  window.on('page-title-updated', (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  void window.loadFile(rendererPath, { query: { view } });
}

function createWidget(view, position) {
  const size = scaledSize(view);
  const widget = new BrowserWindow({
    ...size,
    minWidth: size.width,
    minHeight: size.height,
    maxWidth: size.width,
    maxHeight: size.height,
    ...fitPosition({ ...size, ...position }),
    title: '',
    icon: iconPath,
    frame: false,
    transparent: true,
    focusable: false,
    thickFrame: false,
    roundedCorners: false,
    backgroundMaterial: 'none',
    backgroundColor: '#00000000',
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    skipTaskbar: true,
    show: false,
    webPreferences
  });

  widget.on('move', () => {
    if (widget !== activeWindow() || activeDrag?.window === widget) return;
    clearTimeout(positionTimer);
    positionTimer = setTimeout(rememberPosition, 350);
  });
  widget.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    if (widget === activeWindow()) hideWidget();
  });
  const markReady = () => {
    if (readyWindows.has(widget)) return;
    widget.webContents.setZoomFactor(settings.scale / 100);
    readyWindows.add(widget);
    if (widget === activeWindow()) showActiveWindow();
  };
  widget.once('ready-to-show', markReady);
  widget.webContents.once('did-finish-load', markReady);
  widget.webContents.on('did-finish-load', () => {
    widget.webContents.setZoomFactor(settings.scale / 100);
  });
  loadView(widget, view);
  return widget;
}

function panelState() {
  return { open: currentPanelTab !== null, tab: currentPanelTab };
}

function showPanel() {
  if (!currentPanelTab || !readyWindows.has(panelWindow)) return;
  panelWindow.webContents.send('panel:tab', currentPanelTab);
  panelWindow.show();
  panelWindow.focus();
}

function openPanel(tab, fromPanel = false) {
  if (!['settings', 'history'].includes(tab) || !widgetVisible || settings.windowMode !== 'card') return;
  if (!fromPanel && currentPanelTab === tab) {
    closePanel();
    return;
  }
  if (!fromPanel) {
    const [cardX, cardY] = cardWindow.getPosition();
    const card = { x: cardX, y: cardY, ...scaledSize('card') };
    const area = screen.getDisplayMatching(card).workArea;
    const left = card.x - panelSize.width - 10;
    const x = left >= area.x ? left : card.x + card.width + 10;
    const position = fitPosition({ ...panelSize, x, y: card.y }, area);
    placeWindow(panelWindow, position.x, position.y, panelSize);
  }
  currentPanelTab = tab;
  showPanel();
  cardWindow.webContents.send('panel:state', panelState());
}

function closePanel() {
  if (currentPanelTab === null) return;
  currentPanelTab = null;
  panelWindow.hide();
  send('opacity:preview', settings.opacity);
  cardWindow.webContents.send('panel:state', panelState());
}

function createPanel() {
  const panel = new BrowserWindow({
    ...panelSize,
    title: 'ResetWatch 设置',
    icon: iconPath,
    frame: false,
    transparent: false,
    backgroundColor: '#f6f1ff',
    roundedCorners: true,
    hasShadow: true,
    focusable: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    show: false,
    webPreferences
  });
  panel.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    closePanel();
  });
  const markPanelReady = () => {
    if (readyWindows.has(panel)) return;
    readyWindows.add(panel);
    showPanel();
  };
  panel.once('ready-to-show', markPanelReady);
  panel.webContents.once('did-finish-load', markPanelReady);
  loadView(panel, 'panel');
  return panel;
}

function openExternal(value) {
  const url = webUrl(value);
  if (!url) return false;
  return shell.openExternal(url.href).then(() => true);
}

function alertReset({ targetId, reset, isScheduled }) {
  if (!Notification.isSupported()) return;
  const platform = targetId === 'agy' ? 'AGY' : 'Codex';
  const name = settings.characterNames[targetId];
  const body = reset.textZh || reset.text || '点击查看原帖';
  const notice = new Notification({
    title: `${name} · ${platform} ${isScheduled ? '已预告重置' : '已重置额度'}`,
    body: String(body).slice(0, 200),
    icon: iconPath
  });
  notificationWindows.add(notice);
  const release = () => notificationWindows.delete(notice);
  notice.once('close', release);
  notice.once('failed', release);
  notice.once('click', () => {
    release();
    void Promise.resolve(openExternal(reset.url)).catch(() => {});
  });
  notice.show();
}

function schedulePoll() {
  clearTimeout(pollTimer);
  if (!quitting) pollTimer = setTimeout(refresh, settings.pollIntervalMinutes * 60_000);
}

async function pushQuota(value) {
  const { quotaSyncUrl, quotaSyncToken } = settings;
  if (!quotaSyncUrl || !quotaSyncToken || typeof shared.sanitizeQuotaForSync !== 'function') return;
  const controller = new AbortController();
  quotaPush?.abort();
  quotaPush = controller;
  try {
    const response = await net.fetch(quotaSyncUrl + '/api/quota', {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + quotaSyncToken },
      body: JSON.stringify(shared.sanitizeQuotaForSync(value)),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)])
    });
    await response.body?.cancel();
    if (!response.ok) console.warn('ResetWatch quota sync HTTP status:', response.status);
  } catch {
    if (!controller.signal.aborted) console.warn('ResetWatch quota sync failed');
  } finally {
    if (quotaPush === controller) quotaPush = null;
  }
}

function refreshQuota() {
  if (quitting) return;
  if (!settings.showQuota && !(settings.quotaSyncUrl && settings.quotaSyncToken)) {
    quota = null;
    send('quota:changed', quota);
    return;
  }
  if (quotaRequest) return quotaRequest;
  quotaRequest = readLocalQuotas(shared, quotaBins).then((next) => {
    if (quitting || (!settings.showQuota && !(settings.quotaSyncUrl && settings.quotaSyncToken))) return;
    quota = next;
    send('quota:changed', quota);
    void pushQuota(quota);
  }).catch(() => {
    console.warn('ResetWatch local quota refresh failed');
  }).finally(() => { quotaRequest = null; });
  return quotaRequest;
}

function refresh() {
  void refreshQuota();
  const proxyUrl = settings.proxyUrl;
  if (latestRequest?.proxyUrl === proxyUrl) return latestRequest.promise;
  clearTimeout(pollTimer);
  const request = { proxyUrl };
  latestRequest = request;
  sync = { ...sync, status: snapshot ? 'refreshing' : 'loading' };
  sendSnapshot();
  request.promise = Promise.resolve().then(async () => {
    try {
      const fetchImpl = (input, init) => net.fetch(input, init);
      const next = await shared.fetchUnifiedSnapshot({ proxyUrl, fetchImpl });
      if (latestRequest !== request || quitting) return;
      const previous = snapshot;
      const unavailable = [...targets].filter((target) => !next[target].ok);
      snapshot = { ...next };
      for (const target of unavailable) {
        if (previous?.[target]?.ok) snapshot[target] = previous[target];
      }
      sync = {
        status: ['online', 'partial', 'offline'][unavailable.length],
        unavailable,
        lastSuccessAt: unavailable.length < targets.size ? new Date().toISOString() : sync.lastSuccessAt
      };
      if (previous && settings.notifications) {
        for (const event of shared.detectNewResets(previous, next)) alertReset(event);
      }
    } catch {
      if (latestRequest === request) sync = { ...sync, status: 'offline', unavailable: [...targets] };
    } finally {
      if (latestRequest === request) {
        latestRequest = null;
        sendSnapshot();
        sendSettings();
        schedulePoll();
      }
    }
  });
  return request.promise;
}

function saveAvatar(target, buffer) {
  if (!targets.has(target) || buffer.length > avatarLimit) throw new Error('请选择 12 MB 以内的图片。');
  const image = nativeImage.createFromBuffer(buffer);
  if (image.isEmpty()) throw new Error('无法读取这张图片。');
  const { width, height } = image.getSize();
  const scaled = Math.max(width, height) <= 384 ? image : image.resize(width >= height ? { width: 384 } : { height: 384 });
  writeFile(avatarPath(target), scaled.toPNG());
  const next = { ...settings, customAvatars: { ...settings.customAvatars, [target]: true } };
  saveSettings(next);
  settings = next;
  avatarImages[target] = scaled.toDataURL();
  sendSettings();
  return clientSettings();
}

function resetAvatar(target) {
  if (!targets.has(target)) throw new Error('未知角色。');
  const next = { ...settings, customAvatars: { ...settings.customAvatars } };
  delete next.customAvatars[target];
  saveSettings(next);
  settings = next;
  delete avatarImages[target];
  sendSettings();
  return clientSettings();
}

function registerIpc() {
  const senderView = {
    card: rendererUrl + '?view=card',
    pill: rendererUrl + '?view=pill',
    panel: rendererUrl + '?view=panel'
  };
  const handleFromView = (channel, allowedViews, handler) => ipcMain.handle(channel, (event, ...args) => {
    const view = event.sender === cardWindow?.webContents ? 'card'
      : event.sender === pillWindow?.webContents ? 'pill'
      : event.sender === panelWindow?.webContents ? 'panel' : null;
    if (!allowedViews.includes(view) || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== senderView[view]) {
      throw new Error('无法识别请求窗口。');
    }
    return handler(view, ...args);
  });
  const handle = (channel, handler, allowedViews = Object.keys(senderView)) =>
    handleFromView(channel, allowedViews, (_view, ...args) => handler(...args));
  handle('state:get', () => ({ settings: clientSettings(), quota, panel: panelState(), ...clientSnapshot() }));
  handle('snapshot:refresh', refresh);
  handle('settings:update', updateSettings);
  handle('window:mode', (windowMode) => updateSettings({ windowMode }));
  for (const [channel, drag] of [['dragStart', startDrag], ['dragMove', moveDrag], ['dragEnd', endDrag]]) {
    handleFromView('window:' + channel, ['card', 'pill'], (view) => drag(view === 'card' ? cardWindow : pillWindow));
  }
  handleFromView('window:raise', ['card', 'pill'], (view) => {
    const win = view === 'card' ? cardWindow : pillWindow;
    if (win && !win.isDestroyed()) win.moveTop();
  });
  handleFromView('panel:open', ['card', 'panel'], (view, tab) => openPanel(tab, view === 'panel'));
  handle('panel:close', closePanel, ['panel']);
  handle('opacity:preview', (opacity) => {
    const preview = settingPatch({ opacity }).opacity;
    if (currentPanelTab === 'settings' && preview !== undefined) send('opacity:preview', preview);
  }, ['panel']);
  handle('scale:preview', (scale) => {
    const preview = settingPatch({ scale }).scale;
    if (currentPanelTab === 'settings' && preview !== undefined) applyScale(preview);
  }, ['panel']);
  handle('window:hide', hideWidget);
  handle('window:pin', togglePin);
  handle('window:clickThrough', toggleClickThrough);
  handle('link:open', openExternal);
  handle('avatar:reset', resetAvatar);
  handle('avatar:pick', async (target) => {
    if (!targets.has(target)) throw new Error('未知角色。');
    const options = {
      properties: ['openFile'],
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }]
    };
    const response = panelWindow.isVisible()
      ? await dialog.showOpenDialog(panelWindow, options)
      : await dialog.showOpenDialog(options);
    if (response.canceled) return null;
    const [file] = response.filePaths;
    const format = path.extname(file).slice(1).toLowerCase().replace(/^jpg$/, 'jpeg');
    if (!['png', 'jpeg', 'webp', 'gif'].includes(format)) throw new Error('请选择 PNG、JPEG、WebP 或 GIF 图片。');
    return 'data:image/' + format + ';base64,' + (await readAvatar(file)).toString('base64');
  });
  handle('avatar:saveDropped', (target, dataUrl) => {
    if (typeof dataUrl !== 'string' || dataUrl.length > Math.ceil(avatarLimit / 3) * 4 + 64) {
      throw new Error('请选择 12 MB 以内的图片。');
    }
    const image = /^data:image\/(?:png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(dataUrl);
    if (!image) throw new Error('请选择 PNG、JPEG、WebP 或 GIF 图片。');
    return saveAvatar(target, Buffer.from(image[1], 'base64'));
  });
}

async function readAvatar(file) {
  const handle = await fs.promises.open(file, 'r');
  try {
    const buffer = Buffer.alloc(avatarLimit + 1);
    const { bytesRead } = await handle.read(buffer);
    if (bytesRead > avatarLimit) throw new Error('请选择 12 MB 以内的图片。');
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setName('ResetWatch');
  app.setAppUserModelId(appId);
  app.on('second-instance', () => { if (cardWindow && pillWindow) showWidget(true); });
  app.on('before-quit', () => {
    quitting = true;
    clearTimeout(pollTimer);
    quotaPush?.abort();
    if (settings) rememberPosition();
    globalShortcut.unregisterAll();
  });
  app.whenReady().then(async () => {
    const sharedEntry = app.isPackaged
      ? path.join(process.resourcesPath, 'shared', 'src', 'index.js')
      : path.join(__dirname, '..', '..', 'packages', 'shared', 'src', 'index.js');
    shared = await import(pathToFileURL(sharedEntry).href);
    loadSettings();
    registerIpc();
    const size = scaledSize(settings.windowMode);
    const area = screen.getPrimaryDisplay().workArea;
    const position = settings.position || {
      x: area.x + area.width - size.width - 22,
      y: area.y + area.height - size.height - 22
    };
    cardWindow = createWidget('card', position);
    pillWindow = createWidget('pill', position);
    panelWindow = createPanel();
    applyWindowSettings();
    tray = new Tray(path.join(__dirname, 'assets', 'icons', 'tray-icon.png'));
    tray.setToolTip('ResetWatch');
    tray.on('click', () => showWidget(true));
    shortcutRegistered = globalShortcut.register('Ctrl+Shift+L', runAction(toggleClickThrough));
    rebuildTray();
    screen.on('display-metrics-changed', syncWindowPositions);
    screen.on('display-removed', syncWindowPositions);
    void refresh();
  });
}
