import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/** A line from one element (`data-conn="<from>"`) to another (`data-conn="<to>"`) inside a ConnectorCanvas. */
export interface Connection {
  from: string;
  to: string;
  /** win = green, loss = red, done = primary (decided path), muted = not decided yet. */
  tone?: 'win' | 'loss' | 'done' | 'muted';
  dashed?: boolean;
  /**
   * When the target is not to the right (e.g. a loser dropping from the upper to the lower bracket), run the line
   * along the left gutter: out of the left side of `from`, down / up, into the left side of `to`.
   */
  gutter?: boolean;
  /** Draw above the cards (e.g. the routes of the hovered match); by default lines run beneath them. */
  over?: boolean;
}

interface DrawnPath {
  key: string;
  d: string;
  tone: NonNullable<Connection['tone']>;
  dashed: boolean;
  over: boolean;
}

/** Orthogonal "elbow" from the right middle of a to the left middle of b, with rounded corners. */
function elbow(x1: number, y1: number, x2: number, y2: number): string {
  if (Math.abs(y2 - y1) < 1) return `M${x1},${y1} H${x2}`;
  const mx = x1 + (x2 - x1) / 2;
  const r = Math.min(8, Math.abs(y2 - y1) / 2, (x2 - x1) / 2);
  const s = y2 > y1 ? 1 : -1;
  return `M${x1},${y1} H${mx - r} Q${mx},${y1} ${mx},${y1 + s * r} V${y2 - s * r} Q${mx},${y2} ${mx + r},${y2} H${x2}`;
}

/**
 * Draws bracket-style connector lines between elements marked with `data-conn` (Liquipedia-like brackets, Swiss
 * record boards). Positions are measured after layout and re-measured whenever the content resizes. Place it inside
 * the scrolling container: the canvas itself grows with its content so lines scroll with the cards.
 */
export function ConnectorCanvas({ connections, className, children }: { connections: readonly Connection[]; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [paths, setPaths] = useState<DrawnPath[]>([]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    const measure = () => {
      const box = el.getBoundingClientRect();
      const nodes = new Map<string, DOMRect>();
      el.querySelectorAll<HTMLElement>('[data-conn]').forEach((n) => {
        if (n.dataset.conn) nodes.set(n.dataset.conn, n.getBoundingClientRect());
      });
      const out: DrawnPath[] = [];
      for (const c of connections) {
        const a = nodes.get(c.from);
        const b = nodes.get(c.to);
        if (!a || !b) continue;
        const x1 = a.right - box.left;
        const x2 = b.left - box.left;
        const y1 = a.top + a.height / 2 - box.top;
        const y2 = b.top + b.height / 2 - box.top;
        const key = `${c.from}>${c.to}`;
        if (x2 - x1 >= 4) {
          out.push({ key, d: elbow(x1, y1, x2, y2), tone: c.tone ?? 'muted', dashed: !!c.dashed, over: !!c.over });
        } else if (c.gutter) {
          const left = a.left - box.left;
          const gx = Math.max(2, Math.min(left, x2) - 12);
          out.push({ key, d: `M${left},${y1} H${gx} V${y2} H${x2}`, tone: c.tone ?? 'muted', dashed: !!c.dashed, over: !!c.over });
        }
      }
      setPaths(out);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    schedule();
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    el.querySelectorAll('[data-conn]').forEach((n) => ro.observe(n));
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      window.removeEventListener('resize', schedule);
    };
  }, [connections]);

  // Decided paths drawn last (on top of the pending ones).
  const draw = (over: boolean) =>
    paths
      .filter((p) => p.over === over)
      .sort((a, b) => Number(a.tone !== 'muted') - Number(b.tone !== 'muted'))
      .map((p) => <path key={p.key} d={p.d} className={`conn conn--${p.tone}${p.dashed ? ' conn--dashed' : ''}`} />);
  return (
    <div ref={ref} className={`conn-canvas${className ? ` ${className}` : ''}`}>
      {children}
      <svg className="conn-canvas__svg" aria-hidden="true">
        {draw(false)}
      </svg>
      {paths.some((p) => p.over) && (
        <svg className="conn-canvas__svg conn-canvas__svg--over" aria-hidden="true">
          {draw(true)}
        </svg>
      )}
    </div>
  );
}
