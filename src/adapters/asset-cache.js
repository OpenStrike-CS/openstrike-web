import { fetchBytes } from "./http.js";

/* Cache Storage, so the heavy download happens once per asset version.
 *
 * The engine modules are a few hundred KB each and change whenever the
 * client is rebuilt; the content pack is hundreds of MB and almost
 * never changes. They used to share one cache key, so picking up a new
 * module meant wiping everything and re-downloading the pack, and a
 * player who did not wipe kept running the old binary with no way to
 * tell. Versioning the two separately is why the URLs carry different
 * version strings.
 */

/**
 * @param {string} cacheName
 * @returns {Promise<Cache|null>} null where Cache Storage is unavailable
 */
export async function openCache(cacheName) {
  if (!("caches" in window)) return null;
  try {
    return await caches.open(cacheName);
  } catch {
    return null;
  }
}

/**
 * Read a URL from the cache, or fetch and store it.
 *
 * The store is deliberately not awaited: a player should not wait on a
 * cache write to start playing, and a failed write costs only a second
 * download next time.
 *
 * @param {string} cacheName
 * @param {string} url
 * @param {(fraction: number) => void} [onProgress]
 * @returns {Promise<Uint8Array>}
 */
export async function cachedBytes(cacheName, url, onProgress) {
  const cache = await openCache(cacheName);
  if (cache) {
    const hit = await cache.match(url);
    if (hit) {
      const buf = await hit.arrayBuffer();
      if (onProgress) onProgress(1);
      return new Uint8Array(buf);
    }
  }

  const bytes = await fetchBytes(url, onProgress);
  if (cache) {
    cache.put(url, new Response(bytes, {
      headers: { "Content-Type": "application/octet-stream" }
    })).catch(() => {});
  }
  return bytes;
}

/** @param {string} cacheName @returns {Promise<boolean>} */
export async function clearCache(cacheName) {
  if (!("caches" in window)) return false;
  try {
    return await caches.delete(cacheName);
  } catch {
    return false;
  }
}
