/* MELI - overlay wiring.
 *
 * Owns the glue: keys, buttons, the engine bridge and the state provider.
 * play.js calls MeliOverlay.attach() once the engine is running.
 *
 * The engine bridge is two exported symbols, nothing more:
 *   Cbuf_AddText(text)  push a console command
 *   CL_Disconnect()     leave the server without killing the page
 * Both are already exported by the wasm build, so none of this needs a
 * rebuild. The richer state (scores, money, per-player K/D) does, and
 * until that lands the overlay runs in the degraded mode the spec
 * describes: map and player count from /api/servers, no scoreboard. */
(function (global) {
  "use strict";

  var POLL_MS = 5000;
  var MATCH_MS = 500;
  var VOL_KEY = "openstrike.volume";
  var SENS_KEY = "openstrike.sensitivity";
  var HUD_SIZE_KEY = "openstrike.hudsize";
  var VOICE_KEY = "openstrike.voice";

  function get(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      if (raw === null) return fallback;
      var n = parseFloat(raw);
      return isFinite(n) ? n : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function set(key, value) {
    try {
      window.localStorage.setItem(key, String(value));
    } catch (e) { /* private mode: this session still works */ }
  }

  function normVoice(o) {
    o = (o && typeof o === "object") ? o : {};
    var presets = ["grave", "agudo", "robot"];
    var preset = presets.indexOf(o.preset) >= 0 ? o.preset : "grave";
    var i = Math.round(Number(o.intensity));
    if (!isFinite(i)) i = 3;
    i = Math.min(5, Math.max(1, i));
    return { on: o.on === true, preset: preset, intensity: i };
  }

  function getVoice() {
    try {
      var raw = window.localStorage.getItem(VOICE_KEY);
      return normVoice(raw ? JSON.parse(raw) : null);
    } catch (e) { return normVoice(null); }
  }

  function setVoice(v) {
    try { window.localStorage.setItem(VOICE_KEY, JSON.stringify(v)); } catch (e) { /* private mode */ }
  }

  function Overlay() {
    this.ui = null;
    this.store = null;
    this.engine = null;
    this.config = { product: "", server: "", invite: "" };
    this.volume = get(VOL_KEY, 80);
    this.sensitivity = get(SENS_KEY, 2.5);
    this.hudSize = get(HUD_SIZE_KEY, 130);
    this.voice = getVoice();
    this.muted = false;
    this.hadLock = false;
    this._poll = null;
  }

  /* One place that turns a UI intention into an engine console command.
     Returns false when the build does not export the entry point, so
     every caller can degrade instead of throwing. */
  Overlay.prototype.exec = function (command) {
    var em = this.engine;
    if (!em || typeof em.ccall !== "function") return false;
    try {
      em.ccall("Cbuf_AddText", null, ["string"], [command + "\n"]);
      return true;
    } catch (e) {
      console.warn("[openstrike] no se pudo ejecutar: " + command, e);
      return false;
    }
  };

  /* What the Controles panel shows. The second column is the key as the
     player sees it; the third is the bind this overlay sent, or null for
     the ones the engine owns and we never touch. Reading the same table
     twice is what keeps the panel honest. */
  var KEYHELP = [
    ["Moverse", "W A S D", null],
    ["Saltar", "Espacio", null],
    ["Agacharse", "Ctrl", null],
    ["Caminar", "Shift", null],
    ["Disparar", "Clic izquierdo", null],
    ["Mira / zoom", "Clic derecho", null],
    ["Cambiar de arma", "Rueda", null],
    ["Armas y menús", "1 … 0", null],
    ["Arma anterior", "Q", "q"],
    ["Recargar", "R", "r"],
    ["Usar", "E", "e"],
    ["Soltar el arma", "G", "g"],
    ["Abrir la tienda", "B", "b"],
    ["Compra rápida", "V", "v"],
    ["Mejor compra posible", "Option", "ALT"],
    ["Chaleco, casco y granadas", "O", "o"],
    ["Munición primaria", ",", ","],
    ["Munición secundaria", ".", "."],
    ["Repetir la compra anterior", "F3", "F3"],
    ["Mejor compra posible", "F4", "F4"],
    ["Elegir equipo", "M", "m"],
    ["Visión nocturna", "N", "n"],
    ["Linterna", "F", "f"],
    ["Spray", "T", "t"],
    ["Hablar por micrófono", "C", "c"],
    ["Radio: órdenes", "Z", "z"],
    ["Radio: informes", "X", "x"],
    ["Radio: respuestas", "H", "h"],
    ["Chat a todos", "Y", "y"],
    ["Chat al equipo", "U", "u"],
    ["Tabla de posiciones", "Tab", null],
    ["Soltar el mouse y pausar", "Esc", null]
  ];

  Overlay.prototype.fillKeyHelp = function () {
    var dl = this.ui.keys;
    while (dl.firstChild) dl.removeChild(dl.firstChild);
    for (var i = 0; i < KEYHELP.length; i++) {
      var row = document.createElement("div");
      var dt = document.createElement("dt");
      dt.textContent = KEYHELP[i][0];
      var dd = document.createElement("dd");
      dd.textContent = KEYHELP[i][1];
      row.appendChild(dt);
      row.appendChild(dd);
      dl.appendChild(row);
    }
  };

  Overlay.prototype.applyVolume = function () {
    var v = this.muted ? 0 : (this.volume / 100);
    this.exec("volume " + v.toFixed(2));
    this.exec("MP3Volume " + v.toFixed(2));
  };

  Overlay.prototype.applySensitivity = function () {
    this.exec("sensitivity " + this.sensitivity);
  };

  Overlay.prototype.closeSheets = function () {
    this.ui.sheet.hidden = true;
    this.ui.optSheet.hidden = true;
    this.ui.keySheet.hidden = true;
    this.ui.note.hidden = true;
  };

  Overlay.prototype.openPause = function () {
    this.closeSheets();
    this.ui.sheet.hidden = false;
    this.pickSticker();
    // A panel over the game means the mouse belongs to the page again.
    if (document.exitPointerLock) document.exitPointerLock();
  };

  /* The sticker on the pause card follows the team once the state channel
     can tell us one. Until then, and whenever the player is spectating or
     has not picked, it is a coin flip, which is what the operator asked
     for and is honest about not knowing. */
  Overlay.prototype.pickSticker = function () {
    var team = this.store ? this.store.model().team : null;
    /* The stickers belong to the theme. They used to be two paths under
       /stickers/, which is not served: the pause card drew a broken
       image icon and nothing failed. The module publishes the resolved
       URLs; these fallbacks are for when no theme loaded at all. */
    var a = window.__openstrikeAssets || {};
    var ct = a.stickerCT || "/themes/default/assets/sticker-ct.png";
    var t = a.stickerT || "/themes/default/assets/sticker-t.png";
    var src;
    if (team === "CT") src = ct;
    else if (team === "T") src = t;
    else src = Math.random() < 0.5 ? ct : t;
    this.ui.sticker.src = src;
  };

  Overlay.prototype.isOpen = function () {
    return !this.ui.sheet.hidden || !this.ui.optSheet.hidden ||
           !this.ui.keySheet.hidden;
  };

  Overlay.prototype.say = function (text, ok) {
    this.ui.note.textContent = text;
    this.ui.note.classList.toggle("ok", !!ok);
    this.ui.note.hidden = false;
  };

  Overlay.prototype.toggleFullscreen = function () {
    var stage = document.getElementById("stage") || document.body;
    if (document.fullscreenElement) {
      if (document.exitFullscreen) document.exitFullscreen();
    } else if (stage.requestFullscreen) {
      var p = stage.requestFullscreen();
      if (p && typeof p.catch === "function") p.catch(function () {});
    }
  };

  Overlay.prototype.syncFullscreenIcon = function () {
    var full = !!document.fullscreenElement;
    global.MeliOverlayRender.setIcon(this.ui.btnFull, full ? "shrink" : "expand");
    this.ui.btnFull.setAttribute("aria-pressed", full ? "true" : "false");
  };

  /* Degraded provider: A2S through our own API. It knows the map and how
     many players are on, and nothing else, which is exactly what the top
     bar shows until the engine can tell us more. */
  Overlay.prototype.pollServers = function () {
    var self = this;
    var site = this.site;
    fetch("/api/servers", { cache: "no-store" }).then(function (r) {
      return r.ok ? r.json() : null;
    }).then(function (data) {
      if (!data || !Array.isArray(data.servers)) return;
      var found = null;
      for (var i = 0; i < data.servers.length; i++) {
        var s = data.servers[i];
        if (s && String(s.name).toUpperCase() === site) { found = s; break; }
      }
      if (!found || found.status !== "up") return;
      self.store.apply({
        map: found.map,
        players: found.players,
        maxPlayers: found.maxplayers
      }, "a2s");
      // found.hostname is deliberately not shown. It is whatever the
      // game server was started with, and a server left over from
      // another deployment put that deployment's brand on this page.
      // The names on screen come from the theme, which the backend
      // picks (OPENSTRIKE_THEME).
    }).catch(function () { /* the overlay keeps working offline */ });
  };

  /* Escape must never reach the engine: ESCAPE is bound to cancelselect,
     but before any bind runs the engine's own key handling opens the 1999
     main menu, and no console command closes it again. A capture-phase
     listener on window is the first thing to see a key, ahead of the
     listeners SDL installs, so stopping it there means the engine never
     learns the key was pressed. The browser still leaves pointer lock,
     which is the signal we want. Installed once. */
  var escapeSwallowed = false;
  var escapeListeners = [];

  function swallowEscape() {
    if (escapeSwallowed) return;
    escapeSwallowed = true;
    function eat(ev) {
      if (ev.key !== "Escape" && ev.keyCode !== 27) return;
      // Nothing downstream sees this key, the overlay included, so the
      // overlay is told here instead of through its own listener.
      if (ev.type === "keydown") {
        for (var i = 0; i < escapeListeners.length; i++) escapeListeners[i]();
      }
      ev.stopImmediatePropagation();
      ev.preventDefault();
    }
    window.addEventListener("keydown", eat, true);
    window.addEventListener("keyup", eat, true);
    window.addEventListener("keypress", eat, true);
  }

  /* Tab opens our scoreboard instead of the engine's.
   *
   * Same mechanism as Escape above: a capture-phase listener on window,
   * registered before SDL's, so a key stopped here never reaches the
   * engine and +showscores never fires. No bind is changed, which is
   * what makes the fallback free: when there is no match to show, the
   * key is simply let through and the engine draws its own. */
  var tabHeld = false;
  function swallowTab(overlay) {
    function onKey(ev) {
      if (ev.key !== "Tab" && ev.keyCode !== 9) return;
      // Always swallow Tab so the engine's own (old) scoreboard never draws
      // -- not while a menu is open, not before the match has been read. The
      // browser client's only scoreboard is ours; it must never fall back to
      // the in-engine board.
      if (ev.type === "keydown") {
        overlay.showScores(true);
        tabHeld = true;
      } else if (ev.type === "keyup") {
        tabHeld = false;
        overlay.showScores(false);
      }
      ev.stopImmediatePropagation();
      ev.preventDefault();
    }
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
    window.addEventListener("keypress", onKey, true);
    // A key released while the page was not looking never sends keyup.
    window.addEventListener("blur", function () {
      tabHeld = false;
      overlay.showScores(false);
    });
  }

  function onEscape(fn) {
    escapeListeners.push(fn);
  }

  Overlay.prototype.bindKeys = function () {
    var self = this;
    swallowEscape();
    if (!this.escapeBound) {
      this.escapeBound = true;
      onEscape(function () {
        if (self.isOpen()) self.closeSheets();
      });
    }
    // Leaving pointer lock during a match is how Esc reaches us: while the
    // mouse is captured the browser keeps that key for itself, so there is
    // no keydown to listen for. The lock release is the signal.
    document.addEventListener("pointerlockchange", function () {
      var locked = !!document.pointerLockElement;
      if (locked) {
        self.hadLock = true;
        self.closeSheets();
      } else if (self.hadLock) {
        self.hadLock = false;
        self.openPause();
      }
    });
  };

  Overlay.prototype.bindButtons = function () {
    var self = this;
    var ui = this.ui;

    function on(node, fn) {
      node.addEventListener("click", function (ev) {
        ev.preventDefault();
        // Keep the keyboard with the game: a focused control eats WASD.
        if (node.blur) node.blur();
        fn(ev);
      });
    }

    on(ui.btnFull, function () { self.toggleFullscreen(); });
    on(ui.tFull, function () { self.toggleFullscreen(); });
    on(ui.btnMenu, function () {
      if (self.isOpen()) self.closeSheets(); else self.openPause();
    });
    on(ui.btnMute, function () {
      self.muted = !self.muted;
      global.MeliOverlayRender.setIcon(ui.btnMute, self.muted ? "muted" : "volume");
      ui.btnMute.setAttribute("aria-pressed", self.muted ? "true" : "false");
      ui.btnMute.title = self.muted ? "Activar sonido" : "Silenciar";
      self.applyVolume();
    });
    on(ui.resume, function () { self.closeSheets(); });
    on(ui.tOptions, function () {
      self.closeSheets();
      ui.optSheet.hidden = false;
    });
    on(ui.tKeys, function () {
      self.closeSheets();
      ui.keySheet.hidden = false;
    });
    on(ui.optBack, function () { self.closeSheets(); self.openPause(); });
    on(ui.keyBack, function () { self.closeSheets(); self.openPause(); });

    on(ui.tInvite, function () {
      var url = self.config.invite || (location.origin + "/");
      var done = function () { self.say("Link copiado: " + url, true); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done, function () {
          self.say(url);
        });
      } else {
        self.say(url);
      }
    });

    on(ui.leave, function () {
      var em = self.engine;
      var left = false;
      if (em && typeof em.ccall === "function") {
        try {
          em.ccall("CL_Disconnect", null, [], []);
          left = true;
        } catch (e) {
          console.warn("[openstrike] CL_Disconnect falló", e);
        }
      }
      if (!left) left = self.exec("disconnect");
      self.closeSheets();
      self.hide();
      if (typeof self.onLeave === "function") self.onLeave();
    });

    ui.volInput.addEventListener("input", function () {
      self.volume = parseInt(ui.volInput.value, 10);
      ui.volValue.textContent = self.volume + "%";
      self.muted = false;
      global.MeliOverlayRender.setIcon(ui.btnMute, "volume");
      set(VOL_KEY, self.volume);
      self.applyVolume();
    });
    ui.hudInput.addEventListener("input", function () {
      self.hudSize = parseInt(ui.hudInput.value, 10);
      ui.hudValue.textContent = self.hudSize + "%";
      set(HUD_SIZE_KEY, self.hudSize);
      // hud_scale is FCVAR_LATCH, so this only lands on the next boot.
      // Sent anyway: it costs nothing and some paths do pick it up.
      self.exec("hud_scale " + Math.round(
        Math.max(360, window.innerWidth) / (self.hudSize / 100)));
    });
    ui.sensInput.addEventListener("input", function () {
      self.sensitivity = parseInt(ui.sensInput.value, 10) / 2;
      ui.sensValue.textContent = self.sensitivity.toFixed(1);
      set(SENS_KEY, self.sensitivity);
      self.applySensitivity();
    });

    function syncVoiceUI() {
      ui.voiceToggle.checked = self.voice.on;
      ui.voiceIntensity.value = String(self.voice.intensity);
      ui.voiceIntValue.textContent = String(self.voice.intensity);
      for (var k in ui.voicePresets) {
        if (ui.voicePresets.hasOwnProperty(k)) {
          ui.voicePresets[k].classList.toggle("on", k === self.voice.preset);
        }
      }
    }
    function applyVoice() {
      setVoice(self.voice);
      if (global.OpenStrikeVoice) global.OpenStrikeVoice.apply(self.voice);
      syncVoiceUI();
    }
    ui.voiceToggle.addEventListener("change", function () {
      self.voice = normVoice({ on: ui.voiceToggle.checked, preset: self.voice.preset, intensity: self.voice.intensity });
      applyVoice();
    });
    Object.keys(ui.voicePresets).forEach(function (k) {
      ui.voicePresets[k].addEventListener("click", function () {
        self.voice = normVoice({ on: self.voice.on, preset: k, intensity: self.voice.intensity });
        applyVoice();
      });
    });
    ui.voiceIntensity.addEventListener("input", function () {
      self.voice = normVoice({ on: self.voice.on, preset: self.voice.preset, intensity: parseInt(ui.voiceIntensity.value, 10) });
      applyVoice();
    });
    syncVoiceUI();
  };

  Overlay.prototype.hide = function () {
    this.ui.root.hidden = true;
    if (this._poll) {
      clearInterval(this._poll);
      this._poll = null;
    }
  };

  Overlay.prototype.drawScores = function () {
    var a = window.__openstrikeAssets || {};
    global.MeliOverlayScoreboard.update(this.score, this.store.model().match, {
      name: a.name || "", server: this.config.server || "", logo: a.logo || null
    });
  };

  /* Returns whether the panel is now showing. It refuses when there is
     no match to show, and the caller then leaves Tab to the engine. */
  Overlay.prototype.showScores = function (on) {
    if (!this.score) return false;
    var can = on && this.store && this.store.model().match && !this.isOpen();
    if (can) this.drawScores();
    this.score.root.hidden = !can;
    return !!can;
  };

  /* Called by play.js once the engine is up and the gate is gone. */
  Overlay.prototype.attach = function (opts) {
    var self = this;
    this.engine = opts.engine || null;
    this.site = (opts.site || "").toUpperCase();
    // What the player picked, as the theme spells it: the room code
    // and the room's label.
    this.config.server = opts.roomLabel || opts.site || "";
    this.onLeave = opts.onLeave || null;
    if (opts.invite) this.config.invite = opts.invite;

    // attach() runs again after a leave/rejoin, so drop the previous
    // mount instead of stacking a second overlay on the page.
    if (this._poll) { clearInterval(this._poll); this._poll = null; }
    if (this._matchPoll) { clearInterval(this._matchPoll); this._matchPoll = null; }
    this.readMatch = typeof opts.readMatch === "function" ? opts.readMatch : null;
    if (this.ui && this.ui.root && this.ui.root.parentNode) {
      this.ui.root.parentNode.removeChild(this.ui.root);
    }
    this.ui = global.MeliOverlayRender.build();
    document.body.appendChild(this.ui.root);
    this.score = global.MeliOverlayScoreboard.build();
    this.ui.root.appendChild(this.score.root);

    this.store = new global.MeliOverlayState.Store();
    this.store.onChange(function (model) {
      global.MeliOverlayRender.update(self.ui, model, self.store.isStale());
    });
    this.ui.brandName.textContent =
      (window.__openstrikeAssets || {}).name || this.config.server;
    // The tag is an internal handle and is not printed.
    this.store.setSelf(opts.nick || "", "");

    this.ui.volInput.value = String(this.volume);
    this.ui.volValue.textContent = this.volume + "%";
    this.ui.sensInput.value = String(Math.round(this.sensitivity * 2));
    this.ui.sensValue.textContent = this.sensitivity.toFixed(1);
    this.ui.hudInput.value = String(this.hudSize);
    this.ui.hudValue.textContent = this.hudSize + "%";

    this.fillKeyHelp();
    this.bindKeys();
    this.bindButtons();
    document.addEventListener("fullscreenchange", function () {
      self.syncFullscreenIcon();
    });
    this.syncFullscreenIcon();

    this.ui.root.hidden = false;
    this.pollServers();
    this._poll = setInterval(function () {
      if (document.hidden) return;
      self.pollServers();
      global.MeliOverlayRender.update(self.ui, self.store.model(),
                                      self.store.isStale());
    }, POLL_MS);

    // The match is read straight from the game client, twice a second.
    // A read that fails or does not look like a match clears it, and
    // Tab goes back to the engine's own scoreboard.
    if (this.readMatch) {
      this._matchPoll = setInterval(function () {
        if (document.hidden) return;
        var match = null;
        try { match = self.readMatch(); }
        catch (e) { console.warn("[overlay] could not read the match", e); }
        self.store.applyMatch(match);
        if (!match) self.showScores(false);
        else if (!self.score.root.hidden) self.drawScores();
      }, MATCH_MS);
    }

    // Carry the saved preferences into the engine now that it exists.
    this.applyVolume();
    this.applySensitivity();
    // Keys and the debug read-outs are set in cstrike/userconfig.cfg,
    // written by play.js before the engine boots. Sending them from here
    // does not stick: config.cfg is exec'd after this point and wins.
  };

  // At load time, not at attach: this file runs before xash.js, so our
  // capture-phase listener is registered ahead of the ones SDL installs
  // when it brings up video. Registration order decides who wins when
  // two listeners capture on the same target.
  swallowEscape();

  global.MeliOverlay = new Overlay();
  swallowTab(global.MeliOverlay);
})(typeof window !== "undefined" ? window : globalThis);
