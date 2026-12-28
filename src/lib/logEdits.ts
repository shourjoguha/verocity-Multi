// Pure, immutable transforms on a LogDocument. The Logger island calls these
// from setDoc(...) so all the structural editing (sets, metric swap, movement
// add/swap/remove, superset grouping) stays out of the component and testable.
import { RPE, SECTIONS, type MetricKey, type SectionKey } from '@/app.config';
import type { GroupKind, ItemMarkKind, LogDocument, LogGroup, LogItem, SetActual, SubroutineRoutine } from '@/lib/types';
import { plannedTarget } from '@/lib/lastPerformance';
import { isSubroutine } from '@/lib/subroutine';
import { isVariationKind } from '@/lib/notations';

function newId(): string {
  return crypto.randomUUID();
}

function emptyActual(): SetActual {
  return { completed: false, prefilled: false, rpe: RPE.default, rpeRated: false };
}

function mapSection(doc: LogDocument, si: number, fn: (s: LogDocument['sections'][number]) => LogDocument['sections'][number]): LogDocument {
  return { ...doc, sections: doc.sections.map((s, i) => (i === si ? fn(s) : s)) };
}

function mapGroup(doc: LogDocument, si: number, gi: number, fn: (g: LogGroup) => LogGroup): LogDocument {
  return mapSection(doc, si, (s) => ({ ...s, groups: s.groups.map((g, i) => (i === gi ? restampGroup(fn(g)) : g)) }));
}

// A group is fully complete when it has at least one set-bearing item and every
// such item has all its sets completed. Subroutine items (no sets) are ignored,
// so a subroutine-only group is never "complete".
export function isGroupComplete(group: LogGroup): boolean {
  const setItems = group.items.filter((it) => !isSubroutine(it));
  if (setItems.length === 0) return false;
  return setItems.every((it) => it.sets.length > 0 && it.sets.every((s) => s.actual.completed));
}

// Stamp completedAt the first time a group becomes fully complete (preserving
// that first timestamp = completion order), and clear it when the group is no
// longer complete. Idempotent — applied on every group mutation.
function restampGroup(group: LogGroup): LogGroup {
  const complete = isGroupComplete(group);
  if (complete && !group.completedAt) return { ...group, completedAt: new Date().toISOString() };
  if (!complete && group.completedAt) {
    const { completedAt: _completedAt, ...rest } = group;
    return rest;
  }
  return group;
}

function mapItem(doc: LogDocument, si: number, gi: number, ii: number, fn: (it: LogItem) => LogItem): LogDocument {
  return mapGroup(doc, si, gi, (g) => ({ ...g, items: g.items.map((it, i) => (i === ii ? fn(it) : it)) }));
}

export function patchSetActual(
  doc: LogDocument,
  si: number,
  gi: number,
  ii: number,
  ki: number,
  patch: Partial<SetActual>,
): LogDocument {
  return mapItem(doc, si, gi, ii, (it) => ({
    ...it,
    sets: it.sets.map((set, i) => (i === ki ? { ...set, actual: { ...set.actual, ...patch } } : set)),
  }));
}

// Tick or un-tick a set. `at` is the moment of the tap, or null when there is no
// honest moment to record (editing a past workout). A tick on a set already done
// keeps its first time; un-ticking removes it. Every tick goes through here, so
// `completed` and `doneAt` cannot disagree.
export function setSetDone(
  doc: LogDocument,
  si: number,
  gi: number,
  ii: number,
  ki: number,
  done: boolean,
  at: string | null,
): LogDocument {
  return mapItem(doc, si, gi, ii, (it) => ({
    ...it,
    sets: it.sets.map((set, i) => {
      if (i !== ki || set.actual.completed === done) return set;
      const { doneAt: _old, ...actual } = set.actual;
      return { ...set, actual: { ...actual, completed: done, ...(done && at ? { doneAt: at } : {}) } };
    }),
  }));
}

