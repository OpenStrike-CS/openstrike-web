/* Writing into the engine's in-memory filesystem. */

// Large single writeFile() calls overflow the stack in this engine
// build. Writing through an explicit stream in slices avoids it.
const SLICE = 4 * 1024 * 1024;

/**
 * @param {object} fs  the Emscripten FS object
 * @param {string} path
 * @param {Uint8Array} data
 * @returns {void}
 */
export function writeFileChunked(fs, path, data) {
  if (!data.length) {
    fs.writeFile(path, data);
    return;
  }
  const stream = fs.open(path, "w");
  try {
    for (let off = 0; off < data.length; off += SLICE) {
      const end = Math.min(off + SLICE, data.length);
      fs.write(stream, data.subarray(off, end), 0, end - off, off);
    }
  } finally {
    fs.close(stream);
  }
}

/**
 * mkdir -p. The engine's FS has no recursive create and throws on an
 * existing directory, so this walks and ignores.
 *
 * @param {object} fs
 * @param {string} path
 * @returns {void}
 */
export function mkdirp(fs, path) {
  let cur = "";
  for (const part of path.split("/").filter(Boolean)) {
    cur += `/${part}`;
    try {
      fs.mkdir(cur);
    } catch {
      // already there
    }
  }
}
