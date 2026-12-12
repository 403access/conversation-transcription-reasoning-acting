/**
 * AudioWorklet: converts microphone input to mono 16-bit PCM at 16 kHz.
 *
 * The main thread only receives 100 ms chunks, so audio never touches React.
 * Linear interpolation handles contexts where the browser ignores the requested
 * 16 kHz sample rate (older WebKit builds).
 */
const TARGET_RATE = 16000;
const CHUNK_SAMPLES = 1600; // 100 ms at 16 kHz

class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / TARGET_RATE;
    this.phase = 0;
    this.prev = 0;
    this.chunk = new Int16Array(CHUNK_SAMPLES);
    this.offset = 0;
    this.peak = 0;
  }

  push(sample) {
    const clamped = Math.max(-1, Math.min(1, sample));
    this.chunk[this.offset++] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    if (Math.abs(clamped) > this.peak) this.peak = Math.abs(clamped);
    if (this.offset === CHUNK_SAMPLES) {
      const level = this.peak;
      this.port.postMessage(
        { type: "pcm", buffer: this.chunk.buffer, level },
        [this.chunk.buffer]
      );
      this.chunk = new Int16Array(CHUNK_SAMPLES);
      this.offset = 0;
      this.peak = 0;
    }
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (output && output[0]) output[0].fill(0);

    const channel = input && input[0];
    if (!channel) return true;

    for (let i = 0; i < channel.length; i++) {
      const current = channel[i];
      while (this.phase < 1) {
        const sample = this.prev + (current - this.prev) * this.phase;
        this.push(sample);
        this.phase += this.step;
      }
      this.phase -= 1;
      this.prev = current;
    }
    return true;
  }
}

registerProcessor("ctra-pcm", PcmCaptureProcessor);
