/* The in-browser client's entry point.
 *
 * Loads the theme and the locale table, then hands boot() the strings
 * and the deployment's own settings. Separate from landing.js because
 * the two pages share a look and nothing else: the landing is a
 * document, this is an application that loads 300 MB and starts an
 * engine.
 */

import { boot } from "./boot.js";
import { loadTheme, applyTheme } from "../adapters/theme-dom.js";
import { translator, negotiate } from "../core/i18n.js";
import { pickLocale, assetUrl } from "../core/theme/resolve.js";
import { installVoiceAnonymizer } from "../adapters/voice/anonymizer.js";
import { get, KEYS } from "../adapters/storage.js";
import { ensureIdentity, fetchWords } from "../adapters/identity.js";
import { parseVoice } from "../core/voice/settings.js";
import { startBeacon } from "../adapters/beacon.js";

/* Wrap getUserMedia before the engine can ask for the mic, so the
   player can distort their voice for anonymity. Reads the live setting
   on each capture; off means the real stream passes through untouched. */
installVoiceAnonymizer(() => parseVoice(get(KEYS.voice)));
startBeacon();

const LOCALES = ["es", "en"];

/* The engine modules change whenever the client is rebuilt; the
   content pack almost never does. They are versioned separately so a
   new module does not force a 300 MB re-download, and so a player who
   does not clear their cache cannot end up running an old binary with
   no way to tell.

   These come from the page rather than being hardcoded here: the
   deployment knows which release it is serving, this file does not. */
function settings() {
  const el = document.documentElement;
  const read = (name, fallback) => el.getAttribute(name) || fallback;
  return {
    modulesBuild: read("data-modules-build", "dev"),
    modulesUrl: read("data-modules-url", "/play/"),
    contentUrl: read("data-content-url", "/play/gamedata.zip"),
    assetCache: read("data-asset-cache", "openstrike-assets-v1"),
    serverAddr: read("data-server-addr", "10.27.0.1:27015")
  };
}

async function start() {
  const requested = new URLSearchParams(location.search).get("lang");
  const themeId = document.documentElement.getAttribute("data-theme-default") || "default";

  const [loaded, table, words] = await Promise.all([
    loadTheme(themeId, (m, d) => console.warn(`[theme] ${m}`, d ?? "")),
    (async () => {
      const locale = requested && LOCALES.includes(requested) ? requested : null;
      // Fetch both and let the translator fall back, rather than
      // guessing before the theme has said what its default is.
      const entries = await Promise.all(LOCALES.map(async (code) => {
        try {
          const r = await fetch(`/i18n/${code}.json`, { cache: "no-cache" });
          return [code, r.ok ? await r.json() : {}];
        } catch { return [code, {}]; }
      }));
      void locale;
      return Object.fromEntries(entries);
    })(),
    // The wordlist for the auto-generated nick, fetched alongside the theme
    // so identity costs no extra serial round-trip.
    fetchWords()
  ]);

  const prefs = { requested };
  const themeLocale = applyTheme(document, loaded, prefs);
  const locale = negotiate(LOCALES, {
    requested,
    fallback: pickLocale(loaded.theme, prefs)
  });
  const t = translator(table, locale, loaded.theme.defaultLocale);

  /* The pause overlay is a classic script and cannot import. It gets
     the resolved sticker URLs here, already validated: a path that
     could leave the theme directory was dropped before this. */
  const base = loaded.base;
  window.__openstrikeAssets = {
    name: loaded.theme.name,
    logo: loaded.theme.assets.logoSquare ? assetUrl(base, loaded.theme.assets.logoSquare) : null,
    stickerCT: loaded.theme.assets.stickerCT ? assetUrl(base, loaded.theme.assets.stickerCT) : null,
    stickerT: loaded.theme.assets.stickerT ? assetUrl(base, loaded.theme.assets.stickerT) : null
  };

  /* The entry logo shows one team sticker, chosen at random on load. It is
     picked once here -- an inline <script> is blocked by the page CSP -- and
     does not change afterwards: no crossfade, no rotation. */
  const logoImg = document.getElementById("play-logo");
  if (logoImg) {
    // Both team stickers are clean, so the gate picks one at random: the
    // visitor sees the T sticker on some loads and the CT sticker on others.
    const stickers = [window.__openstrikeAssets.stickerCT, window.__openstrikeAssets.stickerT]
      .filter(Boolean);
    if (stickers.length) {
      logoImg.src = stickers[Math.floor(Math.random() * stickers.length)];
    }
  }

  document.documentElement.setAttribute("data-locale", themeLocale);
  // `themed` is what the stylesheet waits for. Adding it last means a
  // visitor never sees the built-in colours repaint to the theme's.
  document.documentElement.classList.add("themed");

  for (const el of document.querySelectorAll("[data-i18n]")) {
    el.textContent = t(el.getAttribute("data-i18n"));
  }

  // A visitor who came straight to /play/ (shared link, incognito) has no
  // stored identity yet. Generate it the same way the landing would, so the
  // gate goes straight to "Entrar al servidor" instead of a dead-end screen.
  // Synchronous: the wordlist was fetched above, in parallel with the theme.
  ensureIdentity(words);

  // boot() takes a flat string map rather than the translator, so it
  // stays a function of its arguments and nothing else.
  boot({
    ...settings(),
    // The rooms come from the theme, so a four-room deployment keeps
    // its four and a stranger's deployment gets its own.
    sites: loaded.theme.sites,
    strings: {
      play: t("play.play"),
      rejoin: t("play.rejoin"),
      retry: t("play.retry"),
      downloadingEngine: t("play.downloadingEngine"),
      loadingEngine: t("play.loadingEngine"),
      loadingAssets: t("play.loadingAssets"),
      unpacking: t("play.unpacking"),
      writingModules: t("play.writingModules"),
      connectingTo: t("play.connectingTo"),
      couldNotConnect: t("play.couldNotConnect"),
      ofThePack: t("play.ofThePack"),
      files: t("play.files"),
      clearCache: t("play.clearCache"),
      cacheCleared: t("play.cacheCleared"),
      noServer: t("servers.noServer")
    }
  });
}

start().catch((e) => {
  // The engine does not depend on the theme or the strings, so a
  // failure here must not stop someone from playing. Reveal the page
  // with its built-in look and boot with the markup's own labels.
  console.error("[play] theme or locale setup failed", e);
  document.documentElement.classList.add("themed");
  try {
    boot(settings());  // no theme: boot falls back to one site
  } catch (inner) {
    console.error("[play] boot failed", inner);
  }
});
