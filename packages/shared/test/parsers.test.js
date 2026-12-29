import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  DEFAULT_CHARACTER_NAMES,
  buildHeatmap14d,
  computeStatusAndMood,
  detectNewResets,
  fetchAgyStatus,
  fetchCodexStatus,
  fetchUnifiedSnapshot,
  formatCompactElapsed,
  formatElapsedZh,
  formatTargetSpeechBubble,
  parseAgyResets,
  parseDidCodexReset,
  parseTiboSay,
} from '../src/index.js';

const fixture = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'));
const tiboStatus = fixture('tibosay-status');
const tiboResets = fixture('tibosay-resets');
const didStatus = fixture('didcodexreset-status');
const agyStatus = fixture('agyresets-status');
const agyResets = fixture('agyresets-resets');

const NOW = Date.parse('2026-12-29T05:56:52Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const TIBO_URL = 'https://tibosay.com/api/codex/v1';
const DID_URL = 'https://didcodexreset.com/api/status.json';
const AGY_URL = 'https://agyresets.com/api/v1';
const PROXY_URL = 'https://resetwatch.example';

function assertHistory(target) {
  assert.ok(target.history.length <= 20);
  const ids = target.history.map((event) => event.id);
  assert.equal(new Set(ids).size, ids.length);
  const timestamps = target.history.map((event) => event.announcedAt);
  assert.deepEqual(timestamps, [...timestamps].sort().reverse());
}

function mockFetch(routes, calls = []) {
  return async (url) => {
    calls.push(url);
    assert.ok(Object.hasOwn(routes, url), `Unexpected request: ${url}`);
    const result = routes[url];
    return typeof result === 'number'
      ? { ok: false, status: result }
      : { ok: true, status: 200, json: async () => result };
  };
}

function event(id, announcedMs, status = 'executed', scheduledMs = null) {
  return {
    id,
    announcedAt: new Date(announcedMs).toISOString(),
    type: 'regular',
    status,
    scheduledFor: scheduledMs === null ? null : new Date(scheduledMs).toISOString(),
    text: '',
    textZh: null,
    url: null,
    author: 'thsottiaux',
  };
}

function snapshot(codex, nowMs = NOW) {
  return {
    fetchedAt: new Date(nowMs).toISOString(),
    agy: parseAgyResets(agyStatus, agyResets, nowMs),
    codex: { ok: true, latestReset: null, scheduledReset: null, history: [], ...codex },
  };
}

test('TiboSay uses upstream timestamps, oracle, Chinese text and canonical post IDs', () => {
  const target = parseTiboSay(tiboStatus, tiboResets, NOW);
  assert.equal(target.ok, true);
  assert.equal(target.name, 'Codex · Tibo');
  assert.equal(target.handle, '@thsottiaux');
  assert.equal(target.providerUrl, 'https://tibosay.com');
  assert.equal(target.status, 'scheduled');
  assert.equal(target.mood, 'happy');
  assert.equal(target.latestReset.id, '2137338978378641753');
  assert.equal(target.latestReset.textZh, tiboStatus.data.latest_reset.text_zh);
  assert.equal(target.scheduledReset.id, '2137714741552595054');
  assert.equal(target.scheduledReset.scheduledFor, '2026-12-30T08:00:00.000Z');
  assert.deepEqual(target.stats, {
    totalResets: 81,
    avgIntervalDays: 5.8,
    elapsedMs: NOW - Date.parse('2026-12-28T00:04:56Z'),
    elapsedLabel: '1天 5小时',
    compactElapsed: '1d5h',
    heatPercent: 95,
    chance6h: 22,
    chance24h: 95,
    tiboWorkLabelZh: '🔥 美西晚间发版窗',
  });
  assert.match(target.speechBubble, /^GPT 收到重置预告啦，预计还有 26小时/);
  assert.equal(target.history.length, 20);
  assertHistory(target);
});

test('didcodexreset includes reported manual completions and preserves post identity across providers', () => {
  const target = parseDidCodexReset(didStatus, NOW);
  assert.equal(target.ok, true);
  assert.equal(target.provider, 'didcodexreset');
  assert.equal(target.latestReset.id, '2137685978311720999');
  assert.equal(target.latestReset.announcedAt, '2026-12-28T23:48:00.000Z');
  assert.equal(target.latestReset.status, 'executed');
  assert.equal(target.scheduledReset.id, '2137714741552595054');
  assert.equal(target.scheduledReset.scheduledFor, '2026-12-29T08:00:00.000Z');
  assert.equal(target.stats.totalResets, 83);
  assert.equal(target.stats.avgIntervalDays, null);
  assert.deepEqual(target.heatmap14d.slice(-2), [
    { date: '2026-12-28', count: 2 },
    { date: '2026-12-29', count: 0 },
  ]);
  assertHistory(target);
});

test('AGY normalizes celebration events, nullable schedule and provider stats', () => {
  const target = parseAgyResets(agyStatus, agyResets, NOW);
  assert.equal(target.ok, true);
  assert.equal(target.name, 'AGY · Mohan');
  assert.equal(target.handle, '@_mohansolo');
  assert.equal(target.providerUrl, 'https://agyresets.com');
  assert.equal(target.status, 'fresh');
  assert.equal(target.latestReset.id, '2137657618319728735');
  assert.equal(target.latestReset.type, 'celebration');
  assert.equal(target.latestReset.author, '_mohansolo');
  assert.equal(target.latestReset.announcedAt, '2026-12-28T21:11:06.000Z');
  assert.equal(target.latestReset.textZh, null);
  assert.equal(target.scheduledReset, null);
  assert.equal(target.stats.totalResets, 21);
  assert.equal(target.stats.avgIntervalDays, 11.1);
  assert.equal(target.stats.chance24h, null);
  assert.equal(target.speechBubble, 'Gemini 守着刚补好的额度，随时可以继续开工～');
  assertHistory(target);
});

test('speech bubbles use trimmed custom names and fall back to the target defaults', () => {
  assert.deepEqual(DEFAULT_CHARACTER_NAMES, { codex: 'GPT', agy: 'Gemini' });
  const codex = parseTiboSay(tiboStatus, tiboResets, NOW);
  const agy = parseAgyResets(agyStatus, agyResets, NOW);
  const scheduledAt = Date.parse(codex.scheduledReset.scheduledFor);
  assert.equal(formatTargetSpeechBubble(codex, '  小龙  ', scheduledAt - HOUR), '小龙 收到重置预告啦，预计还有 1小时！');
  assert.equal(formatTargetSpeechBubble(codex, '  小龙  ', scheduledAt), '预告时间到啦，小龙 正在等官方确认～');
  assert.equal(formatTargetSpeechBubble({ ...codex, scheduledReset: null }, '小龙', NOW), '小龙 收到重置预告啦！');
  assert.equal(formatTargetSpeechBubble(agy, '  小星  ', NOW), '小星 守着刚补好的额度，随时可以继续开工～');
  assert.equal(formatTargetSpeechBubble(agy, '   ', NOW), agy.speechBubble);
});

test('parsers tolerate missing events and fill missing fields from duplicates', () => {
  assert.equal(parseTiboSay(null, null, NOW).ok, false);
  assert.equal(parseDidCodexReset(null, NOW).ok, false);
  assert.equal(parseAgyResets(null, null, NOW).ok, false);
  const target = parseTiboSay(
    { data: { latest_reset: { ...tiboStatus.data.latest_reset, text: null, text_zh: null, translations: null, source: null } } },
    { data: [null, { id: 'bad', announced_at: 'unparseable' }, tiboResets.data[0]] },
    NOW,
  );
  assert.equal(target.history.length, 1);
  assert.equal(target.latestReset.text, tiboResets.data[0].text);
  assert.equal(target.latestReset.textZh, tiboResets.data[0].text_zh);
  assert.equal(target.latestReset.url, tiboResets.data[0].source.url);
  assert.equal(target.stats.totalResets, null);
});

test('Codex falls back to didcodexreset when the primary status request fails', async () => {
  const calls = [];
  const fetchImpl = mockFetch({
    [`${TIBO_URL}/status`]: 503,
    [`${TIBO_URL}/resets`]: tiboResets,
    [DID_URL]: didStatus,
  }, calls);
  const codex = await fetchCodexStatus({ fetchImpl, nowMs: NOW });
  assert.equal(codex.ok, true);
  assert.equal(codex.provider, 'didcodexreset');
  assert.deepEqual(new Set(calls.slice(0, 2)), new Set([`${TIBO_URL}/status`, `${TIBO_URL}/resets`]));
  assert.equal(calls[2], DID_URL);
});

test('missing history leaves a valid status response usable', async () => {
  const fetchImpl = mockFetch({ [`${AGY_URL}/status`]: agyStatus, [`${AGY_URL}/resets`]: 503 });
  const agy = await fetchAgyStatus({ fetchImpl, nowMs: NOW });
  assert.equal(agy.ok, true);
  assert.equal(agy.history.length, 1);
  assert.equal(agy.latestReset.id, '2137657618319728735');
});

test('one unavailable target does not reject or mask the other target', async () => {
  const fetchImpl = mockFetch({
    [`${TIBO_URL}/status`]: 503,
    [`${TIBO_URL}/resets`]: 503,
    [DID_URL]: 502,
    [`${AGY_URL}/status`]: agyStatus,
    [`${AGY_URL}/resets`]: agyResets,
  });
  const result = await fetchUnifiedSnapshot({ fetchImpl, nowMs: NOW });
  assert.equal(result.fetchedAt, '2026-12-29T05:56:52.000Z');
  assert.equal(result.codex.ok, false);
  assert.equal(result.codex.provider, 'offline');
  assert.equal(result.codex.status, 'error');
  assert.match(result.codex.error, /HTTP 503.*HTTP 502/);
  assert.equal(result.agy.ok, true);
});

test('proxy success uses cached fetchedAt and preserves upstream attribution', async () => {
  const proxy = {
    fetchedAt: new Date(NOW - 30_000).toISOString(),
    codex: parseTiboSay(tiboStatus, tiboResets, NOW),
    agy: parseAgyResets(agyStatus, agyResets, NOW),
  };
  const calls = [];
  const fetchImpl = mockFetch({ [`${PROXY_URL}/api/status`]: proxy }, calls);
  assert.deepEqual(await fetchUnifiedSnapshot({ proxyUrl: `${PROXY_URL}/`, fetchImpl, nowMs: NOW }), proxy);
  assert.deepEqual(calls, [`${PROXY_URL}/api/status`]);
});

test('proxy failure falls back to direct API calls', async () => {
  const fetchImpl = mockFetch({
    [`${PROXY_URL}/api/status`]: 503,
    [`${TIBO_URL}/status`]: tiboStatus,
    [`${TIBO_URL}/resets`]: tiboResets,
    [`${AGY_URL}/status`]: agyStatus,
    [`${AGY_URL}/resets`]: agyResets,
  });
  const result = await fetchUnifiedSnapshot({ proxyUrl: PROXY_URL, fetchImpl, nowMs: NOW });
  assert.equal(result.codex.provider, 'tibosay');
  assert.equal(result.agy.provider, 'agyresets');
});

test('request timeout covers a stalled body and aborts the request', async () => {
  const signals = [];
  const fetchImpl = async (_url, { signal }) => {
    signals.push(signal);
    return { ok: true, status: 200, json: () => new Promise(() => {}) };
  };
  const target = await fetchAgyStatus({ fetchImpl, nowMs: NOW, timeoutMs: 10 });
  assert.equal(target.ok, false);
  assert.match(target.error, /超时/);
  assert.equal(signals.length, 2);
  assert.ok(signals.every((signal) => signal.aborted));
});

test('notifications deduplicate schedules and history and allow a scheduled reset to complete', () => {
  const previousReset = event('previous', NOW - DAY);
  const nextReset = event('new', NOW - HOUR);
  const schedule = event('scheduled', NOW, 'scheduled', NOW + HOUR);
  const previous = snapshot({ latestReset: previousReset, history: [previousReset] });
  const next = snapshot({ latestReset: nextReset, scheduledReset: schedule, history: [schedule, nextReset, nextReset] });
  assert.deepEqual(detectNewResets(null, next), []);
  assert.deepEqual(detectNewResets(previous, next), [
    { targetId: 'codex', reset: nextReset, isScheduled: false },
    { targetId: 'codex', reset: schedule, isScheduled: true },
  ]);
  const rescheduled = { ...schedule, scheduledFor: new Date(NOW + 2 * HOUR).toISOString() };
  assert.deepEqual(detectNewResets(next, snapshot({ ...next.codex, scheduledReset: rescheduled })), []);
  const completed = event(schedule.id, NOW + HOUR);
  const old = event('backfilled', NOW - 2 * DAY);
  assert.deepEqual(detectNewResets(next, snapshot({ latestReset: completed, history: [completed, old] }, NOW + HOUR)), [
    { targetId: 'codex', reset: completed, isScheduled: false },
  ]);
});

test('heatmap contains 14 sorted UTC days and counts each completed reset once', () => {
  const today = Date.parse('2026-12-29T00:00:00Z');
  const oldest = event('oldest', today - 13 * DAY);
  const history = [
    oldest, oldest, event('current', today),
    event('outside', today - 14 * DAY),
    event('future', NOW + HOUR),
    event('schedule', NOW, 'scheduled', NOW + DAY),
  ];
  const heatmap = buildHeatmap14d(history, NOW);
  assert.equal(heatmap.length, 14);
  assert.deepEqual(heatmap[0], { date: '2026-12-16', count: 1 });
  assert.deepEqual(heatmap[13], { date: '2026-12-29', count: 1 });
  assert.ok(heatmap.slice(1, -1).every(({ count }) => count === 0));
});

test('elapsed labels switch from minutes to hours to days', () => {
  assert.equal(formatElapsedZh(null), '暂无记录');
  assert.equal(formatCompactElapsed(null), '—');
  assert.equal(formatElapsedZh(0), '刚刚');
  assert.equal(formatElapsedZh(23 * 60_000), '23分钟前');
  assert.equal(formatCompactElapsed(23 * 60_000), '23m');
  assert.equal(formatElapsedZh(5 * HOUR), '5小时前');
  assert.equal(formatCompactElapsed(5 * HOUR), '5h');
  assert.equal(formatElapsedZh(DAY + 5 * HOUR), '1天 5小时');
  assert.equal(formatCompactElapsed(DAY + 5 * HOUR), '1d5h');
});

test('status and mood thresholds include boundary hours and a six-hour schedule grace period', () => {
  const statusAt = (elapsedMs, scheduledReset = null) => computeStatusAndMood({
    latestReset: event('previous', NOW - elapsedMs), avgIntervalDays: 10, elapsedMs, scheduledReset, nowMs: NOW,
  });
  assert.deepEqual(statusAt(6 * HOUR), { status: 'just_reset', mood: 'sparkle' });
  assert.deepEqual(statusAt(6 * HOUR + 1), { status: 'fresh', mood: 'happy' });
  assert.deepEqual(statusAt(DAY), { status: 'fresh', mood: 'happy' });
  assert.deepEqual(statusAt(DAY + 1), { status: 'waiting', mood: 'idle' });
  assert.deepEqual(statusAt(11.5 * DAY - 1), { status: 'waiting', mood: 'idle' });
  assert.deepEqual(statusAt(11.5 * DAY), { status: 'overdue', mood: 'sleepy' });
  assert.deepEqual(statusAt(12 * DAY, event('scheduled', NOW - DAY, 'scheduled', NOW - 6 * HOUR)),
    { status: 'scheduled', mood: 'happy' });
  assert.deepEqual(statusAt(12 * DAY, event('scheduled', NOW - DAY, 'scheduled', NOW - 6 * HOUR - 1)),
    { status: 'overdue', mood: 'sleepy' });
});
