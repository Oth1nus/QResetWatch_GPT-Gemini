const api = window.resetWatch;
const byId = (id) => document.getElementById(id);
const requestedView = new URLSearchParams(location.search).get('view');
const currentView = ['pill', 'panel'].includes(requestedView) ? requestedView : 'card';
const isPanel = currentView === 'panel';
byId(currentView + '-view').hidden = false;
const views = {
  codex: { name: 'Codex · Tibo', handle: '@thsottiaux', short: 'Codex', mascot: 'gpt', source: 'https://tibosay.com' },
  agy: { name: 'AGY · Mohan', handle: '@_mohansolo', short: 'AGY', mascot: 'agy', source: 'https://agyresets.com' }
};
const defaultNames = { codex: 'GPT', agy: 'Gemini' };
const labels = {
  just_reset: '✨ 刚刚重置',
  fresh: '✨ 刚刚重置',
  scheduled: '📅 已预告重置',
  waiting: '蹲守中',
  overdue: '催更中',
  error: '暂时离线',
  loading: '正在同步'
};
const dateTime = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const clockTime = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' });
const avatarLimit = 12 * 1024 * 1024;
let settings = { pinMode: 'desktop', skinPack: 'pack1-chibi', opacity: 100, customAvatars: {}, pollIntervalMinutes: 3, characterNames: defaultNames, showQuota: true };
let state = { snapshot: null, status: 'loading' };
let quota = null;
let activeTab = null;
let noticeTimer;
let lastProxyUrl;
let lastQuotaSyncUrl;

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
}

function showError(error) {
  const toast = byId('action-error');
  toast.textContent = (error?.message || '操作失败，请重试。').replace(/^Error invoking remote method '[^']+': Error: /, '');
  toast.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { toast.hidden = true; }, 4800);
}

function run(action) {
  return () => Promise.resolve().then(action).catch(showError);
}

function link(element, value, label) {
  let url;
  try { url = new URL(value); } catch {}
  if (url && ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) {
    element.href = url.href;
    if (label != null) element.textContent = label;
    element.hidden = false;
    return true;
  }
  element.removeAttribute('href');
  element.hidden = true;
  return false;
}

function avatarUrl(id, mood) {
  if (settings.customAvatars[id]) return settings.customAvatars[id];
  let expression = 'idle';
  if (settings.skinPack === 'pack1-chibi') {
    expression = ({
      happy: 'happy',
      sparkle: id === 'codex' ? 'happy' : 'sparkle',
      sleepy: id === 'codex' ? 'tired' : 'sleepy',
      tired: id === 'codex' ? 'tired' : 'sleepy'
    })[mood] || 'idle';
  }
  return '../assets/mascots/' + settings.skinPack + '/' + views[id].mascot + '-' + expression + '.png';
}

async function normalizeAvatar(source) {
  const image = new Image();
  image.src = source;
  try {
    await image.decode();
  } catch {
    throw new Error('无法读取这张图片。');
  }
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 384 / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

async function pickAvatar(id) {
  const source = await api.pickAvatar(id);
  if (source) await api.saveCustomAvatar(id, await normalizeAvatar(source));
}

async function dropAvatar(id, file) {
  if (!file) return;
  if (!/^image\/(?:png|jpeg|webp|gif)$/.test(file.type) && !/\.(?:png|jpe?g|webp|gif)$/i.test(file.name)) {
    throw new Error('请选择 PNG、JPEG、WebP 或 GIF 图片。');
  }
  if (file.size > avatarLimit) throw new Error('请选择 12 MB 以内的图片。');
  const source = URL.createObjectURL(file);
  try {
    await api.saveCustomAvatar(id, await normalizeAvatar(source));
  } finally {
    URL.revokeObjectURL(source);
  }
}

function setAvatarHandlers(element, id) {
  element.title = '点击上传，或将图片拖到这里';
  element.setAttribute('aria-label', '更换 ' + views[id].short + ' 头像');
  element.addEventListener('click', run(() => pickAvatar(id)));
  element.addEventListener('dragover', (event) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    element.classList.add('dropping');
  });
  element.addEventListener('dragleave', () => element.classList.remove('dropping'));
  element.addEventListener('drop', (event) => {
    event.preventDefault();
    element.classList.remove('dropping');
    const file = event.dataTransfer.files[0];
    run(() => dropAvatar(id, file))();
  });
}

