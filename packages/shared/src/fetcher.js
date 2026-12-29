import { buildOfflineTarget, parseAgyResets, parseDidCodexReset, parseTiboSay } from './parsers.js';

const TIBO_URL = 'https://tibosay.com/api/codex/v1';
const DID_CODEX_RESET_URL = 'https://didcodexreset.com/api/status.json';
const AGY_URL = 'https://agyresets.com/api/v1';
const DEFAULT_TIMEOUT_MS = 8_000;

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

async function fetchJson(url, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`请求超时（${timeoutMs} ms）`));
      controller.abort();
    }, timeoutMs);
  });
  const request = async () => {
    const response = await fetchImpl(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  };
  try {
    return await Promise.race([request(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchPublicTarget(url, parse, fetchImpl, timeoutMs, nowMs) {
  const history = fetchJson(`${url}/resets`, fetchImpl, timeoutMs).catch(() => null);
  const status = await fetchJson(`${url}/status`, fetchImpl, timeoutMs);
  const target = parse(status, null, nowMs);
  if (!target.ok) throw new Error(target.error);
  return parse(status, await history, nowMs);
}

export async function fetchCodexStatus({
  fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS, nowMs = Date.now(),
} = {}) {
  try {
    return await fetchPublicTarget(TIBO_URL, parseTiboSay, fetchImpl, timeoutMs, nowMs);
  } catch (primaryError) {
    try {
      const status = await fetchJson(DID_CODEX_RESET_URL, fetchImpl, timeoutMs);
      const target = parseDidCodexReset(status, nowMs);
      if (!target.ok) throw new Error(target.error);
      return target;
    } catch (fallbackError) {
      const error = `tibosay：${errorMessage(primaryError)}；didcodexreset：${errorMessage(fallbackError)}`;
      return buildOfflineTarget('codex', error, nowMs);
    }
  }
}

export async function fetchAgyStatus({
  fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS, nowMs = Date.now(),
} = {}) {
  try {
    return await fetchPublicTarget(AGY_URL, parseAgyResets, fetchImpl, timeoutMs, nowMs);
  } catch (error) {
    return buildOfflineTarget('agy', `agyresets：${errorMessage(error)}`, nowMs);
  }
}

function isProxyTarget(target, id) {
  return target?.id === id && target.ok === true
    && typeof target.provider === 'string' && typeof target.providerUrl === 'string'
    && typeof target.speechBubble === 'string' && typeof target.stats?.heatPercent === 'number'
    && Array.isArray(target.history) && Array.isArray(target.heatmap14d)
    && target.heatmap14d.length === 14;
}

export async function fetchUnifiedSnapshot({
  proxyUrl, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS, nowMs = Date.now(),
} = {}) {
  const options = { fetchImpl, timeoutMs, nowMs };
  let proxySnapshot;
  if (proxyUrl) {
    try {
      const response = await fetchJson(`${proxyUrl.replace(/\/+$/, '')}/api/status`, fetchImpl, timeoutMs);
      if (Number.isFinite(Date.parse(response?.fetchedAt))) proxySnapshot = response;
    } catch {
      // Continue with the public providers if the optional proxy is unavailable.
    }
  }
  const proxiedCodex = isProxyTarget(proxySnapshot?.codex, 'codex') ? proxySnapshot.codex : null;
  const proxiedAgy = isProxyTarget(proxySnapshot?.agy, 'agy') ? proxySnapshot.agy : null;
  if (proxiedCodex && proxiedAgy) {
    return { fetchedAt: proxySnapshot.fetchedAt, codex: proxiedCodex, agy: proxiedAgy };
  }
  const [codex, agy] = await Promise.all([
    proxiedCodex ?? fetchCodexStatus(options),
    proxiedAgy ?? fetchAgyStatus(options),
  ]);
  return { fetchedAt: new Date(nowMs).toISOString(), codex, agy };
}
