/* The side modules the engine dlopen()s, and what each is called in the
 * browser build.
 *
 * Keys are the path inside the engine's virtual filesystem; values are
 * the file served over HTTP. They differ because several modules are
 * stubs or renamed builds.
 */
export const ENGINE_MODULES = Object.freeze({
  "filesystem_stdio.so": "filesystem_stdio.so",
  "libref_gles3compat.so": "libref_gles3compat.so",
  "libmenu.so": "libmenu.so",
  "cstrike/cl_dlls/client_emscripten_wasm32.so": "client_emscripten_wasm32.so",
  "cstrike/cl_dlls/menu_emscripten_wasm32.so": "menu_emscripten_wasm32.so",
  "cstrike/dlls/cs_emscripten_wasm32.so": "cs_emscripten_wasm32.so",
  "vgui.so": "vgui_stub.so",
  "valve/extras.pk3": "extras_engine.pk3",
  "cstrike/extras.pk3": "extras_cs16.pk3"
});
