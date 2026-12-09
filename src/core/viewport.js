/* Window geometry and HUD scale. Pure arithmetic, no window object. */

// Beyond this the canvas costs more than it shows.
const MAX_EDGE = 1920;

/**
 * The drawing size for a given window, kept even on both axes.
 *
 * Odd dimensions make the engine's half-resolution passes round apart
 * and leave a seam down the edge.
 *
 * @param {number} innerWidth
 * @param {number} innerHeight
 * @returns {{w: number, h: number}}
 */
export function viewportSize(innerWidth, innerHeight) {
  let w = Math.max(640, Math.round(innerWidth));
  let h = Math.max(360, Math.round(innerHeight));
  if (w > MAX_EDGE) {
    h = Math.round(h * (MAX_EDGE / w));
    w = MAX_EDGE;
  }
  return { w: w - (w % 2), h: h - (h % 2) };
}

/**
 * The value for `hud_scale`.
 *
 * The HUD is laid out for a 640-wide screen and drawn in native pixels,
 * so on a retina canvas with a 2x backing store it comes out half size:
 * tiny radar, tiny chat. `hud_scale` takes a *virtual width* when it is
 * 320 or more (engine cl_game.c, CL_GetScreenInfo), and the engine then
 * scales the HUD by refState.width / hud_scale. Feeding it the CSS
 * width lays the HUD out in CSS pixels, which is the same physical size
 * on every screen.
 *
 * @param {number} innerWidth
 * @param {number|string|null} percent  the player's multiplier, 80..200
 * @returns {number}
 */
export function hudScale(innerWidth, percent) {
  let pct = parseFloat(percent);
  if (!isFinite(pct) || pct < 80 || pct > 200) pct = 130;
  const virtual = Math.round(Math.max(360, innerWidth) / (pct / 100));
  return Math.max(640, Math.min(2000, virtual));
}
