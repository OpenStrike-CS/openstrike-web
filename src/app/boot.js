/* Booting the browser client.
 *
 * This is the only file that knows about both halves: it reads the
 * page, calls the pure core to decide what should happen, and hands
 * the result to the adapters. Nothing here computes anything that
 * could be computed in src/core, because anything that lives here is
 * unreachable from a unit test.
 *
 * The gate never asks for identity. The landing stores nick and site
 * before sending anyone here; a visitor with neither goes back there
 * rather than being handed a second, different identity.
 */

import { get, set, KEYS } from "../adapters/storage.js";
import { cachedBytes, clearCache } from "../adapters/asset-cache.js";
import { writeFileChunked, mkdirp } from "../adapters/emscripten-fs.js";
import { unpack } from "../adapters/archive.js";
import { cleanNick, cleanTag, cleanSite, playerName, normaliseSites, siteOrder }
  from "../core/identity/player.js";
import { viewportSize, hudScale } from "../core/viewport.js";
import { decodeScoreboard, plausible } from "../core/scoreboard/decode.js";
import { tapSideModule } from "../adapters/engine/client-tap.js";
import { videoCfg } from "../core/config/video.js";
import { userConfigCfg } from "../core/config/userconfig.js";
import { autoBuyTxt } from "../core/config/autobuy.js";
import { engineArgs } from "../core/config/engine-args.js";
import { ENGINE_MODULES } from "../core/engine-modules.js";

const ROOT = "/xash";

/**
 * @param {{
 *   modulesBuild: string,
 *   contentUrl: string,
 *   assetCache: string,
 *   serverAddr: string,
 *   strings: Record<string,string>
 * }} config
 */
