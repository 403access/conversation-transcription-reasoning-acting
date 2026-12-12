/**
 * AudioWorklet: converts microphone input to mono 16-bit PCM at 16 kHz.
 *
 * The main thread receives chunks of a configurable length (100 ms by default),
 * so audio never touches React. The interval can be changed while the stream is
 * running by posting `{ type: "config", chunkMs }` to the processor port.
 *
 * Linear interpolation handles contexts where the browser ignores the requested
 * 16 kHz sample rate (older WebKit builds).
 */
const TARGET_RATE = 16000;
const DEFAULT_CHUNK_MS = 100;
const MIN_CHUNK_MS = 10;
const MAX_CHUNK_MS = 1000;

function chunkSamplesFor(chunkMs) {
  const ms = Number(chunkMs);
  const bounded = Number.isFinite(ms)
    ? Math.min(MAX_CHUNK_MS, Math.max(MIN_CHUNK_MS, ms))
    : DEFAULT_CHUNK_MS;
  return Math.max(1, Math.round((bounded * TARGET_RATE) / 1000));
}

class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.step = sampleRate / TARGET_RATE;
    this.phase = 0;
    this.prev = 0;
    this.peak = 0;
    this.chunkSamples = chunkSamplesFor(
      options?.processorOptions?.chunkMs ?? DEFAULT_CHUNK_MS
    );
    this.chunk = new Int16Array(this.chunkSamples);
    this.offset = 0;
    this.port.onmessage = (event) => {
      const data = event.data;
      if (data?.type === "config" && data.chunkMs != null) {
        this.setChunkMs(data.chunkMs);
      }
    };
  }

  setChunkMs(chunkMs) {
    const samples = chunkSamplesFor(chunkMs);
    if (samples === this.chunkSamples) return;
    // Send the partially filled chunk first so no captured audio is dropped.
    this.flush();
    this.chunkSamples = samples;
    this.chunk = new Int16Array(samples);
    this.offset = 0;
    this.peak = 0;
  }

  flush() {
    if (this.offset === 0) return;
    const chunk =
      this.offset === this.chunk.length ? this.chunk : this.chunk.slice(0, this.offset);
    const level = this.peak;
    this.port.postMessage(
      { type: "pcm", buffer: chunk.buffer, level },
      [chunk.buffer]
    );
  }

  push(sample) {
    const clamped = Math.max(-1, Math.min(1, sample));
    this.chunk[this.offset++] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    if (Math.abs(clamped) > this.peak) this.peak = Math.abs(clamped);
    if (this.offset === this.chunkSamples) {
      this.flush();
      this.chunk = new Int16Array(this.chunkSamples);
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
