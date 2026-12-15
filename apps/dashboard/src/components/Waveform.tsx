import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { formatClock } from "../lib/format";

const PAD = 2;
const SEEK_STEP_MS = 5_000;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function withAlpha(color: string, alpha: number): string {
  const hex = color.trim();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(hex);
  if (short) {
    const [, r, g, b] = short;
    return `rgba(${parseInt(r + r, 16)}, ${parseInt(g + g, 16)}, ${parseInt(b + b, 16)}, ${alpha})`;
  }
  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (long) {
    return `rgba(${parseInt(long[1], 16)}, ${parseInt(long[2], 16)}, ${parseInt(long[3], 16)}, ${alpha})`;
  }
  return color;
}

/** Collapse an arbitrary number of peaks into one value per pixel column. */
function toColumns(peaks: number[], columns: number): number[] {
  const merged = new Array<number>(columns).fill(0);
  if (!peaks.length) return merged;
  for (let index = 0; index < peaks.length; index += 1) {
    const column = Math.min(columns - 1, Math.floor((index / peaks.length) * columns));
    merged[column] = Math.max(merged[column], peaks[index]);
  }
  return merged;
}

export function Waveform({
  peaks,
  durationMs,
  currentMs,
  onSeek,
  label,
  hint,
  loadingLabel,
  emptyLabel,
  loading = false,
  testId = "recording-waveform",
}: {
  peaks: number[];
  durationMs: number;
  currentMs: number;
  onSeek?: (ms: number) => void;
  label: string;
  hint?: string;
  loadingLabel: string;
  emptyLabel: string;
  loading?: boolean;
  testId?: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef(false);
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  const [hover, setHover] = useState<{ x: number; ms: number } | null>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      setWidth((current) => (Math.abs(current - rect.width) < 1 ? current : rect.width));
      setHeight((current) => (Math.abs(current - rect.height) < 1 ? current : rect.height));
    });
    observer.observe(wrap);
    setWidth(wrap.clientWidth);
    setHeight(wrap.clientHeight);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const cssWidth = wrap.clientWidth;
    const cssHeight = wrap.clientHeight;
    if (cssWidth <= 0 || cssHeight <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);

    const styles = getComputedStyle(wrap);
    const accent = styles.getPropertyValue("--accent").trim() || "#5cf2b6";
    const cyan = styles.getPropertyValue("--cyan").trim() || "#67c7ff";
    const line = styles.getPropertyValue("--line").trim() || "#1c2b30";
    const muted = styles.getPropertyValue("--muted").trim() || "#8aa29c";

    const mid = cssHeight / 2;
    const plotWidth = Math.max(1, cssWidth - PAD * 2);
    const maxBarHeight = Math.max(2, mid - 5);
    const duration = Math.max(1, durationMs);
    const fraction = clamp(currentMs / duration, 0, 1);
    const playedX = PAD + plotWidth * fraction;

    // Center line keeps silent passages legible.
    ctx.strokeStyle = withAlpha(line, 0.9);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD, mid + 0.5);
    ctx.lineTo(cssWidth - PAD, mid + 0.5);
    ctx.stroke();

    if (peaks.length) {
      const columns = Math.max(1, Math.min(peaks.length, Math.floor(plotWidth)));
      const values = toColumns(peaks, columns);
      const columnWidth = plotWidth / columns;
      const barWidth = Math.max(1, columnWidth - (columns > 220 ? 0 : 1));
      for (let index = 0; index < columns; index += 1) {
        const x = PAD + index * columnWidth;
        const amplitude = Math.pow(clamp(values[index], 0, 1), 0.65);
        const barHeight = Math.max(0.75, amplitude * maxBarHeight);
        ctx.fillStyle = x < playedX ? accent : withAlpha(accent, 0.24);
        ctx.fillRect(x, mid - barHeight, barWidth, barHeight * 2);
      }
    }

    if (hover) {
      ctx.strokeStyle = withAlpha(muted, 0.5);
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(hover.x, 2);
      ctx.lineTo(hover.x, cssHeight - 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (peaks.length) {
      ctx.strokeStyle = withAlpha(accent, 0.9);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(playedX, 2);
      ctx.lineTo(playedX, cssHeight - 2);
      ctx.stroke();

      ctx.fillStyle = cyan;
      ctx.shadowColor = withAlpha(accent, 0.8);
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(playedX, mid, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }, [peaks, durationMs, currentMs, width, height, hover]);

  const timeAt = (clientX: number): number => {
    const canvas = canvasRef.current;
    if (!canvas) return 0;
    const rect = canvas.getBoundingClientRect();
    const plotWidth = Math.max(1, rect.width - PAD * 2);
    const fraction = clamp((clientX - rect.left - PAD) / plotWidth, 0, 1);
    return fraction * Math.max(1, durationMs);
  };

  const xAt = (ms: number): number => {
    const canvas = canvasRef.current;
    if (!canvas) return PAD;
    const plotWidth = Math.max(1, canvas.getBoundingClientRect().width - PAD * 2);
    return PAD + clamp(ms / Math.max(1, durationMs), 0, 1) * plotWidth;
  };

  const updateHover = (clientX: number) => {
    const ms = timeAt(clientX);
    setHover({ x: xAt(ms), ms });
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!peaks.length || !onSeek) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = true;
    const ms = timeAt(event.clientX);
    onSeek?.(ms);
    setHover({ x: xAt(ms), ms });
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!peaks.length || !onSeek) return;
    updateHover(event.clientX);
    if (dragRef.current) onSeek?.(timeAt(event.clientX));
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    dragRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onPointerLeave = () => {
    setHover(null);
    dragRef.current = false;
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (!peaks.length || !onSeek) return;
    const duration = Math.max(1, durationMs);
    let target: number | null = null;
    if (event.key === "ArrowLeft") target = currentMs - SEEK_STEP_MS;
    else if (event.key === "ArrowRight") target = currentMs + SEEK_STEP_MS;
    else if (event.key === "Home") target = 0;
    else if (event.key === "End") target = duration;
    if (target === null) return;
    event.preventDefault();
    onSeek?.(clamp(target, 0, duration));
  };

  const showState = loading || !peaks.length;
  const tooltipLeft = hover ? clamp(hover.x, 30, Math.max(30, width - 30)) : 0;

  return (
    <div className="recording-waveform-block">
      <div
        className={`recording-waveform${onSeek ? "" : " is-static"}`}
        ref={wrapRef}
        data-testid={testId}
        data-peaks={peaks.length}
      >
        <canvas
          ref={canvasRef}
          className="recording-waveform-canvas"
          role={onSeek ? "slider" : "img"}
          tabIndex={onSeek ? 0 : undefined}
          aria-label={label}
          aria-valuemin={onSeek ? 0 : undefined}
          aria-valuemax={onSeek ? Math.round(durationMs) : undefined}
          aria-valuenow={onSeek ? Math.round(currentMs) : undefined}
          aria-valuetext={
            onSeek ? `${formatClock(currentMs)} / ${formatClock(durationMs)}` : undefined
          }
          onPointerDown={onSeek ? onPointerDown : undefined}
          onPointerMove={onSeek ? onPointerMove : undefined}
          onPointerUp={onSeek ? onPointerUp : undefined}
          onPointerCancel={onSeek ? onPointerUp : undefined}
          onPointerLeave={onSeek ? onPointerLeave : undefined}
          onKeyDown={onSeek ? onKeyDown : undefined}
        />
        {showState ? (
          <span className="recording-waveform-state">
            {loading ? loadingLabel : emptyLabel}
          </span>
        ) : null}
        {hover && !showState && onSeek ? (
          <span className="recording-waveform-tooltip" style={{ left: tooltipLeft }}>
            {formatClock(hover.ms)}
          </span>
        ) : null}
      </div>
      {hint ? <p className="recording-waveform-hint">{hint}</p> : null}
    </div>
  );
}

