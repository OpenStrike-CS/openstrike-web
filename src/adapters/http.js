/* Fetching bytes with progress. */

/**
 * Download a URL, reporting the fraction received.
 *
 * Streaming needs both a readable body and a Content-Length; without
 * either there is no denominator and no progress to report, so it
 * falls back to a plain buffer read. The page still works, the bar
 * just jumps.
 *
 * @param {string} url
 * @param {(fraction: number) => void} [onProgress]
 * @returns {Promise<Uint8Array>}
 */
export async function fetchBytes(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);

  const total = Number(res.headers.get("Content-Length")) || 0;
  if (!res.body || !res.body.getReader || !total) {
    return new Uint8Array(await res.arrayBuffer());
  }

  const reader = res.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const step = await reader.read();
    if (step.done) break;
    chunks.push(step.value);
    received += step.value.length;
    if (onProgress) onProgress(received / total);
  }

  const out = new Uint8Array(received);
  let off = 0;
  for (const chunk of chunks) {
    out.set(chunk, off);
    off += chunk.length;
  }
  return out;
}