function makeTarget(id, view) {
  const card = byId('target-card').content.firstElementChild.cloneNode(true);
  const find = (selector) => card.querySelector(selector);
  find('h2').textContent = view.name;
  find('.handle').textContent = view.handle;
  setAvatarHandlers(find('.avatar'), id);
  const pill = node('div', 'pill-target');
  const pillImage = node('img');
  pillImage.alt = '';
  pillImage.draggable = false;
  const pillName = node('span', 'pill-name');
  const pillTime = node('strong');
  const pillCopy = node('div', 'pill-copy');
  pillCopy.append(pillName, pillTime);
  pill.append(pillImage, pillCopy);
  byId('cards').append(card);
  byId('pill-targets').append(pill);
  return {
    card, pill, pillImage, pillName, pillCopy, pillTime,
    image: find('img'),
    characterName: find('.character-name'),
    status: find('.status'),
    elapsed: find('.elapsed'),
    stats: find('.stats'),
    progress: find('.progress'),
    progressFill: find('.progress span'),
    quotaRow: find('.quota-row'),
    scheduled: find('.scheduled'),
    quoteLink: find('.quote a'),
    quoteText: find('.quote span'),
    heatmap: find('.heatmap'),
    source: find('.source')
  };
}

const elements = isPanel ? {} : Object.fromEntries(Object.entries(views).map(([id, view]) => [id, makeTarget(id, view)]));

function scheduleLabel(value) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return '时间待定';
  const now = new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const date = new Date(timestamp);
  if (date.toDateString() === now.toDateString()) return '今天 ' + clockTime.format(date);
  if (date.toDateString() === tomorrow.toDateString()) return '明天 ' + clockTime.format(date);
  return dateTime.format(date);
}

function renderHeatmap(container, entries) {
  const days = Array.from({ length: 14 }, (_, index) => {
    const day = entries?.[index];
    const dot = node('span');
    if (day) {
      dot.dataset.level = Math.min(3, Math.max(0, Number(day.count) || 0));
      dot.title = day.date + ' · 重置 ' + day.count + ' 次（UTC）';
    } else {
      dot.title = '暂无记录';
    }
    return dot;
  });
  container.replaceChildren(...days);
}

