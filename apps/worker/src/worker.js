import { fetchUnifiedSnapshot, sanitizeQuotaForSync } from '@resetwatch/shared';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

const quotaCors = {
  ...cors,
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
};
const quotaKey = 'latest-quota';
const quotaMemory = new Map();

function json(body, { status = 200, cacheControl = 'no-store', headers } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      ...headers,
    },
  });
}

async function handleQuota(request, url, env) {
  const { method, headers } = request;
  const respond = (body, status = 200, extraHeaders) => json(body, {
    status, headers: { ...quotaCors, ...extraHeaders },
  });
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: quotaCors });
  if (method !== 'GET' && method !== 'POST') {
    return respond({ error: 'Method not allowed' }, 405, { Allow: 'GET, POST, OPTIONS' });
  }

  const secret = env.QUOTA_SYNC_SECRET;
  if (method === 'POST' && !secret) return respond({ error: 'Quota sync is not configured' }, 503);
  const authorized = headers.get('Authorization') === `Bearer ${secret}`
    || (method === 'GET' && url.searchParams.get('token') === secret);
  if (secret && !authorized) return respond({ error: 'Unauthorized' }, 401);

  const kv = env.QUOTA_KV;
  if (method === 'GET') {
    const snapshot = kv ? await kv.get(quotaKey, 'json') : quotaMemory.get(quotaKey);
    return snapshot ? respond(snapshot) : respond({ error: 'Quota snapshot not found' }, 404);
  }

  const payload = await request.json().catch(() => null);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return respond({ error: 'Expected a quota snapshot object' }, 400);
  }
  const snapshot = sanitizeQuotaForSync(payload);
  if (kv) await kv.put(quotaKey, JSON.stringify(snapshot));
  else quotaMemory.set(quotaKey, snapshot);
  return respond(snapshot);
}

export default {
  async fetch(request, env = {}, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/quota') return handleQuota(request, url, env);
    if (url.pathname !== '/health' && url.pathname !== '/api/status') {
      return json({ error: 'Not found' }, { status: 404 });
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') {
      return json({ error: 'Method not allowed' }, { status: 405, headers: { Allow: 'GET, OPTIONS' } });
    }
    if (url.pathname === '/health') return json({ ok: true });

    const cache = globalThis.caches?.default;
    const cacheKey = new Request(new URL('/api/status', url.origin));
    const cached = await cache?.match(cacheKey).catch(() => undefined);
    if (cached) return cached;

    const snapshot = await fetchUnifiedSnapshot();
    const healthy = snapshot.codex.ok && snapshot.agy.ok;
    const response = json(snapshot, { cacheControl: healthy ? 'public, max-age=0, s-maxage=60' : 'no-store' });
    if (cache && healthy) {
      const write = cache.put(cacheKey, response.clone()).catch(() => undefined);
      if (ctx) ctx.waitUntil(write);
      else await write;
    }
    return response;
  },
};
