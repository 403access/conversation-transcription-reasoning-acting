import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { formatClock } from "../lib/format";
import { useI18n } from "../lib/i18n";
import type { Utterance } from "../lib/protocol";
import { Icon } from "./Icon";

const TURN_GAP_MS = 1500;
const INFERRED_SPEAKERS = 3;
const PALETTE = ["#5cf2b6", "#67c7ff", "#ffd166", "#c7a6ff", "#ff9ecb", "#8ee6a8"];
const TICK_STEPS = [
  1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000, 900_000,
  1_800_000, 3_600_000,
];

type SpeakerLane = {
  key: string;
  label: string;
  color: string;
  inferred: boolean;
  dominant: boolean;
  totalMs: number;
  count: number;
  firstMs: number;
};

type UtteranceNode = {
  utterance: Utterance;
  lane: SpeakerLane;
  x: number;
  y: number;
  radius: number;
};

type HoverState = {
  id: string;
  x: number;
  y: number;
  below: boolean;
};

type Graph = {
  lanes: SpeakerLane[];
  byUtterance: Map<string, SpeakerLane>;
  inferred: boolean;
};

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

function prettifySpeaker(value: string): string {
  const cleaned = value.replace(/[_-]+/g, " ").trim();
  if (!cleaned) return "?";
  if (/^speaker\s*\d+$/i.test(cleaned)) {
    return cleaned.replace(/^speaker\s*/i, "Speaker ");
  }
  return cleaned.length > 18 ? `${cleaned.slice(0, 17)}…` : cleaned;
}

function sortUtterances(utterances: Utterance[]): Utterance[] {
  return [...utterances].sort((a, b) => {
    if (a.start_ms !== b.start_ms) return a.start_ms - b.start_ms;
    return a.created_at.localeCompare(b.created_at);
  });
}

function buildGraph(utterances: Utterance[]): Graph {
  const sorted = sortUtterances(utterances);
  const byUtterance = new Map<string, SpeakerLane>();
  if (sorted.length === 0) {
    return { lanes: [], byUtterance, inferred: false };
  }

  const explicit = sorted.some((utterance) => Boolean(utterance.speaker));
  const laneByKey = new Map<string, SpeakerLane>();
  const assignments: { utterance: Utterance; key: string; label: string }[] = [];

  if (explicit) {
    for (const utterance of sorted) {
      const raw = utterance.speaker?.trim() || "unlabelled";
      assignments.push({
        utterance,
        key: `speaker:${raw}`,
        label: utterance.speaker ? prettifySpeaker(raw) : "?",
      });
    }
  } else {
    let turn = 0;
    let lastEnd: number | null = null;
    for (const utterance of sorted) {
      if (lastEnd !== null && utterance.start_ms - lastEnd >= TURN_GAP_MS) {
        turn = (turn + 1) % INFERRED_SPEAKERS;
      }
      const label = String.fromCharCode(65 + turn);
      assignments.push({ utterance, key: `inferred:${label}`, label });
      lastEnd = Math.max(lastEnd ?? utterance.end_ms, utterance.end_ms);
    }
  }

  for (const assignment of assignments) {
    let lane = laneByKey.get(assignment.key);
    if (!lane) {
      lane = {
        key: assignment.key,
        label: assignment.label,
        color: PALETTE[laneByKey.size % PALETTE.length],
        inferred: !explicit,
        dominant: false,
        totalMs: 0,
        count: 0,
        firstMs: assignment.utterance.start_ms,
      };
      laneByKey.set(assignment.key, lane);
    }
    lane.totalMs += Math.max(0, assignment.utterance.end_ms - assignment.utterance.start_ms);
    lane.count += 1;
    lane.firstMs = Math.min(lane.firstMs, assignment.utterance.start_ms);
    byUtterance.set(assignment.utterance.id, lane);
  }

  const lanes = [...laneByKey.values()].sort((a, b) => a.firstMs - b.firstMs);
  const dominant = lanes.reduce((best, lane) =>
    lane.totalMs > best.totalMs ||
    (lane.totalMs === best.totalMs && lane.count > best.count)
      ? lane
      : best,
  );
  dominant.dominant = true;

  return {
    lanes,
    byUtterance,
    inferred: !explicit,
  };
}

