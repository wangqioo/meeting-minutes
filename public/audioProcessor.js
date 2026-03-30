// AudioWorklet processor: capture 16kHz mono PCM and send 960-sample chunks (60ms)
class AudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buf = [];
    this._chunk = 960; // 60ms @ 16kHz
  }

  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;

    for (let i = 0; i < ch.length; i++) this._buf.push(ch[i]);

    while (this._buf.length >= this._chunk) {
      const slice = this._buf.splice(0, this._chunk);
      const pcm = new Int16Array(this._chunk);
      for (let i = 0; i < this._chunk; i++) {
        const s = Math.max(-1, Math.min(1, slice[i]));
        pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      this.port.postMessage(pcm.buffer, [pcm.buffer]);
    }
    return true;
  }
}

registerProcessor('audio-processor', AudioProcessor);
