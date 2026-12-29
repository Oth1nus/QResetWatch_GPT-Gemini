import {
  buildHeatmap14d, buildSpeechBubble, computeStatusAndMood, formatCompactElapsed, formatElapsedZh,
} from './analytics.js';

const DAY = 86_400_000;
const TARGETS = {
  codex: { name: 'Codex · Tibo', handle: '@thsottiaux' },
  agy: { name: 'AGY · Mohan', handle: '@_mohansolo' },
};
const PROVIDER_URLS = {
  tibosay: 'https://tibosay.com',
  didcodexreset: 'https://didcodexreset.com',
  agyresets: 'https://agyresets.com',
};

const array = (value) => Array.isArray(value) ? value : [];
const string = (value) => typeof value === 'string' && value.trim() ? value : null;
const number = (value) => Number.isFinite(value) && value >= 0 ? value : null;
const clampPercent = (value) => Math.min(100, Math.max(0, value));

function isoDate(value) {
  const epoch = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(epoch) ? new Date(epoch).toISOString() : null;
}

function makeEvent({ id, announcedAt, type, status, scheduledFor, text, textZh, url, author }) {
  const date = isoDate(announcedAt);
  const link = string(url);
  const postId = link?.match(/\/status\/(\d+)(?:[/?#]|$)/)?.[1];
  const eventId = string(id) ?? (Number.isSafeInteger(id) ? String(id) : postId);
  if (!eventId || !date) return null;
  return {
    id: eventId,
    announcedAt: date,
    type: string(type) ?? (status === 'scheduled' ? 'scheduled' : 'regular'),
    status,
    scheduledFor: status === 'scheduled' ? isoDate(scheduledFor) : null,
    text: string(text) ?? '',
    textZh: string(textZh),
    url: link,
    author,
  };
}

function normalizePublicEvent(row, targetId, forcedStatus) {
  const source = row?.source ?? array(row?.sources).find((entry) => entry?.role === 'primary');
  const status = forcedStatus ?? (row?.status === 'scheduled' || (row?.status == null && row?.scheduled_for)
    ? 'scheduled' : 'executed');
  return makeEvent({
    id: row?.id ?? source?.id,
    announcedAt: row?.announced_at ?? source?.posted_at ?? row?.observed_at,
    type: row?.reset_type ?? (row?.trigger === 'celebration' ? row.trigger : row?.kind !== 'unspecified' ? row?.kind : null),
    status,
    scheduledFor: row?.scheduled_for,
    text: row?.text ?? row?.translations?.en,
    textZh: row?.text_zh ?? row?.translations?.zh,
    url: source?.url,
    author: string(source?.author) ?? TARGETS[targetId].handle.slice(1),
  });
}

function normalizeDidCodexEvent(row) {
  const status = row?.kind === 'reset_scheduled' ? 'scheduled' : 'executed';
  if (row?.kind !== 'reset_scheduled' && row?.kind !== 'reset_completed') return null;
  return makeEvent({
    id: row.source?.postId ?? row.postId ?? row.signalId,
    announcedAt: row.announcedAt ?? (status === 'executed' ? row.effectiveAt : null),
    type: row.resetType,
    status,
    scheduledFor: row.effectiveAt ?? row.scheduleWindow?.startAt,
    text: row.text,
    textZh: row.textZh,
    url: row.source?.url ?? row.url,
    author: string(row.author?.handle) ?? string(row.source?.handle) ?? 'thsottiaux',
  });
}

function normalizeManualCompletion(row) {
  const id = row?.representativePostId;
  const schedules = array(row?.schedules);
  const source = schedules.find((entry) => id && entry?.source?.postId === id) ?? schedules[0];
  return normalizeDidCodexEvent({
    kind: 'reset_completed',
    postId: id ?? source?.source?.postId ?? row?.id,
    announcedAt: row?.completedAt,
    resetType: source?.resetType,
    text: source?.text,
    author: source?.author,
    url: source?.source?.url,
  });
}

function uniqueHistory(events) {
  const byId = new Map();
  for (const reset of events) {
    if (!reset) continue;
    const known = byId.get(reset.id);
    if (!known || (known.status === 'scheduled' && reset.status === 'executed')) {
      byId.set(reset.id, reset);
    } else if (known.status === reset.status) {
      known.text ||= reset.text;
      known.textZh ??= reset.textZh;
      known.url ??= reset.url;
      known.scheduledFor ??= reset.scheduledFor;
    }
  }
  return [...byId.values()].sort((a, b) => Date.parse(b.announcedAt) - Date.parse(a.announcedAt));
}

function buildTarget({ id, provider, nowMs, events = [], metrics, oracle, error = null }) {
  const history = uniqueHistory(events);
  const latestReset = history.find((reset) => reset.status === 'executed' && Date.parse(reset.announcedAt) <= nowMs) ?? null;
  const scheduledReset = history.find((reset) =>
    reset.status === 'scheduled' && Date.parse(reset.scheduledFor) >= nowMs - DAY / 4) ?? null;
  const lastResetMs = Date.parse(latestReset?.announcedAt ?? isoDate(metrics?.last_reset_at));
  const elapsedMs = Number.isFinite(lastResetMs) && lastResetMs <= nowMs ? nowMs - lastResetMs : null;
  const avgIntervalDays = number(metrics?.avg_interval_days);
  const chance6h = number(oracle?.chance6h);
  const chance24h = number(oracle?.chance24h);
  const stats = {
    totalResets: number(metrics?.total),
    avgIntervalDays,
    elapsedMs,
    elapsedLabel: formatElapsedZh(elapsedMs),
    compactElapsed: formatCompactElapsed(elapsedMs),
    heatPercent: elapsedMs !== null && elapsedMs <= DAY / 4 ? 100
      : clampPercent(chance24h ?? (avgIntervalDays > 0 && elapsedMs !== null
        ? elapsedMs / (avgIntervalDays * DAY) * 100 : 0)),
    chance6h: chance6h === null ? null : clampPercent(chance6h),
    chance24h: chance24h === null ? null : clampPercent(chance24h),
    tiboWorkLabelZh: string(oracle?.tiboWorkLabelZh),
  };
  const { status, mood } = error
    ? { status: 'error', mood: 'sleepy' }
    : computeStatusAndMood({ latestReset, scheduledReset, avgIntervalDays, elapsedMs, nowMs });
  return {
    id,
    ...TARGETS[id],
    provider,
    providerUrl: PROVIDER_URLS[provider] ?? '',
    ok: error === null,
    error,
    status,
    mood,
    latestReset,
    scheduledReset,
    stats,
    speechBubble: buildSpeechBubble(id, status, latestReset, scheduledReset, stats, nowMs),
    heatmap14d: buildHeatmap14d(history, nowMs),
    history: history.slice(0, 20),
  };
}

export function buildOfflineTarget(id, error, nowMs) {
  return buildTarget({ id, provider: 'offline', nowMs, error });
}

function parsePublicStatus(id, provider, statusJson, resetsJson, nowMs) {
  const data = statusJson?.data;
  const rows = resetsJson?.data;
  const events = [
    normalizePublicEvent(data?.latest_reset, id, 'executed'),
    normalizePublicEvent(data?.scheduled_reset, id, 'scheduled'),
    ...array(rows).map((row) => normalizePublicEvent(row, id)),
  ];
  const hasStatus = data && ['latest_reset', 'scheduled_reset', 'stats'].some((key) => Object.hasOwn(data, key));
  return buildTarget({
    id, provider, nowMs, events, metrics: data?.stats, oracle: data?.oracle,
    error: hasStatus || Array.isArray(rows) ? null : `${provider}：状态数据缺失`,
  });
}

export function parseTiboSay(statusJson, resetsJson, nowMs = Date.now()) {
  return parsePublicStatus('codex', 'tibosay', statusJson, resetsJson, nowMs);
}

export function parseAgyResets(statusJson, resetsJson, nowMs = Date.now()) {
  return parsePublicStatus('agy', 'agyresets', statusJson, resetsJson, nowMs);
}

export function parseDidCodexReset(statusJson, nowMs = Date.now()) {
  const timeline = statusJson?.resetTimeline;
  const heatmap = statusJson?.heatmap;
  const coveredSchedules = new Set([
    ...array(timeline?.fulfilledSchedules).map((row) => row?.schedule?.source?.postId),
    ...array(timeline?.manualCompletions).flatMap((row) => array(row?.schedulePostIds)),
    ...array(timeline?.recentManualCompletions).flatMap((row) => array(row?.schedulePostIds)),
  ]);
  const events = [
    timeline?.nextSchedule,
    ...array(statusJson?.events),
    ...array(timeline?.recentCompletions),
    ...array(heatmap?.days).flatMap((day) => array(day?.sources)),
  ].map(normalizeDidCodexEvent).filter((event) =>
    event && (event.status === 'executed' || !coveredSchedules.has(event.id)));
  events.push(...array(timeline?.manualCompletions).map(normalizeManualCompletion));
  events.push(...array(timeline?.recentManualCompletions).map(normalizeManualCompletion));
  const monitor = statusJson?.monitor;
  const hasStatus = Array.isArray(statusJson?.events) || (timeline && typeof timeline === 'object')
    || Array.isArray(heatmap?.days);
  let error = hasStatus ? null : 'didcodexreset：状态数据缺失';
  if (string(monitor?.status) && monitor.status !== 'ok') {
    error = `didcodexreset：${string(monitor.errorCode) ?? monitor.status}`;
  }
  return buildTarget({
    id: 'codex', provider: 'didcodexreset', nowMs, events, metrics: { total: heatmap?.total }, error,
  });
}