function tickStep(spanMs: number, width: number): number {
  const target = spanMs / Math.max(3, Math.floor(width / 88));
  return TICK_STEPS.find((step) => step >= target) ?? TICK_STEPS[TICK_STEPS.length - 1];
}

function ConversationCanvasBase({
  utterances,
  total,
  active = false,
  orientation = "horizontal",
  embedded = false,
  exactTotal = false,
  showTimeLabels = true,
}: {
  utterances: Utterance[];
  total?: number;
  active?: boolean;
  orientation?: "horizontal" | "vertical";
  embedded?: boolean;
  exactTotal?: boolean;
  showTimeLabels?: boolean;
}) {
  const vertical = orientation === "vertical";
  const { t } = useI18n();
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nodesRef = useRef<UtteranceNode[]>([]);
  const [width, setWidth] = useState(0);
  const [canvasHeight, setCanvasHeight] = useState(0);
  const [hover, setHover] = useState<HoverState | null>(null);

  const graph = useMemo(() => buildGraph(utterances), [utterances]);
  const laneCount = Math.max(1, graph.lanes.length);
  const height = Math.max(188, Math.min(330, 58 + laneCount * 54));

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const nextWidth = rect.width;
      const nextHeight = rect.height;
      setWidth((current) => (Math.abs(current - nextWidth) < 1 ? current : nextWidth));
      setCanvasHeight((current) =>
        Math.abs(current - nextHeight) < 1 ? current : nextHeight,
      );
    });
    observer.observe(wrap);
    setWidth(wrap.clientWidth);
    setCanvasHeight(wrap.clientHeight);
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
    const lineColor = styles.getPropertyValue("--line").trim() || "#1c2b30";
    const mutedColor = styles.getPropertyValue("--muted").trim() || "#8aa29c";
    const accentColor = styles.getPropertyValue("--accent").trim() || "#5cf2b6";

    if (vertical) {
      const left = showTimeLabels ? (cssWidth < 420 ? 40 : 48) : 8;
      const right = showTimeLabels ? 14 : 10;
      const top = 34;
      const bottom = 18;
      const plotWidth = Math.max(1, cssWidth - left - right);
      const plotHeight = Math.max(1, cssHeight - top - bottom);
      const maxEnd = utterances.reduce(
        (max, utterance) => Math.max(max, utterance.end_ms),
        0,
      );
      const spanMs = exactTotal
        ? Math.max(1000, total ?? maxEnd + 1500)
        : Math.max(10_000, total ?? 0, maxEnd + 1500);
      const yFor = (ms: number) =>
        top + (clamp(ms, 0, spanMs) / spanMs) * plotHeight;

      const laneX = new Map<string, number>();
      graph.lanes.forEach((lane, index) => {
        laneX.set(
          lane.key,
          left + (plotWidth / graph.lanes.length) * (index + 0.5),
        );
      });

      const nodes: UtteranceNode[] = sortUtterances(utterances).map(
        (utterance) => {
          const lane = graph.byUtterance.get(utterance.id) ?? graph.lanes[0];
          const duration = Math.max(0, utterance.end_ms - utterance.start_ms);
          return {
            utterance,
            lane,
            x: laneX.get(lane.key) ?? left + plotWidth / 2,
            y: yFor(utterance.start_ms),
            radius: clamp(3 + Math.sqrt(duration / 1000) * 1.4, 3, 7.5),
          };
        },
      );
      nodesRef.current = nodes;

      ctx.font = '9px ui-monospace, "SF Mono", Menlo, monospace';
      ctx.textBaseline = "middle";

      const step = tickStep(spanMs, cssHeight);
      ctx.textAlign = "right";
      for (let tick = 0; tick <= spanMs; tick += step) {
        const y = yFor(tick);
        ctx.strokeStyle = withAlpha(lineColor, 0.55);
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 6]);
        ctx.beginPath();
        ctx.moveTo(left, y);
        ctx.lineTo(cssWidth - right, y);
        ctx.stroke();
        ctx.setLineDash([]);
        if (showTimeLabels) {
          ctx.fillStyle = withAlpha(mutedColor, 0.86);
          ctx.fillText(formatClock(tick), left - 7, y);
        }
      }

      for (const lane of graph.lanes) {
        const x = laneX.get(lane.key) ?? left + plotWidth / 2;
        ctx.strokeStyle = withAlpha(lineColor, lane.dominant ? 0.95 : 0.5);
        ctx.lineWidth = 1;
        ctx.setLineDash(lane.dominant ? [] : [3, 7]);
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.lineTo(x, cssHeight - bottom);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = lane.color;
        ctx.beginPath();
        ctx.arc(x, 11, lane.dominant ? 3 : 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = lane.dominant ? lane.color : withAlpha(lane.color, 0.85);
        ctx.font = `${lane.dominant ? "600 " : ""}9px ui-monospace, "SF Mono", Menlo, monospace`;
        ctx.textAlign = "center";
        ctx.fillText(lane.label, x, 24);
      }

      const dominantNodes = nodes.filter((node) => node.lane.dominant);
      if (dominantNodes.length > 1) {
        ctx.strokeStyle = withAlpha(dominantNodes[0].lane.color, 0.14);
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(dominantNodes[0].x, dominantNodes[0].y);
        ctx.lineTo(dominantNodes[0].x, dominantNodes[dominantNodes.length - 1].y);
        ctx.stroke();
      }

      for (let index = 1; index < nodes.length; index += 1) {
        const previous = nodes[index - 1];
        const node = nodes[index];
        const sameVoice = previous.lane.key === node.lane.key;
        const dominant = node.lane.dominant || previous.lane.dominant;
        ctx.lineWidth = dominant ? 2 : 1.15;
        ctx.lineCap = "round";
        if (sameVoice) {
          ctx.strokeStyle = withAlpha(node.lane.color, dominant ? 0.72 : 0.4);
        } else {
          const gradient = ctx.createLinearGradient(
            previous.x,
            previous.y,
            node.x,
            node.y,
          );
          gradient.addColorStop(0, withAlpha(previous.lane.color, 0.28));
          gradient.addColorStop(1, withAlpha(node.lane.color, dominant ? 0.82 : 0.52));
          ctx.strokeStyle = gradient;
        }
        ctx.beginPath();
        ctx.moveTo(previous.x, previous.y);
        if (sameVoice) {
          ctx.lineTo(node.x, node.y);
        } else {
          const bend = Math.max(14, (node.y - previous.y) * 0.45);
          ctx.bezierCurveTo(
            previous.x,
            previous.y + bend,
            node.x,
            node.y - bend,
            node.x,
            node.y,
          );
        }
        ctx.stroke();
      }

      let index = 0;
      while (index < nodes.length) {
        let last = index;
        while (
          last + 1 < nodes.length &&
          nodes[last + 1].lane.key === nodes[index].lane.key
        ) {
          last += 1;
        }
        const lane = nodes[index].lane;
        if (!lane.dominant) {
          const end = nodes[last];
          const stopY = Math.min(cssHeight - bottom, end.y + 26);
          const fade = ctx.createLinearGradient(0, end.y + end.radius, 0, stopY);
          fade.addColorStop(0, withAlpha(lane.color, 0.5));
          fade.addColorStop(1, withAlpha(lane.color, 0));
          ctx.strokeStyle = fade;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(end.x, end.y + end.radius * 0.5);
          ctx.lineTo(end.x, stopY);
          ctx.stroke();
          ctx.strokeStyle = withAlpha(lane.color, 0.62);
          ctx.beginPath();
          ctx.moveTo(end.x - 3, end.y + 11);
          ctx.lineTo(end.x + 3, end.y + 11);
          ctx.stroke();
        }
        index = last + 1;
      }

      if (active && nodes.length > 0) {
        const nowY = Math.min(
          cssHeight - bottom,
          yFor(nodes[nodes.length - 1].utterance.end_ms),
        );
        ctx.strokeStyle = withAlpha(accentColor, 0.5);
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.moveTo(left, nowY);
        ctx.lineTo(cssWidth - right, nowY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = accentColor;
        ctx.beginPath();
        ctx.arc(left - 7, nowY, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      for (const node of nodes) {
        const hovered = hover?.id === node.utterance.id;
        if (hovered) {
          ctx.strokeStyle = withAlpha(node.lane.color, 0.36);
          ctx.lineWidth = 1;
          ctx.setLineDash([2, 4]);
          ctx.beginPath();
          ctx.moveTo(left, node.y);
          ctx.lineTo(cssWidth - right, node.y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = withAlpha(node.lane.color, 0.28);
          ctx.beginPath();
          ctx.arc(node.x, node.y, node.radius + 5, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius + (hovered ? 1.2 : 0), 0, Math.PI * 2);
        if (node.lane.dominant) {
          ctx.fillStyle = node.lane.color;
          ctx.shadowColor = withAlpha(node.lane.color, 0.7);
          ctx.shadowBlur = 9;
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.fillStyle = "rgba(4, 16, 12, 0.55)";
          ctx.beginPath();
          ctx.arc(node.x, node.y, Math.max(1, node.radius * 0.32), 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = withAlpha(node.lane.color, hovered ? 0.34 : 0.16);
          ctx.fill();
          ctx.strokeStyle = withAlpha(node.lane.color, 0.9);
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }
      return;
    }

    const top = 14;
    const bottom = showTimeLabels ? 30 : 10;
    const gutter = cssWidth < 520 ? 34 : 48;
    const right = 16;
    const plotWidth = Math.max(1, cssWidth - gutter - right);
    const plotHeight = Math.max(1, cssHeight - top - bottom);
    const maxEnd = utterances.reduce((max, utterance) => Math.max(max, utterance.end_ms), 0);
    const spanMs = exactTotal
      ? Math.max(1000, total ?? maxEnd + 1500)
      : Math.max(10_000, total ?? 0, maxEnd + 1500);
    const xFor = (ms: number) => gutter + (clamp(ms, 0, spanMs) / spanMs) * plotWidth;

    const laneY = new Map<string, number>();
    graph.lanes.forEach((lane, index) => {
      laneY.set(lane.key, top + (plotHeight / graph.lanes.length) * (index + 0.5));
    });

    const nodes: UtteranceNode[] = sortUtterances(utterances).map((utterance) => {
      const lane = graph.byUtterance.get(utterance.id) ?? graph.lanes[0];
      const duration = Math.max(0, utterance.end_ms - utterance.start_ms);
      return {
        utterance,
        lane,
        x: xFor(utterance.start_ms),
        y: laneY.get(lane.key) ?? top + plotHeight / 2,
        radius: clamp(3 + Math.sqrt(duration / 1000) * 1.4, 3, 7.5),
      };
    });
    nodesRef.current = nodes;

    ctx.font = '9px ui-monospace, "SF Mono", Menlo, monospace';
    ctx.textBaseline = "middle";

    // Time grid and labels.
    const step = tickStep(spanMs, cssWidth);
    ctx.textAlign = "center";
    for (let tick = 0; tick <= spanMs; tick += step) {
      const x = xFor(tick);
      ctx.strokeStyle = withAlpha(lineColor, 0.55);
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 6]);
      ctx.beginPath();
      ctx.moveTo(x, top - 4);
      ctx.lineTo(x, cssHeight - bottom);
      ctx.stroke();
      ctx.setLineDash([]);
      if (showTimeLabels) {
        ctx.fillStyle = withAlpha(mutedColor, 0.86);
        ctx.fillText(formatClock(tick), x, cssHeight - bottom / 2 + 2);
      }
    }

    // Speaker lanes and their labels.
    for (const lane of graph.lanes) {
      const y = laneY.get(lane.key) ?? top + plotHeight / 2;
      ctx.strokeStyle = withAlpha(lineColor, lane.dominant ? 0.95 : 0.5);
      ctx.lineWidth = 1;
      ctx.setLineDash(lane.dominant ? [] : [3, 7]);
      ctx.beginPath();
      ctx.moveTo(gutter, y);
      ctx.lineTo(cssWidth - right, y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, gutter - 4, cssHeight);
      ctx.clip();
      ctx.fillStyle = lane.color;
      ctx.beginPath();
      ctx.arc(9, y, lane.dominant ? 3 : 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = lane.dominant ? lane.color : withAlpha(lane.color, 0.85);
      ctx.font = `${lane.dominant ? "600 " : ""}9px ui-monospace, "SF Mono", Menlo, monospace`;
      ctx.textAlign = "left";
      ctx.fillText(lane.label, 16, y);
      ctx.restore();
    }

    const dominantNodes = nodes.filter((node) => node.lane.dominant);
    if (dominantNodes.length > 1) {
      ctx.strokeStyle = withAlpha(dominantNodes[0].lane.color, 0.14);
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(dominantNodes[0].x, dominantNodes[0].y);
      ctx.lineTo(dominantNodes[dominantNodes.length - 1].x, dominantNodes[0].y);
      ctx.stroke();
    }

    // Conversation links: straight inside a voice, curved forks between voices.
    for (let index = 1; index < nodes.length; index += 1) {
      const previous = nodes[index - 1];
      const node = nodes[index];
      const sameVoice = previous.lane.key === node.lane.key;
      const dominant = node.lane.dominant || previous.lane.dominant;
      ctx.lineWidth = dominant ? 2 : 1.15;
      ctx.lineCap = "round";
      if (sameVoice) {
        ctx.strokeStyle = withAlpha(node.lane.color, dominant ? 0.72 : 0.4);
      } else {
        const gradient = ctx.createLinearGradient(previous.x, previous.y, node.x, node.y);
        gradient.addColorStop(0, withAlpha(previous.lane.color, 0.28));
        gradient.addColorStop(1, withAlpha(node.lane.color, dominant ? 0.82 : 0.52));
        ctx.strokeStyle = gradient;
      }
      ctx.beginPath();
      ctx.moveTo(previous.x, previous.y);
      if (sameVoice) {
        ctx.lineTo(node.x, node.y);
      } else {
        const bend = Math.max(14, (node.x - previous.x) * 0.45);
        ctx.bezierCurveTo(
          previous.x + bend,
          previous.y,
          node.x - bend,
          node.y,
          node.x,
          node.y,
        );
      }
      ctx.stroke();
    }

    // Branches from non-dominant voices end with a fading stop marker.
    let index = 0;
    while (index < nodes.length) {
      let last = index;
      while (last + 1 < nodes.length && nodes[last + 1].lane.key === nodes[index].lane.key) {
        last += 1;
      }
      const lane = nodes[index].lane;
      if (!lane.dominant) {
        const end = nodes[last];
        const stopX = Math.min(cssWidth - right, end.x + 26);
        const fade = ctx.createLinearGradient(end.x + end.radius, 0, stopX, 0);
        fade.addColorStop(0, withAlpha(lane.color, 0.5));
        fade.addColorStop(1, withAlpha(lane.color, 0));
        ctx.strokeStyle = fade;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(end.x + end.radius * 0.5, end.y);
        ctx.lineTo(stopX, end.y);
        ctx.stroke();
        ctx.strokeStyle = withAlpha(lane.color, 0.62);
        ctx.beginPath();
        ctx.moveTo(end.x + 11, end.y - 3);
        ctx.lineTo(end.x + 11, end.y + 3);
        ctx.stroke();
      }
      index = last + 1;
    }

    if (active && nodes.length > 0) {
      const nowX = Math.min(cssWidth - right, xFor(nodes[nodes.length - 1].utterance.end_ms));
      ctx.strokeStyle = withAlpha(accentColor, 0.5);
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      ctx.moveTo(nowX, top - 4);
      ctx.lineTo(nowX, cssHeight - bottom);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.arc(nowX, cssHeight - bottom / 2 + 2, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const node of nodes) {
      const hovered = hover?.id === node.utterance.id;
      if (hovered) {
        ctx.strokeStyle = withAlpha(node.lane.color, 0.36);
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 4]);
        ctx.beginPath();
        ctx.moveTo(node.x, top - 4);
        ctx.lineTo(node.x, cssHeight - bottom);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = withAlpha(node.lane.color, 0.28);
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius + 5, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(node.x, node.y, node.radius + (hovered ? 1.2 : 0), 0, Math.PI * 2);
      if (node.lane.dominant) {
        ctx.fillStyle = node.lane.color;
        ctx.shadowColor = withAlpha(node.lane.color, 0.7);
        ctx.shadowBlur = 9;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = "rgba(4, 16, 12, 0.55)";
        ctx.beginPath();
        ctx.arc(node.x, node.y, Math.max(1, node.radius * 0.32), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = withAlpha(node.lane.color, hovered ? 0.34 : 0.16);
        ctx.fill();
        ctx.strokeStyle = withAlpha(node.lane.color, 0.9);
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }
  }, [
    graph,
    utterances,
    total,
    active,
    width,
    height,
    canvasHeight,
    hover,
    vertical,
    exactTotal,
    showTimeLabels,
  ]);

  const hoveredUtterance = hover
    ? utterances.find((utterance) => utterance.id === hover.id) ?? null
    : null;
  const hoveredLane = hoveredUtterance ? graph.byUtterance.get(hoveredUtterance.id) : undefined;

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    let best: UtteranceNode | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const node of nodesRef.current) {
      const distance = Math.hypot(node.x - x, node.y - y);
      if (distance <= Math.max(12, node.radius + 7) && distance < bestDistance) {
        best = node;
        bestDistance = distance;
      }
    }
    if (!best) {
      if (hover) setHover(null);
      canvas.style.cursor = "default";
      return;
    }
    canvas.style.cursor = "pointer";
    setHover({
      id: best.utterance.id,
      x: best.x,
      y: best.y,
      below: best.y < (vertical ? 140 : 84),
    });
  };

  const clearHover = () => {
    setHover(null);
    if (canvasRef.current) canvasRef.current.style.cursor = "default";
  };

  const tooltipMargin = Math.min(132, Math.max(56, width / 2));
  const tooltipStyle = hover
    ? ({
        left: clamp(hover.x, tooltipMargin, Math.max(tooltipMargin, width - tooltipMargin)),
        top: hover.y,
        "--lane-color": hoveredLane?.color ?? "#5cf2b6",
      } as CSSProperties)
    : undefined;

  const canvasWrap = (
    <div className="conversation-embedded">
    <div
      className="conversation-canvas-wrap"
      ref={wrapRef}
      style={vertical ? undefined : { height }}
      data-testid="conversation-map"
      data-orientation={orientation}
    >
      <canvas
        ref={canvasRef}
        className="conversation-canvas"
        role="img"
        aria-label={t("conversation.canvasLabel", {
          count: utterances.length,
          speakers: graph.lanes.length,
          duration: formatClock(total ?? 0),
        })}
        onPointerMove={onPointerMove}
        onPointerLeave={clearHover}
      />
      {utterances.length === 0 ? (
        <div className="conversation-empty">
          <Icon name="wave" size={16} />
          <span>{t("conversation.empty")}</span>
        </div>
      ) : null}
      {hover && hoveredUtterance ? (
        <div
          className={`conversation-tooltip${hover.below ? " is-below" : ""}`}
          style={tooltipStyle}
          role="tooltip"
        >
          <span className="conversation-tooltip-head">
            <i style={{ background: hoveredLane?.color ?? "#5cf2b6" }} />
            {hoveredLane?.inferred
              ? t("conversation.speaker", { name: hoveredLane.label })
              : hoveredLane?.label}
            <em>
              {formatClock(hoveredUtterance.start_ms)}–{formatClock(hoveredUtterance.end_ms)}
            </em>
          </span>
          <p>{hoveredUtterance.text}</p>
        </div>
      ) : null}
    </div>
    </div>
  );

  if (embedded) return canvasWrap;

  return (
    <section className="panel conversation-panel">
      <header className="panel-head">
        <div>
          <h2>{t("conversation.title")}</h2>
          <p>
            {t("conversation.subtitle", {
              count: utterances.length,
              speakers: graph.lanes.length,
            })}
          </p>
        </div>
        <div className="conversation-legend" data-testid="conversation-legend">
          {graph.lanes.map((lane) => (
            <span
              className={`conversation-speaker${lane.dominant ? " is-lead" : ""}`.trim()}
              key={lane.key}
              title={`${lane.inferred ? t("conversation.inferred") : t("conversation.explicit")} · ${formatClock(lane.totalMs)}`}
            >
              <span className="conversation-speaker-dot" style={{ background: lane.color }} />
              {lane.inferred
                ? t("conversation.speaker", { name: lane.label })
                : lane.label}
              <em>{formatClock(lane.totalMs)}</em>
              {lane.dominant ? <strong>{t("conversation.lead")}</strong> : null}
            </span>
          ))}
        </div>
      </header>
      <div className="panel-body conversation-body">
        {canvasWrap}
        <p className="conversation-hint">
          <Icon name="flow" size={12} />
          <span>{t("conversation.hint")}</span>
          <em>
            {graph.inferred
              ? t("conversation.inferred")
              : t("conversation.explicit")}
          </em>
        </p>
      </div>
    </section>
  );
}

export const ConversationCanvas = memo(ConversationCanvasBase);