/** Non-interactive waveform used inside transcript rows.
 *
 * It shares the recording waveform's canvas renderer (center line, mirrored
 * pixel bars, played highlight and playhead) but renders just one utterance.
 */
export function CompactWaveform({
  peaks,
  durationMs,
  spanMs,
  currentMs,
  clipStartMs,
  clipEndMs,
  active = false,
  orientation = "horizontal",
  label,
  testId,
  className,
}: {
  peaks: number[];
  durationMs: number;
  spanMs?: number;
  currentMs: number;
  clipStartMs?: number | null;
  clipEndMs?: number | null;
  active?: boolean;
  orientation?: "horizontal" | "vertical";
  label: string;
  testId?: string;
  className?: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      setWidth((current) => (Math.abs(current - rect.width) < 1 ? current : rect.width));
      setHeight((current) => (Math.abs(current - rect.height) < 1 ? current : rect.height));
    });
    observer.observe(wrap);
    setWidth(wrap.clientWidth);
    setHeight(wrap.clientHeight);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const cssWidth = wrap.clientWidth;
    const cssHeight = wrap.clientHeight;
    if (cssWidth <= 0 || cssHeight <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);

    const styles = getComputedStyle(wrap);
    const accent = styles.getPropertyValue("--accent").trim() || "#5cf2b6";
    const cyan = styles.getPropertyValue("--cyan").trim() || "#67c7ff";
    const line = styles.getPropertyValue("--line").trim() || "#1c2b30";

    const timeline = Math.max(1, spanMs ?? durationMs);
    const waveformFraction = clamp(durationMs / timeline, 0, 1);
    const hasClip =
      active &&
      clipStartMs != null &&
      clipEndMs != null &&
      clipEndMs > clipStartMs;
    const clipStartFraction = hasClip
      ? clamp((clipStartMs ?? 0) / timeline, 0, 1)
      : 0;
    const clipEndFraction = hasClip
      ? clamp((clipEndMs ?? timeline) / timeline, 0, 1)
      : 1;
    const currentFraction = clamp(currentMs / timeline, 0, 1);
    const fraction = hasClip
      ? clamp(currentFraction, clipStartFraction, clipEndFraction)
      : currentFraction;
    const pendingAlpha = withAlpha(accent, 0.46);
    const idleAlpha = withAlpha(accent, 0.24);

    if (orientation === "vertical") {
      const mid = cssWidth / 2;
      const plotHeight = Math.max(1, cssHeight - PAD * 2);
      const maxBarHeight = Math.max(2, mid - 4);
      const waveformHeight = Math.max(1, plotHeight * waveformFraction);
      const playedY = PAD + plotHeight * fraction;
      const clipStartY = PAD + plotHeight * clipStartFraction;
      const clipEndY = PAD + plotHeight * clipEndFraction;

      ctx.strokeStyle = withAlpha(line, 0.9);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(mid + 0.5, PAD);
      ctx.lineTo(mid + 0.5, cssHeight - PAD);
      ctx.stroke();

      if (peaks.length) {
        const rows = Math.max(1, Math.min(peaks.length, Math.floor(waveformHeight)));
        const values = toColumns(peaks, rows);
        const rowHeight = waveformHeight / rows;
        const barHeight = Math.max(1, rowHeight - (rows > 220 ? 0 : 1));
        for (let index = 0; index < rows; index += 1) {
          const y = PAD + index * rowHeight;
          const centerY = y + rowHeight / 2;
          const amplitude = Math.pow(clamp(values[index], 0, 1), 0.65);
          const barWidth = Math.max(0.75, amplitude * maxBarHeight);
          if (hasClip) {
            if (centerY < clipStartY || centerY > clipEndY) {
              ctx.fillStyle = idleAlpha;
            } else if (centerY < playedY) {
              ctx.fillStyle = accent;
            } else {
              ctx.fillStyle = pendingAlpha;
            }
          } else {
            ctx.fillStyle = centerY < playedY ? accent : idleAlpha;
          }
          ctx.fillRect(mid - barWidth, y, barWidth * 2, barHeight);
        }
      }

      if (peaks.length && active) {
        if (hasClip) {
          ctx.strokeStyle = withAlpha(accent, 0.75);
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(2, clipStartY);
          ctx.lineTo(cssWidth - 2, clipStartY);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = accent;
          ctx.beginPath();
          ctx.moveTo(2, clipStartY);
          ctx.lineTo(8, clipStartY - 3.5);
          ctx.lineTo(8, clipStartY + 3.5);
          ctx.closePath();
          ctx.fill();

          ctx.strokeStyle = withAlpha(cyan, 0.85);
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(2, clipEndY);
          ctx.lineTo(cssWidth - 2, clipEndY);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = cyan;
          ctx.beginPath();
          ctx.moveTo(cssWidth - 2, clipEndY);
          ctx.lineTo(cssWidth - 8, clipEndY - 3.5);
          ctx.lineTo(cssWidth - 8, clipEndY + 3.5);
          ctx.closePath();
          ctx.fill();
        }

        ctx.strokeStyle = withAlpha(accent, 0.9);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(2, playedY);
        ctx.lineTo(cssWidth - 2, playedY);
        ctx.stroke();

        ctx.fillStyle = cyan;
        ctx.shadowColor = withAlpha(accent, 0.8);
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(mid, playedY, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      return;
    }

    const mid = cssHeight / 2;
    const plotWidth = Math.max(1, cssWidth - PAD * 2);
    const maxBarHeight = Math.max(2, mid - 4);
    const waveformWidth = Math.max(1, plotWidth * waveformFraction);
    const playedX = PAD + plotWidth * fraction;
    const clipStartX = PAD + plotWidth * clipStartFraction;
    const clipEndX = PAD + plotWidth * clipEndFraction;

    ctx.strokeStyle = withAlpha(line, 0.9);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD, mid + 0.5);
    ctx.lineTo(cssWidth - PAD, mid + 0.5);
    ctx.stroke();

    if (peaks.length) {
      const columns = Math.max(1, Math.min(peaks.length, Math.floor(waveformWidth)));
      const values = toColumns(peaks, columns);
      const columnWidth = waveformWidth / columns;
      const barWidth = Math.max(1, columnWidth - (columns > 220 ? 0 : 1));
      for (let index = 0; index < columns; index += 1) {
        const x = PAD + index * columnWidth;
        const centerX = x + columnWidth / 2;
        const amplitude = Math.pow(clamp(values[index], 0, 1), 0.65);
        const barHeight = Math.max(0.75, amplitude * maxBarHeight);
        if (hasClip) {
          if (centerX < clipStartX || centerX > clipEndX) {
            ctx.fillStyle = idleAlpha;
          } else if (centerX < playedX) {
            ctx.fillStyle = accent;
          } else {
            ctx.fillStyle = pendingAlpha;
          }
        } else {
          ctx.fillStyle = centerX < playedX ? accent : idleAlpha;
        }
        ctx.fillRect(x, mid - barHeight, barWidth, barHeight * 2);
      }
    }

    if (peaks.length && active) {
      if (hasClip) {
        ctx.strokeStyle = withAlpha(accent, 0.75);
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(clipStartX, 2);
        ctx.lineTo(clipStartX, cssHeight - 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.moveTo(clipStartX, 2);
        ctx.lineTo(clipStartX - 3.5, 8);
        ctx.lineTo(clipStartX + 3.5, 8);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = withAlpha(cyan, 0.85);
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(clipEndX, 2);
        ctx.lineTo(clipEndX, cssHeight - 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = cyan;
        ctx.beginPath();
        ctx.moveTo(clipEndX, cssHeight - 2);
        ctx.lineTo(clipEndX - 3.5, cssHeight - 8);
        ctx.lineTo(clipEndX + 3.5, cssHeight - 8);
        ctx.closePath();
        ctx.fill();
      }

      ctx.strokeStyle = withAlpha(accent, 0.9);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(playedX, 2);
      ctx.lineTo(playedX, cssHeight - 2);
      ctx.stroke();

      ctx.fillStyle = cyan;
      ctx.shadowColor = withAlpha(accent, 0.8);
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(playedX, mid, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }, [
    peaks,
    durationMs,
    spanMs,
    currentMs,
    clipStartMs,
    clipEndMs,
    width,
    height,
    active,
    orientation,
  ]);

  const showEmpty = !peaks.length;
  return (
    <div
      className={`transcript-waveform${showEmpty ? " is-empty" : ""}${
        className ? ` ${className}` : ""
      }`}
      ref={wrapRef}
      role="img"
      aria-label={label}
      title={label}
      data-testid={testId}
      data-peaks={peaks.length}
      data-orientation={orientation}
      data-clip-start={clipStartMs ?? undefined}
      data-clip-end={clipEndMs ?? undefined}
    >
      <canvas ref={canvasRef} className="transcript-waveform-canvas" aria-hidden="true" />
    </div>
  );
}

