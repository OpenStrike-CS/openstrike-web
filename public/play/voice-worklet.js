/* Voice anonymizer AudioWorklet.
 *
 * Runs on the audio thread. Two modes, chosen by the main thread via
 * port messages:
 *   - ring modulation (robot): output = input * sin(carrier). Trivially
 *     correct and very effective at hiding a voice.
 *   - granular pitch shift (grave/agudo): a delay line read by two taps
 *     offset by half its length, each triangle-windowed and summed, so
 *     the shift has no clicks. Not studio quality — enough to anonymise.
 *
 * On any doubt it passes audio through unchanged: breaking voice is
 * worse than failing to distort it.
 */
class VoiceAnonProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = 1;      // pitch ratio (1 = no shift)
    this.ringHz = 0;     // ring-mod carrier (0 = off)
    this.phase = 0;

    this.len = 2048;                       // delay line length
    this.dl = new Float32Array(this.len);
    this.wp = 0;                           // write pointer
    this.read = 0;                         // fractional read offset behind wp

    this.port.onmessage = (e) => {
      const d = e.data || {};
      if (typeof d.ratio === "number" && isFinite(d.ratio)) {
        this.ratio = Math.min(2.2, Math.max(0.45, d.ratio));
      }
      if (typeof d.ringHz === "number" && isFinite(d.ringHz)) {
        this.ringHz = Math.max(0, d.ringHz);
      }
    };
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const outCh = output[0];
    const inCh = input && input[0];
    const n = outCh.length;

    if (!inCh) { outCh.fill(0); return true; }

    if (this.ringHz > 0) {
      const inc = (2 * Math.PI * this.ringHz) / sampleRate;
      for (let i = 0; i < n; i++) {
        outCh[i] = inCh[i] * Math.sin(this.phase);
        this.phase += inc;
        if (this.phase > Math.PI * 2) this.phase -= Math.PI * 2;
      }
    } else if (this.ratio !== 1) {
      const len = this.len, half = len / 2;
      for (let i = 0; i < n; i++) {
        this.dl[this.wp] = inCh[i];
        // read pointer drifts relative to write at (1 - ratio)
        this.read += (1 - this.ratio);
        while (this.read >= len) this.read -= len;
        while (this.read < 0) this.read += len;

        const r0 = this.read;
        const r1 = (this.read + half) % len;
        const e0 = 1 - Math.abs((2 * r0 / len) - 1); // triangle, peak mid
        const e1 = 1 - Math.abs((2 * r1 / len) - 1);
        outCh[i] = this.tap(r0) * e0 + this.tap(r1) * e1;

        this.wp = (this.wp + 1) % len;
      }
    } else {
      outCh.set(inCh);
    }

    for (let c = 1; c < output.length; c++) output[c].set(outCh);
    return true;
  }

  // Linear-interpolated read `off` samples behind the write pointer.
  tap(off) {
    const len = this.len;
    let pos = this.wp - off;
    while (pos < 0) pos += len;
    const i0 = Math.floor(pos) % len;
    const i1 = (i0 + 1) % len;
    const frac = pos - Math.floor(pos);
    return this.dl[i0] * (1 - frac) + this.dl[i1] * frac;
  }
}
registerProcessor("voice-anon", VoiceAnonProcessor);
