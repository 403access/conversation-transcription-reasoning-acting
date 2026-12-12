import { useEffect, useRef } from "react";
import { formatClock } from "../lib/format";
import type { Utterance } from "../lib/protocol";

export function TranscriptPanel({
  utterances,
  speaking,
  micActive,
  connection,
}: {
  utterances: Utterance[];
  speaking: boolean;
  micActive: boolean;
  connection: string;
}) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [utterances.length]);

  return (
    <section className="panel transcript-panel">
      <header className="panel-head">
        <div>
          <h2>Live transcript</h2>
          <p>{utterances.length} utterances this session</p>
        </div>
        <span
          className={`vad ${
            speaking ? "vad-speaking" : micActive ? "vad-listening" : "vad-idle"
          }`}
        >
          <span className="vad-bar" />
          {speaking ? "speech" : micActive ? "listening" : "mic off"}
        </span>
      </header>

      <div className="panel-body transcript-body">
        {utterances.length === 0 ? (
          <div className="empty">
            <div className="empty-orbit" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <h3>Nothing transcribed yet</h3>
            <p>
              {connection === "open"
                ? "Press “Start listening”, allow the microphone, and speak. Audio is segmented on the server and transcribed locally."
                : "Waiting for the core service. Start it with `make dev-core` and this panel will reconnect."}
            </p>
          </div>
        ) : (
          <ol className="transcript-list">
            {utterances.map((utterance) => (
              <li key={utterance.id} className="transcript-line" data-testid="transcript-item">
                <span className="transcript-time">{formatClock(utterance.start_ms)}</span>
                <div className="transcript-copy">
                  <p>{utterance.text}</p>
                  <div className="transcript-meta">
                    <span>{((utterance.end_ms - utterance.start_ms) / 1000).toFixed(1)}s audio</span>
                    <span>asr {utterance.latency_ms}ms</span>
                    {utterance.language ? <span>{utterance.language}</span> : null}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}
        <div ref={endRef} />
      </div>
    </section>
  );
}