export function boot(config) {
  const el = {
    canvas: document.getElementById("canvas"),
    gate: document.getElementById("gate"),
    ready: document.getElementById("ready"),
    pick: document.getElementById("pick"),
    whoNick: document.getElementById("who-nick"),
    whoSite: document.getElementById("who-site"),
    join: document.getElementById("join"),
    progress: document.getElementById("progress"),
    status: document.getElementById("status"),
    pct: document.getElementById("pct"),
    barFill: document.getElementById("bar-fill"),
    bar: document.querySelector(".bar"),
    detail: document.getElementById("detail"),
    joinError: document.getElementById("join-error")
  };
  const t = (key) => config.strings[key] ?? key;

  /* The rooms this deployment has, from its theme. Not a constant in
     the identity layer: "MLB" and "MLA" are one company's marketplace
     codes and mean nothing on anyone else's server. */
  const sites = normaliseSites(config.sites);
  const order = siteOrder(sites);

  const nick = cleanNick(get(KEYS.nick));
  const tag = cleanTag(get(KEYS.tag));
  let site = cleanSite(
    get(KEYS.site),
    new URLSearchParams(location.search).get("site"),
    sites
  );

  /* No stored room means the first one, whatever the count.
     
     Arriving with no room is normal: a player who came straight to
     /play/, or one whose deployment renamed its rooms under them.
     Sending them to the landing to click a card, so they can come
     back to the page they were already on, is a round trip for a
     choice the select on this very card can make. The select is
     right there and it defaults to the first room.
     
     The room is not written to storage here. It is picked for this
     visit; the select writes it only when the player chooses. */
  if (!site) site = order[0] || "";

  /* The page ships #gate hidden. While the theme, the locale table and
     the wordlist are loading there is no state to show, and painting
     the bare panel (sticker, hint, cache button) is the dead frame this
     removes. Reveal it here, at the moment boot picks a state; the
     catch in play-entry.js arrives through this same function. */
  /* The dead end that is left: no nick, or a deployment with no rooms
     at all. Identity belongs to the landing and a theme with no rooms
     has nothing to join, so neither is fixable from here. */
  if (!site || !nick) {
    el.pick.hidden = false;
    el.gate.hidden = false;
    return;
  }

  el.whoNick.textContent = nick;
  if (tag) {
    const tagEl = document.createElement("span");
    tagEl.className = "tag";
    tagEl.textContent = tag;
    el.whoNick.appendChild(tagEl);
  }

  buildSiteSelect();
  markOfflineSites();
  el.ready.hidden = false;
  el.gate.hidden = false;

  let engine = null;
  let started = false;
  let rejoining = false;
  /* Set by the watchdog when it had to recover from a join that never
     got anywhere. join() reads it to decide between reconnecting over
     the live runtime and starting the page over. */
  let failedJoin = false;
  let joinWatchdog = null;

  // ---- the site picker ------------------------------------------------

  // The landing picks a site but the player can switch here without
  // going back. It locks on join: the relay socket is pinned to the
  // site chosen then, so changing it afterwards would lie.
  function buildSiteSelect() {
    for (const code of order) {
      const opt = document.createElement("option");
      opt.value = code;
      // textContent, never innerHTML: the label comes from a theme
      // and a theme is someone else's file.
      opt.textContent = `${code} · ${sites[code]}`;
      el.whoSite.appendChild(opt);
    }
    el.whoSite.value = site;
    // One room is not a choice. Show it, do not ask.
    el.whoSite.disabled = order.length < 2;
    el.whoSite.addEventListener("change", () => {
      if (!sites[el.whoSite.value]) return;
      site = el.whoSite.value;
      set(KEYS.site, site);
    });
  }

  // A league with no server of its own is marked rather than hidden,
  // so nobody picks a site that cannot take them.
  function markOfflineSites() {
    fetch("/api/servers", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data || !Array.isArray(data.servers)) return;
        const up = new Set(
          data.servers
            .filter((s) => s && s.status === "up")
            .map((s) => String(s.name).toUpperCase())
        );
        if (up.size === 0) return;
        order.forEach((code, i) => {
          const opt = el.whoSite.options[i];
          if (!opt || up.has(code.toUpperCase())) return;
          opt.disabled = true;
          opt.textContent = `${code} · ${sites[code]} ${t("noServer")}`;
        });

        /* If the room we defaulted into turns out to have no server,
           move to one that does. Leaving the player on a disabled
           option means Jugar fails for a reason the page already
           knew. Their own choice is never overridden: this only runs
           while nothing is stored. */
        if (!up.has(site.toUpperCase()) && !get(KEYS.site)) {
          const live = order.find((code) => up.has(code.toUpperCase()));
          if (live) {
            site = live;
            el.whoSite.value = live;
          }
        }
      })
      .catch(() => { /* the picker still works offline */ });
  }

  // ---- progress -------------------------------------------------------

  function status(text, isError = false) {
    el.status.textContent = text;
    el.status.classList.toggle("error", isError);
  }

  /* The same message, where the player can actually read it.
   *
   * #status lives inside #progress, and every path that ends at the gate
   * with an error hides #progress, so the error went out of sight exactly
   * when it mattered. #join-error is the copy inside #ready, next to the
   * button that acts on it. textContent, never innerHTML: the print
   * matcher quotes whatever the engine printed. */
  function showJoinError(text) {
    el.joinError.textContent = text;
    el.joinError.hidden = false;
  }

  function clearJoinError() {
    el.joinError.hidden = true;
  }

  function setPct(value) {
    const pct = Math.max(0, Math.min(100, Math.round(value)));
    el.pct.textContent = `${pct}%`;
    el.barFill.style.width = `${pct}%`;
    if (pct >= 100) el.bar.classList.add("done");
  }

  function failed(err) {
    console.error(err);
    clearJoinWatchdog();
    const message = String(err?.message ?? err);
    status(message, true);
    showJoinError(message);
    started = false;
    el.join.disabled = false;
    el.whoSite.disabled = false;
    el.progress.hidden = true;
    el.ready.hidden = false;
    /* #ready inside a hidden gate is the dead end this whole change is
       about: the engine is showing its menu and the page shows nothing. */
    el.gate.hidden = false;
  }

  // ---- the overlay ----------------------------------------------------

  // ---- the match, read from the game client --------------------------

  const SCOREBOARD_SYMBOLS = ["g_PlayerExtraInfo", "g_PlayerInfoList", "g_TeamInfo"];
  let clientTap = null;

  /* The scoreboard as the game client holds it, or null.
   *
   * null covers every way this can fail: the module was never seen,
   * the memory is not reachable, or what was read does not look like a
   * match. The overlay treats them all the same and leaves Tab to the
   * engine. HEAP8 is read fresh each time because memory growth
   * replaces the buffer. */
  function readMatch() {
    const addrs = clientTap && clientTap.addresses();
    const heap = engine && engine.HEAP8;
    if (!addrs || !heap) return null;
    const bytes = new Uint8Array(heap.buffer, heap.byteOffset, heap.byteLength);
    const board = decodeScoreboard(bytes, {
      extra: addrs.g_PlayerExtraInfo,
      info: addrs.g_PlayerInfoList,
      teams: addrs.g_TeamInfo
    });
    return plausible(board) ? board : null;
  }

  function attachOverlay() {
    if (!window.MeliOverlay || !engine) return;
    window.MeliOverlay.attach({
      engine,
      readMatch,
      roomLabel: sites[site] ? `${site} · ${sites[site]}` : site,
      site, nick, tag,
      invite: `${window.location.origin}/`,
      onLeave: afterLeave
    });
  }

  // Leaving the server does not tear the page down: the engine stays
  // loaded, so coming back is a connect command rather than another
  // download and another minute of unpacking.
  function afterLeave() {
    clearJoinWatchdog();
    /* Leaving only happens from a session that worked, so whatever the
       watchdog recorded is stale: a reload here would throw away a live
       engine for nothing. */
    failedJoin = false;
    clearJoinError();
    el.gate.hidden = false;
    el.ready.hidden = false;
    el.progress.hidden = true;
    el.join.disabled = false;
    el.join.textContent = t("rejoin");
    el.whoSite.disabled = true;   // the relay is pinned; switching needs a reload
    rejoining = true;
  }

  // ---- the game socket --------------------------------------------------

  /* The relay socket the engine opened, as seen from the page.
   *
   * Down here the boot has no handle on the socket: the emscripten net glue
   * creates it from inside the engine, well after boot.js runs. But the page
   * can wrap window.WebSocket before callMain, and at that point the engine
   * has not opened its socket yet, so the wrapper sees it. Counting only the
   * URLs that carry /ws/game/ keeps any other socket the page grows later
   * out of the numbers.
   *
   * A rejoin from the menu reuses the very socket the first join opened: a
   * reconnect over it produces a fresh handshake plus sustained traffic
   * (getchallenge, connect, challenge, 'B' accept, netchan), tens of
   * datagrams within seconds. That is why this counter is the real success
   * signal for a rejoin -- the client dll is already loaded from the first
   * join, so its addresses say nothing new.
   *
   * Wrapping once is enough and idempotent: a second wrap would count every
   * datagram twice and make the threshold meaningless. */
  let gameSocket = null;   // { down, bytes, baseline }

  function trackGameSocket() {
    if (gameSocket) return;
    const OrigWS = window.WebSocket;
    if (!OrigWS) return;
    window.WebSocket = function (url, protocols) {
      const ws = protocols !== undefined ? new OrigWS(url, protocols) : new OrigWS(url);
      if (String(url).includes("/ws/game/")) {
        gameSocket = { down: 0, bytes: 0, baseline: null };
        ws.addEventListener("message", (e) => {
          if (!gameSocket) return;
          gameSocket.down += 1;
          gameSocket.bytes += (e.data && e.data.size) || (e.data && e.data.byteLength) || 0;
        });
      }
      return ws;
    };
    // The engine may feature-detect on WebSocket itself; the wrapper has to
    // answer those reads the same way the real constructor does.
    window.WebSocket.prototype = OrigWS.prototype;
    window.WebSocket.CONNECTING = OrigWS.CONNECTING;
    window.WebSocket.OPEN = OrigWS.OPEN;
    window.WebSocket.CLOSING = OrigWS.CLOSING;
    window.WebSocket.CLOSED = OrigWS.CLOSED;
  }

  // ---- the join watchdog ------------------------------------------------

  /* The page cannot see the engine's screen, and this build does not
     reliably report anything through Module.print. A join that fails
     after the gate is hidden would therefore say nothing and leave the
     player in the engine's main menu with no way back.

     The rule for the web is that this never happens: a join ends either
     in a match or back at the gate with an error. The watchdog is that
     guarantee, independent of stdout.

     The first join and a rejoin do not share success signals. On the first
     join the game client dll loading and a plausible scoreboard are the
     signs that the engine got past its menu. On a rejoin the dll is loaded
     from the first join already, so the tap is true from the start and
     says nothing; the socket is the honest signal there.

     A timeout chain rather than an interval keeps a single handle, which
     is the only thing the cleanup points have to cancel. */
  const WATCHDOG_POLL_MS = 2000;
  const WATCHDOG_GIVE_UP_MS = 30000;
  /* A live handshake is tens of frames. The server's reject is a single
     '9' datagram, so anything under a few frames is still a failed join;
     3 separates noise from a real exchange without waiting a full poll. */
  const WATCHDOG_REJOIN_FRAMES = 3;

  function clearJoinWatchdog() {
    if (joinWatchdog === null) return;
    clearTimeout(joinWatchdog);
    joinWatchdog = null;
  }

  function armJoinWatchdog(mode = "first") {
    clearJoinWatchdog();
    let waited = 0;
    /* Frames received since the rejoin started. The baseline is taken right
       after exec(connect), so it measures this attempt even though the
       socket itself is the one from the first join. */
    const socketMoved = () => Boolean(
      mode === "rejoin"
      && gameSocket && gameSocket.baseline
      && gameSocket.down - gameSocket.baseline.down >= WATCHDOG_REJOIN_FRAMES
    );
    const tick = () => {
      joinWatchdog = null;
      const tapped = mode === "first" && clientTap && clientTap.addresses();
      if (tapped || plausible(readMatch()) || socketMoved()) {
        return;   // past the modules, in a match, or a real handshake happened
      }
      waited += WATCHDOG_POLL_MS;
      if (waited < WATCHDOG_GIVE_UP_MS) {
        joinWatchdog = setTimeout(tick, WATCHDOG_POLL_MS);
        return;
      }
      recoverFromFailedJoin();
    };
    joinWatchdog = setTimeout(tick, WATCHDOG_POLL_MS);
  }

  /* Back to the gate with the error, and the next click starts the page
     over instead of connecting. Connecting over a runtime that has
     already been through a failed main menu is not safe, so failedJoin
     makes join() reload (cache storage makes that cheap). */
  function recoverFromFailedJoin() {
    el.gate.hidden = false;
    el.progress.hidden = true;
    /* #ready, not hidden: the retry button and the player/site line live
       inside it. A gate with the button hidden is still a dead end. */
    el.ready.hidden = false;
    status(t("couldNotConnect"), true);
    showJoinError(t("couldNotConnect"));
    started = false;
    el.join.disabled = false;
    el.whoSite.disabled = true;   // the relay stays pinned; same as afterLeave
    el.join.textContent = t("retry");
    rejoining = true;
    failedJoin = true;
  }

  // ---- joining ---------------------------------------------------------

  async function join() {
    /* Before either branch: the recorder has to wrap WebSocket before the
       engine opens its own, and both branches may start or reuse it. */
    trackGameSocket();
    if (rejoining) {
      /* After a recovery the runtime has been through a failed main
         menu; a connect over it is not safe. Reload instead: the modules
         and the pack come back from Cache Storage, and the page starts
         clean. */
      if (failedJoin) {
        location.reload();
        return;
      }
      rejoining = false;
      el.join.textContent = t("play");
      clearJoinError();
      el.gate.hidden = true;
      attachOverlay();
      window.MeliOverlay.exec(`connect ${config.serverAddr}`);
      /* The rejoin runs over the socket the first join left behind, so the
         baseline is where that socket stands now. Frames after this point
         are the reconnect's; before it, they are the previous session's.
         No socket (or none yet) leaves baseline null, and the watchdog for
         this branch then waits on the scoreboard alone. */
      if (gameSocket) {
        gameSocket.baseline = { down: gameSocket.down, bytes: gameSocket.bytes };
      }
      // A retry that fails silently must not leave the player in the
      // main menu either.
      armJoinWatchdog("rejoin");
      return;
    }
    if (started) return;
    started = true;
    failedJoin = false;
    clearJoinError();

    el.join.disabled = true;
    el.whoSite.disabled = true;   // the relay URL is pinned from here on
    el.ready.hidden = true;
    el.progress.hidden = false;
    setPct(0);
    status(t("downloadingEngine"));
    el.detail.textContent = "";

    try {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const relay = `${proto}://${location.host}/ws/game/${encodeURIComponent(site)}`;

      const libs = {};
      await Promise.all(
        Object.entries(ENGINE_MODULES).map(async ([dest, file]) => {
          libs[dest] = await cachedBytes(
            config.assetCache, `${config.modulesUrl}${file}?v=${config.modulesBuild}`
          );
        })
      );

      status(t("loadingEngine"));
      setPct(5);

      forceOpaqueContext(el.canvas);
      // Watch the modules go by and keep the addresses of the game
      // client's scoreboard arrays. See docs/UI_HOOKS.md.
      if (!clientTap) clientTap = tapSideModule(SCOREBOARD_SYMBOLS);

      const em = await window.Xash3D({
        canvas: el.canvas,
        websocket: { url: relay, subprotocol: "binary" },
        locateFile: (file) => `${config.modulesUrl}${file}`,
        print: (line) => {
          console.log("[xash]", line);
          /* The two added patterns: the server rejecting the connect
             (the engine's text about the '9' packet), and any side
             module failing to load. Neither is something the engine
             retries by itself, so the page has to take the player back. */
          const m = /Server issued disconnect\. Reason: (.*)/.exec(line)
                 || /(Server connection timed out)/.exec(line)
                 || /(Couldn't connect to server)/i.exec(line)
                 || /(connection rejected|validation rejected|steam validation)/i.exec(line)
                 || /(failed to load|couldn't load) .*(\.so|library|module)/i.exec(line);
          if (m) {
            const message = m[1] || t("couldNotConnect");
            clearJoinWatchdog();
            status(message, true);
            showJoinError(message);
            started = false;
            el.join.disabled = false;
            el.progress.hidden = true;
            el.ready.hidden = false;
            /* Without this the recovery is painted inside a hidden gate,
               which is the same dead end: the engine is in its menu. */
            el.gate.hidden = false;
          }
        },
        printErr: (line) => console.warn("[xash]", line)
      });

      status(t("loadingAssets"));
      const zipBytes = await cachedBytes(config.assetCache, config.contentUrl, (frac) => {
        setPct(10 + frac * 55);
        el.detail.textContent = `${Math.round(frac * 100)}% ${t("ofThePack")}`;
      });

      status(t("unpacking"));
      setPct(65);
      let written = 0;
      await unpack(window.fflate, zipBytes, (path, data) => {
        if (path.endsWith("/")) return;
        const full = `${ROOT}/${path}`;
        mkdirp(em.FS, full.slice(0, full.lastIndexOf("/")));
        writeFileChunked(em.FS, full, data);
        written++;
        if (written % 100 === 0) el.detail.textContent = `${written} ${t("files")}`;
      });

      status(t("writingModules"));
      setPct(90);
      for (const [path, bytes] of Object.entries(libs)) {
        const full = `${ROOT}/${path}`;
        mkdirp(em.FS, full.slice(0, full.lastIndexOf("/")));
        em.FS.writeFile(full, bytes);
      }
      em.FS.chdir(ROOT);

      setPct(100);
      status(`${t("connectingTo")} ${site}…`);
      el.detail.textContent = "";
      el.gate.hidden = true;

      const size = viewportSize(window.innerWidth, window.innerHeight);
      const cfg = videoCfg(size);
      for (const mod of ["cstrike", "valve"]) {
        try {
          em.FS.writeFile(`${ROOT}/${mod}/video.cfg`, cfg);
        } catch (e) {
          console.warn(`[boot] could not write ${mod}/video.cfg`, e);
        }
      }
      try {
        em.FS.writeFile(`${ROOT}/cstrike/userconfig.cfg`, userConfigCfg({
          name: playerName(nick, tag),
          identityToken: get(KEYS.id)
        }));
        em.FS.writeFile(`${ROOT}/cstrike/autobuy.txt`, autoBuyTxt());
      } catch (e) {
        console.warn("[boot] could not write the config", e);
      }

      // Deliberately not touching canvas.width/height: SDL probes the
      // canvas CSS box at window creation and owns the backing store
      // from then on, resizing it with the browser window. Setting it
      // here only fights that.
      armCanvasInput();

      // Armed before the engine starts, so a join that goes nowhere is
      // caught even when nothing reaches print(): see armJoinWatchdog.
      armJoinWatchdog("first");
      em.callMain(engineArgs({
        size,
        hudScale: hudScale(window.innerWidth, get(KEYS.hudSize)),
        name: playerName(nick, tag),
        serverAddr: config.serverAddr
      }));

      engine = em;
      attachOverlay();
    } catch (err) {
      failed(err);
    }
  }

  // ---- the GL context ---------------------------------------------------

  /* Make the drawing buffer opaque to the page.
   *
   * The engine asks SDL for an alpha channel, so the WebGL context is
   * created with alpha: true and the browser composites the canvas
   * over whatever is behind it using the alpha the game left in the
   * framebuffer. A desktop window ignores that alpha; a browser does
   * not. The studio renderer writes alpha 0 for player and weapon
   * models, so they were composited away to the canvas background and
   * came out solid black, while the world, which writes alpha 1, looked
   * fine. The giveaway was that a model showed its texture exactly
   * where the HUD blended something translucent over it (the spectator
   * bars, the scoreboard panel), because blending rewrote the alpha.
   *
   * alpha: false tells the browser to treat the buffer as opaque. No
   * cvar is involved and nothing about the lighting changes: every
   * pixel is shown as the engine drew it.
   *
   * Wrapped on the element rather than passed as a Module option
   * because the context is created from C, through SDL, and that path
   * reads the attributes from the engine, not from us.
   */
  function forceOpaqueContext(canvas) {
    const original = canvas.getContext;
    canvas.getContext = function (type, attrs) {
      const isGL = type === "webgl" || type === "webgl2" || type === "experimental-webgl";
      if (!isGL) return original.call(this, type, attrs);
      return original.call(this, type, { ...(attrs || {}), alpha: false });
    };
  }

  // ---- input -----------------------------------------------------------

  // Pointer lock is SDL's job. Its emscripten backend re-grabs the lock
  // on mousedown whenever the engine is in relative mouse mode
  // (SDL_emscriptenevents.c, Emscripten_HandleMouseButton), which is
  // what we want: locked in game, free cursor in the menus. Asking for
  // it ourselves would also lock during SELECT TEAM and break the menu
  // cursor. All this does is keep the hint honest.
  function armCanvasInput() {
    const hint = document.getElementById("lock-hint");
    const show = () => {
      if (hint) hint.hidden = document.pointerLockElement === el.canvas;
    };
    document.addEventListener("fullscreenchange", show);
    document.addEventListener("pointerlockchange", show);
    document.addEventListener("pointerlockerror", show);
    show();
  }

  el.join.addEventListener("click", join);

  const clearBtn = document.getElementById("clear-cache");
  if (clearBtn) {
    clearBtn.addEventListener("click", async () => {
      await clearCache(config.assetCache);
      // #progress is hidden until the player joins, so the answer goes
      // on the button's own tooltip.
      clearBtn.setAttribute("data-tip", t("cacheCleared"));
      setTimeout(() => clearBtn.setAttribute("data-tip", t("clearCache")), 2500);
    });
  }
}
