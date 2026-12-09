/* Reads the match state out of the client module's memory. Pure: it is
 * handed bytes and addresses and returns plain data.
 *
 * The game client keeps the scoreboard in three global arrays, filled
 * from the server's ScoreInfo, TeamInfo, TeamScore and ScoreAttrib
 * messages (cl_dll/hud/scoreboard.cpp, cl_dll/health.cpp). The wasm
 * build exports all three, so the page can read exactly what the
 * in-engine scoreboard would have drawn. Nothing here is information
 * the player's own client was not already sent.
 *
 * The offsets are the wasm32 layout of the structs in cl_dll/hud.h and
 * engine/cdll_int.h at the pinned client commit. They were taken from
 * the compiler (clang -fdump-record-layouts), not counted by hand. A
 * client rebuild from a different commit can move them; plausible()
 * is what notices.
 */

export const LAYOUT = Object.freeze({
  maxPlayers: 64,
  maxTeams: 64,
  // extra_player_info_t
  extra: Object.freeze({
    size: 120, frags: 0, deaths: 2, teamname: 46, teamnameLen: 16,
    dead: 62, account: 112
  }),
  // hud_player_info_t. 32 bytes: the trailing uint64 aligns to 8.
  info: Object.freeze({ size: 32, name: 0, ping: 4, thisplayer: 6 }),
  // team_info_t
  team: Object.freeze({ size: 40, name: 0, nameLen: 16, frags: 16 })
});

const NAME_MAX = 32;
const decoder = new TextDecoder("utf-8", { fatal: false });

function cstring(bytes, addr, max) {
  if (addr <= 0 || addr >= bytes.length) return "";
  let end = addr;
  const limit = Math.min(bytes.length, addr + max);
  while (end < limit && bytes[end] !== 0) end++;
  return decoder.decode(bytes.subarray(addr, end));
}

/* The name a player is shown by.
 *
 * Our own clients join as "nick #TAG": the tag tells two players with
 * the same nick apart on the server, and it is an internal handle, not
 * something to print. The engine stores the hash as U+FF03 because a
 * plain one starts a localisation token in a GoldSrc name. Only that
 * exact trailing shape is removed, so a player who typed a hash into
 * their own nick keeps it. */
const TAG = /\s[#\uFF03][A-Z0-9]{6}$/;
export function displayName(name) {
  const shown = name.replace(TAG, "");
  return shown === "" ? name : shown;
}

function i16(view, addr) { return view.getInt16(addr, true); }
function i32(view, addr) { return view.getInt32(addr, true); }
function u32(view, addr) { return view.getUint32(addr, true); }

function side(teamname) {
  const name = teamname.toUpperCase();
  if (name === "CT") return "ct";
  if (name === "TERRORIST") return "t";
  return "spec";
}

function emptyTeam() {
  return { score: null, alive: 0, players: [] };
}

/* Most kills first, then fewest deaths, then name, so the order does
   not shuffle between two reads of the same state. */
function byScore(a, b) {
  return (b.kills - a.kills) || (a.deaths - b.deaths) ||
         (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
}

/**
 * @param {Uint8Array} bytes  the engine's whole linear memory
 * @param {{extra: number, info: number, teams: number}} addrs
 *   absolute addresses of g_PlayerExtraInfo, g_PlayerInfoList, g_TeamInfo
 * @returns {null | {ct: object, t: object, spectators: string[], self: null|{team: string, dead: boolean}}}
 *   null when the addresses do not fit in memory.
 */
export function decodeScoreboard(bytes, addrs) {
  if (!bytes || !addrs) return null;
  const L = LAYOUT;
  const slots = L.maxPlayers + 1;
  for (const [addr, size] of [
    [addrs.extra, slots * L.extra.size],
    [addrs.info, slots * L.info.size],
    [addrs.teams, (L.maxTeams + 1) * L.team.size]
  ]) {
    if (!Number.isInteger(addr) || addr <= 0 || addr + size > bytes.length) return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const out = { ct: emptyTeam(), t: emptyTeam(), spectators: [], self: null };

  for (let i = 1; i < L.maxPlayers; i++) {
    const info = addrs.info + i * L.info.size;
    const raw = cstring(bytes, u32(view, info + L.info.name), NAME_MAX);
    if (raw === "") continue;
    const name = displayName(raw);

    const extra = addrs.extra + i * L.extra.size;
    const team = side(cstring(bytes, extra + L.extra.teamname, L.extra.teamnameLen));
    const isSelf = bytes[info + L.info.thisplayer] !== 0;

    if (team === "spec") {
      out.spectators.push(name);
      if (isSelf) out.self = { team: "spec", dead: true };
      continue;
    }

    const account = i32(view, extra + L.extra.account);
    const dead = bytes[extra + L.extra.dead] !== 0;
    out[team].players.push({
      name,
      kills: i16(view, extra + L.extra.frags),
      deaths: i16(view, extra + L.extra.deaths),
      ping: i16(view, info + L.info.ping),
      // The server only sends an account for players this client is
      // allowed to see (team-mates). -1 is "not told", never zero.
      money: account >= 0 ? account : null,
      dead,
      self: isSelf
    });
    if (!dead) out[team].alive++;
    if (isSelf) out.self = { team, dead };
  }

  for (let j = 0; j <= L.maxTeams; j++) {
    const base = addrs.teams + j * L.team.size;
    const team = side(cstring(bytes, base + L.team.name, L.team.nameLen));
    if (team === "spec") continue;
    out[team].score = i16(view, base + L.team.frags);
  }

  out.ct.players.sort(byScore);
  out.t.players.sort(byScore);
  return out;
}

/**
 * Whether a decoded board looks like a real match rather than a
 * misread. A wrong offset does not throw, it produces nonsense: a
 * ping of 20000, a score of -3. The overlay shows nothing rather than
 * that, and the engine's own scoreboard stays on Tab.
 */
export function plausible(board) {
  if (!board) return false;
  const rows = [...board.ct.players, ...board.t.players];
  if (rows.length + board.spectators.length === 0) return false;
  for (const r of rows) {
    if (r.ping < 0 || r.ping > 5000) return false;
    if (r.deaths < 0 || r.kills < -100) return false;
    if (r.money !== null && r.money > 100000) return false;
  }
  for (const team of [board.ct, board.t]) {
    if (team.score !== null && (team.score < 0 || team.score > 10000)) return false;
  }
  return true;
}
