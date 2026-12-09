/* MELI - overlay DOM.
 *
 * Builds the whole overlay once and updates it from a model. Nothing here
 * talks to the engine or the network.
 *
 * Hard rule, same as the landing: every string that comes from the game or
 * from config is written with textContent. There is no innerHTML in this
 * file and a gate fails the build if one appears, because player names are
 * attacker-controlled. */
(function (global) {
  "use strict";

  var SVG = "http://www.w3.org/2000/svg";

  // Feather-style 24x24 stroke paths, inlined because the CSP forbids a
  // third-party image and an <img> would need a round trip anyway.
  var ICONS = {
    shrink: ["M8 3v5H3", "M16 3v5h5", "M8 21v-5H3", "M16 21v-5h5"],
    expand: ["M3 8V3h5", "M21 8V3h-5", "M3 16v5h5", "M21 16v5h-5"],
    volume: ["M11 5 6 9H2v6h4l5 4V5Z", "M15.5 8.5a5 5 0 0 1 0 7"],
    muted: ["M11 5 6 9H2v6h4l5 4V5Z", "M22 9l-6 6", "M16 9l6 6"],
    menu: ["M3 6h18", "M3 12h18", "M3 18h18"],
    play: ["M7 4v16l13-8z"],
    invite: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2",
             "M9 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8", "M19 8v6", "M22 11h-6"],
    options: ["M4 6h10", "M18 6h2", "M4 12h2", "M10 12h10", "M4 18h10",
              "M18 18h2", "M14 4v4", "M6 10v4", "M14 16v4"],
    keys: ["M2 6h20v12H2z", "M6 10h.01", "M10 10h.01", "M14 10h.01",
           "M18 10h.01", "M7 14h10"],
    leave: ["M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4", "M16 17l5-5-5-5",
            "M21 12H9"]
  };

  function icon(name) {
    var svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    (ICONS[name] || []).forEach(function (d) {
      var path = document.createElementNS(SVG, "path");
      path.setAttribute("d", d);
      svg.appendChild(path);
    });
    return svg;
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  /* Every control is out of the tab order on purpose: a focused button
     eats WASD. Clicks still reach it, and the click handler blurs it. */
  function button(cls, label) {
    var b = el("button", cls);
    b.type = "button";
    b.tabIndex = -1;
    if (label) b.setAttribute("aria-label", label);
    return b;
  }

  function iconButton(name, label) {
    var b = button("ov-icon", label);
    b.appendChild(icon(name));
    b.title = label;
    return b;
  }

  function tile(name, label) {
    var b = button("ov-tile");
    b.appendChild(icon(name));
    b.appendChild(el("span", null, label));
    return b;
  }

  function side(cls, id, label) {
    var box = el("div", "ov-side");
    box.id = id;
    var small = el("small", null, label);
    var value = el("span", null, "-");
    value.setAttribute("data-value", "1");
    box.appendChild(small);
    box.appendChild(value);
    return { box: box, value: value };
  }

  function build() {
    var root = el("div");
    root.id = "ov";
    root.hidden = true;

    // --- top bar
    var bar = el("div");
    bar.id = "ov-bar";
    var btnFull = iconButton("expand", "Pantalla completa");
    var btnMute = iconButton("volume", "Silenciar");
    var btnMenu = iconButton("menu", "Menú");
    bar.appendChild(btnFull);
    bar.appendChild(btnMute);
    bar.appendChild(btnMenu);

    var chip = el("div");
    chip.id = "ov-chip";
    var ct = side("ov-side", "ov-ct", "CT");
    var mid = el("div");
    mid.id = "ov-mid";
    var map = el("div", null, "…");
    map.id = "ov-map";
    var clock = el("div", null, "--:--");
    clock.id = "ov-clock";
    mid.appendChild(map);
    mid.appendChild(clock);
    var t = side("ov-side", "ov-t", "T");
    chip.appendChild(ct.box);
    chip.appendChild(mid);
    chip.appendChild(t.box);

    root.appendChild(bar);
    root.appendChild(chip);

    // --- pause sheet
    var sheet = el("div", "ov-sheet");
    sheet.hidden = true;
    var card = el("div", "ov-card");

    var brand = el("div", "ov-brand");
    // The sticker is the one piece of the product's face in here. Which
    // one it is follows the team, picked at open time.
    var sticker = document.createElement("img");
    sticker.className = "ov-sticker";
    sticker.alt = "";
    sticker.width = 640;
    sticker.height = 427;
    var brandName = el("strong", null, "");
    var brandServer = el("div", "ov-kicker", "PAUSA");
    brand.appendChild(sticker);
    brand.appendChild(brandName);
    brand.appendChild(brandServer);

    var resume = button("ov-primary");
    resume.appendChild(icon("play"));
    resume.appendChild(el("span", null, " Volver al juego"));

    var grid = el("div", "ov-grid");
    var tInvite = tile("invite", "Invitar");
    var tOptions = tile("options", "Opciones");
    var tKeys = tile("keys", "Controles");
    var tFull = tile("expand", "Pantalla completa");
    grid.appendChild(tInvite);
    grid.appendChild(tOptions);
    grid.appendChild(tKeys);
    grid.appendChild(tFull);

    var me = el("div", "ov-me");
    var meBody = el("div");
    var meLine = el("div");
    var meName = el("span", "ov-me-name", "");
    var meTag = el("span", "ov-me-tag", "");
    meLine.appendChild(meName);
    meLine.appendChild(meTag);
    meBody.appendChild(meLine);
    meBody.appendChild(el("div", "ov-me-sub", "Sin cuenta. Esta identidad vive en tu navegador."));
    me.appendChild(meBody);

    var leave = button("ov-quiet");
    leave.appendChild(el("span", null, "Salir del servidor"));

    var note = el("p", "ov-note", "");
    note.hidden = true;

    card.appendChild(brand);
    card.appendChild(el("div", "ov-rule"));
    card.appendChild(resume);
    card.appendChild(grid);
    card.appendChild(me);
    card.appendChild(leave);
    card.appendChild(note);
    sheet.appendChild(card);
    root.appendChild(sheet);

    // --- options sheet
    var optSheet = el("div", "ov-sheet");
    optSheet.hidden = true;
    var optCard = el("div", "ov-card");
    var optBack = button("ov-back");
    optBack.textContent = "← Volver";
    var volField = el("div", "ov-field");
    var volLabel = el("label");
    volLabel.appendChild(el("span", null, "Volumen"));
    var volValue = el("span", null, "80%");
    volLabel.appendChild(volValue);
    var volInput = document.createElement("input");
    volInput.type = "range";
    volInput.min = "0";
    volInput.max = "100";
    volInput.step = "5";
    volInput.tabIndex = -1;
    volField.appendChild(volLabel);
    volField.appendChild(volInput);

    var sensField = el("div", "ov-field");
    var sensLabel = el("label");
    sensLabel.appendChild(el("span", null, "Sensibilidad del mouse"));
    var sensValue = el("span", null, "2.5");
    sensLabel.appendChild(sensValue);
    var sensInput = document.createElement("input");
    sensInput.type = "range";
    sensInput.min = "1";
    sensInput.max = "20";
    sensInput.step = "1";
    sensInput.tabIndex = -1;
    sensField.appendChild(sensLabel);
    sensField.appendChild(sensInput);

    var hudField = el("div", "ov-field");
    var hudLabel = el("label");
    hudLabel.appendChild(el("span", null, "Tamaño del HUD y el radar"));
    var hudValue = el("span", null, "130%");
    hudLabel.appendChild(hudValue);
    var hudInput = document.createElement("input");
    hudInput.type = "range";
    hudInput.min = "80";
    hudInput.max = "200";
    hudInput.step = "10";
    hudInput.tabIndex = -1;
    hudField.appendChild(hudLabel);
    hudField.appendChild(hudInput);

    // --- voice anonymizer: distort the mic for anonymity
    var voiceField = el("div", "ov-field");
    var voiceHead = el("label", "ov-check");
    var voiceToggle = document.createElement("input");
    voiceToggle.type = "checkbox";
    voiceToggle.tabIndex = -1;
    voiceHead.appendChild(voiceToggle);
    voiceHead.appendChild(el("span", null, "Distorsionar mi voz"));
    voiceField.appendChild(voiceHead);
    var voicePresetRow = el("div", "ov-presets");
    var voicePresets = {};
    [["grave", "Grave"], ["agudo", "Agudo"], ["robot", "Robot"]].forEach(function (p) {
      var b = button("ov-preset");
      b.textContent = p[1];
      b.tabIndex = -1;
      voicePresets[p[0]] = b;
      voicePresetRow.appendChild(b);
    });
    voiceField.appendChild(voicePresetRow);
    var voiceIntLabel = el("label");
    voiceIntLabel.appendChild(el("span", null, "Intensidad"));
    var voiceIntValue = el("span", null, "3");
    voiceIntLabel.appendChild(voiceIntValue);
    var voiceIntensity = document.createElement("input");
    voiceIntensity.type = "range";
    voiceIntensity.min = "1";
    voiceIntensity.max = "5";
    voiceIntensity.step = "1";
    voiceIntensity.tabIndex = -1;
    voiceField.appendChild(voiceIntLabel);
    voiceField.appendChild(voiceIntensity);

    optCard.appendChild(optBack);
    optCard.appendChild(el("strong", null, "Opciones"));
    optCard.appendChild(volField);
    optCard.appendChild(sensField);
    optCard.appendChild(hudField);
    optCard.appendChild(voiceField);
    optCard.appendChild(el("p", "ov-note",
      "Volumen y sensibilidad se aplican al instante. El tamaño del HUD "
      + "lo fija el engine al arrancar, así que toma efecto al recargar."));
    optSheet.appendChild(optCard);
    root.appendChild(optSheet);

    // --- controls sheet
    var keySheet = el("div", "ov-sheet");
    keySheet.hidden = true;
    var keyCard = el("div", "ov-card");
    var keyBack = button("ov-back");
    keyBack.textContent = "← Volver";
    keyCard.appendChild(keyBack);
    keyCard.appendChild(el("strong", null, "Controles"));
    // Filled at attach from the same table the overlay binds into the
    // engine, so the panel cannot claim a key that is not bound.
    var keys = el("dl", "ov-keys");
    keyCard.appendChild(keys);
    keySheet.appendChild(keyCard);
    root.appendChild(keySheet);

    return {
      root: root,
      chip: chip, map: map, clock: clock, ct: ct.value, t: t.value,
      btnFull: btnFull, btnMute: btnMute, btnMenu: btnMenu,
      sheet: sheet, resume: resume, leave: leave, note: note,
      sticker: sticker,
      brandName: brandName, brandServer: brandServer,
      meName: meName, meTag: meTag,
      tInvite: tInvite, tOptions: tOptions, tKeys: tKeys, tFull: tFull,
      optSheet: optSheet, optBack: optBack,
      volInput: volInput, volValue: volValue,
      hudInput: hudInput, hudValue: hudValue,
      voiceToggle: voiceToggle, voicePresets: voicePresets,
      voiceIntensity: voiceIntensity, voiceIntValue: voiceIntValue,
      sensInput: sensInput, sensValue: sensValue,
      keySheet: keySheet, keyBack: keyBack, keys: keys
    };
  }

  function mmss(seconds) {
    if (typeof seconds !== "number" || !isFinite(seconds) || seconds < 0) {
      return null;
    }
    var m = Math.floor(seconds / 60);
    var s = Math.floor(seconds % 60);
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
  }

  /* Renders the model. Anything the model does not know is rendered as a
     dash, never as a zero: a zero score and an unknown score look the same
     to a reader and only one of them is true. */
  function update(ui, model, stale) {
    ui.map.textContent = model.map || "sin mapa";
    var clock = mmss(model.timeLeft);
    if (clock) {
      ui.clock.textContent = clock;
    } else if (model.players !== null && model.maxPlayers !== null) {
      ui.clock.textContent = model.players + " / " + model.maxPlayers;
    } else {
      ui.clock.textContent = "--:--";
    }
    var match = model.match;
    if (match) {
      // Players still standing, CT on the left and T on the right like
      // the scores beside them. It counts down as the round goes.
      ui.clock.textContent = match.ct.alive + " / " + match.t.alive;
      ui.ct.textContent = match.ct.score === null ? "-" : String(match.ct.score);
      ui.t.textContent = match.t.score === null ? "-" : String(match.t.score);
    } else {
      ui.ct.textContent = model.score ? String(model.score.ct) : "-";
      ui.t.textContent = model.score ? String(model.score.t) : "-";
    }
    ui.chip.classList.toggle("stale", !!stale);
    if (model.self) {
      ui.meName.textContent = model.self.name;
      ui.meTag.textContent = model.self.tag;
    }
  }

  function setIcon(btn, name) {
    while (btn.firstChild) btn.removeChild(btn.firstChild);
    btn.appendChild(icon(name));
  }

  global.MeliOverlayRender = {
    build: build, update: update, setIcon: setIcon, mmss: mmss
  };
})(typeof window !== "undefined" ? window : globalThis);
