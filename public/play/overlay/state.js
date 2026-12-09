/* MELI - overlay state store.
 *
 * Pure: it takes state messages from whatever provider is wired up, keeps
 * the current model, and tells one listener when it changed. It knows
 * nothing about the DOM, the network or the engine, which is what makes it
 * the testable half of the overlay.
 *
 * The model is deliberately small. Anything the overlay cannot source
 * honestly stays null, and null means "do not render it", never zero. */
(function (global) {
  "use strict";

  var STALE_MS = 5000;

  function emptyModel() {
    return {
      map: null,          // string
      players: null,      // number of humans+bots the server reports
      maxPlayers: null,   // number
      score: null,        // {ct: n, t: n} once a provider can give it
      timeLeft: null,     // seconds
      roster: null,       // [{name, ping, bot}] or null when unknown
      self: null,         // {name, tag}
      team: null,         // "CT" | "T" | null while unknown or spectating
      match: null,        // the scoreboard as the game client holds it
      updated: 0,         // ms epoch of the last accepted message
      source: "none"      // which provider last wrote
    };
  }

  function num(value) {
    return typeof value === "number" && isFinite(value) ? value : null;
  }

  function str(value) {
    return typeof value === "string" && value.length ? value : null;
  }

  /* A roster row is only kept when it has a usable name. Everything else
     degrades to null rather than to a plausible-looking zero. */
  function row(entry) {
    if (!entry || typeof entry !== "object") return null;
    var name = str(entry.name);
    if (!name) return null;
    return {
      name: name.slice(0, 32),
      ping: num(entry.ping),
      bot: entry.bot === true
    };
  }

  function Store(now) {
    this._now = now || function () { return Date.now(); };
    this._model = emptyModel();
    this._listener = null;
  }

  Store.prototype.model = function () {
    return this._model;
  };

  Store.prototype.onChange = function (fn) {
    this._listener = fn;
  };

  /* True when the store has data that is old enough to distrust. A store
     that never received anything is not stale, it is empty, and the
     overlay says so differently. */
  Store.prototype.isStale = function () {
    if (!this._model.updated) return false;
    return (this._now() - this._model.updated) > STALE_MS;
  };

  Store.prototype.apply = function (message, source) {
    if (!message || typeof message !== "object") return false;
    var next = {
      map: str(message.map),
      players: num(message.players),
      maxPlayers: num(message.maxPlayers),
      score: null,
      timeLeft: num(message.timeLeft),
      roster: null,
      self: this._model.self,
      // The match comes from the engine, not from this provider. A
      // server poll must not wipe it, or the score would blink to a
      // dash every time the poll landed.
      match: this._model.match,
      team: this._model.match ? this._model.team
        : ((message.team === "CT" || message.team === "T") ? message.team : null),
      updated: this._now(),
      source: source || "unknown"
    };
    if (message.score && typeof message.score === "object") {
      var ct = num(message.score.ct);
      var t = num(message.score.t);
      if (ct !== null && t !== null) next.score = { ct: ct, t: t };
    }
    if (Object.prototype.toString.call(message.roster) === "[object Array]") {
      var kept = [];
      for (var i = 0; i < message.roster.length; i++) {
        var r = row(message.roster[i]);
        if (r) kept.push(r);
      }
      next.roster = kept;
    }
    this._model = next;
    if (this._listener) this._listener(this._model);
    return true;
  };

  /* The match as read from the game client: both teams, their scores,
     who is alive. null clears it, which is what a failed or implausible
     read must do: the overlay then falls back to what it knew before
     the engine could say anything. */
  Store.prototype.applyMatch = function (match) {
    var ok = match && typeof match === "object" && match.ct && match.t;
    this._model.match = ok ? match : null;
    if (ok && match.self) {
      this._model.team = match.self.team === "ct" ? "CT"
        : match.self.team === "t" ? "T" : null;
    }
    if (ok) this._model.updated = this._now();
    if (this._listener) this._listener(this._model);
    return !!ok;
  };

  Store.prototype.setSelf = function (nick, tag) {
    this._model.self = { name: str(nick) || "", tag: str(tag) || "" };
    if (this._listener) this._listener(this._model);
  };

  global.MeliOverlayState = { Store: Store, STALE_MS: STALE_MS };
})(typeof window !== "undefined" ? window : globalThis);
