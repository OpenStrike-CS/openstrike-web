// MELI - Counter Strike 1.6 landing behavior. No frameworks, no third-party requests.
// Every dynamic value is rendered with textContent (W11 gate): the page must
// never turn an API, a JSON file or a user string into HTML.
(function () {
  "use strict";

  var NICK_KEY = "openstrike.nick";
  var NICK_CUSTOM_KEY = "openstrike.nick.custom";
  var ID_KEY = "openstrike.id";
  var SITE_KEY = "openstrike.site";
  var TAG_KEY = "openstrike.tag";
  var REFRESH_MS = 1000;
  var WORDS_URL = "/words.txt";

  // Identity contract, shared bit for bit with scripts/meli-identity.sh and
  // the AMXX plugin. Do not change a constant here alone: the nick is a pure
  // function of (token, meli-words.txt) on every platform.
  var FNV_OFFSET = 18652613;   // 0x811C9DC5 & 0x7FFFFFFF
  var FNV_PRIME = 16777619;
  var WORDS_PER_SECTION = 50;

  /* The rooms come from the deployment's theme, not from here.
   *
   * They used to be four hardcoded codes from one company's
   * marketplace: MLB, MLA, MLC, MCO. In a public project those mean
   * nothing. Someone running their own OpenStrike server has one room
   * called OpenStrike-1, and a four-room deployment keeps its four
   * because the players there have them stored.
   *
   * Starts empty and is filled when the theme resolves. The API still
   * decides which rooms answer; one with no server renders as soon.
   */
  var LEAGUES = [];

  /* `side` used to mean "this league has a flag and a Jugar button",
   * which is two things wearing one name. A room now gets a flag when
   * the page defines a #flag-<code> symbol for it, and nothing is
   * assumed about rooms the markup has never heard of.
   */
  function hasFlag(code) {
    return !!document.getElementById("flag-" + code);
  }
  var DEFAULT_SLOTS = 20; // 10 vs 10

  var el = {
    productName: document.getElementById("product-name"),
    footerBrand: document.getElementById("footer-brand"),
    tagline: document.getElementById("tagline"),
    grid: document.getElementById("server-grid"),
    serversError: document.getElementById("servers-error"),
    statOnline: document.getElementById("stat-online"),
    statBots: document.getElementById("stat-bots"),
    statLeagues: document.getElementById("stat-leagues"),
    statMatches: document.getElementById("stat-matches"),
    statPlaying: document.getElementById("stat-playing"),
    statActive: document.getElementById("stat-active"),
    statVisits: document.getElementById("stat-visits"),
    statUpdated: document.getElementById("stat-updated"),
    rankingTabs: document.getElementById("ranking-tabs"),
    rankingBody: document.getElementById("ranking-body"),
    rankingError: document.getElementById("ranking-error"),
    domain: document.getElementById("site-domain"),
    idmenu: document.getElementById("idmenu"),
    idmenuBtn: document.getElementById("idmenu-btn"),
    idmenuPanel: document.getElementById("idmenu-panel"),
    idmenuAvatar: document.getElementById("idmenu-avatar"),
    idmenuNick: document.getElementById("idmenu-nick"),
    nick: document.getElementById("nick"),
    meliId: document.getElementById("player-id"),
    reset: document.getElementById("reset-identity")
  };

  function storageGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function storageSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (e) {
      // Private mode or a full quota: the page still works for this visit.
    }
  }

  function storageRemove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch (e) {
      // Ignore; the in-memory value is regenerated anyway.
    }
  }

  // 128 bits from the platform CSPRNG, hex encoded.
  function newMeliId() {
    var bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    var out = "";
    for (var i = 0; i < bytes.length; i++) {
      out += bytes[i].toString(16).padStart(2, "0");
    }
    return out;
  }

  // FNV-1a 32-bit truncated to 31 bits after every multiply, over the
  // lowercase token bytes. Math.imul gives the exact low 32 bits of the
  // product, and masking to 31 bits only depends on those.
  function meliFnv1a(token) {
    var lower = String(token).toLowerCase();
    var h = FNV_OFFSET;
    for (var i = 0; i < lower.length; i++) {
      h = (Math.imul(h ^ lower.charCodeAt(i), FNV_PRIME) & 0x7FFFFFFF);
    }
    return h;
  }

  // The discriminator: pick any nick you like, this stays yours. It is a
  // second hash over a domain-separated string, so it is independent of the
  // two word indices and exposes no bit of the token, which is a ban signal.
  //
  // 31 bits rendered as six base36 characters (36^6 > 2^31). Four decimal
  // digits were not enough to call unique: collisions start showing up in
  // the low thousands of players. At 31 bits the chance that ANY pair of
  // 5000 identities collides is about 0.6%, and about 0.02% at 1000.
  // It is a hash, so it is collision-resistant, not allocated-unique.
  var TAG_PREFIX = "openstrike-tag:";
  var TAG_CHARS = 6;

  function tagFromToken(token) {
    var h = meliFnv1a(TAG_PREFIX + String(token).toLowerCase());
    var out = "";
    for (var i = 0; i < TAG_CHARS; i++) {
      out = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ".charAt(h % 36) + out;
      h = Math.floor(h / 36);
    }
    return "#" + out;
  }

  // scripts/words.txt: "# adjectives" then 50 words, "# animals" then
  // 50 more. Comments and blank lines are skipped, order is the contract.
  function parseWords(body) {
    var adjectives = [];
    var animals = [];
    var into = null;
    String(body).split("\n").forEach(function (raw) {
      var line = raw.replace(/^[ \t\r]+|[ \t\r]+$/g, "");
      if (/^#[ \t]*adjectives/.test(line)) { into = adjectives; return; }
      if (/^#[ \t]*animals/.test(line)) { into = animals; return; }
      if (line === "" || line.charAt(0) === "#") { return; }
      if (into) { into.push(line); }
    });
    if (adjectives.length < WORDS_PER_SECTION || animals.length < WORDS_PER_SECTION) {
      return null;
    }
    return { adjectives: adjectives, animals: animals };
  }

  function nickFromToken(token, words) {
    var h = meliFnv1a(token);
    return words.adjectives[h % words.adjectives.length] + "-" +
      words.animals[Math.floor(h / 8) % words.animals.length];
  }

  // The nick can reach a cfg, which is config-as-code: a quote, a backslash
  // or a control character would break the generated block.
  function cleanNick(value) {
    return String(value).replace(/["\\]/g, "").replace(/[\x00-\x1f\x7f]/g, "")
      .replace(/^ +| +$/g, "").slice(0, 32);
  }

  function currentIdentity() {
    var id = storageGet(ID_KEY);
    if (!id || !/^[0-9a-f]{32}$/.test(id)) {
      id = newMeliId();
      storageSet(ID_KEY, id);
    }
    // A generated nick waits for the wordlist. A nick the player typed is
    // theirs and is never regenerated.
    var custom = storageGet(NICK_CUSTOM_KEY) === "1";
    var nick = storageGet(NICK_KEY);
    if (!custom) {
      nick = words ? nickFromToken(id, words) : "";
      if (nick) {
        storageSet(NICK_KEY, nick);
      }
    }
    var tag = tagFromToken(id);
    // /play/ inherits nick and tag from here; it never generates its own.
    storageSet(TAG_KEY, tag);
    return { id: id, nick: nick || "", custom: custom, tag: tag };
  }

  function avatarLetter(nick) {
    var ch = String(nick || "?").replace(/[\W_]+/g, "").trim();
    return (ch ? ch[0] : "?").toUpperCase();
  }

  // The raw token is a ban signal and never goes on screen (review MS13).
  // What the player sees is their nick plus the discriminator.
  function renderIdentity(identity) {
    var shown = identity.nick || "generando…";
    el.nick.value = identity.nick;
    el.meliId.textContent = identity.tag;
    el.idmenuAvatar.textContent = avatarLetter(shown);
    el.idmenuNick.textContent = shown + " " + identity.tag;
  }

  function text(tag, className, value) {
    var node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (value !== undefined && value !== null) {
      node.textContent = String(value);
    }
    return node;
  }

  function copyText(value, button) {
    var done = function () {
      button.textContent = "Copiado";
      window.setTimeout(function () { button.textContent = "Copiar"; }, 1500);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(value).then(done, function () { fallbackCopy(value, done); });
      return;
    }
    fallbackCopy(value, done);
  }

  function fallbackCopy(value, done) {
    var area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "");
    area.className = "mono";
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand("copy");
      done();
    } catch (e) {
      // Nothing else to do; the connect string is visible on screen.
    }
    document.body.removeChild(area);
  }

  function fetchJSON(url) {
    return fetch(url, { headers: { Accept: "application/json" } }).then(function (res) {
      if (!res.ok) {
        throw new Error(url + " -> " + res.status);
      }
      return res.json();
    });
  }

  var numberFmt = new Intl.NumberFormat("es-AR");
  var words = null;
  var identity = null;

  function mmss(seconds) {
    var total = Math.max(0, Math.floor(seconds));
    var m = Math.floor(total / 60);
    var s = total % 60;
    return String(m) + ":" + String(s).padStart(2, "0");
  }

  function clockLabel() {
    var d = new Date();
    return "Actualizado " + d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
  }

  // ---- config ---------------------------------------------------------

  function renderConfig(cfg) {
    var name = cfg.product_name || "MELI - Counter Strike 1.6";
    /* The brand name belongs to the theme, which has already written
       it into both places. Overwriting it here from the API config
       made the header say one thing and the footer another, because
       the theme only reached one of them. The config still carries a
       product name for the page title and for native clients. */
    void name;
    document.title = cfg.landing_title || name;
    if (cfg.landing_tagline) {
      el.tagline.textContent = cfg.landing_tagline;
    }
    /* The domain, when there is one. A deployment running locally has
       nothing to say here, and "modo local" told a visitor about our
       setup rather than about anything they can use. */
    el.domain.textContent = "";
    el.domain.hidden = true;
  }

  function loadConfig() {
    return fetchJSON("/api/config").then(renderConfig, function () {
      // Neutral defaults are already in the HTML.
    });
  }

  // ---- servers --------------------------------------------------------

  function leagueFor(name) {
    var code = String(name || "").toUpperCase();
    // Case-insensitive on purpose: the room code is spelled by the
    // theme and the server name is spelled in the deployment's own
    // config. Two people typing the same name in different cases
    // should not produce a room with no server and a server with no
    // room, which is what an exact match did.
    var want = String(code || "").toLowerCase();
    for (var i = 0; i < LEAGUES.length; i++) {
      if (LEAGUES[i].code.toLowerCase() === want) {
        return LEAGUES[i];
      }
    }
    return null;
  }

  var SVG_NS = "http://www.w3.org/2000/svg";

  // The flag is an inline <use> of a symbol in index.html: the CSP forbids a
  // third-party image, and flag emoji do not render as flags on Windows.
  function flagFor(code) {
    var svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "flag");
    svg.setAttribute("viewBox", "0 0 24 16");
    svg.setAttribute("aria-hidden", "true");
    var use = document.createElementNS(SVG_NS, "use");
    use.setAttribute("href", "#flag-" + code);
    svg.appendChild(use);
    return svg;
  }

  function statusNode(state) {
    var node = text("span", "status", state.label);
    node.classList.add(state.className);
    return node;
  }

  function serverCard(league, server) {
    var card = text("article", "server");
    var top = text("div", "server-top");
    if (hasFlag(league.code)) {
      top.appendChild(flagFor(league.code));
    }
    var region = text("div", "server-id");
    region.appendChild(text("span", "league sticker-tag", league.code));
    region.appendChild(text("p", "server-region", league.region));
    top.appendChild(region);

    var slots = DEFAULT_SLOTS;
    if (!server) {
      card.classList.add("is-soon");
      top.appendChild(statusNode({ label: "próximamente", className: "down" }));
      card.appendChild(top);
      // Mirror the online card's body so a pending room reads as the same
      // card disabled, not an empty box: a muted map line and 0 / slots.
      card.appendChild(text("p", "server-map", "en breve"));
      var soonPlayers = text("p", "server-players");
      soonPlayers.appendChild(text("span", null, "0 / " + String(slots)));
      card.appendChild(soonPlayers);
      var soonPlay = text("button", "button button-primary server-play", "Jugar");
      soonPlay.type = "button";
      soonPlay.disabled = true;
      card.appendChild(soonPlay);
      return card;
    }

    if (server.maxplayers > 0) {
      slots = server.maxplayers;
    }
    if (server.status === "up") {
      top.appendChild(statusNode({ label: "online", className: "up" }));
    } else {
      card.classList.add("is-down");
      top.appendChild(statusNode({ label: "sin respuesta", className: "down" }));
    }
    card.appendChild(top);

    if (server.status === "up") {
      var mapLine = text("p", "server-map", server.map || "mapa desconocido");
      // timeleft is not in /api/servers yet: A2S_INFO does not carry it.
      // The moment the API sends seconds, the countdown lights up here.
      if (typeof server.timeleft === "number" && server.timeleft >= 0) {
        mapLine.appendChild(text("span", "map-timer", " · rota en " + mmss(server.timeleft)));
      }
      card.appendChild(mapLine);
      // ReHLDS reports players including bots; humans is the difference.
      var humans = Math.max(0, (server.players || 0) - (server.bots || 0));
      var players = text("p", "server-players");
      players.appendChild(text("span", null, String(humans) + " / " + String(slots)));
      if (server.bots > 0) {
        players.appendChild(text("small", null, "+" + String(server.bots) + " bots"));
      }
      card.appendChild(players);

      {
        var play = text("button", "button button-primary server-play", "Jugar");
        play.type = "button";
        play.addEventListener("click", function () {
          // /play/ inherits the site from here; it never asks again. A
          // mirrored card carries the server it actually plays on, so the
          // relay target is the server's name, not the flag on the card.
          storageSet(SITE_KEY, server.name || league.code);
          window.location.href = "/play/";
        });
        card.appendChild(play);
      }

      var connect = server.connect || server.addr;
      if (connect) {
        var row = text("div", "connect-row");
        row.appendChild(text("span", "connect", "Conectar desde native console"));
        var button = text("button", "copy", "Copiar");
        button.type = "button";
        button.title = "connect " + connect;
        button.setAttribute("aria-label", "Copiar connect " + connect);
        button.addEventListener("click", function () {
          copyText("connect " + connect, button);
        });
        row.appendChild(button);
        card.appendChild(row);
      }
    } else {
      card.appendChild(text("p", "server-meta", "No responde a A2S en este momento."));
    }
    return card;
  }

  function renderServers(servers) {
    var list = Array.isArray(servers) ? servers : [];
    var byCode = {};
    var extras = [];
    liveLeagues = {};
    list.forEach(function (server) {
      var league = leagueFor(server.name);
      if (league) {
        byCode[league.code] = server;
      } else {
        extras.push(server);
      }
    });

    el.grid.textContent = "";
    var humans = 0;
    var bots = 0;
    var slots = 0;

    /* A room shows its own server or it shows nothing.
     *
     * This used to mirror: one live server filled all four cards, and
     * every Jugar sent the player to the same place. That was a
     * product decision for a deployment with four names and one
     * match. For anyone else it is four buttons that lie, so a room
     * with no server of its own renders as soon.
     *
     * Set OPENSTRIKE_MIRROR_ROOMS to bring the old behaviour back if
     * a deployment really does want four views of one match.
     */
    var mirror = null;
    for (var m = 0; window.__openstrikeMirrorRooms && m < LEAGUES.length; m++) {
      var candidate = byCode[LEAGUES[m].code];
      if (candidate && candidate.status === "up") {
        mirror = candidate;
        break;
      }
    }

    LEAGUES.forEach(function (league) {
      var server = byCode[league.code];
      var own = server && server.status === "up";
      if (own) {
        liveLeagues[league.code] = true;
        humans += Math.max(0, (server.players || 0) - (server.bots || 0));
        bots += server.bots || 0;
        slots += server.maxplayers > 0 ? server.maxplayers : DEFAULT_SLOTS;
      }
      el.grid.appendChild(serverCard(league, own ? server : mirror));
    });

    extras.forEach(function (server) {
      var league = { code: server.name || "SRV", region: "extra" };
      if (server.status === "up") {
        slots += server.maxplayers > 0 ? server.maxplayers : DEFAULT_SLOTS;
        humans += Math.max(0, (server.players || 0) - (server.bots || 0));
        bots += server.bots || 0;
      }
      el.grid.appendChild(serverCard(league, server));
    });

    el.statOnline.textContent = numberFmt.format(humans) + " / " + numberFmt.format(slots);
    el.statBots.textContent = numberFmt.format(bots);
    el.statLeagues.textContent = String(LEAGUES.length);
    el.statUpdated.textContent = clockLabel();
    el.serversError.hidden = true;

    // liveLeagues is now known: a room with no live server of its own must
    // show its ranking tab disabled, so redraw the tabs here.
    renderRankingTabs();
  }

  function loadServers() {
    return fetchJSON("/api/servers").then(function (body) {
      renderServers(body.servers);
    }, function () {
      el.serversError.hidden = false;
    });
  }

  // ---- ranking --------------------------------------------------------

  var rankingData = null;
  var rankingSite = "GLOBAL";
  var liveLeagues = {};

  /* GLOBAL plus the deployment's own rooms.
   *
   * The tab list used to come out of ranking.json, which meant the
   * scores file decided the vocabulary of the page: rename a room in
   * the theme and the ranking still offered the old names, with no
   * way to reach the new ones. The rooms are the theme's everywhere
   * else, so they are the theme's here.
   *
   * A room with no scores yet still gets a tab. That is honest: the
   * season has not started and the copy says so. */
  function renderRankingTabs() {
    var sites = ["GLOBAL"];
    for (var i = 0; i < LEAGUES.length; i++) sites.push(LEAGUES[i].code);
    if (sites.indexOf(rankingSite) < 0) rankingSite = "GLOBAL";
    var tabs = el.rankingTabs;
    tabs.textContent = "";
    sites.forEach(function (site) {
      var isLive = site === "GLOBAL" || !!liveLeagues[site];
      var tab = text("button", "tab" + (site === rankingSite ? " active" : "") + (isLive ? "" : " disabled"), site);
      tab.type = "button";
      tab.setAttribute("role", "tab");
      if (!isLive) {
        tab.disabled = true;
        tab.setAttribute("aria-disabled", "true");
      } else {
        tab.setAttribute("aria-selected", site === rankingSite ? "true" : "false");
        tab.addEventListener("click", function () {
          if (rankingSite === site) return;
          rankingSite = site;
          renderRankingTabs();
          renderRankingRows();
        });
      }
      tabs.appendChild(tab);
    });
  }

  function rankingRows(site) {
    var data = rankingData;
    if (!data) return [];
    if (site === "GLOBAL") return Array.isArray(data.global) ? data.global : [];
    return (data.per_site && data.per_site[site]) || [];
  }

  var RANKING_ROWS = 10;

  /* Nobody has played yet. The table shows its 15 positions with the
     numbers and nothing else, because inventing names to fill it would
     teach a first visitor a leaderboard that is not there. The error
     line is for a failed fetch only. */
  function renderEmptyRanking() {
    for (var i = 1; i <= RANKING_ROWS; i++) {
      var row = text("tr", "empty");
      var rankCell = text("td", "rank");
      rankCell.appendChild(text("span", "rank-badge", String(i)));
      row.appendChild(rankCell);
      row.appendChild(text("td", "nick", "Libre"));
      for (var c = 0; c < 5; c++) row.appendChild(text("td", "num", "—"));
      el.rankingBody.appendChild(row);
    }
  }

  function renderRankingRows() {
    var players = rankingRows(rankingSite);
    el.rankingBody.textContent = "";
    if (players.length === 0) {
      renderEmptyRanking();
      el.rankingError.hidden = true;
      return;
    }
    players.forEach(function (player, index) {
      var row = text("tr", index === 0 ? "top1" : null);
      // The leader badge is a sticker accent. It has to live in a span:
      // giving a <td> display:inline-block drops it out of the table layout.
      var rankCell = text("td", "rank");
      rankCell.appendChild(text("span", "rank-badge", String(player.rank || index + 1)));
      row.appendChild(rankCell);
      row.appendChild(text("td", "nick", player.nick || "—"));
      row.appendChild(text("td", "num", numberFmt.format(player.points || 0)));
      row.appendChild(text("td", "num", numberFmt.format(player.matches || 0)));
      row.appendChild(text("td", "num", numberFmt.format(player.kills || 0)));
      row.appendChild(text("td", "num", numberFmt.format(player.deaths || 0)));
      row.appendChild(text("td", "num", player.kd || "—"));
      el.rankingBody.appendChild(row);
    });
    el.rankingError.hidden = true;
  }

  function loadRanking() {
    return fetchJSON("/ranking.json").then(function (body) {
      rankingData = body;
      // A dash, not a zero: no match has been counted yet, and a zero
      // would read as a measurement.
      if (el.statMatches) {
        el.statMatches.textContent =
          typeof body.matches_played === "number"
            ? numberFmt.format(body.matches_played) : "—";
      }
      // Which tab is selected is settled in renderRankingTabs, against
      // the theme's rooms. The scores file does not get a vote.
      renderRankingTabs();
      renderRankingRows();
    }, function () {
      el.rankingError.hidden = false;
    });
  }

  // ---- wiring ---------------------------------------------------------

  function wireIdentity() {
    identity = currentIdentity();
    renderIdentity(identity);

    el.nick.addEventListener("input", function () {
      var value = cleanNick(el.nick.value);
      if (value) {
        storageSet(NICK_KEY, value);
        storageSet(NICK_CUSTOM_KEY, "1");
        el.idmenuAvatar.textContent = avatarLetter(value);
        el.idmenuNick.textContent = value + " " + identity.tag;
      }
    });

    el.idmenuBtn.addEventListener("click", function () {
      var open = el.idmenu.classList.toggle("open");
      el.idmenuPanel.hidden = !open;
      el.idmenuBtn.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) {
        el.nick.focus();
      }
    });

    document.addEventListener("click", function (ev) {
      if (!el.idmenu.contains(ev.target)) {
        el.idmenu.classList.remove("open");
        el.idmenuPanel.hidden = true;
        el.idmenuBtn.setAttribute("aria-expanded", "false");
      }
    });

    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && !el.idmenuPanel.hidden) {
        el.idmenu.classList.remove("open");
        el.idmenuPanel.hidden = true;
        el.idmenuBtn.setAttribute("aria-expanded", "false");
        el.idmenuBtn.focus();
      }
    });

    // A new token means a new nick, a new tag and a new ban signal: that is
    // why there is no "shuffle nick" button. Choosing a nick is free.
    el.reset.addEventListener("click", function () {
      storageRemove(ID_KEY);
      storageRemove(NICK_KEY);
      storageRemove(NICK_CUSTOM_KEY);
      storageRemove(TAG_KEY);
      identity = currentIdentity();
      renderIdentity(identity);
    });
  }

  function refreshAll() {
    loadServers();
  }

  // Aggregate, cookieless usage counts from the server. Optional: if the
  // endpoint is missing (older backend) the three tiles just stay at the dash.
  function loadMetrics() {
    if (!el.statPlaying && !el.statActive && !el.statVisits) {
      return;
    }
    return fetchJSON("/api/metrics").then(function (m) {
      if (el.statPlaying) { el.statPlaying.textContent = numberFmt.format(m.playing || 0); }
      if (el.statActive) { el.statActive.textContent = numberFmt.format(m.active || 0); }
      if (el.statVisits) { el.statVisits.textContent = numberFmt.format(m.visits_today || 0); }
    }, function () { /* metrics are best-effort */ });
  }

  function loadWords() {
    return fetch(WORDS_URL, { headers: { Accept: "text/plain" } }).then(function (res) {
      if (!res.ok) {
        throw new Error(WORDS_URL + " -> " + res.status);
      }
      return res.text();
    }).then(function (body) {
      var parsed = parseWords(body);
      if (!parsed) {
        throw new Error("wordlist short or malformed");
      }
      words = parsed;
      identity = currentIdentity();
      renderIdentity(identity);
    }, function () {
      // No wordlist: the player still has an identity and can type a nick.
      if (identity && !identity.nick) {
        identity.nick = "jugador";
        renderIdentity(identity);
      }
    });
  }

  /* The theme resolves asynchronously in a module, and this is a
   * classic script: neither can count on running first. So the module
   * leaves the validated rooms where this can find them AND fires an
   * event, and this takes whichever arrives. Without both, whoever
   * loses the race renders an empty grid.
   *
   * The rooms are already validated by the time they get here: codes
   * match a short token and labels are plain strings. This file still
   * puts them in with textContent, because the next person to read it
   * should not have to go and check that.
   */
  function withRooms(fn) {
    if (window.__openstrikeSites) {
      fn(window.__openstrikeSites);
      return;
    }
    document.addEventListener("openstrike:sites", function (e) {
      fn(e.detail);
    }, { once: true });
  }

  function wire() {
    wireIdentity();
    loadWords();
    loadConfig();
    loadRanking();

    withRooms(function (sites) {
      LEAGUES = Object.keys(sites).map(function (code) {
        return { code: code, region: sites[code] };
      });
      if (el.statLeagues) {
        el.statLeagues.textContent = String(LEAGUES.length);
      }
      // The ranking tabs are built from LEAGUES, and the scores may
      // have arrived before the rooms did. Redraw either way.
      renderRankingTabs();
      renderRankingRows();
      refreshAll();
    });

    loadMetrics();
    // Usage counters change slowly and the endpoint is cheap: poll it
    // every 15 s, far less often than the 1 s A2S server sweep.
    window.setInterval(function () {
      if (!document.hidden) { loadMetrics(); }
    }, 15000);

    // One second, and only while the tab is visible: a hidden tab polling
    // the A2S sweep buys nobody anything and costs the game servers UDP.
    window.setInterval(function () {
      if (!document.hidden) {
        refreshAll();
      }
    }, REFRESH_MS);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) {
        refreshAll();
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", wire);
  } else {
    wire();
  }
})();
