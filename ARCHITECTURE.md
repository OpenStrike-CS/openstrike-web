# Architecture

Three layers, and the rule between them is one sentence: **dependencies
point inward.** `core` knows nothing about the browser. `adapters` know
about the browser and about `core`. `app` knows about both and is the
only place they meet.

```
src/
  core/        pure. no DOM, no fetch, no storage, no globals
    theme/       validate.js   is this theme safe to use
                 resolve.js    which locale, which string, which URL
    identity/    player.js     nick, tag, site, the name the server sees
    config/      escape.js     the console injection boundary
                 video.js      cstrike/video.cfg
                 userconfig.js cstrike/userconfig.cfg, binds and identity
                 autobuy.js    cstrike/autobuy.txt
                 engine-args.js the engine's argv, and why each flag
    viewport.js  window geometry and HUD scale
    engine-modules.js  which side modules the engine dlopen()s

  adapters/    everything that touches the world
    storage.js       localStorage, which throws in private mode
    http.js          fetch with byte progress
    asset-cache.js   Cache Storage, so the big download happens once
    archive.js       streaming unzip
    emscripten-fs.js writing into the engine's in-memory filesystem
    theme-dom.js     a validated theme onto the page

  app/
    boot.js      wires the three together. the only file that does
```

## Why the line is where it is

`core` is the part worth testing, and it is only testable because
nothing in it reaches for a global. Every rule that decides what the
player sees or what the server is told lives there: what a legal nick
is, how the name is truncated, what goes in the cfg, which flags the
engine gets. Those have tests, and the tests run in milliseconds with
no browser.

`adapters` is the part that cannot be unit tested usefully, so it is
kept thin and dull. If a function in there is doing something
interesting, the interesting part belongs in `core`.

Gate 6 in `scripts/gates.sh` enforces this by grepping `src/core` for
`document`, `window`, `fetch`, `localStorage`, `caches` and
`navigator`. It greps the code with comments blanked, so a comment
explaining why something is absent is not itself a failure.

## Themes are untrusted input

A theme decides colours that go into a stylesheet, paths that become
image sources, and text that reaches the page. Each is a way in:

- A colour is substituted into CSS verbatim, so `#rrggbb` and nothing
  else. `red;background:url(//host/x)` would close the declaration and
  open another.
- An asset path becomes a `src`, so no scheme, no `//host`, no leading
  `/`, no `..` segment. The base URL comes from the application; the
  theme supplies only the tail.
- Text goes in with `textContent`. A tagline is data, not markup.

`validateTheme` returns the model plus a list of what it threw away.
At runtime a dropped key is survivable and the page keeps working; in
CI, on our own themes, a dropped key fails the build.

## What this repo does not contain

No WebAssembly, no engine modules, no content pack, no maps. They are
build outputs and game data, and they come from releases and from the
content host. `scripts/gates.sh` fails if one is ever committed.

That is also why `scripts/dev.sh` needs none of them: the site, the
themes and the whole UI render against a mock API, so a first
contribution does not start with a download.
