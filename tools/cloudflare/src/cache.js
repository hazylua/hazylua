// Short-lived caches in front of the live panels' D1 reads, so a crowd of open panels (or someone hammering
// /live/) costs one query per window instead of one per request. Two layers:
// - this isolate's memory, which also folds concurrent requests into one read;
// - the Cache API, shared by every isolate in a Cloudflare data centre. On workers.dev it does nothing, so there only
//   the memory layer works.
// Windows are aligned to the clock, so every viewer in a window sees the same numbers.
const memory = new Map();

/**
 * Returns `read()`'s result, read at most once per `seconds`-long window of the clock.
 * `key` names the read; `origin` is the request's origin (Cache API keys must be URLs on this zone).
 * A failed read is not cached: the next request tries again.
 */
export async function cachedRead(origin, key, seconds, read, now = Date.now()) {
  const window = Math.floor(now / (seconds * 1000));
  const held = memory.get(key);
  if (held?.window === window) return held.value;

  const url = `${origin}/live/.cache/${encodeURIComponent(key)}/${window}`;
  const cache = globalThis.caches?.default;
  const value = (async () => {
    const stored = cache && (await cache.match(url));
    if (stored) return stored.json();
    const fresh = await read();
    await cache?.put(
      url,
      new Response(JSON.stringify(fresh), { headers: { "content-type": "application/json", "cache-control": `max-age=${seconds}` } }),
    );
    return fresh;
  })();
  memory.set(key, { window, value });
  try {
    return await value;
  } catch (error) {
    if (memory.get(key)?.value === value) memory.delete(key);
    throw error;
  }
}
