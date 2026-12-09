// OpenStrike web edge worker.
//
// The static shell (landing, play page, overlay, themes) ships as assets and
// is served from Cloudflare's edge WITHOUT invoking this worker. With
// `assets.run_worker_first = false`, the worker runs only for paths that are
// not static assets: the dynamic backend (`/api/*`, `/ws/*`) and the heavy
// play payload (engine wasm + gamedata) that the web bundle deliberately does
// not carry. Every such request is reverse-proxied to the droplet backend, so
// the browser stays same-origin and the web ships no backend URL of its own.
//
// API_ORIGIN is a plain var (wrangler.jsonc), so another brand points at its
// own backend with one config value and no code change.

export default {
  async fetch(request, env) {
    const origin = env.API_ORIGIN;
    if (!origin) {
      return new Response("OpenStrike: backend origin not configured", {
        status: 502,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    const url = new URL(request.url);
    const target = new URL(url.pathname + url.search, origin);

    // Preserve method, headers and body; the WebSocket Upgrade header rides
    // along for /ws/* so the relay handshake passes through unchanged.
    const proxied = new Request(target, request);
    proxied.headers.set("X-Forwarded-Host", url.host);
    proxied.headers.set("X-Forwarded-Proto", url.protocol.replace(":", ""));

    // The backend's WebSocket relay enforces same-origin by comparing the
    // browser's Origin header against its own Host. After this edge proxy the
    // Host becomes the API origin (api.<brand>), so a genuine same-origin
    // request (Origin host == this edge host) would otherwise be rejected as
    // cross-origin. Rewrite Origin to the API origin ONLY for same-origin
    // requests, which preserves the guarantee the relay relies on instead of
    // weakening it: a real cross-site Origin is passed through unchanged and
    // the relay still refuses it.
    const reqOrigin = request.headers.get("Origin");
    if (reqOrigin) {
      try {
        if (new URL(reqOrigin).host === url.host) {
          proxied.headers.set("Origin", target.origin);
        }
      } catch (_) {
        // Malformed Origin: leave it untouched; the relay will refuse it.
      }
    }
    return fetch(proxied);
  },
};
