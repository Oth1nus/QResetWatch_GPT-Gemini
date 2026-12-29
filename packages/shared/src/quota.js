const FIVE_HOUR = 300;
const WEEKLY = 10080;
const QUOTA_STATUSES = new Set(['ok', 'unauthenticated', 'not_installed', 'error']);
const SYNC_PLAN_TYPES = new Set([
  'free', 'go', 'plus', 'pro', 'team', 'business', 'enterprise', 'edu',
  'standard', 'premium', 'ultra', 'google ai pro', 'google ai ultra',
]);
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/i;

function readNumber(value) {
  if (typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value.trim())) {
    value = Number(value);
  }
  return Number.isFinite(value) ? value : null;
}

function toIso(value) {
  const numeric = readNumber(value);
  let timestamp = numeric;
  if (numeric === null) {
    if (typeof value !== 'string' || !ISO_TIMESTAMP.test(value)) return null;
    timestamp = Date.parse(value);
  } else if (numeric < 1e12) {
    timestamp = numeric * 1000;
  }
  const date = new Date(timestamp);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export function formatResetCountdownZh(resetsAt, nowMs = Date.now()) {
  if (resetsAt == null) return '—';
  const remainingMs = Date.parse(toIso(resetsAt)) - nowMs;
  if (!Number.isFinite(remainingMs)) return '—';
  if (remainingMs <= 60_000) return '即将重置';

  const minutes = Math.floor(remainingMs / 60_000);
  if (minutes < 60) return `${minutes}分钟`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}小时${minutes % 60}分`;
  return `${Math.floor(hours / 24)}天${hours % 24}小时`;
}

export function createUnavailableQuota(source, status, message = null, nowMs = Date.now()) {
  return {
    available: false, source, status, message, planType: null,
    fiveHour: null, weekly: null, fetchedAt: new Date(nowMs).toISOString(),
  };
}

function makeWindow(remaining, windowMinutes, resetAt, nowMs) {
  if (remaining === null) return null;
  const remainingPercent = Math.max(0, Math.min(100, Math.round(remaining)));
  const resetsAt = toIso(resetAt);
  return {
    remainingPercent, usedPercent: 100 - remainingPercent, windowMinutes,
    resetsAt, resetCountdown: formatResetCountdownZh(resetsAt, nowMs),
  };
}

function makeQuota(source, planType, fiveHour, weekly, nowMs) {
  if (!fiveHour && !weekly) {
    return createUnavailableQuota(source, 'error', '无法读取额度数据', nowMs);
  }
  return {
    available: true, source, status: 'ok', message: null,
    planType: typeof planType === 'string' ? planType : null,
    fiveHour, weekly, fetchedAt: new Date(nowMs).toISOString(),
  };
}

function durationMatches(value, target) {
  const label = typeof value === 'string' ? value.toLowerCase().replace(/\s+/g, '') : '';
  if (target === FIVE_HOUR && ['5h', '5hour', '5hours', 'fivehour'].includes(label)) return true;
  if (target === WEEKLY && ['7d', '7days', 'weekly', 'week'].includes(label)) return true;
  const minutes = readNumber(value);
  return minutes !== null && Math.abs(minutes - target) <= target * 0.1;
}

export function parseCodexRateLimits(rpcResult, nowMs = Date.now()) {
  const limits = rpcResult?.rateLimits ?? rpcResult?.rateLimitsByLimitId?.codex;
  const candidates = [limits?.primary, limits?.secondary];
  const fiveHourMatch = candidates.find((window) => durationMatches(window?.windowDurationMins, FIVE_HOUR));
  const weeklyMatch = candidates.find((window) => durationMatches(window?.windowDurationMins, WEEKLY));
  const primary = fiveHourMatch ?? (limits?.primary !== weeklyMatch ? limits?.primary : null);
  const secondary = weeklyMatch ?? (limits?.secondary !== fiveHourMatch ? limits?.secondary : null);

  function parseWindow(window, minutes) {
    const used = readNumber(window?.usedPercent);
    return makeWindow(used === null ? null : 100 - used, minutes, window?.resetsAt, nowMs);
  }

  return makeQuota('codex-cli', limits?.planType,
    parseWindow(primary, FIVE_HOUR), parseWindow(secondary, WEEKLY), nowMs);
}

function readAgyWindow(window, minutes, mode, nowMs) {
  const remaining = readNumber(window?.remainingPercentage ?? window?.remainingPercent ?? window?.remaining_percent);
  const used = readNumber(window?.usedPercent ?? window?.usedPercentage ?? window?.used_percent);
  const percent = mode === 'used'
    ? (used ?? readNumber(window?.percentage ?? window?.percent) ?? remaining)
    : (remaining ?? readNumber(window?.percentage ?? window?.percent));
  const remainingPercent = mode === 'used'
    ? (percent === null ? null : 100 - percent)
    : (percent ?? (used === null ? null : 100 - used));
  return makeWindow(remainingPercent, minutes,
    window?.resetAt ?? window?.resetsAt ?? window?.reset_at ?? window?.resets_at, nowMs);
}

function requiresAgyLogin(message) {
  return typeof message === 'string' && /\b(?:sign[\s-]*in|log[\s-]*in|unauthenticated)\b/i.test(message);
}

function agyLoginQuota(nowMs) {
  return createUnavailableQuota('agy-cli', 'unauthenticated', '请先在终端运行 agy login 登录', nowMs);
}

function parseAgyText(text, nowMs) {
  if (requiresAgyLogin(text)) return agyLoginQuota(nowMs);
  let fiveHour = null;
  let weekly = null;
  const sections = text.split(/\b(5\s*h(?:ours?)?|weekly|7\s*d(?:ays?)?)\b/i);
  for (let index = 1; index < sections.length; index += 2) {
    const label = sections[index];
    const match = /^[^\S\r\n]*([^\r\n]*?)(\d+(?:\.\d+)?)\s*%([ \t]*(?:used|remaining|left)\b)?/i.exec(sections[index + 1]);
    if (!match) continue;
    const [, before, value, after] = match;
    const used = /\bused\b/i.test(`${before} ${after ?? ''}`);
    const percent = Number(value);
    const minutes = durationMatches(label, FIVE_HOUR) ? FIVE_HOUR : WEEKLY;
    const window = makeWindow(used ? 100 - percent : percent, minutes, null, nowMs);
    if (minutes === FIVE_HOUR) fiveHour ??= window;
    else weekly ??= window;
  }
  return makeQuota('agy-cli', null, fiveHour, weekly, nowMs);
}

export function parseAgyUsageOutput(rawOutput, nowMs = Date.now()) {
  let data = rawOutput;
  if (typeof rawOutput === 'string') {
    try {
      data = JSON.parse(rawOutput.trim());
    } catch {
      return parseAgyText(rawOutput, nowMs);
    }
  }
  if (typeof data === 'string') return parseAgyText(data, nowMs);
  if ([data?.status, data?.message, data?.error, data?.error?.message].some(requiresAgyLogin)) {
    return agyLoginQuota(nowMs);
  }

  const groups = Array.isArray(data?.quotas) ? data.quotas : [];
  const gemini = groups.find((entry) => typeof entry?.modelGroup === 'string' && /gemini/i.test(entry.modelGroup));
  const group = gemini ?? groups[0] ?? data;
  const limits = group?.limits ?? group;
  const windows = [limits?.windows, group?.windows].find(Array.isArray) ?? [];
  const findWindow = (minutes) => windows.find((window) => [
    window?.windowMinutes, window?.windowDurationMins, window?.window_minutes,
    window?.window, window?.name, window?.type, window?.period,
  ].some((value) => durationMatches(value, minutes)));
  const mode = group?.quotaMode ?? data?.quotaMode;

  return makeQuota('agy-cli', group?.tier ?? group?.planType,
    readAgyWindow(limits?.fiveHour ?? findWindow(FIVE_HOUR), FIVE_HOUR, mode, nowMs),
    readAgyWindow(limits?.weekly ?? findWindow(WEEKLY), WEEKLY, mode, nowMs), nowMs);
}

function sanitizeWindow(window, windowMinutes) {
  const remaining = typeof window?.remainingPercent === 'number' ? readNumber(window.remainingPercent) : null;
  const used = typeof window?.usedPercent === 'number' ? readNumber(window.usedPercent) : null;
  const percent = remaining ?? (used === null ? null : 100 - used);
  if (percent === null) return null;
  const remainingPercent = Math.max(0, Math.min(100, Math.round(percent)));
  return {
    remainingPercent, usedPercent: 100 - remainingPercent, windowMinutes,
    resetsAt: toIso(window.resetsAt),
  };
}

export function sanitizeQuotaForSync(quotaSnapshot) {
  const fetchedAt = toIso(quotaSnapshot?.fetchedAt) ?? new Date().toISOString();
  function sanitizeAgent(quota) {
    const plan = typeof quota?.planType === 'string' ? quota.planType.trim().toLowerCase() : null;
    return {
      status: QUOTA_STATUSES.has(quota?.status) ? quota.status : 'error',
      planType: SYNC_PLAN_TYPES.has(plan) ? plan : null,
      fiveHour: sanitizeWindow(quota?.fiveHour, FIVE_HOUR),
      weekly: sanitizeWindow(quota?.weekly, WEEKLY),
      fetchedAt: toIso(quota?.fetchedAt) ?? fetchedAt,
    };
  }
  return { fetchedAt, codex: sanitizeAgent(quotaSnapshot?.codex), agy: sanitizeAgent(quotaSnapshot?.agy) };
}
