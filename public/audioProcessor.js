// AudioWorklet processor: capture 16kHz mono PCM and send 960-sample chunks (60ms)
// Supports automatic resampling when AudioContext runs at a non-16kHz rate (e.g. 44100, 48000)
class AudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._TARGET_RATE = 16000;
    this._CHUNK = 960; // 60ms @ 16kHz — matches FunASR chunk_size:[5,10,5] chunk_interval:10

    // sampleRate is a global in AudioWorkletGlobalScope (the actual AudioContext rate)
    this._inputRate = sampleRate;
    this._needResample = this._inputRate !== this._TARGET_RATE;
    this._ratio = this._inputRate / this._TARGET_RATE; // e.g. 3.0 for 48kHz→16kHz

    // Buffer holds resampled (16kHz) samples ready to send
    this._buf = [];

    // Sub-sample accumulator for linear interpolation
    this._phase = 0;
    this._lastSample = 0;
  }

  // Linear interpolation downsampler
  _resample(input) {
    const out = [];
    const len = input.length;

    while (this._phase < len) {
      const idx = Math.floor(this._phase);
      const frac = this._phase - idx;
      const a = idx < len ? input[idx] : this._lastSample;
      const b = (idx + 1) < len ? input[idx + 1] : (idx < len ? input[idx] : this._lastSample);
      out.push(a + frac * (b - a));
      this._phase += this._ratio;
    }

    this._phase -= len;
    if (len > 0) this._lastSample = input[len - 1];
    return out;
  }

  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch || ch.length === 0) return true;

    const samples = this._needResample ? this._resample(ch) : Array.from(ch);

    for (let i = 0; i < samples.length; i++) {
      this._buf.push(samples[i]);
    }

    while (this._buf.length >= this._CHUNK) {
      const slice = this._buf.splice(0, this._CHUNK);
      const pcm = new Int16Array(this._CHUNK);
      for (let i = 0; i < this._CHUNK; i++) {
        const s = Math.max(-1, Math.min(1, slice[i]));
        pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      this.port.postMessage(pcm.buffer, [pcm.buffer]);
    }

    return true;
  }
}

registerProcessor('audio-processor', AudioProcessor);
