import { useRef, useState } from 'react';
import { METRICS, SUBROUTINE, type MetricKey } from '@/app.config';
import type { Movement, SubroutineRoutine, SubroutineRoutineItem } from '@/lib/types';
import { cleanRoutine, isSubroutine } from '@/lib/subroutine';
import { DEFAULT_PRIMARY_METRIC } from '@/lib/metrics';
import { Modal } from '@/components/ui/Modal';
import SegmentedTabs from '@/components/ui/SegmentedTabs';
import { Button, FIELD, FIELD_DENSE } from '@/components/ui/primitives';
import { MovementPicker } from '@/components/logger/MovementPicker';

export interface SubroutineValues {
  title: string;
  description: string;
  url: string;
  routine: SubroutineRoutine | null;
}

// The library to pick from. Passing it is what turns the Movements part on; a
// subroutine already inside a workout is edited as text, because its movements
// are real logged items by then and have their own controls.
interface Picking {
  movements: Movement[];
  favorites: ReadonlySet<string>;
  onToggleFavorite: (id: string) => void;
}

// Add / edit a subroutine: a short title, a capped free-text description, an
// optional link, and optionally the movements it holds — a saved superset. Shared by the "+ Subroutine" flow and the ⋯ options edit action.
export function SubroutineEditor({
  open,
  initial,
  picking,
  onSave,
  onClose,
}: {
  open: boolean;
  initial: Omit<SubroutineValues, 'routine'> & { routine?: SubroutineRoutine | null };
  picking?: Picking;
  onSave: (values: SubroutineValues) => void;
  onClose: () => void;
}) {
  const [values, setValues] = useState(initial);
  // The items as typed, blanks and all; cleanRoutine decides on save.
  const [group, setGroup] = useState<SubroutineRoutine>(() => draftOf(initial.routine));
  const [choosing, setChoosing] = useState(false);

  // The sheet stays mounted between opens so Modal's exit animation can play —
  // callers used to unmount it, which destroys the AnimatePresence along with
  // the child it was meant to animate out, and the sheet vanished in one frame.
  // Staying mounted means `initial` can no longer be a first-mount-only seed:
  // re-seed on each closed -> open transition instead, or the second subroutine
  // you edit shows the first one's text. (Deliberate set-during-render — the
  // "adjusting state when a prop changes" pattern.)
  const wasOpen = useRef(open);
  if (open && !wasOpen.current) {
    setValues(initial);
    setGroup(draftOf(initial.routine));
    setChoosing(false);
  }
  wasOpen.current = open;

  const { title, description, url } = values;
  const setTitle = (v: string) => setValues((s) => ({ ...s, title: v }));
  const setDescription = (v: string) => setValues((s) => ({ ...s, description: v }));
  const setUrl = (v: string) => setValues((s) => ({ ...s, url: v }));

  const setItem = (i: number, patch: Partial<SubroutineRoutineItem>) =>
    setGroup((g) => ({ ...g, items: g.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));
  const moveUp = (i: number) =>
    setGroup((g) => {
      const items = [...g.items];
      [items[i - 1], items[i]] = [items[i], items[i - 1]];
      return { ...g, items };
    });
  const lonely = group.items.length > 0 && group.items.length < SUBROUTINE.minMovements;

  return (
    <>
    {/* Closed while the picker is up: two sheets on screen would be two scrims,
        and Escape would close both. The draft lives here, not in the Modal. */}
    <Modal open={open && !choosing} onClose={onClose} title="Subroutine" keyboardInset>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        <div>
          <label className="mb-2 block t-control text-muted">Title</label>
          {/* No autoFocus: React calls focus() without `preventScroll`, and
              focusing an input inside a `fixed` sheet scrolled the page behind
              it to the top — measured 300px -> 0 on open. Modal focuses the
              first non-Close control itself, with the flag set. */}
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Box breathing"
            className={FIELD}
            aria-label="Subroutine title"
          />
        </div>
        <div>
          <label className="mb-2 block t-control text-muted">Description</label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={SUBROUTINE.maxDescriptionChars}
            rows={4}
            placeholder="What to do…"
            className={`${FIELD} py-3 italic`}
            aria-label="Subroutine description"
          />
          <div className="mt-1 text-right t-control text-muted tabular-nums">
            {description.length}/{SUBROUTINE.maxDescriptionChars}
          </div>
        </div>
        <div>
          <label className="mb-2 block t-control text-muted">Insert link</label>
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            type="url"
            placeholder="https://… (optional)"
            className={FIELD}
            aria-label="Subroutine link"
          />
        </div>
        {picking ? (
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="t-control text-muted">Movements (optional)</span>
              {group.items.length < SUBROUTINE.maxMovements ? (
                <button
                  type="button"
                  onClick={() => setChoosing(true)}
                  className="-my-3 min-h-11 px-1 t-control text-fg hover:text-muted"
                >
                  + Movement
                </button>
              ) : null}
            </div>
            {group.items.length === 0 ? (
              <p className="text-sm text-muted">Add two or more to save them as one superset or circuit.</p>
            ) : (
              <>
                <ul className="mb-3 flex flex-col">
                  {group.items.map((it, i) => (
                    <li key={i} className="flex items-center border-b border-border-soft last:border-b-0">
                      <span className="min-w-0 flex-1 truncate capitalize text-fg">{it.movement}</span>
                      <span className="w-24 shrink-0">
                        <input
                          value={it.planned ?? ''}
                          onChange={(e) => setItem(i, { planned: e.target.value })}
                          placeholder={METRICS[it.primaryMetric].label.toLowerCase()}
                          className={FIELD_DENSE}
                          aria-label={`${it.movement}: ${METRICS[it.primaryMetric].label.toLowerCase()} per set, optionally with a weight, like 10 @20kg`}
                        />
                      </span>
                      <button
                        type="button"
                        onClick={() => moveUp(i)}
                        disabled={i === 0}
                        className="flex min-h-11 min-w-11 items-center justify-center text-muted transition-colors hover:text-fg disabled:opacity-30"
                        aria-label={`Move ${it.movement} up`}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        onClick={() => setGroup((g) => ({ ...g, items: g.items.filter((_, j) => j !== i) }))}
                        className="flex min-h-11 min-w-11 items-center justify-center text-muted transition-colors hover:text-fg"
                        aria-label={`Remove ${it.movement}`}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="flex items-center gap-3">
                  <SegmentedTabs
                    as="radiogroup"
                    ariaLabel="How the movements are done"
                    className="flex-1"
                    tabs={[
                      { key: 'superset', label: 'Superset' },
                      { key: 'circuit', label: 'Circuit' },
                    ]}
                    active={group.kind}
                    onChange={(k) => setGroup((g) => ({ ...g, kind: k as SubroutineRoutine['kind'] }))}
                  />
                  <span className="w-32 shrink-0">
                    <select
                      value={group.rounds}
                      onChange={(e) => setGroup((g) => ({ ...g, rounds: Number(e.target.value) }))}
                      className={FIELD}
                      aria-label="Rounds"
                    >
                      {Array.from({ length: SUBROUTINE.maxRounds }, (_, i) => i + 1).map((n) => (
                        <option key={n} value={n}>
                          {n} {n === 1 ? 'round' : 'rounds'}
                        </option>
                      ))}
                    </select>
                  </span>
                </div>
                {lonely ? <p className="mt-2 text-xs text-muted">Add one more, or remove this one.</p> : null}
              </>
            )}
          </div>
        ) : null}
      </div>
      <div className="flex items-center gap-2 border-t border-border-soft p-4">
        <Button
          onClick={() => 
            onSave({
              title: title.trim(),
              description: description.trim(),
              url: url.trim(),
              routine: picking ? cleanRoutine(group) : null,
            })
          }
          disabled={!title.trim() || (!!picking && lonely)}
          className="flex-1"
        >
          Save
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Modal>
    {open && choosing && picking ? (
      <MovementPicker
        // A subroutine holds movements, not other subroutines.
        movements={picking.movements.filter((m) => !isSubroutine(m))}
        title="Add to subroutine"
        favorites={picking.favorites}
        onToggleFavorite={picking.onToggleFavorite}
        onPick={(picked) => {
          const metric: MetricKey = 'primary_metric' in picked ? picked.primary_metric : DEFAULT_PRIMARY_METRIC;
          setGroup((g) => ({ ...g, items: [...g.items, { movement: picked.name, primaryMetric: metric, planned: null }] }));
          setChoosing(false);
        }}
        onClose={() => setChoosing(false)}
      />
    ) : null}
    </>
  );
}

const draftOf = (r: SubroutineRoutine | null | undefined): SubroutineRoutine =>
  r ?? { kind: 'superset', rounds: SUBROUTINE.defaultRounds, items: [] };
