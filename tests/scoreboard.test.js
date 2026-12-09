import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeScoreboard, plausible, displayName, LAYOUT } from "../src/core/scoreboard/decode.js";

/* Builds a block of memory laid out the way the client lays it out,
 * so the decoder is tested against the layout and not against itself:
 * the writer below takes offsets from hud.h by name. */
const ADDR = { extra: 0x1000, info: 0x4000, teams: 0x6000 };
const STRINGS = 0x8000;

function memory() {
  const bytes = new Uint8Array(0x10000);
  const view = new DataView(bytes.buffer);
  let nextString = STRINGS;
  const put = (addr, text) => { const raw = new TextEncoder().encode(text); bytes.set(raw, addr); bytes[addr + raw.length] = 0; };

  // The client marks unknown accounts with -1 at InitHUDData.
  for (let i = 0; i <= LAYOUT.maxPlayers; i++) {
    view.setInt32(ADDR.extra + i * LAYOUT.extra.size + LAYOUT.extra.account, -1, true);
  }
  return {
    bytes,
    player(i, p) {
      const info = ADDR.info + i * LAYOUT.info.size;
      const extra = ADDR.extra + i * LAYOUT.extra.size;
      if (p.name !== undefined) {
        put(nextString, p.name);
        view.setUint32(info, nextString, true);
        nextString += 64;
      }
      view.setInt16(info + 4, p.ping || 0, true);
      bytes[info + 6] = p.self ? 1 : 0;
      view.setInt16(extra + 0, p.kills || 0, true);
      view.setInt16(extra + 2, p.deaths || 0, true);
      put(extra + 46, p.team || "");
      bytes[extra + 62] = p.dead ? 1 : 0;
      if (p.money !== undefined) view.setInt32(extra + 112, p.money, true);
    },
    team(j, name, score) {
      const base = ADDR.teams + j * LAYOUT.team.size;
      put(base, name);
      view.setInt16(base + 16, score, true);
    }
  };
}

test("a match decodes into two teams, scores, and who is alive", () => {
  const m = memory();
  m.player(1, { name: "ana", team: "CT", kills: 3, deaths: 1, ping: 12, money: 800, self: true });
  m.player(2, { name: "bruno", team: "CT", kills: 7, deaths: 2, ping: 30, dead: true });
  m.player(5, { name: "caro", team: "TERRORIST", kills: 5, deaths: 5, ping: 8 });
  m.player(9, { name: "mirón", team: "SPECTATOR" });
  m.team(1, "TERRORIST", 3);
  m.team(2, "CT", 4);

  const board = decodeScoreboard(m.bytes, ADDR);
  assert.equal(board.ct.score, 4);
  assert.equal(board.t.score, 3);
  assert.deepEqual(board.ct.players.map((p) => p.name), ["bruno", "ana"]);
  assert.equal(board.ct.alive, 1);
  assert.equal(board.t.alive, 1);
  assert.deepEqual(board.spectators, ["mirón"]);
  assert.deepEqual(board.self, { team: "ct", dead: false });
  assert.ok(plausible(board));

  const ana = board.ct.players.find((p) => p.name === "ana");
  assert.deepEqual(ana, { name: "ana", kills: 3, deaths: 1, ping: 12, money: 800, dead: false, self: true });
});

test("money the server did not send is null, never zero", () => {
  const m = memory();
  m.player(1, { name: "rival", team: "TERRORIST" });
  m.player(2, { name: "pobre", team: "CT", money: 0 });
  const board = decodeScoreboard(m.bytes, ADDR);
  assert.equal(board.t.players[0].money, null);
  assert.equal(board.ct.players[0].money, 0);
});

test("a slot with no name is not a player", () => {
  const m = memory();
  m.player(3, { team: "CT", kills: 9 });          // stale stats, nobody there
  m.player(4, { name: "", team: "CT" });
  const board = decodeScoreboard(m.bytes, ADDR);
  assert.equal(board.ct.players.length, 0);
  assert.equal(plausible(board), false, "an empty board is not worth showing");
});

test("a team with no score message yet has a null score", () => {
  const m = memory();
  m.player(1, { name: "ana", team: "CT" });
  const board = decodeScoreboard(m.bytes, ADDR);
  assert.equal(board.ct.score, null);
  assert.equal(board.t.score, null);
});

test("names are cut at the engine's limit and never run off the end", () => {
  const m = memory();
  m.player(1, { name: "x".repeat(60), team: "CT" });
  const board = decodeScoreboard(m.bytes, ADDR);
  assert.equal(board.ct.players[0].name.length, 32);

  // A name pointer aimed past the end of memory is a blank, not a throw.
  const view = new DataView(m.bytes.buffer);
  view.setUint32(ADDR.info + 2 * LAYOUT.info.size, 0xfffffff0, true);
  assert.doesNotThrow(() => decodeScoreboard(m.bytes, ADDR));
});

test("addresses that do not fit in memory give null", () => {
  const m = memory();
  for (const bad of [
    null, {}, { ...ADDR, extra: 0 }, { ...ADDR, info: -4 },
    { ...ADDR, teams: m.bytes.length - 8 }, { ...ADDR, extra: 1.5 }
  ]) {
    assert.equal(decodeScoreboard(m.bytes, bad), null);
  }
  assert.equal(decodeScoreboard(null, ADDR), null);
});

test("a misread board is rejected instead of shown", () => {
  const m = memory();
  m.player(1, { name: "ana", team: "CT", ping: 20000 });
  assert.equal(plausible(decodeScoreboard(m.bytes, ADDR)), false);

  const n = memory();
  n.player(1, { name: "ana", team: "CT" });
  n.team(1, "CT", -3);
  assert.equal(plausible(decodeScoreboard(n.bytes, ADDR)), false);
  assert.equal(plausible(null), false);
});

test("the internal tag is not shown, and nothing else is cut", () => {
  assert.equal(displayName("moderno-oso \uFF03MGWD2V"), "moderno-oso");
  assert.equal(displayName("moderno-oso #MGWD2V"), "moderno-oso");
  // Not our shape: left alone.
  for (const kept of ["c#sharp", "team #1", "ana #abc123", "x #TOOLONG7", "#MGWD2V", "KBAC"]) {
    assert.equal(displayName(kept), kept);
  }
  const m = memory();
  m.player(1, { name: "ana \uFF03AB12CD", team: "CT" });
  m.player(2, { name: "mira \uFF03ZZ99ZZ", team: "SPECTATOR" });
  const board = decodeScoreboard(m.bytes, ADDR);
  assert.equal(board.ct.players[0].name, "ana");
  assert.deepEqual(board.spectators, ["mira"]);
});
