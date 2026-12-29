const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function formatElapsedZh(elapsedMs) {
  if (!Number.isFinite(elapsedMs)) return '暂无记录';
  const minutes = Math.floor(Math.max(0, elapsedMs) / MINUTE);
  const hours = Math.floor(minutes / 60);
  if (minutes === 0) return '刚刚';
  if (hours === 0) return `${minutes}分钟前`;
  if (hours < 24) return `${hours}小时前`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days}天 ${hours % 24}小时` : `${days}天`;
}

export function formatCompactElapsed(elapsedMs) {
  if (!Number.isFinite(elapsedMs)) return '—';
  const minutes = Math.floor(Math.max(0, elapsedMs) / MINUTE);
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes}m`;
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days}d${hours % 24}h` : `${days}d`;
}

export function buildHeatmap14d(history, nowMs = Date.now()) {
  const today = Math.floor(nowMs / DAY) * DAY;
  const counts = new Map();
  const seen = new Set();
  for (const reset of history ?? []) {
    if (reset?.status !== 'executed' || seen.has(reset.id)) continue;
    const announcedMs = Date.parse(reset.announcedAt);
    if (!(announcedMs >= today - 13 * DAY && announcedMs <= nowMs)) continue;
    const day = Math.floor(announcedMs / DAY) * DAY;
    counts.set(day, (counts.get(day) ?? 0) + 1);
    seen.add(reset.id);
  }
  return Array.from({ length: 14 }, (_, index) => {
    const day = today - (13 - index) * DAY;
    return { date: new Date(day).toISOString().slice(0, 10), count: counts.get(day) ?? 0 };
  });
}

export function computeStatusAndMood({
  latestReset, scheduledReset, avgIntervalDays, elapsedMs, nowMs = Date.now(),
}) {
  const hasElapsed = latestReset && Number.isFinite(elapsedMs) && elapsedMs >= 0;
  if (hasElapsed && elapsedMs <= 6 * HOUR) return { status: 'just_reset', mood: 'sparkle' };
  if (hasElapsed && elapsedMs <= DAY) return { status: 'fresh', mood: 'happy' };
  if (Date.parse(scheduledReset?.scheduledFor) >= nowMs - 6 * HOUR) {
    return { status: 'scheduled', mood: 'happy' };
  }
  if (hasElapsed && avgIntervalDays > 0 && elapsedMs / DAY >= avgIntervalDays * 1.15) {
    return { status: 'overdue', mood: 'sleepy' };
  }
  return { status: 'waiting', mood: 'idle' };
}

export const DEFAULT_CHARACTER_NAMES = Object.freeze({ codex: 'GPT', agy: 'Gemini' });

export function buildSpeechBubble(targetId, status, _latestReset, scheduledReset, _stats, nowMs = Date.now(), characterName) {
  const customName = typeof characterName === 'string' ? characterName.trim() : '';
  const character = customName || (targetId === 'codex' ? DEFAULT_CHARACTER_NAMES.codex : DEFAULT_CHARACTER_NAMES.agy);
  const lines = {
    just_reset: `${character} 报告！额度刚刚重置啦，快去开工吧！`,
    fresh: `${character} 守着刚补好的额度，随时可以继续开工～`,
    waiting: `${character} 正在乖乖蹲守下一次重置消息…`,
    overdue: `等得有点久，${character} 先打个盹，有消息立刻叫你…`,
    error: `${character} 暂时连不上数据源，过一会儿再试试吧。`,
  };
  if (status === 'scheduled') {
    const remaining = Date.parse(scheduledReset?.scheduledFor) - nowMs;
    if (remaining <= 0) return `预告时间到啦，${character} 正在等官方确认～`;
    if (!Number.isFinite(remaining)) return `${character} 收到重置预告啦！`;
    const hours = Math.floor(remaining / HOUR);
    const minutes = Math.floor((remaining % HOUR) / MINUTE);
    const countdown = hours ? `${hours}小时${minutes ? `${minutes}分钟` : ''}` : `${Math.max(1, minutes)}分钟`;
    return `${character} 收到重置预告啦，预计还有 ${countdown}！`;
  }
  return lines[status] ?? lines.waiting;
}

export function formatTargetSpeechBubble(target, characterName, nowMs) {
  const { id, status, latestReset, scheduledReset, stats } = target;
  return buildSpeechBubble(id, status, latestReset, scheduledReset, stats, nowMs, characterName);
}

export function detectNewResets(prevSnapshot, nextSnapshot) {
  if (!prevSnapshot) return [];
  const discoveries = [];
  for (const targetId of ['codex', 'agy']) {
    const previous = prevSnapshot[targetId];
    const next = nextSnapshot?.[targetId];
    if (!next?.ok) continue;

    const previousEvents = [previous?.latestReset, previous?.scheduledReset, ...(previous?.history ?? [])];
    const seen = new Set(previousEvents.filter(Boolean).map((reset) => `${reset.status}:${reset.id}`));
    const newestKnown = Date.parse(previous?.latestReset?.announcedAt);
    const minimumTime = Number.isFinite(newestKnown) ? newestKnown : Date.parse(prevSnapshot.fetchedAt);
    const nextEvents = [
      next.latestReset,
      next.scheduledReset,
      ...next.history.filter((reset) => reset.status === 'executed'),
    ];
    for (const reset of nextEvents) {
      if (!reset) continue;
      const isScheduled = reset.status === 'scheduled';
      const key = `${reset.status}:${reset.id}`;
      const knownSchedule = seen.has(`scheduled:${reset.id}`);
      if (seen.has(key) || (isScheduled && seen.has(`executed:${reset.id}`))) continue;
      if (isScheduled && Date.parse(reset.scheduledFor) < Date.parse(nextSnapshot.fetchedAt) - 6 * HOUR) continue;
      if (!isScheduled && !knownSchedule && Date.parse(reset.announcedAt) < minimumTime) continue;
      seen.add(key);
      discoveries.push({ targetId, reset, isScheduled });
    }
  }
  return discoveries;
}