// Append a set that copies the LAST set's logged values — every metric (load,
// reps, time, distance, calories, RPE, and any field added later, since the
// actual is spread rather than listed) plus its notations, so a `/side` or `(p)`
// movement does not grow an un-notated set. It arrives open and prefilled.
export function addSet(doc: LogDocument, si: number, gi: number, ii: number): LogDocument {
  return mapItem(doc, si, gi, ii, (it) => {
    if (isSubroutine(it)) return it; // subroutines have no sets
    const prev = it.sets[it.sets.length - 1];
    const { doneAt: _at, ...copied } = prev?.actual ?? {};
    return {
      ...it,
      sets: [
        ...it.sets,
        {
          planned: prev?.planned ?? null,
          actual: {
            ...copied,
            rpe: prev?.actual.rpe ?? RPE.default,
            completed: false,
            prefilled: true,
            // A copied RPE is the previous set's rating, not this one's.
            rpeRated: false,
          },
          notations: prev ? [...prev.notations] : [],
          added: true,
        },
      ],
    };
  });
}

/** What "Copy to next" did. `last-open` means nothing: the set is the last one
 *  and the movement still has an open set, so there is no next set to fill and
 *  adding one would grow the movement past its prescription. */
export type CopyForwardOutcome = 'copied' | 'added' | 'last-open';

// "Copy to next" from set `ki`:
//   - a later set exists        → copy into set ki+1; never add a set.
//   - ki is the last set, and every set is done → add a new set copied from it.
//   - ki is the last set, and a set is still open → do nothing (`last-open`).
// The middle case is the only way Copy to next grows a movement. It used to add
// a set whenever it ran off the end, which silently turned a 4-set prescription
// into 5 when the last set was copied before it was logged.
export function copyForward(
  doc: LogDocument,
  si: number,
  gi: number,
  ii: number,
  ki: number,
): { doc: LogDocument; outcome: CopyForwardOutcome } {
  const it = doc.sections[si]?.groups[gi]?.items[ii];
  if (!it || isSubroutine(it) || !it.sets[ki]) return { doc, outcome: 'last-open' };
  if (ki + 1 < it.sets.length) {
    // Every logged metric, never the completion state of either set.
    const { completed: _c, prefilled: _p, rpeRated: _r, doneAt: _at, ...metrics } = it.sets[ki].actual;
    const patch: Partial<SetActual> = { prefilled: true, rpeRated: false };
    for (const [k, v] of Object.entries(metrics)) if (v != null) (patch as Record<string, unknown>)[k] = v;
    return { doc: patchSetActual(doc, si, gi, ii, ki + 1, patch), outcome: 'copied' };
  }
  if (it.sets.every((s) => s.actual.completed)) return { doc: addSet(doc, si, gi, ii), outcome: 'added' };
  return { doc, outcome: 'last-open' };
}

export function removeSet(doc: LogDocument, si: number, gi: number, ii: number, ki: number): LogDocument {
  return mapItem(doc, si, gi, ii, (it) => ({ ...it, sets: it.sets.filter((_, i) => i !== ki) }));
}

export function setItemMetric(doc: LogDocument, si: number, gi: number, ii: number, metric: MetricKey): LogDocument {
  return mapItem(doc, si, gi, ii, (it) => ({ ...it, primaryMetric: metric }));
}

export function setItemRest(doc: LogDocument, si: number, gi: number, ii: number, seconds: number): LogDocument {
  return mapItem(doc, si, gi, ii, (it) => ({ ...it, restSeconds: seconds }));
}

// Choose what a movement's jump mark measures, or switch it off. Values already
// logged are kept: switching off hides the field, it does not erase a record.
export function setItemMarkKind(doc: LogDocument, si: number, gi: number, ii: number, kind: ItemMarkKind): LogDocument {
  return mapItem(doc, si, gi, ii, (it) => ({ ...it, markKind: kind }));
}

// Set the same jump mark (cm) on every set of a movement — a box height does not
// change between sets. Per-set edits happen in the set sheet.
export function setItemMark(doc: LogDocument, si: number, gi: number, ii: number, cm: number): LogDocument {
  return mapItem(doc, si, gi, ii, (it) =>
    isSubroutine(it) ? it : { ...it, sets: it.sets.map((set) => ({ ...set, actual: { ...set.actual, mark: cm } })) },
  );
}

