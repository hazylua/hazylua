const memory = new Map();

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
