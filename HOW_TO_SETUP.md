# How to set this up

## 1. This repo alone

```sh
git clone https://github.com/OpenStrike-CS/openstrike-web
cd openstrike-web
./scripts/dev.sh
```

Open http://localhost:8080. That is all of it: no install step, no
toolchain, no game server, no content pack. The API is mocked from
`scripts/mock/`.

To work on a theme:

```sh
./scripts/dev.sh --theme default
```

Before you open a pull request:

```sh
./scripts/gates.sh
```

Same checks CI runs, so the two agree.

**What will not work here.** Anything that needs the engine: actually
joining a game. That needs the WebAssembly client and the content pack,
which is section 3. Everything else, which is most of the site, works.

## 2. Together with the other repos

| you want to | clone |
|---|---|
| the site, the themes, the UI | this repo alone |
| the game in the browser | this plus `openstrike-clients` |
| a server of your own | add `openstrike-server` |

The WebAssembly client is built in `openstrike-clients` and published
as a release artifact. This repo consumes it by release tag. You do not
build it to work on the site.

## 3. The whole stack, locally

```sh
# in openstrike-clients
./setup --target web

# back here, pointed at those modules
OSK_MODULES=../openstrike-clients/out ./scripts/dev.sh
```

Then bring up `openstrike-server` for the game server and the real API,
and point the dev server at it instead of the mock.

Game content resolution is `openstrike-clients`' job and is documented
in its `CONTENT.md`: your own Counter-Strike installation first, the
project's host second, nothing third.

## 4. On your own server

This repo is a static site. Build nothing, serve it as it is.

```sh
rsync -a public/ you@host:/var/www/openstrike/
rsync -a src/    you@host:/var/www/openstrike/src/
```

Two directories, not one. `src/` holds the ES modules the pages
import, and it sits outside `public/` because the layer split is the
thing this repo is organised around. The browser loads it over HTTP
like any other asset; there is no build step and nothing is bundled.

What it needs from the outside:

- `/api/servers` and `/api/ranking`, from `openstrike-server`
- `/ws/game/<site>`, the relay, also from `openstrike-server`
- `/play/*`, the client modules and the content pack

Serve those from infrastructure you control. Pointing your players at
somebody else's host is not yours to depend on, and they did not agree
to carry your traffic.

## Prerequisites

`node` (22 or newer, for `node --test`) and `python3`. Both are
probably already there. Nothing is installed from a package manager:
this repo has no dependencies, and that is deliberate.
