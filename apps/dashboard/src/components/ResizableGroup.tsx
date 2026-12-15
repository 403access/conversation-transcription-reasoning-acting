import {
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
} from "react";

export type ResizablePaneItem = {
  id: string;
  node: ReactNode;
  style?: CSSProperties;
  minSize?: number;
  className?: string;
};

type DragState = {
  kind: "pair" | "trailing";
  a: string;
  b: string;
  startX: number;
  startY: number;
  sizeA: number;
  sizeB: number;
  minA: number;
  minB: number;
  baseSizes?: Record<string, number>;
};

/**
 * Flex layout with draggable separators between adjacent panes.
 *
 * Panes keep their natural flex sizing until a separator is dragged; after a
 * drag both neighboring panes switch to explicit pixel sizes. Drags are
 * pointer-captured, keyboard accessible (arrow keys move the splitter) and
 * work for both horizontal (column widths) and vertical (row heights) splits.
 */
export function ResizableGroup({
  className,
  orientation,
  panes,
  minSize = 120,
  sizes: controlledSizes,
  onSizesChange,
  resizeLastPane = false,
  style,
  testId,
  rootRef,
}: {
  className?: string;
  orientation: "horizontal" | "vertical";
  panes: ResizablePaneItem[];
  minSize?: number;
  sizes?: Record<string, number>;
  onSizesChange?: (sizes: Record<string, number>) => void;
  resizeLastPane?: boolean;
  style?: CSSProperties;
  testId?: string;
  rootRef?: Ref<HTMLDivElement>;
}) {
  const [internalSizes, setInternalSizes] = useState<Record<string, number>>({});
  const sizes = controlledSizes ?? internalSizes;
  const [resizing, setResizing] = useState(false);
  const paneRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const dragRef = useRef<DragState | null>(null);

  const measure = (pane: ResizablePaneItem, fallbackIndex: number) => {
    const element = paneRefs.current[pane.id];
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    return {
      size:
        orientation === "horizontal" ? rect.width : rect.height,
      min: pane.minSize ?? panes[fallbackIndex]?.minSize ?? minSize,
    };
  };

  const applySize = (a: string, b: string, sizeA: number, sizeB: number) => {
    const next = {
      ...sizes,
      [a]: Math.round(sizeA),
      [b]: Math.round(sizeB),
    };
    if (onSizesChange) {
      onSizesChange(next);
    } else {
      setInternalSizes(next);
    }
  };

  const beginDrag = (
    event: PointerEvent<HTMLDivElement>,
    index: number,
  ) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const paneA = panes[index];
    const paneB = panes[index + 1];
    if (!paneA || !paneB) return;
    const a = measure(paneA, index);
    const b = measure(paneB, index + 1);
    if (!a || !b) return;
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = {
      kind: "pair",
      a: paneA.id,
      b: paneB.id,
      startX: event.clientX,
      startY: event.clientY,
      sizeA: a.size,
      sizeB: b.size,
      minA: a.min,
      minB: b.min,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* Pointer capture is unavailable in some embedded browsers. */
    }
    setResizing(true);
  };

  const measureAll = () => {
    const measured: Record<string, number> = {};
    for (const pane of panes) {
      const element = paneRefs.current[pane.id];
      if (!element) continue;
      const rect = element.getBoundingClientRect();
      measured[pane.id] =
        orientation === "horizontal" ? rect.width : rect.height;
    }
    return measured;
  };

  const commitSizes = (next: Record<string, number>) => {
    if (onSizesChange) {
      onSizesChange(next);
    } else {
      setInternalSizes(next);
    }
  };

  const beginTrailingDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const last = panes[panes.length - 1];
    if (!last) return;
    const measured = measureAll();
    const size = measured[last.id];
    if (size === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = {
      kind: "trailing",
      a: last.id,
      b: "",
      startX: event.clientX,
      startY: event.clientY,
      sizeA: size,
      sizeB: 0,
      minA: last.minSize ?? minSize,
      minB: 0,
      baseSizes: measured,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* Pointer capture is unavailable in some embedded browsers. */
    }
    setResizing(true);
  };

  const resizeTrailingBy = (delta: number) => {
    const last = panes[panes.length - 1];
    if (!last) return;
    const measured = measureAll();
    const size = measured[last.id];
    if (size === undefined) return;
    const min = last.minSize ?? minSize;
    commitSizes({
      ...measured,
      [last.id]: Math.max(min, size + delta),
    });
  };

  const applyDrag = (clientX: number, clientY: number) => {
    const drag = dragRef.current;
    if (!drag) return;
    const delta =
      orientation === "horizontal"
        ? clientX - drag.startX
        : clientY - drag.startY;
    if (drag.kind === "trailing") {
      const next = {
        ...(drag.baseSizes ?? {}),
        [drag.a]: Math.max(drag.minA, drag.sizeA + delta),
      };
      commitSizes(next);
      return;
    }
    const total = drag.sizeA + drag.sizeB;
    const nextA = Math.min(
      Math.max(drag.minA, drag.sizeA + delta),
      Math.max(drag.minA, total - drag.minB),
    );
    applySize(drag.a, drag.b, nextA, total - nextA);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    applyDrag(event.clientX, event.clientY);
  };

  const finishDrag = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setResizing(false);
  };

  const resizeBy = (index: number, delta: number) => {
    const paneA = panes[index];
    const paneB = panes[index + 1];
    if (!paneA || !paneB) return;
    const a = measure(paneA, index);
    const b = measure(paneB, index + 1);
    if (!a || !b) return;
    const total = a.size + b.size;
    const nextA = Math.min(
      Math.max(a.min, a.size + delta),
      Math.max(a.min, total - b.min),
    );
    applySize(paneA.id, paneB.id, nextA, total - nextA);
  };

  const handleSplitterKey = (
    event: KeyboardEvent<HTMLDivElement>,
    index: number,
  ) => {
    const step = event.shiftKey ? 80 : 24;
    if (orientation === "horizontal") {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        resizeBy(index, -step);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        resizeBy(index, step);
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      resizeBy(index, -step);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      resizeBy(index, step);
    }
  };

  const handleTrailingKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 80 : 24;
    if (orientation === "horizontal") {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        resizeTrailingBy(-step);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        resizeTrailingBy(step);
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      resizeTrailingBy(-step);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      resizeTrailingBy(step);
    }
  };

  return (
    <div
      ref={rootRef}
      className={`resizable-group is-${orientation}${
        resizing ? " is-resizing" : ""
      }${className ? ` ${className}` : ""}`}
      style={style}
      data-testid={testId}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
    >
      {panes.map((pane, index) => {
        const explicitSize = sizes[pane.id];
        const hasSize = explicitSize !== undefined;
        const paneStyle: CSSProperties = {
          ...(hasSize
            ? { flex: `0 0 ${explicitSize}px` }
            : (pane.style ?? { flex: "0 0 auto" })),
          [orientation === "horizontal" ? "minWidth" : "minHeight"]:
            pane.minSize ?? minSize,
        };
        return (
          <div
            key={pane.id}
            ref={(element) => {
              paneRefs.current[pane.id] = element;
            }}
            className={`resizable-pane${hasSize ? " has-size" : ""}${
              pane.className ? ` ${pane.className}` : ""
            }`}
            style={paneStyle}
            data-pane-id={pane.id}
          >
            {pane.node}
            {index < panes.length - 1 ? (
              <div
                className={`pane-splitter is-${
                  orientation === "horizontal" ? "vertical" : "horizontal"
                }`}
                role="separator"
                aria-orientation={
                  orientation === "horizontal" ? "vertical" : "horizontal"
                }
                aria-label="Resize areas"
                tabIndex={0}
                onPointerDown={(event) => beginDrag(event, index)}
                onPointerUp={finishDrag}
                onPointerCancel={finishDrag}
                onLostPointerCapture={finishDrag}
                onKeyDown={(event) => handleSplitterKey(event, index)}
              />
            ) : index === panes.length - 1 && resizeLastPane ? (
              <div
                className={`pane-splitter is-${
                  orientation === "horizontal" ? "vertical" : "horizontal"
                } is-trailing`}
                role="separator"
                aria-orientation={
                  orientation === "horizontal" ? "vertical" : "horizontal"
                }
                aria-label="Resize last area"
                tabIndex={0}
                onPointerDown={beginTrailingDrag}
                onPointerUp={finishDrag}
                onPointerCancel={finishDrag}
                onLostPointerCapture={finishDrag}
                onKeyDown={handleTrailingKey}
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
