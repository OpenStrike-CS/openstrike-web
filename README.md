# openstrike-web

The site and the in-browser client for OpenStrike CS: Counter-Strike
1.6 that runs in a tab, with no install and no account.

```sh
git clone https://github.com/OpenStrike-CS/openstrike-web
cd openstrike-web
./scripts/dev.sh
```

http://localhost:8080. Nothing to install first: no package manager,
no toolchain, no game server, no content pack. The API is mocked.

## What is here

A static site and an ES module graph, served as they are. No build
step and no dependencies, on purpose: a repo that needs `npm install`
before you can look at it is a repo people bounce off.

- `src/core` is pure and tested. Theme validation, identity rules,
  the generated game configs, the engine's argv.
- `src/adapters` touch the browser and stay thin.
- `src/app` wires them.

`ARCHITECTURE.md` has the layer map and why the line is where it is.
The rule is checked, not just written down.

## Themes

A theme sets colours, assets, links and the brand strings. Drop a
directory in `public/themes/` and load it with `?theme=<id>`.

A theme is untrusted input. Colours must be `#rrggbb`, asset paths
cannot leave the theme's own directory, and strings go in through
`textContent`. Anything else is dropped, named in the console, and the
page keeps working. `scripts/gates.sh` is stricter about the themes in
this repo: a dropped key there fails the build.

Language is separate from theming, in `public/i18n/`. Folding them
together would mean translating the whole site before you could change
a colour, and then nobody adds a theme.

## Contributing

```sh
node --test tests/     # fast
./scripts/gates.sh     # what CI will say
```

`AGENTS.md` lists the things that look like cleanups and are not. Read
it before renaming anything.

## Licence

GPL-3.0-or-later. See `LICENSE`.

The game content this client loads belongs to Valve and is not in this
repository, is not redistributed by it, and never will be.
