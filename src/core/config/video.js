
/**
 * cstrike/video.cfg, written fresh on every launch.
 *
 * The packed video.cfg came from whichever machine the assets were
 * packed on: a resolution that belongs to somebody's monitor and
 * `r_refdll "gl"`, which this build does not have. Rewriting it per
 * launch from the live window keeps anything machine-specific from
 * surviving in the pack.
 *
 * `width` and `height` are the real cvar names (vid_common.c declares
 * window_width as "width"). ref_common.c execs this file before reading
 * the command line, so these are starting values only: SDL then resizes
 * the window to the canvas CSS box.
 *
 * @param {{w: number, h: number}} size
 * @returns {string}
 */
export function videoCfg(size) {
  return [
    "// Written at launch. Edit the generator, not this file.",
    'fullscreen "0"',
    `width "${Math.round(size.w)}"`,
    `height "${Math.round(size.h)}"`,
    "// end of video.cfg",
    ""
  ].join("\n");
}
