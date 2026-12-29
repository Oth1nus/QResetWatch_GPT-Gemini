import { fetchUnifiedSnapshot } from '../../../packages/shared/src/index.js';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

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

export default {
  async fetch(request, _env, ctx) {
    const url = new URL(request.url);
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
