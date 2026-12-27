import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { SectionKey } from '@/app.config';
import type { Movement } from '@/lib/types';
import { cleanRoutine, isSubroutine, routineSummary } from '@/lib/subroutine';
import { useScrollLock } from '@/lib/scrollLock';
import { FIELD, FilterChip } from '@/components/ui/primitives';
import { useViewportInsets } from '@/components/ui/Modal';
import { FavoriteButton } from '@/components/FavoriteButton';

export interface Suggestion {
  id: string;
  replacement: string;
  count: number;
}

// Modal movement chooser, reused for "add to section" and "swap movement".
// Optional substitution suggestions (from movement_subs) appear as quick picks.
//
// IT HANGS FROM THE TOP, unlike every other sheet, and that is the fix for the
// search field disappearing under the keyboard. Bottom-anchored, the field's
// position depended on two moving things at once — how short the filtered list
// had become and how tall the keyboard was — and on iOS the correction arrived
// after the keyboard did. From the top, the field is the one thing that never
// moves; the keyboard only shortens the list under it.
export function MovementPicker({
  movements,
  title,
  suggestions = [],
  favorites,
  onToggleFavorite,
  section,
  onPick,
  onDismiss,
  onClose,
}: {
  movements: Movement[];
  title: string;
  suggestions?: Suggestion[];
  favorites: ReadonlySet<string>;
  onToggleFavorite: (id: string) => void;
  // Where the pick lands, changeable without leaving the picker. Omitted when
  // there is nothing to choose (a swap, a saved session).
  section?: { value: SectionKey; options: readonly SectionKey[]; labelFor: (k: SectionKey) => string; onChange: (k: SectionKey) => void };
  onPick: (movement: Movement | { name: string }) => void;
  onDismiss?: (id: string) => void;
  onClose: () => void;
}) {
  // This component IS the overlay, so being mounted means being on screen.
  useScrollLock();
  // Padding on the flex root that holds the panel, never a margin/transform on
  // the panel: the panel is what CSS animates (see ui/Modal.tsx).
  const inset = useViewportInsets();

  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // Desktop only — see ui/Modal.tsx. Focusing the search field a frame after
    // the tap raises the iOS keyboard mid-animation, which resizes the visual
    // viewport and relayouts the fixed backdrop behind the sheet. On a phone
    // the keyboard would also cover the list you opened this to browse.
    if (!window.matchMedia('(pointer: fine)').matches) return;
    const raf = requestAnimationFrame(() => searchRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(raf);
  }, []);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const [q, setQ] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  // No result cap: a `.slice(0, 60)` here made everything past the 60th name
  // alphabetically unreachable by scrolling. Trimmed because iOS autocomplete
  // appends a space, and "skull crusher " matched nothing — which offered
  // "Add …" and created a duplicate of a movement that already existed.
  const needle = q.trim().replace(/\s+/g, ' ').toLowerCase();
  const filtered = useMemo(
    () =>
      movements.filter(
        (m) => (!onlyFavorites || favorites.has(m.id)) && (!needle || m.name.toLowerCase().includes(needle)),
      ),
    [movements, needle, onlyFavorites, favorites],
  );

  // The whole library decides whether a typed name is new: with the favorites
  // filter on, a movement that exists but is not starred must not be offered as
  // one to create.
  const exists = movements.some((m) => m.name.trim().toLowerCase() === needle);

  // Portalled for the reason Modal is: a `fixed` box made by a tap inside
  // [data-scroll-root] resolves against the wrong thing on iOS.
  return createPortal(
    // A plain, un-animated root. overflow-hidden + overscroll-contain hold the
    // page still on touch — see lib/scrollLock.ts.
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center overflow-hidden overscroll-contain"
      style={inset.top || inset.bottom ? { paddingTop: inset.top, paddingBottom: inset.bottom } : undefined}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {/* Static scrim, CSS-only panel entrance — see ui/Modal.tsx. */}
      <div
        data-sheet-scrim
        className="absolute inset-0 bg-bg/80 pointer-fine:backdrop-blur"
        onClick={onClose}
      />
      <div
        data-sheet-panel
        // min(…, 100%): 80dvh is of the layout viewport and ignores the
        // keyboard; 100% is the root's padded box, i.e. what is still visible.
        className="sheet-panel-top pt-safe relative flex max-h-[min(85dvh,100%)] w-full max-w-lg flex-col rounded-b-card border border-outline bg-surface"
      >
        <div className="flex items-center justify-between border-b border-border-soft px-4 py-3">
          <span className="t-eyebrow text-muted">{title}</span>
          <button
            type="button"
            onClick={onClose}
            className="-my-3 -mr-2 min-h-11 px-2 t-control text-muted hover:text-fg"
          >
            Close
          </button>
        </div>

        {suggestions.length > 0 ? (
          <div className="border-b border-border-soft px-4 py-3">
            <div className="mb-2 t-control text-muted">
              You usually swap to
            </div>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <span
                  key={s.id}
                  className="inline-flex items-center rounded-chip bg-tappable text-fg"
                >
                  <button
                    type="button"
                    onClick={() => onPick({ name: s.replacement })}
                    className="px-2 py-1 text-xs capitalize"
                  >
                    {s.replacement}
                    <span className="ml-1 text-muted">×{s.count}</span>
                  </button>
                  {onDismiss ? (
                    <button
                      type="button"
                      onClick={() => onDismiss(s.id)}
                      className="border-l border-border px-1.5 py-1 text-xs text-muted hover:text-fg"
                      aria-label={`Dismiss ${s.replacement} suggestion`}
                    >
                      ×
                    </button>
                  ) : null}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {/* Focused via ref rather than autoFocus: React's autoFocus calls
            focus() without `preventScroll`, which scrolls the page behind this
            `fixed` sheet. This picker has no Modal wrapper to do it for it. */}
        <input
          ref={searchRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search movements"
          // FIELD carries `w-full`; the max-width takes the m-4 margins back out
          // of it, or the field would overflow the panel by 32px.
          className={`${FIELD} mx-4 mb-1 mt-4 max-w-[calc(100%-2rem)] shrink-0`}
        />
        <div className="flex shrink-0 items-center justify-between gap-3 px-4 pb-1">
          <FilterChip label="Favorites" on={onlyFavorites} onClick={() => setOnlyFavorites((v) => !v)} />
          {section ? (
            <label className="flex min-w-0 items-center gap-2 t-control text-muted">
              <span className="shrink-0">Add to</span>
              <select
                value={section.value}
                onChange={(e) => section.onChange(e.target.value as SectionKey)}
                aria-label="Section to add to"
                className={`${FIELD} min-w-0`}
              >
                {section.options.map((k) => (
                  <option key={k} value={k}>
                    {section.labelFor(k)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>

        <ul className="flex-1 divide-y divide-border-soft overflow-y-auto border-t border-border-soft">
          {needle && !exists ? (
            <li>
              <button
                type="button"
                onClick={() => onPick({ name: q.trim() })}
                className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-elevated"
              >
                <span className="text-fg">Add “{q.trim()}”</span>
                <span className="t-control text-muted">custom</span>
              </button>
            </li>
          ) : null}
          {filtered.length === 0 && onlyFavorites ? (
            <li className="px-4 py-3 text-sm text-muted">
              {favorites.size === 0
                ? 'No favorites yet. Tap the star beside a movement to keep it here.'
                : 'No favorite matches that.'}
            </li>
          ) : null}
          {filtered.map((m) => {
            const routine = isSubroutine(m) ? cleanRoutine(m.routine) : null;
            return (
              <li key={m.id} className="flex items-stretch">
                <button
                  type="button"
                  onClick={() => onPick(m)}
                  className="flex min-w-0 flex-1 items-center justify-between gap-3 py-3 pl-4 text-left hover:bg-elevated"
                >
                  <span className="min-w-0">
                    <span className="block capitalize text-fg">{m.name}</span>
                    {routine ? <span className="block truncate text-xs text-muted">{routineSummary(routine)}</span> : null}
                  </span>
                  <span className="shrink-0 t-control text-muted">
                    {isSubroutine(m)
                      ? 'subroutine'
                      : (m.category ?? (m.owner_user_id == null ? 'shared' : 'custom'))}
                  </span>
                </button>
                <FavoriteButton name={m.name} on={favorites.has(m.id)} onToggle={() => onToggleFavorite(m.id)} />
              </li>
            );
          })}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
