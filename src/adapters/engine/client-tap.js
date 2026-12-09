/* Finds the game client's exported globals as the engine loads it.
 *
 * The engine (xash.wasm) loads the game client as a wasm side module.
 * Emscripten keeps the table of loaded libraries private, so the page
 * has no handle on the client's exports afterwards. The one moment
 * they are visible is instantiation: the WebAssembly constructor
 * returns them, and the imports it is handed carry __memory_base, the
 * address the module's data was placed at.
 *
 * So for the length of the boot this wraps the two entry points
 * emscripten uses for side modules, looks at each instance that goes
 * by, and keeps the addresses of the symbols it was asked for. A data
 * symbol is exported as a global holding an offset from the module's
 * base, so its address is base + value.
 *
 * It only reads. The module is instantiated exactly as it would have
 * been, and the originals go back the moment the symbols are found.
 */

function baseOf(imports) {
  try {
    const base = imports && imports.env && imports.env.__memory_base;
    if (typeof base === "number") return base;
    if (base && typeof base.value === "number") return base.value;
  } catch (e) { /* not a side module */ }
  return null;
}

function addressOf(exported, base) {
  if (exported instanceof WebAssembly.Global) return base + exported.value;
  if (typeof exported === "number") return base + exported;
  return null;
}

/**
 * @param {string[]} symbols  data symbols that must all be in one module
 * @returns {{addresses: () => (null|Object<string, number>), release: () => void}}
 */
export function tapSideModule(symbols) {
  let found = null;

  function inspect(instance, imports) {
    if (found || !instance) return;
    const base = baseOf(imports);
    if (base === null) return;
    const exports = instance.exports;
    const out = {};
    for (const name of symbols) {
      const addr = name in exports ? addressOf(exports[name], base) : null;
      if (addr === null) return;
      out[name] = addr;
    }
    found = Object.freeze(out);
    release();
  }

  const originalInstantiate = WebAssembly.instantiate;
  const OriginalInstance = WebAssembly.Instance;

  WebAssembly.instantiate = function (source, imports) {
    return originalInstantiate.apply(this, arguments).then((result) => {
      try { inspect(result && result.instance ? result.instance : result, imports); }
      catch (e) { console.warn("[tap] could not inspect a module", e); }
      return result;
    });
  };
  WebAssembly.Instance = new Proxy(OriginalInstance, {
    construct(target, args) {
      const instance = new target(...args);
      try { inspect(instance, args[1]); }
      catch (e) { console.warn("[tap] could not inspect a module", e); }
      return instance;
    }
  });

  // Called as soon as the module is found: the wrappers have no
  // reason to outlive the one thing they were waiting for.
  function release() {
    WebAssembly.instantiate = originalInstantiate;
    WebAssembly.Instance = OriginalInstance;
  }

  return { addresses: () => found, release };
}
