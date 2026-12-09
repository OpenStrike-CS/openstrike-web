/* Streaming unpack of the content pack.
 *
 * fflate emits one file at a time, so the unpacked tree is never
 * materialised as a single object. That matters: a worker postMessage
 * of that size aborts the tab with "out of memory". Each file is handed
 * to the callback and dropped.
 */

/**
 * @param {object} fflate  the fflate module (global or imported)
 * @param {Uint8Array} bytes
 * @param {(name: string, data: Uint8Array) => void} onFile
 * @returns {Promise<number>} how many entries were seen
 */
export function unpack(fflate, bytes, onFile) {
  return new Promise((resolve, reject) => {
    let failed = false;
    let seen = 0;
    let done = 0;
    // Only meaningful once every entry has been pushed. Before that,
    // done === seen is true at every lull between files and would
    // resolve after the first one.
    let pushed = false;

    const finishIfDone = () => {
      if (!failed && pushed && done === seen) resolve(seen);
    };

    const unzip = new fflate.Unzip();
    unzip.onfile = (file) => {
      seen++;
      let chunks = [];
      file.ondata = (err, data, final) => {
        if (failed) return;
        if (err) { failed = true; reject(err); return; }
        chunks.push(data);
        if (!final) return;

        let size = 0;
        for (const c of chunks) size += c.length;
        const out = new Uint8Array(size);
        let off = 0;
        for (const c of chunks) { out.set(c, off); off += c.length; }
        chunks = null;

        try {
          onFile(file.name, out);
          done++;
          finishIfDone();
        } catch (e) {
          failed = true;
          reject(e);
        }
      };
      file.start();
    };
    unzip.register(fflate.UnzipInflate);

    try {
      // Slice the archive on the way in: one giant push recurses per
      // chunk inside fflate and blows the stack.
      const slice = 4 * 1024 * 1024;
      for (let off = 0; off < bytes.length; off += slice) {
        const end = Math.min(off + slice, bytes.length);
        unzip.push(bytes.subarray(off, end), end >= bytes.length);
      }
    } catch (e) {
      reject(e);
      return;
    }
    pushed = true;
    finishIfDone();
  });
}
