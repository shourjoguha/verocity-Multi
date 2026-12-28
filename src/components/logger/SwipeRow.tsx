import { useEffect, useRef, type ReactNode } from 'react';
import { TrashGlyph } from '@/components/ui/icons';

// A row that slides left to show Delete. Sliding only ever REVEALS it: deleting
// takes a tap on the button, however hard the swipe, and the same tap exists
// under the row's ⋯, because a gesture nobody discovers must not be the only way.
//
// THE GESTURE IS THE BROWSER'S OWN SCROLLING. The row is a one-line horizontal
// scroller with two snap points, closed and open. Following the finger, telling
// a sideways swipe from a page scroll, flicking, settling to the nearer end and
// rubber-banding past it are all native and run off the main thread, so a busy
// Logger cannot make it stutter. A pointer-event version would re-implement each
// of those by hand and put a transform on every row (see CLAUDE.md on
// transforms, and LESSONS "A sheet flickers…").
//
// Only one row is open at a time, and touching anything else closes it.

let openRow: HTMLElement | null = null;

function close(el: HTMLElement) {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollTo({ left: 0, behavior: reduce ? 'auto' : 'smooth' });
}

function onPointerDown(e: PointerEvent) {
  if (openRow && !openRow.contains(e.target as Node)) close(openRow);
}

function setOpenRow(el: HTMLElement | null) {
  if (el === openRow) return;
  if (el && openRow) close(openRow);
  if (el && !openRow) document.addEventListener('pointerdown', onPointerDown, true);
  if (!el) document.removeEventListener('pointerdown', onPointerDown, true);
  openRow = el;
}

export function SwipeRow({ name, onDelete, children }: { name: string; onDelete: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    return () => {
      if (openRow === el) setOpenRow(null);
    };
  }, []);

  return (
    <div
      ref={ref}
      data-swipe-row
      onScroll={(e) => {
        const el = e.currentTarget;
        if (el.scrollLeft > 1) setOpenRow(el);
        else if (openRow === el) setOpenRow(null);
      }}
      // overscroll-x-contain keeps the rubber band but stops the swipe reaching
      // the browser's own back gesture. The focus ring is drawn inside, since a
      // scroller clips anything outside its box.
      className="scrollbar-none flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain [&_:focus-visible]:-outline-offset-2!"
    >
      <div
        className="w-full shrink-0 snap-start"
        // While it is open, a tap on the row puts it back rather than opening
        // the movement.
        onClickCapture={(e) => {
          const el = ref.current;
          if (!el || el.scrollLeft <= 1) return;
          e.preventDefault();
          e.stopPropagation();
          close(el);
        }}
      >
        {children}
      </div>
      {/* The button is the full height of the row; the red inside it is inset,
          so it never reaches the card's rounded corner. */}
      <button
        type="button"
        onClick={onDelete}
        aria-label={`Delete ${name}`}
        className="flex min-h-11 w-20 shrink-0 snap-end items-stretch p-1"
      >
        <span className="flex flex-1 items-center justify-center rounded-control bg-danger text-bg">
          <TrashGlyph className="h-[1.15rem] w-[1.15rem]" />
        </span>
      </button>
    </div>
  );
}
