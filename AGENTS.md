# Working in this repo

For an agent, and for anyone who wants the short version.

## Before changing anything

Read `ARCHITECTURE.md`. The layer rule is not a style preference, it is
checked: gate 6 fails the build if `src/core` touches `document`,
`window`, `fetch`, `localStorage`, `caches` or `navigator`.

## The loop

```sh
./scripts/dev.sh      # see it
node --test tests/    # fast feedback
./scripts/gates.sh    # what CI will say
```

## Where new code goes

Ask one question: **could this be decided without a browser?**

Yes, so it goes in `src/core` and gets a test. A rule about what a
legal nick is, what goes in a cfg, which flag the engine gets, whether
a theme can be trusted.

No, so it goes in `src/adapters` and stays thin. Reading an element,
writing a file, opening a socket. If an adapter function is getting
interesting, the interesting part belongs in core.

`src/app/boot.js` is wiring. Nothing is computed there.

## Things that look like cleanups and are not

**The `openstrike.*` localStorage keys and the `openstrike_id` setinfo key.**
They look like leftovers from an old name. They are the contract with
every browser that already holds a player's identity, and with a server
fleet that bans against that key. Renaming them logs everyone out and
makes every existing ban stop matching. It needs a migration that reads
the old key first. Tracked separately; do not do it in passing.

**`+r_studio_builtin_renderer`.** It lights the viewmodel, which looks
like a fix for the dark models. It also makes the weapon jump between
hands every frame, because cs16-client flips `cl_righthand` and
restores it after its own render call, which never happens with the
engine's renderer. Measured and reverted. The comment in
`engine-args.js` says so; leave it there.

**`lightgamma 1.8`.** It is the engine's own gamma knob, applied to the
world and to models alike. Not a brightness floor on models, which
would make enemies in shadow easier to see than the map lights them,
and would be cheating.

## Rules

- English in code, comments, docs and commit messages.
- No build artifacts. No `.wasm`, `.so`, `.zip`, `.pk3`, `.bsp`,
  `.wad`. Gate 5 fails on them.
- No game content, ever. It belongs to Valve.
- `textContent`, never `innerHTML`. Gate 4 fails on it.
- No dependencies. This repo installs nothing, and a pull request that
  adds a `package.json` with dependencies needs to argue for it.
