export type ChunkHandler = (pcm: Int16Array, level: number) => void;

export type MicStreamOptions = {
  /** Microphone audio is posted in chunks of this length. Defaults to 100 ms. */
  chunkMs?: number;
};

const DEFAULT_CHUNK_MS = 100;

/**
 * Microphone -> 16 kHz mono PCM chunks, handled entirely off the React tree.
 * The worklet resamples and packs; the server only ever sees raw int16 PCM.
 */
export class MicStream {
  private context: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private node: AudioWorkletNode | null = null;
  private sink: GainNode | null = null;
  private chunkMs = DEFAULT_CHUNK_MS;

  get active(): boolean {
    return this.context !== null;
  }

  async start(onChunk: ChunkHandler, options: MicStreamOptions = {}): Promise<void> {
    if (this.context) return;
    this.chunkMs = options.chunkMs ?? this.chunkMs;

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    const context = new AudioContext({ sampleRate: 16_000 });
    if (context.state === "suspended") await context.resume();
    await context.audioWorklet.addModule(`${import.meta.env.BASE_URL}pcm-worklet.js`);

    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, "ctra-pcm", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      processorOptions: { chunkMs: this.chunkMs },
    });
    const sink = context.createGain();
    sink.gain.value = 0;

    node.port.onmessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; buffer?: ArrayBuffer; level?: number };
      if (data?.type === "pcm" && data.buffer) {
        onChunk(new Int16Array(data.buffer), data.level ?? 0);
      }
    };

    source.connect(node);
    node.connect(sink);
    sink.connect(context.destination);

    this.context = context;
    this.stream = stream;
    this.source = source;
    this.node = node;
    this.sink = sink;
  }

  /** Change the chunk interval, applying immediately when a stream is running. */
  setChunkMs(chunkMs: number): void {
    this.chunkMs = chunkMs;
    this.node?.port.postMessage({ type: "config", chunkMs });
  }

  async stop(): Promise<void> {
    if (this.node) {
      this.node.port.onmessage = null;
      this.node.disconnect();
    }
    this.sink?.disconnect();
    this.source?.disconnect();
    this.stream?.getTracks().forEach((track) => track.stop());
    const context = this.context;
    this.context = null;
    this.stream = null;
    this.source = null;
    this.node = null;
    this.sink = null;
    if (context && context.state !== "closed") {
      await context.close().catch(() => undefined);
    }
  }
}
