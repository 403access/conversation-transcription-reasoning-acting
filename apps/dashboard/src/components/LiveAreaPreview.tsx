import { Icon } from "./Icon";

export type LiveAreaPreviewKind =
  | "meter"
  | "range"
  | "conversation"
  | "transcript"
  | "reasoning"
  | "actions"
  | "processing";

const METER_BARS = [
  0.42, 0.64, 0.36, 0.78, 0.5, 0.88, 0.44, 0.7, 0.3, 0.58, 0.82, 0.46, 0.68,
  0.38, 0.74, 0.56, 0.92, 0.48, 0.66, 0.32, 0.8, 0.52, 0.62, 0.4, 0.86, 0.54,
];

const RANGE_BARS = Array.from({ length: 48 }, (_, index) =>
  Math.min(
    1,
    0.16 +
      0.72 *
        Math.abs(
          Math.sin(index * 1.31 + 0.4) * Math.cos(index * 0.47 + 0.2),
        ),
  ),
);

const MINI_WAVE = [4, 8, 5, 11, 7, 14, 9, 12, 6, 10, 5, 13, 8, 6, 11, 4];

const TRANSCRIPT_ROWS = [
  { width: "84%", played: 0.42 },
  { width: "68%", played: 0 },
  { width: "76%", played: 0 },
];

const PROCESS_ROWS = [
  { kind: "asr", width: "62%" },
  { kind: "reasoning", width: "74%" },
  { kind: "action", width: "48%" },
  { kind: "tts", width: "56%" },
];

export function LiveAreaPreview({ kind }: { kind: LiveAreaPreviewKind }) {
  if (kind === "meter") {
    return (
      <span className="area-preview area-preview-meter" aria-hidden="true">
        <svg viewBox="0 0 220 58" preserveAspectRatio="none">
          {[10, 26, 42, 54].map((y) => (
            <line key={y} className="area-preview-grid" x1="0" x2="220" y1={y} y2={y} />
          ))}
          {METER_BARS.map((value, index) => {
            const height = Math.max(3, value * 46);
            return (
              <rect
                key={index}
                className="area-preview-meter-bar"
                x={4 + index * 8.2}
                y={54 - height}
                width="4.8"
                height={height}
                rx="1"
              />
            );
          })}
        </svg>
      </span>
    );
  }

  if (kind === "range") {
    return (
      <span className="area-preview area-preview-range" aria-hidden="true">
        <svg viewBox="0 0 220 58" preserveAspectRatio="none">
          <line className="area-preview-grid" x1="0" x2="220" y1="29" y2="29" />
          {RANGE_BARS.map((value, index) => {
            const height = Math.max(1, value * 24);
            const x = 4 + index * 4.4;
            const played = x >= 66 && x <= 152;
            return (
              <rect
                key={index}
                className={`area-preview-wave-bar${played ? " is-played" : ""}`}
                x={x}
                y={29 - height}
                width="2.4"
                height={height * 2}
                rx="0.6"
              />
            );
          })}
          <rect
            className="area-preview-range-window"
            x="66"
            y="2"
            width="86"
            height="54"
            rx="4"
          />
          <line className="area-preview-range-handle" x1="66" x2="66" y1="2" y2="56" />
          <line
            className="area-preview-range-handle is-end"
            x1="152"
            x2="152"
            y1="2"
            y2="56"
          />
        </svg>
      </span>
    );
  }

  if (kind === "conversation") {
    const nodes = [
      { x: 46, y: 29, color: "#5cf2b6", r: 3.4 },
      { x: 82, y: 15, color: "#67c7ff", r: 2.6 },
      { x: 118, y: 29, color: "#5cf2b6", r: 3.2 },
      { x: 148, y: 44, color: "#ffd166", r: 2.5 },
      { x: 176, y: 29, color: "#5cf2b6", r: 3.6 },
    ];
    return (
      <span className="area-preview area-preview-conversation" aria-hidden="true">
        <svg viewBox="0 0 220 58" preserveAspectRatio="none">
          {[15, 29, 44].map((y) => (
            <line key={y} className="area-preview-lane" x1="28" x2="210" y1={y} y2={y} />
          ))}
          <polyline
            className="area-preview-link"
            points="46,29 82,15 118,29 148,44 176,29"
          />
          {[15, 29, 44].map((y, index) => (
            <circle
              key={y}
              cx="11"
              cy={y}
              r="2.2"
              fill={["#5cf2b6", "#67c7ff", "#ffd166"][index]}
            />
          ))}
          {nodes.map((node, index) => (
            <circle
              key={index}
              cx={node.x}
              cy={node.y}
              r={node.r}
              fill={node.color}
              opacity={node.color === "#5cf2b6" ? 1 : 0.65}
            />
          ))}
          <line className="area-preview-now" x1="198" x2="198" y1="4" y2="52" />
        </svg>
      </span>
    );
  }

  if (kind === "transcript") {
    return (
      <span className="area-preview area-preview-transcript" aria-hidden="true">
        {TRANSCRIPT_ROWS.map((row, index) => (
          <span className="area-preview-row" key={index}>
            <span className="area-preview-play">
              <Icon name="play" size={6} />
            </span>
            <span className="area-preview-row-body">
              <i style={{ width: row.width }} />
              <span className="area-preview-wave">
                {MINI_WAVE.map((value, barIndex) => (
                  <b
                    key={barIndex}
                    className={barIndex / MINI_WAVE.length < row.played ? "is-played" : ""}
                    style={{ height: `${value}px` }}
                  />
                ))}
              </span>
            </span>
          </span>
        ))}
      </span>
    );
  }

  if (kind === "reasoning") {
    return (
      <span className="area-preview area-preview-cards" aria-hidden="true">
        <span className="area-preview-card">
          <span className="area-preview-card-icon">
            <Icon name="sparkles" size={9} />
          </span>
          <span className="area-preview-card-lines">
            <i style={{ width: "88%" }} />
            <i style={{ width: "72%" }} />
          </span>
          <span className="area-preview-card-action">
            <Icon name="volume" size={8} />
          </span>
        </span>
        <span className="area-preview-card is-muted">
          <span className="area-preview-card-icon is-cyan">
            <Icon name="sparkles" size={9} />
          </span>
          <span className="area-preview-card-lines">
            <i style={{ width: "78%" }} />
            <i style={{ width: "58%" }} />
          </span>
        </span>
      </span>
    );
  }

  if (kind === "actions") {
    return (
      <span className="area-preview area-preview-cards" aria-hidden="true">
        <span className="area-preview-card">
          <span className="area-preview-card-icon">
            <Icon name="note" size={9} />
          </span>
          <span className="area-preview-card-lines">
            <i style={{ width: "74%" }} />
            <i style={{ width: "48%" }} />
          </span>
          <span className="area-preview-pill">OK</span>
        </span>
        <span className="area-preview-card">
          <span className="area-preview-card-icon is-cyan">
            <Icon name="task" size={9} />
          </span>
          <span className="area-preview-card-lines">
            <i style={{ width: "82%" }} />
            <i style={{ width: "56%" }} />
          </span>
          <span className="area-preview-pill is-warn">TODO</span>
        </span>
      </span>
    );
  }

  return (
    <span className="area-preview area-preview-processing" aria-hidden="true">
      {PROCESS_ROWS.map((row, index) => (
        <span className="area-preview-log-row" key={index}>
          <span className={`area-preview-kind is-${row.kind}`}>{row.kind}</span>
          <i style={{ width: row.width }} />
          <em>{["12ms", "84ms", "2ms", "31ms"][index]}</em>
        </span>
      ))}
    </span>
  );
}
