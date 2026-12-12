import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "../components/Icon";
import {
  FLOW_COPY,
  GUARDS,
  LAYERS,
  LIMITS,
  STAGES,
  STATS,
  TRACE,
  type GlyphName,
  type Language,
  type Localized,
} from "../lib/flowContent";
import { links } from "../lib/format";

function readLanguage(): Language {
  return document.documentElement.lang === "de" ? "de" : "en";
}

function useDocumentLanguage(): Language {
  const [language, setLanguage] = useState<Language>(readLanguage);

  useEffect(() => {
    const update = () => setLanguage(readLanguage());
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    window.addEventListener("storage", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("storage", update);
    };
  }, []);

  return language;
}

const GLYPHS: Record<GlyphName, ReactNode> = {
  open: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M3 9h18" />
      <path d="M6.5 6.5h.01M9.5 6.5h.01" />
    </>
  ),
  capture: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <path d="M12 18v3" />
    </>
  ),
  segment: <path d="M3 12h2M8 7v10M12 4v16M16 9v6M20 12h1" />,
  transcribe: <path d="M5 6h14M5 10h14M5 14h9M5 18h6" />,
  reason: (
    <>
      <path d="M12 3l1.8 4.6L18.4 9.4 13.8 11.2 12 15.8 10.2 11.2 5.6 9.4 10.2 7.6z" />
      <path d="M18 14l.9 2.2 2.1.8-2.1.8L18 20l-.9-2.2-2.1-.8 2.1-.8z" />
    </>
  ),
  parse: (
    <>
      <path d="M9 4H7.5A1.5 1.5 0 0 0 6 5.5v4a2.5 2.5 0 0 1-2.5 2.5A2.5 2.5 0 0 1 6 14.5v4A1.5 1.5 0 0 0 7.5 20H9" />
      <path d="M15 4h1.5A1.5 1.5 0 0 1 18 5.5v4a2.5 2.5 0 0 0 2.5 2.5A2.5 2.5 0 0 0 18 14.5v4a1.5 1.5 0 0 1-1.5 1.5H15" />
      <path d="M12 9v6" />
    </>
  ),
  act: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M8 12l3 3 5-6" />
    </>
  ),
  speak: (
    <>
      <path d="M11 5L6 9H3v6h3l5 4z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18.5 5.5a9 9 0 0 1 0 13" />
    </>
  ),
  review: (
    <>
      <rect x="3" y="4" width="18" height="13" rx="2" />
      <path d="M8 21h8M12 17v4" />
      <path d="M10 8.5l4 2.2-4 2.2z" />
    </>
  ),
  play: <path d="M8 5l11 7-11 7z" />,
  pause: (
    <>
      <rect x="7" y="5" width="3.5" height="14" rx="1" />
      <rect x="13.5" y="5" width="3.5" height="14" rx="1" />
    </>
  ),
};

