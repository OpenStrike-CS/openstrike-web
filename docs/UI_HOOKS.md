# Replacing a piece of the game's UI

The game draws its own HUD, scoreboard and menus inside the canvas. This
page explains how to replace one of them with HTML, using the scoreboard
(the panel Tab opens) as the worked example. Every step below exists in
the code and you can read it next to this text.

## What you can and cannot do from the page

The engine is `xash.wasm`. It loads the game client
(`client_emscripten_wasm32.so`) as a second wasm module. Both share one
block of memory, and the page can read that memory.

You can:

- Read any global the client module exports. That covers the scoreboard
  arrays, the HUD object and most of the client's state.
- Stop a key before the engine sees it, and act on it in the page.
- Send console commands to the engine (`Overlay.prototype.exec`).
- Draw anything over the canvas with HTML and CSS.

You cannot:

- Read what the server never sent to this client. An enemy's money is
  not in memory, so no panel can show it.
- Change what the engine draws inside the canvas without rebuilding the
  client. You hide a piece by keeping its trigger away from the engine.

Stay inside one rule: a replacement shows the same information the
original showed. A panel that reveals more than the stock UI is a cheat,
and this project does not ship those.

## The four parts of a hook

| Part | Layer | Scoreboard file |
|---|---|---|
| Find the data | adapter | `src/adapters/engine/client-tap.js` |
| Decode it | core | `src/core/scoreboard/decode.js` |
| Draw it | overlay | `public/play/overlay/scoreboard.js` |
| Take over the trigger | overlay | `swallowTab` in `public/play/overlay/index.js` |

`src/app/boot.js` wires them together and hands the overlay one function,
`readMatch()`.

### 1. Find the data

List what the client exports:

```sh
node -e '
const m = new WebAssembly.Module(require("fs").readFileSync(process.argv[1]));
for (const e of WebAssembly.Module.exports(m)) console.log(e.kind, e.name);
' client_emscripten_wasm32.so | grep -i scoreboard
```

Data symbols show up as `global`. The scoreboard needed three:
`g_PlayerExtraInfo`, `g_PlayerInfoList` and `g_TeamInfo`.

Emscripten keeps its table of loaded modules private, so the page has no
handle on those exports after boot. `tapSideModule(symbols)` wraps
`WebAssembly.instantiate` and `WebAssembly.Instance` while the engine
loads, checks each module that goes by, and keeps the addresses. An
exported data global holds an offset from the module's base, and the base
arrives in the imports as `env.__memory_base`:

```
address = imports.env.__memory_base + exports[symbol].value
```

The tap puts the original functions back as soon as it finds the symbols.
Install it before `window.Xash3D(...)` runs. Later is too late.

### 2. Decode it

Get the struct layout from the compiler. Do not count bytes by hand.
Copy the struct out of the pinned client source (`cl_dll/hud.h`,
`engine/cdll_int.h`) into a scratch file and run:

```sh
clang++ --target=i386-unknown-linux -fsyntax-only \
  -Xclang -fdump-record-layouts layout.cpp
```

i386 and wasm32 agree on everything except 64-bit fields, which align to
8 on wasm32. `hud_player_info_t` ends in a `uint64`, so it is 32 bytes in
the browser and 28 in that dump. Check any struct with a 64-bit member.

Put the offsets in one frozen table (`LAYOUT`) and write the decoder as a
pure function: bytes and addresses in, plain objects out. It lives in
`src/core`, so it may not touch `window`, `document` or the network, and
gate 6 enforces that. Because it is pure, the tests build a fake block of
memory and check every field (`tests/scoreboard.test.js`).

Three habits keep the decoder honest:

- A value the server did not send is `null`. The client marks an unknown
  account with -1, and the decoder turns that into `null`, never `0`.
- Bounds-check every address before reading. A bad pointer returns a
  blank and does not throw.
- Write a `plausible()` check. A wrong offset does not crash. It returns
  a ping of 20000 or a score of -3. When the check fails the overlay
  shows nothing and the engine's own UI stays in charge.

The offsets belong to one client commit. After a client rebuild from a
different commit, dump the layouts again.

### 3. Draw it

The overlay files under `public/play/overlay/` are classic scripts. Each
one hangs a small object off `window` (`MeliOverlayScoreboard` has
`build()` and `update()`). Follow the same shape:

- `build()` creates the DOM once and returns the nodes it will update.
- `update(ui, data)` writes the data in.
- Every string that came from the game goes in through `textContent`.
  A player name is text typed by a stranger.
- Colours come from the theme variables (`--accent`, `--chrome`,
  `--line`). Do not hardcode a brand colour.
- Names and logos come from the theme through `window.__openstrikeAssets`.
  Do not print the game server's `hostname`. It belongs to whoever
  started that server, and it once put another deployment's brand on
  this page.

The overlay polls `readMatch()` twice a second and stores the result with
`store.applyMatch()`. The store keeps the match across the slower server
poll, so the score does not blink.

### 4. Take over the trigger

The engine opens its scoreboard when Tab reaches it. A capture-phase
listener on `window`, registered before SDL registers its own, sees the
key first. Calling `stopImmediatePropagation()` there means the engine
never learns the key went down.

`index.js` registers these listeners at load time, before `xash.js` runs,
because registration order decides who wins.

No bind changes. That gives the fallback for free: when `readMatch()`
returns `null`, the listener lets Tab through and the engine draws its
own scoreboard.

Also handle `blur`. A key released while the page is not focused never
sends `keyup`, and the panel would stay open.

## Checklist for the next hook

1. Name the stock UI piece and list exactly what it shows.
2. Find the exported globals that hold that data.
3. Dump the struct layouts with clang and record the client commit.
4. Write the decoder in `src/core` with tests and a `plausible()` check.
5. Add the symbols to the tap in `boot.js` and pass a reader to the overlay.
6. Build the panel as a classic script with `build()` and `update()`.
7. Intercept the trigger in the capture phase, with a pass-through for
   when there is no data.
8. Test in a live match: compare your panel against the engine's.

## What the scoreboard reads

| Field | Source | Offset |
|---|---|---|
| name | `g_PlayerInfoList[i].name` (pointer) | 0 |
| ping | `g_PlayerInfoList[i].ping` | 4 |
| is this player | `g_PlayerInfoList[i].thisplayer` | 6 |
| kills | `g_PlayerExtraInfo[i].frags` | 0 |
| deaths | `g_PlayerExtraInfo[i].deaths` | 2 |
| team | `g_PlayerExtraInfo[i].teamname` | 46 |
| dead | `g_PlayerExtraInfo[i].dead` | 62 |
| money | `g_PlayerExtraInfo[i].sb_account` | 112 |
| rounds won | `g_TeamInfo[j].frags` | 16 |

Sizes: 120 bytes per `extra_player_info_t`, 32 per `hud_player_info_t`,
40 per `team_info_t`. Players use slots 1 to 63.

The client refreshes names and pings when a player dies and when a team
changes, so a ping can lag by a few seconds.