function quotaResetLabel(window) {
  const timestamp = Date.parse(window.resetsAt);
  if (!Number.isFinite(timestamp)) return window.resetCountdown || '重置时间未提供';
  const time = timestamp - Date.now();
  if (time <= 0) return '已到重置时间，等待刷新';
  const minutes = Math.ceil(time / 60_000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const duration = days ? `${days}天${hours % 24}小时`
    : hours ? `${hours}小时${minutes % 60}分` : `${minutes}分`;
  return duration + '后重置';
}

function quotaPercent(window) {
  return Number.isFinite(window?.remainingPercent) ? Math.round(window.remainingPercent) + '%' : '—';
}

function quotaMeter(label, window) {
  const meter = node('div', 'quota-meter');
  meter.append(node('span', '', label), node('strong', '', quotaPercent(window)));
  if (!Number.isFinite(window?.remainingPercent)) {
    meter.title = '当前账号未提供此时段额度';
    return meter;
  }
  const remaining = Math.max(0, Math.min(100, window.remainingPercent));
  meter.dataset.level = remaining < 20 ? 'low' : remaining < 50 ? 'medium' : 'high';
  const track = node('div', 'quota-track');
  const fill = node('span');
  fill.style.width = remaining + '%';
  track.append(fill);
  meter.append(track);
  meter.title = quotaResetLabel(window);
  meter.addEventListener('mouseenter', () => { meter.title = quotaResetLabel(window); });
  return meter;
}

function renderQuota(id) {
  const { quotaRow, pill, pillCopy } = elements[id];
  const agent = quota?.[id];
  const name = settings.characterNames[id];
  quotaRow.hidden = !settings.showQuota;
  const hasQuota = Number.isFinite(agent?.fiveHour?.remainingPercent) || Number.isFinite(agent?.weekly?.remainingPercent);
  let tooltip = name;
  if (settings.showQuota && hasQuota) {
    quotaRow.replaceChildren(quotaMeter('5h 剩余', agent.fiveHour), quotaMeter('周剩余', agent.weekly));
    tooltip += ` · 5h 剩余 ${quotaPercent(agent.fiveHour)} · 周剩余 ${quotaPercent(agent.weekly)}`;
  } else if (settings.showQuota) {
    const message = id === 'agy' && agent?.status === 'unauthenticated'
      ? '终端运行 agy login 后可显示 5h / 周额度'
      : agent?.message || (agent ? '当前账号未提供 5h / 周额度' : '正在读取本机额度…');
    const hint = node('span', 'quota-hint', '⚡ ' + message);
    hint.title = message;
    quotaRow.replaceChildren(hint);
    tooltip += ' · ' + message;
  }
  pill.title = tooltip;
  pillCopy.title = tooltip;
}

function updateTarget(id) {
  const view = views[id];
  const refs = elements[id];
  const target = state.snapshot?.[id];
  const unavailable = state.unavailable?.includes(id);
  const status = target?.status || (state.status === 'offline' ? 'error' : 'loading');
  const fresh = status === 'just_reset' || status === 'fresh';
  refs.card.dataset.status = fresh ? 'fresh' : status;
  refs.pill.dataset.status = refs.card.dataset.status;
  refs.card.classList.toggle('skeleton', status === 'loading');
  const image = avatarUrl(id, target?.mood);
  refs.image.src = image;
  refs.pillImage.src = image;
  const name = settings.characterNames[id];
  refs.characterName.textContent = name;
  refs.characterName.title = name;
  refs.pillName.textContent = name;
  const stats = target?.stats;
  refs.status.textContent = unavailable ? (target?.ok ? '数据暂缓更新' : labels.error) : labels[status] || labels.waiting;
  refs.elapsed.textContent = target?.ok ? stats?.elapsedLabel || '暂无记录' : '—';
  refs.pillTime.textContent = (fresh && !unavailable ? '✨ ' : '') + (stats?.compactElapsed || '—');
  const average = Number.isFinite(stats?.avgIntervalDays) ? stats.avgIntervalDays.toFixed(1) + '天' : '—';
  const heat = target?.ok && Number.isFinite(stats?.heatPercent) ? Math.round(Math.max(0, Math.min(100, stats.heatPercent))) : null;
  refs.stats.textContent = '平均 ' + average + ' · 热度 ' + (heat == null ? '—' : heat + '%');
  refs.progressFill.style.width = (heat || 0) + '%';
  if (heat == null) refs.progress.removeAttribute('aria-valuenow');
  else refs.progress.setAttribute('aria-valuenow', heat);
  const scheduled = target?.scheduledReset;
  refs.scheduled.hidden = !scheduled;
  if (scheduled) refs.scheduled.textContent = '📅 预告重置 · ' + scheduleLabel(scheduled.scheduledFor);
  const post = status === 'scheduled' ? scheduled : target?.latestReset || scheduled;
  const dialogue = target?.speechBubble || (status === 'error'
    ? `${name} 暂时连不上数据源，过一会儿再试试吧。`
    : `${name} 正在同步重置消息…`);
  refs.quoteText.hidden = link(refs.quoteLink, post?.url, dialogue);
  refs.quoteText.textContent = dialogue;
  renderHeatmap(refs.heatmap, target?.heatmap14d);
  const provider = target?.providerUrl || view.source;
  if (!link(refs.source, provider)) link(refs.source, view.source);
  refs.source.textContent = new URL(refs.source.href).hostname;
}

function renderTimeline() {
  const filter = byId('history-filter').value;
  const recent = [];
  for (const id of Object.keys(views)) {
    if (filter !== 'all' && filter !== id) continue;
    const target = state.snapshot?.[id];
    const events = [target?.scheduledReset, target?.latestReset, ...(target?.history || [])];
    const seen = new Set();
    for (const event of events) {
      if (!event) continue;
      const key = event.status + ':' + event.id;
      if (seen.has(key)) continue;
      seen.add(key);
      recent.push({ event, id, at: Date.parse(event.announcedAt) || 0 });
    }
  }
  recent.sort((left, right) => right.at - left.at);
  const timeline = byId('timeline');
  if (!recent.length) {
    timeline.replaceChildren(node('p', 'empty', state.status === 'loading' ? '正在获取重置记录…' : '暂无重置记录'));
    return;
  }
  timeline.replaceChildren(...recent.slice(0, 30).map(({ event, id, at }) => {
    const item = node('article', 'event');
    const meta = node('div', 'event-meta');
    const name = views[id].name + (event.status === 'scheduled' ? ' · 预告' : '');
    meta.append(node('strong', '', name), node('time', '', at ? dateTime.format(at) : '时间未提供'));
    item.append(meta, node('p', '', event.textZh || event.text || (event.status === 'scheduled' ? '预告重置 · ' + scheduleLabel(event.scheduledFor) : '额度已重置')));
    const post = node('a');
    if (link(post, event.url, '查看 X 原帖 ↗')) item.append(post);
    return item;
  }));
}

function renderSnapshot() {
  if (isPanel) {
    if (activeTab === 'history') renderTimeline();
    return;
  }
  for (const id of Object.keys(views)) updateTarget(id);
  const copy = {
    loading: '正在同步…',
    refreshing: '正在刷新…',
    offline: state.lastSuccessAt ? '暂时离线 · 显示上次同步数据' : '暂时离线 · 等待下次同步',
    partial: '部分来源暂未同步',
    online: '已同步'
  };
  const checked = Date.parse(state.lastSuccessAt);
  byId('sync-dot').dataset.status = state.status;
  byId('sync-copy').textContent = state.status === 'online' && Number.isFinite(checked)
    ? '已同步 · ' + clockTime.format(checked)
    : copy[state.status];
  byId('active-interval').textContent = `每${settings.pollIntervalMinutes}分钟`;
  byId('refresh').disabled = state.status === 'loading' || state.status === 'refreshing';
}

function applyOpacity(value) {
  if (isPanel) {
    byId('opacity-value').textContent = value + '%';
    return;
  }
  document.documentElement.style.setProperty('--glass-alpha', String(value * .0088));
  document.documentElement.style.setProperty('--card-alpha', String(value * .0086));
}

function renderSettings(next) {
  const previous = settings;
  settings = next;
  if (!isPanel) {
    byId('pin').textContent = next.pinMode === 'top' ? '已置顶' : '贴桌面';
    byId('pin').setAttribute('aria-pressed', String(next.pinMode === 'top'));
    byId('pin').title = next.pinMode === 'top' ? '切换贴靠桌面' : '切换置顶悬浮';
    byId('local-codex').hidden = !next.localCodexConfigured;
    if (previous.opacity !== next.opacity) applyOpacity(next.opacity);
    for (const id of Object.keys(views)) renderQuota(id);
    renderSnapshot();
    return;
  }
  for (const radio of document.querySelectorAll('[name="skinPack"]')) radio.checked = radio.value === next.skinPack;
  for (const button of document.querySelectorAll('[data-reset]')) button.disabled = !next.customAvatars[button.dataset.reset];
  if (previous.opacity !== next.opacity) {
    byId('opacity').value = next.opacity;
    applyOpacity(next.opacity);
  }
  const scale = Number.isFinite(next.scale) ? next.scale : 100;
  byId('scale').value = scale;
  byId('scale-value').textContent = scale + '%';
  for (const button of document.querySelectorAll('[data-scale]')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.scale) === scale));
  }
  if (previous.pollIntervalMinutes !== next.pollIntervalMinutes) {
    byId('poll-interval').value = next.pollIntervalMinutes;
    setPollError('');
  }
  for (const button of document.querySelectorAll('[data-interval]')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.interval) === next.pollIntervalMinutes));
  }
  for (const id of Object.keys(views)) {
    if (previous.characterNames[id] !== next.characterNames[id]) byId('name-' + id).value = next.characterNames[id];
  }
  if (lastProxyUrl !== next.proxyUrl) {
    byId('proxy-url').value = next.proxyUrl;
    lastProxyUrl = next.proxyUrl;
  }
  byId('notifications').checked = next.notifications;
  byId('auto-start').checked = next.autoStart;
  byId('local-hint').checked = next.localCodexHint;
  byId('show-quota').checked = next.showQuota;
  if (lastQuotaSyncUrl !== next.quotaSyncUrl) {
    byId('quota-sync-url').value = next.quotaSyncUrl;
    lastQuotaSyncUrl = next.quotaSyncUrl;
  }
  byId('quota-sync-token').placeholder = next.quotaSyncTokenSet ? '已保存，留空保留' : '输入同步令牌';
}

