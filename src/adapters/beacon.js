/* Cookieless usage beacon.
 *
 * Posts to /api/beacon once on load and every 30 s with a random tab id
 * held in memory only — never stored, never an identifier that survives
 * the tab. The server counts active tabs and visits in aggregate from it.
 *
 * Honours Do-Not-Track: a DNT visitor sends nothing at all. Every failure
 * is swallowed; a beacon is best-effort and must never affect the page.
 */
export function startBeacon() {
  const dnt = navigator.doNotTrack || window.doNotTrack || navigator.msDoNotTrack;
  if (dnt === "1" || dnt === "yes") return;

  const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
  let nav = true; // the first beacon is the page load (a visit)

  const send = () => {
    try {
      fetch("/api/beacon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, nav }),
        keepalive: true
      }).catch(() => {});
    } catch { /* fetch unavailable: nothing to do */ }
    nav = false;
  };

  send();
  setInterval(send, 30000);
}