// Rest after ONE set, when it differs from the movement's tag ("vary by set").
// null clears the override so the set follows the movement's tag again.
export function setSetRest(
  doc: LogDocument,
  si: number,
  gi: number,
  ii: number,
  ki: number,
  seconds: number | null,
): LogDocument {
  return mapItem(doc, si, gi, ii, (it) => ({
    ...it,
    sets: it.sets.map((set, i) => {
      if (i !== ki) return set;
      const { rest: _old, ...actual } = set.actual;
      return { ...set, actual: seconds == null ? actual : { ...actual, rest: seconds } };
    }),
  }));
}

/** The rest taken after set `ki`: its own override, else the movement's tag. */
export function restAfterSet(item: LogItem, ki: number): number | undefined {
  return item.sets[ki]?.actual.rest ?? item.restSeconds;
}

// Set (or clear, when blank) an item's free-text note. Trimmed to undefined so
// an empty note never lingers in the JSONB.
export function setItemNotes(doc: LogDocument, si: number, gi: number, ii: number, notes: string): LogDocument {
  const trimmed = notes.trim();
  return mapItem(doc, si, gi, ii, (it) => ({ ...it, notes: trimmed || undefined }));
}

// Swap the movement on an item, resetting actuals but keeping the set count and
// planned targets (the prescription survives a substitution).
export function swapItemMovement(
  doc: LogDocument,
  si: number,
  gi: number,
  ii: number,
  movement: string,
  primaryMetric: MetricKey,
): LogDocument {
  return mapItem(doc, si, gi, ii, (it) => ({
    ...it,
    movement,
    primaryMetric,
    sets: it.sets.map((set) => ({ ...set, actual: emptyActual() })),
  }));
}

// Append a movement as a new single-item group to a section (creating it if needed).
export function addItem(
  doc: LogDocument,
  sectionKey: LogDocument['sections'][number]['key'],
  movement: string,
  primaryMetric: MetricKey,
): LogDocument {
  const item: LogItem = {
    id: newId(),
    movement,
    primaryMetric,
    sets: [{ planned: null, actual: emptyActual(), notations: [] }],
  };
  const group: LogGroup = { id: newId(), kind: 'single', items: [item] };
  const idx = doc.sections.findIndex((s) => s.key === sectionKey);
  if (idx < 0) return { ...doc, sections: [...doc.sections, { key: sectionKey, groups: [group] }] };
  return mapSection(doc, idx, (s) => ({ ...s, groups: [...s.groups, group] }));
}

// Append a subroutine (free-text block) as a new single-item group. Like a
// movement it lives in a section, but carries a title/description/link and no
// sets. primaryMetric is a harmless default (never rendered for subroutines).
export function addSubroutine(
  doc: LogDocument,
  sectionKey: LogDocument['sections'][number]['key'],
  title: string,
  description: string,
  url?: string,
): LogDocument {
  const item: LogItem = {
    id: newId(),
    kind: 'subroutine',
    movement: title,
    description,
    ...(url ? { url } : {}),
    primaryMetric: 'reps',
    sets: [],
  };
  const group: LogGroup = { id: newId(), kind: 'single', items: [item] };
  const idx = doc.sections.findIndex((s) => s.key === sectionKey);
  if (idx < 0) return { ...doc, sections: [...doc.sections, { key: sectionKey, groups: [group] }] };
  return mapSection(doc, idx, (s) => ({ ...s, groups: [...s.groups, group] }));
}