function chooseTab(name) {
  activeTab = name;
  for (const tab of ['history', 'settings']) {
    const selected = tab === activeTab;
    byId(tab + '-tab').setAttribute('aria-selected', String(selected));
    byId(tab + '-tab').tabIndex = selected || !activeTab ? 0 : -1;
    byId(tab + '-panel').hidden = !selected;
  }
  if (activeTab === 'history') renderTimeline();
}

function renderPanelState({ open, tab }) {
  for (const name of ['history', 'settings']) {
    byId(name + '-toggle').setAttribute('aria-expanded', String(open && tab === name));
  }
}

function attachPointerDrag(element) {
  let pointer;
  element.addEventListener('pointerdown', (event) => {
    if (pointer || event.button !== 0 || event.target.closest('button, a, input, select, label, summary, .avatar')) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
    element.setPointerCapture(event.pointerId);
  });
  element.addEventListener('pointermove', (event) => {
    if (pointer?.id !== event.pointerId) return;
    if (!pointer.dragging) {
      if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) < 3) return;
      pointer.dragging = true;
      element.classList.add('dragging');
      void api.dragStart().catch(showError);
    }
    void api.dragMove().catch(showError);
  });
  const finish = (event) => {
    if (pointer?.id !== event.pointerId) return;
    if (pointer.dragging) {
      element.classList.remove('dragging');
      void api.dragEnd().catch(showError);
    }
    pointer = null;
  };
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) element.addEventListener(name, finish);
}

