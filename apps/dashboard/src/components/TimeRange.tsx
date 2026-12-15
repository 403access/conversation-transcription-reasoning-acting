import {
  memo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { formatClock } from "../lib/format";
import { CompactWaveform } from "./Waveform";

export type TimeRangeValue = {
  start: number;
  duration: number;
};

export type TimeRangeWaveform = {
  peaks: number[];
  durationMs: number;
  currentMs: number;
  clipStartMs?: number | null;
  clipEndMs?: number | null;
  loading?: boolean;
  label: string;
  loadingLabel: string;
  emptyLabel: string;
  testId?: string;
};

export type TimeRangeLabels = {
  group: string;
  startHandle: string;
  endHandle: string;
  startValue: string;
  spanValue: string;
  empty: string;
};

type DragMode = "start" | "end" | "move";

type DragState = {
  mode: DragMode;
  start: number;
  duration: number;
  x: number;
  y: number;
  extent: number;
};

const TICK_STEPS = [
  1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000, 900_000,
  1_800_000, 3_600_000,
];

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function snap(value: number, step: number) {
  return Math.round(value / step) * step;
}

function tickStep(total: number) {
  const target = total / 6;
  return TICK_STEPS.find((step) => step >= target) ?? TICK_STEPS[TICK_STEPS.length - 1];
}

function TimeRangeBase({
  total,
  value,
  onChange,
  waveform,
  orientation = "horizontal",
  minDuration = 1000,
  step = 250,
  labels,
}: {
  total: number;
  value: TimeRangeValue;
  onChange: (value: TimeRangeValue) => void;
  waveform: TimeRangeWaveform;
  orientation?: "horizontal" | "vertical";
  minDuration?: number;
  step?: number;
  labels: TimeRangeLabels;
}) {
  const vertical = orientation === "vertical";
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [dragMode, setDragMode] = useState<DragMode | null>(null);

  const totalMs = Math.max(total, minDuration, step, 1000);
  const start = clamp(snap(value.start, step), 0, totalMs - minDuration);
  const duration = clamp(snap(value.duration, step), Math.min(minDuration, totalMs), totalMs - start);
  const end = start + duration;

  const startPct = (start / totalMs) * 100;
  const endPct = (end / totalMs) * 100;
  const widthPct = endPct - startPct;
  const narrow = widthPct < 24;

  const startEdge = startPct < 9 ? " at-left" : startPct > 91 ? " at-right" : "";
  const endEdge = endPct > 91 ? " at-right" : endPct < 9 ? " at-left" : "";

  const stepMs = tickStep(totalMs);
  const ticks: number[] = [];
  for (let at = 0; at <= totalMs; at += stepMs) ticks.push(at);
  const lastTick = ticks[ticks.length - 1];
  if (lastTick !== undefined && totalMs - lastTick >= stepMs * 0.6) ticks.push(totalMs);

  const applyEdge = (mode: "start" | "end", absolute: number, useSnap: boolean) => {
    const target = useSnap ? snap(absolute, step) : absolute;
    if (mode === "start") {
      const nextStart = clamp(target, 0, end - minDuration);
      onChange({ start: nextStart, duration: end - nextStart });
      return;
    }
    const nextEnd = clamp(target, start + minDuration, totalMs);
    onChange({ start, duration: nextEnd - start });
  };

  const beginDrag = (event: ReactPointerEvent<HTMLElement>, mode: DragMode) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const extent = vertical ? rect.height : rect.width;
    if (extent <= 0) return;

    event.preventDefault();
    event.stopPropagation();
    if (mode !== "move") {
      event.currentTarget.focus({ preventScroll: true });
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* pointer capture can be unavailable in some embedded browsers */
    }
    dragRef.current = {
      mode,
      start,
      duration,
      x: event.clientX,
      y: event.clientY,
      extent,
    };
    setDragMode(mode);
  };

  const finishDrag = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDragMode(null);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const delta =
      ((vertical ? event.clientY - drag.y : event.clientX - drag.x) / drag.extent) *
      totalMs;
    const fixedEnd = drag.start + drag.duration;

    if (drag.mode === "move") {
      const nextStart = clamp(snap(drag.start + delta, step), 0, totalMs - drag.duration);
      onChange({ start: nextStart, duration: drag.duration });
      return;
    }

    if (drag.mode === "start") {
      const nextStart = clamp(snap(drag.start + delta, step), 0, fixedEnd - minDuration);
      onChange({ start: nextStart, duration: fixedEnd - nextStart });
      return;
    }

    const nextEnd = clamp(
      snap(fixedEnd + delta, step),
      drag.start + minDuration,
      totalMs,
    );
    onChange({ start: drag.start, duration: nextEnd - drag.start });
  };

  const handleKeyDown = (
    event: ReactKeyboardEvent<HTMLDivElement>,
    mode: "start" | "end",
  ) => {
    const big = step * 10;
    const amount = event.shiftKey ? big : step;
    const current = mode === "start" ? start : end;
    let target: number | null = null;

    switch (event.key) {
      case "ArrowLeft":
      case "ArrowDown":
        target = current - amount;
        break;
      case "ArrowRight":
      case "ArrowUp":
        target = current + amount;
        break;
      case "PageDown":
        target = current - big;
        break;
      case "PageUp":
        target = current + big;
        break;
      case "Home":
        target = mode === "start" ? 0 : start + minDuration;
        break;
      case "End":
        target = mode === "start" ? end - minDuration : totalMs;
        break;
      default:
        return;
    }

    event.preventDefault();
    applyEdge(mode, target, event.key !== "Home" && event.key !== "End");
  };

  return (
    <div
      className={`time-range${vertical ? " is-vertical" : ""}${
        dragMode ? ` is-dragging is-dragging-${dragMode}` : ""
      }`}
      role="group"
      aria-label={labels.group}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      data-testid="time-range"
      data-orientation={orientation}
    >
      <div className="time-range-readouts" aria-hidden="true">
        <span
          className={`time-range-chip is-start${startEdge}`}
          style={vertical ? { top: `${startPct}%` } : { left: `${startPct}%` }}
        >
          <em>{labels.startValue}</em>
          <strong>{formatClock(start)}</strong>
        </span>
        <span
          className={`time-range-chip is-end${endEdge}${narrow ? " is-stacked" : ""}`}
          style={vertical ? { top: `${endPct}%` } : { left: `${endPct}%` }}
        >
          <em>{labels.spanValue}</em>
          <strong>{formatClock(duration)}</strong>
        </span>
      </div>

      <div
        ref={trackRef}
        className="time-range-track"
        onDoubleClick={() => onChange({ start: 0, duration: totalMs })}
      >
        <CompactWaveform
          className="time-range-waveform"
          peaks={waveform.peaks}
          durationMs={Math.max(1, waveform.durationMs)}
          spanMs={totalMs}
          currentMs={waveform.currentMs}
          clipStartMs={waveform.clipStartMs}
          clipEndMs={waveform.clipEndMs}
          active={waveform.currentMs > 0}
          orientation={orientation}
          label={waveform.label}
          testId={waveform.testId ?? "live-waveform"}
        />

        {waveform.loading || waveform.peaks.length === 0 ? (
          <span className="time-range-empty">
            {waveform.loading ? waveform.loadingLabel : waveform.emptyLabel}
          </span>
        ) : null}

        <div
          className="time-range-window"
          style={
            vertical
              ? { top: `${startPct}%`, height: `${widthPct}%` }
              : { left: `${startPct}%`, width: `${widthPct}%` }
          }
          onPointerDown={(event) => beginDrag(event, "move")}
          onLostPointerCapture={finishDrag}
        >
          <span className="time-range-scan" aria-hidden="true" />
        </div>

        <div
          role="slider"
          tabIndex={0}
          aria-label={labels.startHandle}
          aria-orientation={orientation}
          aria-valuemin={0}
          aria-valuemax={Math.round(end - minDuration)}
          aria-valuenow={Math.round(start)}
          aria-valuetext={formatClock(start)}
          className="time-range-handle is-start"
          style={vertical ? { top: `${startPct}%` } : { left: `${startPct}%` }}
          onPointerDown={(event) => beginDrag(event, "start")}
          onKeyDown={(event) => handleKeyDown(event, "start")}
          onLostPointerCapture={finishDrag}
          data-testid="time-range-start"
        >
          <span className="time-range-handle-pip" aria-hidden="true" />
        </div>

        <div
          role="slider"
          tabIndex={0}
          aria-label={labels.endHandle}
          aria-orientation={orientation}
          aria-valuemin={Math.round(start + minDuration)}
          aria-valuemax={Math.round(totalMs)}
          aria-valuenow={Math.round(end)}
          aria-valuetext={`${formatClock(end)} · ${labels.spanValue} ${formatClock(duration)}`}
          className="time-range-handle is-end"
          style={vertical ? { top: `${endPct}%` } : { left: `${endPct}%` }}
          onPointerDown={(event) => beginDrag(event, "end")}
          onKeyDown={(event) => handleKeyDown(event, "end")}
          onLostPointerCapture={finishDrag}
          data-testid="time-range-end"
        >
          <span className="time-range-handle-pip" aria-hidden="true" />
        </div>
      </div>

      <div className="time-range-scale" aria-hidden="true">
        {ticks.map((tick, index) => (
          <span
            key={`${tick}-${index}`}
            className={`time-range-tick${
              index === 0
                ? " at-start"
                : tick === totalMs
                  ? " at-end"
                  : ""
            }`}
            style={
              vertical
                ? { top: `${(tick / totalMs) * 100}%` }
                : { left: `${(tick / totalMs) * 100}%` }
            }
          >
            <i />
            <em>{formatClock(tick)}</em>
          </span>
        ))}
      </div>
    </div>
  );
}

export const TimeRange = memo(TimeRangeBase);