// Insert a saved subroutine that holds movements: ONE group, so it completes,
// parks and rests as the superset it is. Its title, text and link ride along as
// the group's first item — a subroutine item has no sets, so nothing counts it.
// Each set opens on what the routine asks for, like a plan's prescription.
export function addRoutine(
  doc: LogDocument,
  sectionKey: SectionKey,
  sub: { title: string; description: string; url?: string },
  routine: SubroutineRoutine,
): LogDocument {
  const heading: LogItem = {
    id: newId(),
    kind: 'subroutine',
    movement: sub.title,
    description: sub.description,
    ...(sub.url ? { url: sub.url } : {}),
    primaryMetric: 'reps',
    sets: [],
  };
  const items = routine.items.map((it): LogItem => {
    const target = plannedTarget(it.planned, it.primaryMetric);
    const actual = emptyActual();
    if (target.weight != null) actual.weight = target.weight;
    if (target.rpe != null) actual.rpe = target.rpe;
    if (target.value != null) {
      const field = it.primaryMetric === 'cal' ? 'calories' : it.primaryMetric === 'time' ? 'time' : it.primaryMetric === 'distance' ? 'distance' : 'reps';
      actual[field] = target.value;
    }
    return {
      id: newId(),
      movement: it.movement,
      primaryMetric: it.primaryMetric,
      sets: Array.from({ length: routine.rounds }, () => ({
        planned: it.planned,
        actual: { ...actual, prefilled: it.planned != null },
        notations: [],
      })),
    };
  });
  const group: LogGroup = { id: newId(), kind: routine.kind, items: [heading, ...items] };
  const idx = doc.sections.findIndex((s) => s.key === sectionKey);
  if (idx < 0) return { ...doc, sections: [...doc.sections, { key: sectionKey, groups: [group] }] };
  return mapSection(doc, idx, (s) => ({ ...s, groups: [...s.groups, group] }));
}

// Where the next movement most likely goes: the section after the last one that
// has anything in it, so finishing a warm-up offers the main work rather than
// the warm-up again. An empty document keeps the section it was created with.
export function nextSection(doc: LogDocument): SectionKey {
  const used = doc.sections.filter((s) => s.groups.length > 0).map((s) => SECTIONS.indexOf(s.key));
  if (used.length === 0) return doc.sections[0]?.key ?? 'accessory';
  return SECTIONS[Math.min(Math.max(...used) + 1, SECTIONS.length - 1)];
}

// Patch a subroutine's title/description/link. Empty url clears it.
export function setSubroutine(
  doc: LogDocument,
  si: number,
  gi: number,
  ii: number,
  patch: { title?: string; description?: string; url?: string },
): LogDocument {
  return mapItem(doc, si, gi, ii, (it) => {
    const next: LogItem = { ...it };
    if (patch.title !== undefined) next.movement = patch.title;
    if (patch.description !== undefined) next.description = patch.description;
    if (patch.url !== undefined) {
      if (patch.url.trim()) next.url = patch.url;
      else delete next.url;
    }
    return next;
  });
}

// Remove an item; drop the whole group (and section) once they go empty.
export function removeItem(doc: LogDocument, si: number, gi: number, ii: number): LogDocument {
  const pruned = mapGroup(doc, si, gi, (g) => {
    const items = g.items.filter((_, i) => i !== ii);
    // A superset left with one movement is not a superset, as in detachItem.
    return { ...g, kind: items.length > 1 ? g.kind : 'single', items };
  });
  return mapSection(pruned, si, (s) => ({ ...s, groups: s.groups.filter((g) => g.items.length > 0) }));
}

export function removeGroup(doc: LogDocument, si: number, gi: number): LogDocument {
  return mapSection(doc, si, (s) => ({ ...s, groups: s.groups.filter((_, i) => i !== gi) }));
}

const insertAt = <T,>(xs: T[], i: number, x: T): T[] => [...xs.slice(0, i), x, ...xs.slice(i)];

/** What a delete took out, kept so it can be put back: the group as it was, and
 *  the item or set within it when only that was deleted. */
export interface Removed {
  sectionKey: SectionKey;
  gi: number;
  group: LogGroup;
  itemId?: string;
  ki?: number;
}