function setPollError(message) {
  const error = byId('poll-error');
  error.textContent = message;
  error.hidden = !message;
  byId('poll-interval').setAttribute('aria-invalid', String(Boolean(message)));
}

async function savePollInterval(minutes) {
  const result = await api.updateSettings({ pollIntervalMinutes: minutes });
  byId('poll-interval').value = result.pollIntervalMinutes;
  setPollError('');
}

async function saveCharacterNames(characterNames) {
  const result = await api.updateSettings({ characterNames });
  for (const id of Object.keys(views)) byId('name-' + id).value = result.characterNames[id];
}

document.addEventListener('click', (event) => {
  const anchor = event.target.closest('a[href]');
  if (!anchor) return;
  event.preventDefault();
  run(() => api.openExternal(anchor.href))();
});
for (const name of ['dragover', 'drop']) {
  document.addEventListener(name, (event) => event.preventDefault());
}
byId('pin').addEventListener('click', run(api.toggleAlwaysOnTop));
byId('mini').addEventListener('click', run(() => api.setWindowMode('pill')));
byId('expand').addEventListener('click', run(() => api.setWindowMode('card')));
byId('pill-view').addEventListener('dblclick', run(() => api.setWindowMode('card')));
byId('refresh').addEventListener('click', run(api.refresh));
byId('hide').addEventListener('click', run(api.minimizeToTray));
if (!isPanel) {
  document.addEventListener('pointerdown', (event) => {
    if (event.button === 0) void api.raiseWindow().catch(() => {});
  }, true);
  attachPointerDrag(currentView === 'card' ? document.querySelector('.heading') : byId('pill-view'));
}
byId('panel-close').addEventListener('click', run(api.closePanel));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && isPanel) run(api.closePanel)();
});
for (const tab of ['history', 'settings']) {
  byId(tab + '-toggle').addEventListener('click', run(() => api.openPanel(tab)));
  byId(tab + '-tab').addEventListener('click', run(() => api.openPanel(tab)));
  byId(tab + '-tab').addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const selected = event.key === 'Home' ? 'history' : event.key === 'End' ? 'settings' : tab === 'history' ? 'settings' : 'history';
    run(async () => {
      await api.openPanel(selected);
      byId(selected + '-tab').focus();
    })();
  });
}
byId('history-filter').addEventListener('change', renderTimeline);
document.querySelectorAll('[name="skinPack"]').forEach((input) => {
  input.addEventListener('change', run(() => api.updateSettings({ skinPack: input.value })));
});
document.querySelectorAll('[data-pick]').forEach((button) => {
  button.addEventListener('click', run(() => pickAvatar(button.dataset.pick)));
});
document.querySelectorAll('[data-reset]').forEach((button) => {
  button.addEventListener('click', run(() => api.resetCustomAvatar(button.dataset.reset)));
});
byId('scale').addEventListener('input', run(() => {
  const value = Number(byId('scale').value);
  byId('scale-value').textContent = value + '%';
  for (const button of document.querySelectorAll('[data-scale]')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.scale) === value));
  }
  return api.previewScale(value);
}));
byId('scale').addEventListener('change', run(() => api.updateSettings({ scale: Number(byId('scale').value) })));
for (const button of document.querySelectorAll('[data-scale]')) {
  button.addEventListener('click', run(() => api.updateSettings({ scale: Number(button.dataset.scale) })));
}
byId('opacity').addEventListener('input', run(() => {
  const value = Number(byId('opacity').value);
  applyOpacity(value);
  return api.previewOpacity(value);
}));
byId('opacity').addEventListener('change', run(() => api.updateSettings({ opacity: Number(byId('opacity').value) })));
for (const button of document.querySelectorAll('[data-interval]')) {
  button.addEventListener('click', run(() => savePollInterval(Number(button.dataset.interval))));
}
byId('poll-interval').addEventListener('input', () => setPollError(''));
byId('poll-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const interval = byId('poll-interval');
  if (!interval.validity.valid) {
    setPollError('请输入 1 到 1440 之间的整数。');
    interval.focus();
    return;
  }
  run(() => savePollInterval(interval.valueAsNumber))();
});
byId('character-form').addEventListener('submit', (event) => {
  event.preventDefault();
  run(() => saveCharacterNames({ codex: byId('name-codex').value, agy: byId('name-agy').value }))();
});
byId('reset-names').addEventListener('click', run(() => saveCharacterNames(defaultNames)));
byId('proxy-form').addEventListener('submit', (event) => {
  event.preventDefault();
  run(async () => {
    const result = await api.updateSettings({ proxyUrl: byId('proxy-url').value });
    byId('proxy-url').value = result.proxyUrl;
  })();
});
byId('quota-sync-form').addEventListener('submit', (event) => {
  event.preventDefault();
  run(async () => {
    const url = byId('quota-sync-url');
    const token = byId('quota-sync-token');
    const status = byId('quota-sync-status');
    const patch = { quotaSyncUrl: url.value };
    if (token.value) patch.quotaSyncToken = token.value;
    if (!url.value.trim()) patch.quotaSyncToken = '';
    const result = await api.updateSettings(patch);
    url.value = result.quotaSyncUrl;
    token.value = '';
    status.textContent = !result.quotaSyncUrl ? '额度同步已关闭'
      : result.quotaSyncTokenSet ? '已保存同步设置' : '请填写 Sync Token 以启用同步';
    status.hidden = false;
  })();
});
for (const [id, key] of [['notifications', 'notifications'], ['auto-start', 'autoStart'], ['local-hint', 'localCodexHint'], ['show-quota', 'showQuota']]) {
  byId(id).addEventListener('change', run(() => api.updateSettings({ [key]: byId(id).checked })));
}

