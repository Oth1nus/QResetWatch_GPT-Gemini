import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createUnavailableQuota,
  formatResetCountdownZh,
  parseAgyUsageOutput,
  parseCodexRateLimits,
  sanitizeQuotaForSync,
} from '../src/index.js';

const nowMs = Date.parse('2026-12-29T16:00:00Z');
const fetchedAt = new Date(nowMs).toISOString();

test('Codex parses the live rateLimits payload and converts Unix seconds', () => {
  const rateLimits = {
    limitId: 'codex',
    primary: { usedPercent: 2, windowDurationMins: 300, resetsAt: 1798551979 },
    secondary: { usedPercent: 12, windowDurationMins: 10080, resetsAt: 1799120766 },
    planType: 'plus',
  };
  const quota = parseCodexRateLimits({ rateLimits, rateLimitsByLimitId: { codex: rateLimits } }, nowMs);
  assert.deepEqual(quota, {
    available: true, source: 'codex-cli', status: 'ok', message: null, planType: 'plus', fetchedAt,
    fiveHour: {
      remainingPercent: 98, usedPercent: 2, windowMinutes: 300,
      resetsAt: '2026-12-29T13:46:19.000Z', resetCountdown: '即将重置',
    },
    weekly: {
      remainingPercent: 88, usedPercent: 12, windowMinutes: 10080,
      resetsAt: '2027-01-05T03:46:06.000Z', resetCountdown: '6天11小时',
    },
  });
  assert.deepEqual(parseCodexRateLimits({ rateLimitsByLimitId: { codex: rateLimits } }, nowMs), quota);
});

test('Codex matches swapped windows by duration and clamps percentages', () => {
  const quota = parseCodexRateLimits({ rateLimits: {
    primary: { usedPercent: -1, windowDurationMins: 10079, resetsAt: '2027-01-01T08:00:00+08:00' },
    secondary: { usedPercent: 100.8, windowDurationMins: 299, resetsAt: nowMs },
  } }, nowMs);
  assert.equal(quota.fiveHour.remainingPercent, 0);
  assert.equal(quota.fiveHour.resetsAt, fetchedAt);
  assert.equal(quota.weekly.remainingPercent, 100);
  assert.equal(quota.weekly.resetsAt, '2027-01-01T00:00:00.000Z');
});

test('Codex falls back by position and represents partial or missing data', () => {
  const quota = parseCodexRateLimits({ rateLimits: { primary: { usedPercent: 2.5 } } }, nowMs);
  assert.equal(quota.fiveHour.remainingPercent, 98);
  assert.equal(quota.fiveHour.resetsAt, null);
  assert.equal(quota.weekly, null);
  const weeklyOnly = parseCodexRateLimits({ rateLimits: {
    primary: { usedPercent: 5, windowDurationMins: 10080 },
  } }, nowMs);
  assert.equal(weeklyOnly.fiveHour, null);
  assert.equal(weeklyOnly.weekly.remainingPercent, 95);
  assert.equal(parseCodexRateLimits({}, nowMs).status, 'error');
});

test('AGY selects the Gemini model group and preserves tier and reset time', () => {
  const quota = parseAgyUsageOutput(JSON.stringify({ quotas: [
    { modelGroup: 'other', tier: 'free', limits: { fiveHour: { remainingPercentage: 10 } } },
    { modelGroup: 'Gemini Pro', tier: 'pro', quotaMode: 'remaining', limits: {
      fiveHour: { remainingPercentage: 81.5, windowMinutes: 300, resetAt: '2026-12-29T20:12:00Z' },
      weekly: { remainingPercent: 47, windowMinutes: 10080 },
    } },
  ] }), nowMs);
  assert.equal(quota.source, 'agy-cli');
  assert.equal(quota.planType, 'pro');
  assert.equal(quota.fiveHour.remainingPercent, 82);
  assert.equal(quota.fiveHour.resetCountdown, '4小时12分');
  assert.equal(quota.weekly.usedPercent, 53);
});

test('AGY supports nested limits and falls back to the first quota group', () => {
  const limits = { fiveHour: { remaining_percent: '64' }, weekly: { usedPercentage: 45 } };
  for (const data of [limits, { limits }, { quotas: [{ modelGroup: 'other', limits }] }]) {
    const quota = parseAgyUsageOutput(data, nowMs);
    assert.equal(quota.fiveHour.remainingPercent, 64);
    assert.equal(quota.weekly.remainingPercent, 55);
  }
});