// Put a deleted set, movement or group back where it was. It re-inserts the one
// piece rather than restoring an old document, so anything logged between the
// delete and the Undo is kept. Nothing happens if its place no longer exists (a
// set whose movement has gone since) or if it is already back.
export function restoreRemoved(doc: LogDocument, r: Removed): LogDocument {
  const at = (find: (g: LogGroup) => boolean): [number, number] | null => {
    for (let si = 0; si < doc.sections.length; si++) {
      const gi = doc.sections[si].groups.findIndex(find);
      if (gi >= 0) return [si, gi];
    }
    return null;
  };
  const item = r.itemId ? r.group.items.find((it) => it.id === r.itemId) : undefined;
  const holder = r.itemId ? at((g) => g.items.some((it) => it.id === r.itemId)) : null;

  if (r.ki != null) {
    const set = item?.sets[r.ki];
    if (!holder || !set) return doc;
    const ii = doc.sections[holder[0]].groups[holder[1]].items.findIndex((it) => it.id === r.itemId);
    return mapItem(doc, holder[0], holder[1], ii, (it) => ({ ...it, sets: insertAt(it.sets, r.ki!, set) }));
  }
  if (holder) return doc;

  const home = at((g) => g.id === r.group.id);
  if (home) {
    if (!item) return doc;
    const ii = r.group.items.indexOf(item);
    return mapGroup(doc, home[0], home[1], (g) => ({ ...g, kind: r.group.kind, items: insertAt(g.items, ii, item) }));
  }
  const group = item && r.group.items.length > 1 ? restampGroup({ ...r.group, kind: 'single', items: [item] }) : r.group;
  const si = doc.sections.findIndex((s) => s.key === r.sectionKey);
  if (si < 0) return { ...doc, sections: [...doc.sections, { key: r.sectionKey, groups: [group] }] };
  return mapSection(doc, si, (s) => ({ ...s, groups: insertAt(s.groups, r.gi, group) }));
}

// Merge a group with the one after it into a single superset/circuit group.
export function mergeWithNext(doc: LogDocument, si: number, gi: number, kind: GroupKind): LogDocument {
  return mapSection(doc, si, (s) => {
    if (gi + 1 >= s.groups.length) return s;
    const a = s.groups[gi];
    const b = s.groups[gi + 1];
    const merged: LogGroup = restampGroup({ id: a.id, kind, items: [...a.items, ...b.items] });
    return { ...s, groups: s.groups.flatMap((g, i) => (i === gi ? [merged] : i === gi + 1 ? [] : [g])) };
  });
}

export function setGroupKind(doc: LogDocument, si: number, gi: number, kind: GroupKind): LogDocument {
  return mapGroup(doc, si, gi, (g) => ({ ...g, kind }));
}

// Split a multi-item group back into single-item groups.
export function ungroup(doc: LogDocument, si: number, gi: number): LogDocument {
  return mapSection(doc, si, (s) => ({
    ...s,
    groups: s.groups.flatMap((g, i) =>
      i !== gi
        ? [g]
        : g.items.map((it) => restampGroup({ id: newId(), kind: 'single' as GroupKind, items: [it] })),
    ),
  }));
}

// Move one movement up (dir -1) or down (dir +1) inside its superset/circuit.
// Item order IS the order the sets alternate in, so this changes which rest
// falls between which sets (see `restGap` in lib/coach/intent.ts).
export function moveItemInGroup(doc: LogDocument, si: number, gi: number, ii: number, dir: -1 | 1): LogDocument {
  return mapGroup(doc, si, gi, (g) => {
    const j = ii + dir;
    if (j < 0 || j >= g.items.length) return g;
    const items = [...g.items];
    [items[ii], items[j]] = [items[j], items[ii]];
    return { ...g, items };
  });
}

// Take one movement out of its superset/circuit as a single, placed right after
// the group. A group left with one movement becomes a single too.
export function detachItem(doc: LogDocument, si: number, gi: number, ii: number): LogDocument {
  return mapSection(doc, si, (s) => {
    const g = s.groups[gi];
    if (!g || g.items.length < 2 || !g.items[ii]) return s;
    const rest = g.items.filter((_, i) => i !== ii);
    const kept = restampGroup({ ...g, kind: rest.length > 1 ? g.kind : 'single', items: rest });
    const out = restampGroup({ id: newId(), kind: 'single', items: [g.items[ii]] });
    return { ...s, groups: s.groups.flatMap((x, i) => (i === gi ? [kept, out] : [x])) };
  });
}

