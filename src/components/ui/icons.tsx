// Inline glyphs for icon-only controls.
//
// Same contract as `VideoGlyph` in MovementDemo.tsx, which these were factored
// alongside: a 24x24 viewBox, `stroke="currentColor"` so the glyph inherits the
// button's text colour (and therefore every theme override for free), and
// `aria-hidden` because the BUTTON carries the accessible name. An icon-only
// control without an `aria-label` on its button is a control with no name —
// these components cannot supply one for you.
//
// No icon library: adding one for eleven glyphs would ship a dependency to
// state what 60 lines of path data already say, and every icon set has its own
// stroke weight and optical sizing to reconcile with `--color-*` and the 2px
// hairline identity.

type GlyphProps = { className?: string };

// Shared frame. strokeWidth 2 at 24px matches VideoGlyph, which is what these
// sit beside in the Logger's movement header.
function Glyph({ className = '', children }: GlyphProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {children}
    </svg>
  );
}

/* ---- metric glyphs, one per MetricKey in app.config.ts ---- */

export function WeightGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <path d="M6.5 6.5v11M3 9.5v5M17.5 6.5v11M21 9.5v5M6.5 12h11" />
    </Glyph>
  );
}

export function RepsGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <path d="M10 3.5L8 20.5M16.5 3.5l-2 17M4 9h16M3.5 15h16" />
    </Glyph>
  );
}

export function TimeGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <circle cx="12" cy="13.5" r="7.5" />
      <path d="M12 13.5V9.75M9.5 2.5h5" />
    </Glyph>
  );
}

export function DistanceGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <path d="M3 12h18M6.5 8.5L3 12l3.5 3.5M17.5 8.5L21 12l-3.5 3.5" />
    </Glyph>
  );
}

export function CalGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <path d="M12 2.7c.6 3 2.2 4 3.6 5.6A6.4 6.4 0 0 1 17.4 13a5.4 5.4 0 0 1-10.8 0c0-1.6.6-3 1.7-4.2.2 1 .8 1.7 1.6 1.7 1.1 0 1.8-.9 1.6-2.2-.2-1.4-.3-3.4.5-5.6z" />
    </Glyph>
  );
}

export function RpeGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <path d="M4 17.5a8.5 8.5 0 0 1 16 0" />
      <path d="M12 17.5l3.5-4.5" />
    </Glyph>
  );
}

/* ---- action glyphs ---- */

export function PlusGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <path d="M12 5v14M5 12h14" />
    </Glyph>
  );
}

// Star — a favourite. The one glyph that fills: `on` is a state, not an action,
// and it must read without colour.
export function StarGlyph({ className, on = false }: GlyphProps & { on?: boolean }) {
  return (
    <Glyph className={className}>
      <path
        fill={on ? 'currentColor' : 'none'}
        d="M12 3.6l2.6 5.3 5.8.85-4.2 4.1 1 5.8L12 16.9l-5.2 2.75 1-5.8-4.2-4.1 5.8-.85z"
      />
    </Glyph>
  );
}

// Eye — "view the plan".
export function EyeGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </Glyph>
  );
}

// Chain link — "superset this movement with the next one".
export function LinkGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <path d="M9.5 14.5l5-5" />
      <path d="M13.25 6.75L14.75 5.25a3.9 3.9 0 0 1 5.5 5.5L18.75 12.25" />
      <path d="M10.75 17.25L9.25 18.75a3.9 3.9 0 0 1-5.5-5.5L5.25 11.75" />
    </Glyph>
  );
}

// Unlink — "unlink this movement from its superset". LinkGlyph struck
// through: a broken chain at this size read as a question mark.
export function UnlinkGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <path d="M9.5 14.5l5-5" />
      <path d="M13.25 6.75L14.75 5.25a3.9 3.9 0 0 1 5.5 5.5L18.75 12.25" />
      <path d="M10.75 17.25L9.25 18.75a3.9 3.9 0 0 1-5.5-5.5L5.25 11.75" />
      <path d="M4 4l16 16" />
    </Glyph>
  );
}

// Play — "start this session". Stroked, not filled, so it sits at the same
// weight as the pencil beside it.
export function PlayGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <path d="M7 4.75v14.5L19 12z" />
    </Glyph>
  );
}

// Pencil — "edit".
export function PencilGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <path d="M4 20l1.1-4.4L15.6 5.1a2 2 0 0 1 2.8 0l.5.5a2 2 0 0 1 0 2.8L8.4 18.9z" />
      <path d="M13.5 7.2l3.3 3.3" />
    </Glyph>
  );
}

export function TrashGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <path d="M4 6.5h16M9.5 6.5v-2h5v2M6.75 6.5l.9 13.5h8.7l.9-13.5M10.25 10.5v6M13.75 10.5v6" />
    </Glyph>
  );
}

// Two stacked sheets — "copy". The Logger's focus card uses it for "copy the
// previous set into this one".
export function CopyGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2" />
      <path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" />
    </Glyph>
  );
}

// Three dots. Filled rather than stroked — at 1.15rem a stroked 1px circle
// reads as a ring, not a dot.
export function MoreGlyph({ className }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <circle cx="5" cy="12" r="1.75" />
      <circle cx="12" cy="12" r="1.75" />
      <circle cx="19" cy="12" r="1.75" />
    </svg>
  );
}

// Flame — the week streak on Home. Stroked like the rest; the chip around it
// carries the number.
export function FlameGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <path d="M12 3c.5 3.2 4.5 5.2 4.5 10a4.5 4.5 0 0 1-9 0c0-2.2 1-3.6 2-4.6.3 1.6 1 2.6 2 3 0-3.4-.9-5.6.5-8.4z" />
    </Glyph>
  );
}

// Arrow out of a tray — "share". Opens the share menu (link + send to a friend).
export function ShareGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <path d="M12 15V4M8 8l4-4 4 4" />
      <path d="M5 12v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12" />
    </Glyph>
  );
}