test('AGY matches array windows by labels and minutes and respects used mode', () => {
  const quota = parseAgyUsageOutput({ quotaMode: 'used', windows: [
    { name: 'weekly', used_percent: 27, remainingPercent: 20 },
    { windowMinutes: 300, remainingPercentage: 15 },
  ] }, nowMs);
  assert.equal(quota.fiveHour.remainingPercent, 85);
  assert.equal(quota.weekly.remainingPercent, 73);
  const labeled = parseAgyUsageOutput({ limits: { windows: [
    { type: '5h', usedPercent: 20 }, { windowMinutes: '10080', remainingPercent: 41 },
  ] } }, nowMs);
  assert.equal(labeled.fiveHour.remainingPercent, 80);
  assert.equal(labeled.weekly.remainingPercent, 41);
});

test('AGY recognizes sign-in errors without returning the raw error message', () => {
  const expected = {
    available: false, source: 'agy-cli', status: 'unauthenticated',
    message: '请先在终端运行 agy login 登录', planType: null, fiveHour: null, weekly: null, fetchedAt,
  };
  for (const output of ['Error: Please sign in to view account usage.', '{"error":"login required"}',
    '{"error":{"message":"Unauthenticated"}}']) {
    assert.deepEqual(parseAgyUsageOutput(output, nowMs), expected);
  }
});

test('AGY extracts labeled text percentages and tolerates unrecognized output', () => {
  const quota = parseAgyUsageOutput('5h quota: 32% used | Weekly: 72% remaining', nowMs);
  assert.equal(quota.fiveHour.remainingPercent, 68);
  assert.equal(quota.weekly.remainingPercent, 72);
  const partial = parseAgyUsageOutput('5h unavailable | weekly: 42%', nowMs);
  assert.equal(partial.fiveHour, null);
  assert.equal(partial.weekly.remainingPercent, 42);
  assert.equal(parseAgyUsageOutput('Error: service unavailable', nowMs).status, 'error');
});

test('reset countdown handles invalid timestamps, elapsed resets and unit boundaries', () => {
  for (const value of [null, 'invalid']) assert.equal(formatResetCountdownZh(value, nowMs), '—');
  const countdown = (ms) => formatResetCountdownZh(new Date(nowMs + ms).toISOString(), nowMs);
  assert.equal(countdown(-1000), '即将重置');
  assert.equal(countdown(60_000), '即将重置');
  assert.equal(countdown(60_001), '1分钟');
  assert.equal(countdown(59 * 60_000), '59分钟');
  assert.equal(countdown(60 * 60_000), '1小时0分');
  assert.equal(countdown(23 * 3_600_000 + 59 * 60_000), '23小时59分');
  assert.equal(countdown(24 * 3_600_000), '1天0小时');
  assert.equal(countdown((6 * 24 + 14) * 3_600_000), '6天14小时');
});

test('sync sanitization emits only normalized fields and rejects arbitrary strings', () => {
  const snapshot = {
    fetchedAt, token: 'secret',
    codex: {
      available: true, status: 'ok', source: 'codex-cli', planType: ' Plus ',
      fetchedAt, message: 'user@example.org', accessToken: 'secret',
      fiveHour: {
        remainingPercent: 101.8, usedPercent: 500, windowMinutes: 42,
        resetsAt: nowMs, resetCountdown: 'secret', email: 'user@example.org',
      },
      weekly: { usedPercent: 13, resetsAt: '2027-01-01T00:00:00Z secret' },
    },
    agy: {
      ...createUnavailableQuota('agy-cli', 'unauthenticated', 'secret', nowMs),
      status: 'secret', fetchedAt: 'user@example.org', planType: 'user@example.org',
      fiveHour: { remainingPercent: '55', resetsAt: fetchedAt },
    },
  };
  const sanitized = sanitizeQuotaForSync(snapshot);
  assert.deepEqual(sanitized, {
    fetchedAt,
    codex: {
      status: 'ok', planType: 'plus', fetchedAt,
      fiveHour: { remainingPercent: 100, usedPercent: 0, windowMinutes: 300, resetsAt: fetchedAt },
      weekly: { remainingPercent: 87, usedPercent: 13, windowMinutes: 10080, resetsAt: null },
    },
    agy: { status: 'error', planType: null, fiveHour: null, weekly: null, fetchedAt },
  });
  assert.deepEqual(sanitizeQuotaForSync(sanitized), sanitized);
});