// Move a group up (dir -1) or down (dir +1) within its section.
export function moveGroup(doc: LogDocument, si: number, gi: number, dir: -1 | 1): LogDocument {
  return mapSection(doc, si, (s) => {
    const j = gi + dir;
    if (j < 0 || j >= s.groups.length) return s;
    const groups = [...s.groups];
    [groups[gi], groups[j]] = [groups[j], groups[gi]];
    return { ...s, groups };
  });
}

// Move a whole group (single or superset) to another section by key, appending
// it to the end of the target section (creating the section if absent). No-op
// when the target is the group's current section.
export function moveGroupToSection(
  doc: LogDocument,
  si: number,
  gi: number,
  targetKey: LogDocument['sections'][number]['key'],
): LogDocument {
  const section = doc.sections[si];
  const group = section?.groups[gi];
  if (!group || section.key === targetKey) return doc;
  const pruned = mapSection(doc, si, (s) => ({ ...s, groups: s.groups.filter((_, i) => i !== gi) }));
  const idx = pruned.sections.findIndex((s) => s.key === targetKey);
  if (idx < 0) return { ...pruned, sections: [...pruned.sections, { key: targetKey, groups: [group] }] };
  return mapSection(pruned, idx, (s) => ({ ...s, groups: [...s.groups, group] }));
}

// Merge two groups that may live in different sections into one superset/circuit.
// The merged group stays in the SOURCE section (source items first); the target
// group's items are appended and the target group removed.
export function groupWithAcrossSections(
  doc: LogDocument,
  si: number,
  gi: number,
  targetSi: number,
  targetGi: number,
  kind: GroupKind = 'superset',
): LogDocument {
  if (si === targetSi) return groupWith(doc, si, gi, targetGi, kind);
  const src = doc.sections[si]?.groups[gi];
  const dst = doc.sections[targetSi]?.groups[targetGi];
  if (!src || !dst) return doc;
  const merged: LogGroup = { id: src.id, kind, items: [...src.items, ...dst.items] };
  const withMerged = mapGroup(doc, si, gi, () => merged); // mapGroup restamps
  return mapSection(withMerged, targetSi, (s) => ({
    ...s,
    groups: s.groups.filter((_, i) => i !== targetGi),
  }));
}

// Merge two arbitrary groups in a section into one superset/circuit, placed at
// the earlier position, items in positional order.
export function groupWith(
  doc: LogDocument,
  si: number,
  gi: number,
  targetGi: number,
  kind: GroupKind = 'superset',
): LogDocument {
  return mapSection(doc, si, (s) => {
    if (gi === targetGi || gi >= s.groups.length || targetGi >= s.groups.length) return s;
    const lo = Math.min(gi, targetGi);
    const hi = Math.max(gi, targetGi);
    const merged: LogGroup = restampGroup({
      id: s.groups[lo].id,
      kind,
      items: [...s.groups[lo].items, ...s.groups[hi].items],
    });
    const groups: LogGroup[] = [];
    s.groups.forEach((g, i) => {
      if (i === lo) groups.push(merged);
      else if (i !== hi) groups.push(g);
    });
    return { ...s, groups };
  });
}

// Toggle a notation across all of an item's sets (on if any set lacks it).
// Turning `(v)` off also drops its `(v:<kind>)` tokens: a kind without the
// variation it describes would be read by nothing and shown as if it meant one.
export function toggleItemNotation(
  doc: LogDocument,
  si: number,
  gi: number,
  ii: number,
  note: string,
): LogDocument {
  return mapItem(doc, si, gi, ii, (it) => {
    if (isSubroutine(it)) return it; // subroutines have no sets to notate
    const allHave = it.sets.length > 0 && it.sets.every((set) => set.notations.includes(note));
    return {
      ...it,
      sets: it.sets.map((set) => ({
        ...set,
        notations: allHave
          ? set.notations.filter((n) => n !== note && !(note === '(v)' && isVariationKind(n)))
          : Array.from(new Set([...set.notations, note])),
      })),
    };
  });
}
