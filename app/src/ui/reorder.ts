import { type CSSProperties, type PointerEvent, useRef, useState } from "react";
import { zoom } from "@/lib/size";

export function moved<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(list.length - 1, to)), 0, item!);
  return next;
}

export interface Box {
  top: number;
  height: number;
}

/** The place a dragged row would take: it passes another one when their middles pass. */
export function placeOf(rows: Box[], from: number, dy: number) {
  const middle = (r: Box) => r.top + r.height / 2;
  const at = middle(rows[from]!) + dy;
  let to = from;
  while (to < rows.length - 1 && at > middle(rows[to + 1]!)) to++;
  while (to > 0 && at < middle(rows[to - 1]!)) to--;
  return to;
}

/**
 * Drag rows up and down. The dragged one follows the pointer and the others make room. The rows
 * may differ in height: they are measured when a drag starts. A list that draws only a part of its
 * rows gives their common `size` instead. The same is possible with the keyboard, which each list
 * wires to its grip.
 */
export function useReorder({ ids, size, onOrder }: { ids: string[]; size?: number; onOrder: (ids: string[]) => void }) {
  const [drag, setDrag] = useState<{ from: number; dy: number } | null>(null);
  const start = useRef(0);
  const rows = useRef<Box[]>([]);
  const to = drag ? placeOf(rows.current, drag.from, drag.dy) : 0;

  return {
    dragged: drag ? ids[drag.from] : null,
    style(index: number): CSSProperties {
      if (!drag) return {};
      if (index === drag.from) return { transform: `translateY(${drag.dy}px)` };
      const by = index > drag.from && index <= to ? -1 : index < drag.from && index >= to ? 1 : 0;
      // The room one row takes, with the space to the next one.
      const all = rows.current;
      const own = all[drag.from]!;
      const next = all[drag.from + 1];
      const before = all[drag.from - 1];
      const room = next ? next.top - own.top : before ? own.top + own.height - before.top - before.height : own.height;
      return { transform: `translateY(${by * room}px)`, transition: "transform 150ms var(--ease)" };
    },
    grip(index: number) {
      return {
        onPointerDown(e: PointerEvent<HTMLElement>) {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = e.clientY;
          const list = e.currentTarget.closest("li")?.parentElement;
          rows.current = size
            ? ids.map((_, i) => ({ top: i * size, height: size }))
            : [...(list?.children ?? [])].map((el) => ({ top: (el as HTMLElement).offsetTop, height: (el as HTMLElement).offsetHeight }));
          setDrag({ from: index, dy: 0 });
        },
        onPointerMove(e: PointerEvent<HTMLElement>) {
          if (drag) setDrag({ ...drag, dy: (e.clientY - start.current) / zoom() });
        },
        onPointerUp() {
          setDrag(null);
          if (drag && to !== drag.from) onOrder(moved(ids, drag.from, to));
        },
        onPointerCancel: () => setDrag(null),
      };
    },
  };
}
