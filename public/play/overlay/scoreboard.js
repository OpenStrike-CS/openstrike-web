/* Overlay scoreboard: the panel Tab opens.
 *
 * DOM only. It is handed a match (see src/core/scoreboard/decode.js)
 * and draws it. Every string that came from the game goes in through
 * textContent: player names are whatever a stranger typed. */
(function (global) {
  "use strict";

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function team(cls, label) {
    var box = el("div", "sb-team " + cls);
    var title = el("div", "sb-title");
    var name = el("b", null, label);
    var count = el("span");
    var score = el("em", null, "-");
    title.appendChild(name); title.appendChild(count); title.appendChild(score);
    var cols = el("div", "sb-row sb-cols");
    ["Jugador", "", "Dinero", "K", "M", "Ping"].forEach(function (c) {
      cols.appendChild(el("span", null, c));
    });
    var rows = el("div");
    box.appendChild(title); box.appendChild(cols); box.appendChild(rows);
    return { box: box, count: count, score: score, rows: rows };
  }

  function build() {
    var root = el("div");
    root.id = "ov-score";
    root.hidden = true;

    var head = el("div", "sb-head");
    var logo = document.createElement("img");
    logo.alt = "";
    logo.hidden = true;
    var title = el("strong");
    head.appendChild(logo); head.appendChild(title);

    var teams = el("div", "sb-teams");
    var ct = team("sb-ct", "Antiterroristas");
    var t = team("sb-t", "Terroristas");
    teams.appendChild(ct.box); teams.appendChild(t.box);

    var foot = el("div", "sb-foot");
    root.appendChild(head); root.appendChild(teams); root.appendChild(foot);
    return { root: root, logo: logo, title: title, ct: ct, t: t, foot: foot };
  }

  function row(p) {
    var r = el("div", "sb-row" + (p.dead ? " sb-dead" : "") + (p.self ? " sb-self" : ""));
    r.appendChild(el("span", null, p.name));
    r.appendChild(el("span", "sb-state", p.dead ? "MUERTO" : ""));
    r.appendChild(el("span", "sb-money", p.money === null ? "" : "$" + p.money));
    r.appendChild(el("span", null, String(p.kills)));
    r.appendChild(el("span", null, String(p.deaths)));
    r.appendChild(el("span", null, String(p.ping)));
    return r;
  }

  function fill(side, data) {
    var n = data.players.length;
    side.count.textContent = n + (n === 1 ? " jugador" : " jugadores");
    side.score.textContent = data.score === null ? "-" : String(data.score);
    while (side.rows.firstChild) side.rows.removeChild(side.rows.firstChild);
    for (var i = 0; i < n; i++) side.rows.appendChild(row(data.players[i]));
  }

  /* header: {name, server, logo} from the theme and the server poll. */
  function update(ui, match, header) {
    if (!match) return;
    var parts = [];
    if (header && header.server) parts.push(header.server);
    if (header && header.name && header.name !== header.server) parts.push(header.name);
    ui.title.textContent = parts.join(" · ");
    if (header && header.logo) {
      if (ui.logo.getAttribute("src") !== header.logo) ui.logo.src = header.logo;
      ui.logo.hidden = false;
    } else {
      ui.logo.hidden = true;
    }
    fill(ui.ct, match.ct);
    fill(ui.t, match.t);
    ui.foot.hidden = match.spectators.length === 0;
    ui.foot.textContent = "Espectadores: " + match.spectators.join(", ");
  }

  global.MeliOverlayScoreboard = { build: build, update: update };
})(typeof window !== "undefined" ? window : globalThis);
