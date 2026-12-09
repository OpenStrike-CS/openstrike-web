/* The engine's argv.
 *
 * Built here rather than inline at the call site so the reasoning
 * behind each flag has somewhere to live, and so it can be asserted in
 * a test without booting WebAssembly.
 */

/**
 * @param {{
 *   mod?: string,
 *   size: {w: number, h: number},
 *   hudScale: number,
 *   name: string,
 *   serverAddr: string
 * }} opts
 * @returns {string[]}
 */
export function engineArgs({ mod = "cstrike", size, hudScale, name, serverAddr }) {
  return [
    "-game", mod,
    "-windowed", "-ref", "gles3compat", "-noip6",
    "-width", String(size.w), "-height", String(size.h),

    // Readable HUD on any screen, and none of the engine's debug
    // read-outs: the overlay shows what matters.
    "+hud_scale", String(hudScale),
    "+net_graph", "0", "+cl_showfps", "0", "+r_speeds", "0",

    // The engine otherwise appends "[Xash3D]" to every name on the
    // scoreboard. Players picked their nick; let it stand.
    "+cl_advertise_engine_in_name", "0",

    // Why models stopped being black silhouettes.
    //
    // A studio model (player, viewmodel, dropped weapon) takes only the
    // light of the floor under it, and nothing lifts it off zero:
    // r_lighting_ambient is registered in this tree and then never
    // read, so there is no ambient minimum at all. Measured in dust2, a
    // player in the shade reaches R_StudioLighting with ambient 2 and
    // shade 16 out of 255, which draws as pure black while the sunlit
    // sand behind him is fine.
    //
    // lightgamma is the engine's lowest at 1.8, against a default of
    // 2.5, and BuildGammaTable (engine/client/gamma.c) raises the dark
    // end far more than the bright end: a light level of 100 becomes
    // 191, while 800 becomes 857. So shadows roughly double and the sun
    // gains about 7%.
    //
    // It is a plain cvar, not latched: V_CheckGamma rebuilds the table
    // on the next frame whenever gamma, texgamma, brightness or
    // lightgamma report FCVAR_CHANGED. It rides here rather than in a
    // cfg only so it is set before the first frame. 1.8 is the floor
    // V_ValidateGammaCvars clamps to; anything lower is raised back.
    //
    // It applies to the world and to models alike, which is the point:
    // it is the same knob a player turns in the video options, not a
    // lift aimed at making enemies in shadow easier to see than the map
    // lights them. Values next to the default do nothing visible (2.4
    // moves 100 to 109), so if you A/B this, use 1.8 against 2.5.
    "+lightgamma", "1.8",

    // Do NOT add "+r_studio_builtin_renderer 1" here. It lights the
    // viewmodel, but cs16-client flips cl_righthand for the knife and
    // the shield and restores it right after its own StudioRenderModel
    // call (StudioModelRenderer.cpp, bChangedRightHand). With the
    // engine's renderer that call never happens, so the restore never
    // runs and the cvar toggles every frame: the weapon jumps from one
    // hand to the other. Measured and reverted. The black models are a
    // real client bug and the fix belongs in the client side module.

    "+name", name,
    "+connect", serverAddr, "gs"
  ];
}