renderSnapshot();
let receivedSnapshot = false;
let receivedSettings = false;
let receivedQuota = false;
let receivedPanel = false;
api.onSnapshot((next) => {
  receivedSnapshot = true;
  state = next;
  renderSnapshot();
});
api.onSettings((next) => {
  receivedSettings = true;
  renderSettings(next);
});
function setQuota(next) {
  quota = next;
  for (const id of Object.keys(elements)) renderQuota(id);
}
api.onQuota((next) => {
  receivedQuota = true;
  setQuota(next);
});
if (isPanel) {
  api.onPanelTab((tab) => {
    receivedPanel = true;
    chooseTab(tab);
  });
} else if (currentView === 'card') {
  api.onPanelState((panel) => {
    receivedPanel = true;
    renderPanelState(panel);
  });
}
api.onOpacityPreview((value) => {
  if (isPanel) byId('opacity').value = value;
  applyOpacity(value);
});
api.getState().then((initial) => {
  if (!receivedSnapshot) {
    state = initial;
    renderSnapshot();
  }
  if (!receivedSettings) renderSettings(initial.settings);
  if (!receivedQuota) setQuota(initial.quota);
  if (!receivedPanel) {
    if (isPanel) chooseTab(initial.panel.tab || 'history');
    else if (currentView === 'card') renderPanelState(initial.panel);
  }
}).catch(showError);