function StageGlyph({ name, size = 20 }: { name: GlyphName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {GLYPHS[name]}
    </svg>
  );
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function FlowPage() {
  const lang = useDocumentLanguage();
  const [activeIndex, setActiveIndex] = useState(0);
  const [playing, setPlaying] = useState(false);

  const tr = (value: Localized): string => value[lang];
  const stage = STAGES[activeIndex];

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setActiveIndex((index) => (index + 1) % STAGES.length);
    }, 1900);
    return () => window.clearInterval(timer);
  }, [playing]);

  const selectStage = (index: number) => {
    setPlaying(false);
    setActiveIndex(index);
  };

  const togglePlay = () => {
    if (!playing && activeIndex === STAGES.length - 1) setActiveIndex(0);
    setPlaying((value) => !value);
  };

  return (
    <div className="page flow-page">
      <header className="page-head flow-hero">
        <div>
          <span className="eyebrow">{tr(FLOW_COPY.eyebrow)}</span>
          <h1>{tr(FLOW_COPY.title)}</h1>
          <p className="lede">{tr(FLOW_COPY.lede)}</p>
        </div>
        <div className="flow-controls">
          <button
            type="button"
            className={`button ${playing ? "ghost" : "primary"}`}
            onClick={togglePlay}
            aria-pressed={playing}
          >
            <StageGlyph name={playing ? "pause" : "play"} size={14} />
            {tr(playing ? FLOW_COPY.pause : FLOW_COPY.play)}
          </button>
          <span className="flow-controls-note">{tr(FLOW_COPY.clickHint)}</span>
        </div>
      </header>

      <div className="flow-stats">
        {STATS.map((stat) => (
          <div className="flow-stat" key={stat.value}>
            <strong>{stat.value}</strong>
            <span>{tr(stat.label)}</span>
          </div>
        ))}
      </div>

      <section className="panel flow-stage-panel">
        <header className="panel-head">
          <div>
            <h2>{tr(FLOW_COPY.pipelineTitle)}</h2>
            <p>{tr(FLOW_COPY.pipelineSubtitle)}</p>
          </div>
          <span className="flow-progress">
            {pad(activeIndex + 1)} / {pad(STAGES.length)}
          </span>
        </header>

        <ol className="flow-rail" aria-label={tr(FLOW_COPY.pipelineTitle)}>
          {STAGES.map((item, index) => {
            const active = index === activeIndex;
            const passed = index <= activeIndex;
            return (
              <li
                key={item.id}
                className={`${active ? "is-active" : ""} ${passed ? "is-passed" : ""}`.trim()}
              >
                <button
                  type="button"
                  className="flow-node-button"
                  onClick={() => selectStage(index)}
                  aria-pressed={active}
                >
                  <span className="flow-node">
                    <StageGlyph name={item.glyph} />
                    <span className="flow-node-index">{pad(index + 1)}</span>
                  </span>
                  <span className="flow-label">{tr(item.label)}</span>
                  <span className="flow-module">{item.moduleTag}</span>
                </button>
              </li>
            );
          })}
        </ol>

        <div className="flow-detail">
          <div>
            <span className="flow-stage-tag">
              {tr(FLOW_COPY.stageWord)} {pad(activeIndex + 1)} · {tr(stage.label)}
            </span>
            <h2>{tr(stage.functional.title)}</h2>
            <p className="flow-detail-lede">{tr(stage.functional.body)}</p>
          </div>

          <div className="flow-detail-grid">
            <div className="flow-pane">
              <h3 className="subhead">{tr(FLOW_COPY.functionalHeading)}</h3>
              <dl className="flow-facts">
                {stage.functional.facts.map((fact) => (
                  <div key={tr(fact.label)}>
                    <dt>{tr(fact.label)}</dt>
                    <dd>{tr(fact.value)}</dd>
                  </div>
                ))}
              </dl>
              <span className="flow-watermark" aria-hidden="true">
                {pad(activeIndex + 1)}
              </span>
            </div>

            <div className="flow-pane flow-pane-tech">
              <h3 className="subhead">{tr(FLOW_COPY.technicalHeading)}</h3>
              <p className="flow-tech-body">{tr(stage.technical.body)}</p>
              <dl className="flow-wire">
                <div>
                  <dt>{tr(FLOW_COPY.module)}</dt>
                  <dd>
                    <code>{stage.technical.module}</code>
                  </dd>
                </div>
                <div>
                  <dt>{tr(FLOW_COPY.inbound)}</dt>
                  <dd>{tr(stage.technical.inbound)}</dd>
                </div>
                <div>
                  <dt>{tr(FLOW_COPY.outbound)}</dt>
                  <dd>{tr(stage.technical.outbound)}</dd>
                </div>
              </dl>
              <div className="flow-events" aria-label="Related events">
                {stage.technical.events.map((event) => (
                  <span className="flow-event" key={event}>
                    {event}
                  </span>
                ))}
              </div>
              <div className="flow-guard">
                <Icon name="alert" size={14} />
                <span>
                  <strong>{tr(FLOW_COPY.failurePath)}</strong> {tr(stage.technical.guard)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="panel flow-map">
        <header className="panel-head">
          <div>
            <h2>{tr(FLOW_COPY.mapTitle)}</h2>
            <p>{tr(FLOW_COPY.mapSubtitle)}</p>
          </div>
          <span className="badge badge-accent">
            <span className="badge-dot" />
            {tr(FLOW_COPY.localOnly)}
          </span>
        </header>
        <div className="flow-map-body">
          {LAYERS.map((layer, index) => (
            <div className="flow-layer" key={layer.name.en}>
              <div className="flow-layer-label">
                <span>{pad(index + 1)}</span>
                <strong>{tr(layer.name)}</strong>
                <em>{tr(layer.meta)}</em>
              </div>
              <div className="flow-layer-chips">
                {layer.items.map((item) => (
                  <span
                    className={`flow-chip ${layer.name.en === "State" ? "flow-chip-state" : ""}`.trim()}
                    key={item.en}
                  >
                    {tr(item)}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="panel flow-trace-panel">
        <header className="panel-head">
          <div>
            <h2>{tr(FLOW_COPY.traceTitle)}</h2>
            <p>{tr(FLOW_COPY.traceSubtitle)}</p>
          </div>
          <span className="flow-trace-legend">
            <span className="flow-trace-key" data-dir="up">
              {tr(FLOW_COPY.legendUp)}
            </span>
            <span className="flow-trace-key" data-dir="down">
              {tr(FLOW_COPY.legendDown)}
            </span>
            <span className="flow-trace-key" data-dir="state">
              {tr(FLOW_COPY.legendState)}
            </span>
          </span>
        </header>
        <ol className="flow-trace">
          {TRACE.map((row, index) => (
            <li
              key={`${row.stage}-${index}`}
              className={`flow-trace-row ${row.stage === stage.id ? "is-focus" : ""}`.trim()}
              data-dir={row.direction}
            >
              <span className="flow-trace-num">{pad(index + 1)}</span>
              <div className="flow-trace-main">
                <div className="flow-trace-meta">
                  <span className="flow-trace-actor">{tr(row.actor)}</span>
                  <code>{row.event}</code>
                </div>
                <p>{tr(row.detail)}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="panel flow-guards-panel">
        <header className="panel-head">
          <div>
            <h2>{tr(FLOW_COPY.guardsTitle)}</h2>
            <p>{tr(FLOW_COPY.guardsSubtitle)}</p>
          </div>
        </header>
        <div className="flow-guards">
          {GUARDS.map((guard, index) => (
            <article className="flow-guard-card" key={guard.title.en}>
              <span className="flow-guard-index">{pad(index + 1)}</span>
              <h3>{tr(guard.title)}</h3>
              <p>{tr(guard.body)}</p>
            </article>
          ))}
        </div>
      </section>

      <div className="flow-limits">
        <strong>{tr(FLOW_COPY.limitsTitle)}</strong>
        {LIMITS.map((limit) => (
          <span key={limit.en}>{tr(limit)}</span>
        ))}
      </div>

      <div className="flow-footnote">
        <span>{tr(FLOW_COPY.footnote)}</span>
        <a className="text-link" href={links.docs} target="_blank" rel="noreferrer">
          {tr(FLOW_COPY.docsLink)} <Icon name="external" size={13} />
        </a>
      </div>
    </div>
  );
}
