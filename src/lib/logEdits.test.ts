import { describe, expect, it } from 'vitest';
import { removeGroup, removeItem, removeSet, restoreRemoved, addItem, addRoutine, addSet, addSubroutine, copyForward, isGroupComplete, nextSection, patchSetActual, setSetDone, setSubroutine, toggleItemNotation } from '@/lib/logEdits';
import { cleanRoutine, isSubroutine, safeHref } from '@/lib/subroutine';
import type { LogDocument, LogGroup } from '@/lib/types';

const blank: LogDocument = { sections: [{ key: 'cooldown', groups: [] }] };

// A one-section doc whose single group holds movements each with `setsPer`
// incomplete sets. Two movements ⇒ a superset.
function docWith(setsPer: number, movements = 1): LogDocument {
  const mkItem = (n: number) => ({
    id: `i${n}`,
    movement: `m${n}`,
    primaryMetric: 'weight' as const,
    sets: Array.from({ length: setsPer }, () => ({
      planned: null,
      actual: { completed: false, prefilled: false },
      notations: [],
    })),
  });
  const group: LogGroup = {
    id: 'g1',
    kind: movements > 1 ? 'superset' : 'single',
    items: Array.from({ length: movements }, (_, i) => mkItem(i)),
  };
  return { sections: [{ key: 'primary', groups: [group] }] };
}

describe('setSetDone', () => {
  const T1 = '2026-01-01T10:00:00.000Z';
  const T2 = '2026-01-01T10:05:00.000Z';
  const actual = (d: LogDocument, ki = 0) => d.sections[0].groups[0].items[0].sets[ki].actual;

  it('stamps the tick, keeps the first time, and clears it on un-tick', () => {
    const once = setSetDone(docWith(2), 0, 0, 0, 0, true, T1);
    expect(actual(once)).toMatchObject({ completed: true, doneAt: T1 });
    expect(actual(setSetDone(once, 0, 0, 0, 0, true, T2)).doneAt).toBe(T1);
    const off = setSetDone(once, 0, 0, 0, 0, false, T2);
    expect(actual(off)).toEqual({ completed: false, prefilled: false });
    expect(actual(setSetDone(off, 0, 0, 0, 0, true, T2)).doneAt).toBe(T2);
  });

  it('records no time when there is no honest one', () => {
    expect('doneAt' in actual(setSetDone(docWith(1), 0, 0, 0, 0, true, null))).toBe(false);
  });

  it('still closes the group on the last set', () => {
    expect(setSetDone(docWith(1), 0, 0, 0, 0, true, T1).sections[0].groups[0].completedAt).toBeDefined();
  });

  it('never travels to another set', () => {
    const d = setSetDone(docWith(2), 0, 0, 0, 0, true, T1);
    expect('doneAt' in actual(copyForward(d, 0, 0, 0, 0).doc, 1)).toBe(false);
    expect('doneAt' in actual(addSet(setSetDone(d, 0, 0, 0, 1, true, T2), 0, 0, 0), 2)).toBe(false);
  });
});

describe('addRoutine', () => {
  const routine = cleanRoutine({
    kind: 'superset',
    rounds: 3,
    items: [
      { movement: 'Pull-up', primaryMetric: 'reps', planned: '5 @10kg RPE8' },
      { movement: 'Ski-Erg Intervals', primaryMetric: 'cal', planned: '12' },
    ],
  })!;
  const doc = addRoutine(blank, 'primary', { title: 'Pull and ski', description: '', url: 'x.com' }, routine);
  const group = doc.sections.find((s) => s.key === 'primary')!.groups[0];

  it('creates the section and inserts one group: the title, then the movements', () => {
    expect(group.kind).toBe('superset');
    expect(group.items.map((it) => it.movement)).toEqual(['Pull and ski', 'Pull-up', 'Ski-Erg Intervals']);
    expect(isSubroutine(group.items[0])).toBe(true);
    expect(group.items[0].url).toBe('x.com');
  });

  it('opens every round on what the routine asks for, in its own metric', () => {
    expect(group.items[1].sets).toHaveLength(3);
    expect(group.items[1].sets[2].actual).toMatchObject({ reps: 5, weight: 10, rpe: 8, completed: false });
    expect(group.items[2].sets[0].actual.calories).toBe(12);
    expect(group.items[2].sets[0].actual.reps).toBeUndefined();
  });

  it('is complete when its movements are, title or not', () => {
    let d = doc;
    const si = d.sections.findIndex((s) => s.key === 'primary');
    for (const ii of [1, 2]) for (const ki of [0, 1, 2]) d = patchSetActual(d, si, 0, ii, ki, { completed: true });
    expect(isGroupComplete(d.sections[si].groups[0])).toBe(true);
  });
});

describe('cleanRoutine', () => {
  const it2 = { movement: 'Dips', primaryMetric: 'reps' as const, planned: null };
  it('is null for anything that is not a group', () => {
    expect(cleanRoutine(null)).toBeNull();
    expect(cleanRoutine({ kind: 'superset', rounds: 3, items: [it2] })).toBeNull();
    expect(cleanRoutine({ kind: 'superset', rounds: 3, items: [it2, { ...it2, movement: '  ' }] })).toBeNull();
    expect(cleanRoutine({ items: 'x' } as never)).toBeNull();
  });
  it('repairs what the database could hand back', () => {
    const r = cleanRoutine({ kind: 'nope', rounds: 99, items: [it2, { ...it2, primaryMetric: 'bogus' }] } as never)!;
    expect(r).toMatchObject({ kind: 'superset', rounds: 10 });
    expect(r.items[1].primaryMetric).toBe('reps');
  });
});

describe('restoreRemoved', () => {
  const doc = docWith(3, 3);
  const group = doc.sections[0].groups[0];
  const base = { sectionKey: 'primary' as const, gi: 0, group };
  const ids = (d: LogDocument) => d.sections[0].groups.map((g) => g.items.map((it) => it.id));

  it('puts back a movement, a set or a whole superset exactly where it was', () => {
    expect(restoreRemoved(removeItem(doc, 0, 0, 1), { ...base, itemId: 'i1' })).toEqual(doc);
    const marked = patchSetActual(doc, 0, 0, 0, 1, { reps: 7 });
    const g = marked.sections[0].groups[0];
    expect(restoreRemoved(removeSet(marked, 0, 0, 0, 1), { ...base, group: g, itemId: 'i0', ki: 1 })).toEqual(marked);
    expect(restoreRemoved(removeGroup(doc, 0, 0), base)).toEqual(doc);
  });

  it('keeps what was logged between the delete and the undo', () => {
    const logged = patchSetActual(removeItem(doc, 0, 0, 1), 0, 0, 0, 0, { completed: true });
    const back = restoreRemoved(logged, { ...base, itemId: 'i1' });
    expect(ids(back)).toEqual([['i0', 'i1', 'i2']]);
    expect(back.sections[0].groups[0].items[0].sets[0].actual.completed).toBe(true);
  });

  it('brings a movement back alone if the rest of its superset has gone', () => {
    const gone = removeGroup(removeItem(doc, 0, 0, 1), 0, 0);
    const back = restoreRemoved(gone, { ...base, itemId: 'i1' });
    expect(ids(back)).toEqual([['i1']]);
    expect(back.sections[0].groups[0].kind).toBe('single');
  });

  it('does nothing twice, or for a set whose movement has gone', () => {
    expect(restoreRemoved(doc, base)).toBe(doc);
    expect(restoreRemoved(doc, { ...base, itemId: 'i1' })).toBe(doc);
    const noItem = removeItem(doc, 0, 0, 0);
    expect(restoreRemoved(noItem, { ...base, itemId: 'i0', ki: 0 })).toBe(noItem);
  });

  it('a superset cut down to one movement is no longer a superset', () => {
    expect(removeItem(docWith(1, 2), 0, 0, 0).sections[0].groups[0].kind).toBe('single');
  });
});

describe('nextSection', () => {
  it('moves past a finished warm-up instead of offering it again', () => {
    const doc = addItem({ sections: [] }, 'warmup', 'Row', 'distance');
    expect(nextSection(doc)).toBe('primary');
  });
  it('stops at the last section, and leaves an empty document where it was', () => {
    expect(nextSection(addItem({ sections: [] }, 'cooldown', 'Pigeon', 'time'))).toBe('cooldown');
    expect(nextSection({ sections: [{ key: 'accessory', groups: [] }] })).toBe('accessory');
  });
});

describe('addSubroutine', () => {
  it('appends a single-item subroutine group with no sets', () => {
    const doc = addSubroutine(blank, 'cooldown', 'Box breathing', 'Breathe.', 'https://x.test');
    const item = doc.sections[0].groups[0].items[0];
    expect(doc.sections[0].groups[0].kind).toBe('single');
    expect(isSubroutine(item)).toBe(true);
    expect(item.movement).toBe('Box breathing');
    expect(item.description).toBe('Breathe.');
    expect(item.url).toBe('https://x.test');
    expect(item.sets).toHaveLength(0);
  });

  it('creates the section when it is absent', () => {
    const doc = addSubroutine({ sections: [] }, 'warmup', 'Mobility', 'Flow.');
    expect(doc.sections.map((s) => s.key)).toEqual(['warmup']);
    expect(doc.sections[0].groups[0].items[0].url).toBeUndefined();
  });
});

describe('setSubroutine', () => {
  const doc = addSubroutine(blank, 'cooldown', 'Old', 'Old body', 'https://old.test');

  it('patches only the provided fields', () => {
    const next = setSubroutine(doc, 0, 0, 0, { title: 'New', description: 'New body' });
    const item = next.sections[0].groups[0].items[0];
    expect(item.movement).toBe('New');
    expect(item.description).toBe('New body');
    expect(item.url).toBe('https://old.test'); // untouched
  });

  it('clears the url when passed an empty string', () => {
    const next = setSubroutine(doc, 0, 0, 0, { url: '' });
    expect(next.sections[0].groups[0].items[0].url).toBeUndefined();
  });
});

describe('isGroupComplete', () => {
  it('is false while any set is unticked, true when every set is done', () => {
    let doc = docWith(2);
    expect(isGroupComplete(doc.sections[0].groups[0])).toBe(false);
    doc = patchSetActual(doc, 0, 0, 0, 0, { completed: true });
    expect(isGroupComplete(doc.sections[0].groups[0])).toBe(false); // one set left
    doc = patchSetActual(doc, 0, 0, 0, 1, { completed: true });
    expect(isGroupComplete(doc.sections[0].groups[0])).toBe(true);
  });

  it('needs every movement complete in a superset', () => {
    let doc = docWith(1, 2);
    doc = patchSetActual(doc, 0, 0, 0, 0, { completed: true }); // first movement only
    expect(isGroupComplete(doc.sections[0].groups[0])).toBe(false);
    doc = patchSetActual(doc, 0, 0, 1, 0, { completed: true });
    expect(isGroupComplete(doc.sections[0].groups[0])).toBe(true);
  });

  it('is never complete for a subroutine-only group', () => {
    const doc = addSubroutine(blank, 'cooldown', 'Breathe', 'in/out');
    expect(isGroupComplete(doc.sections[0].groups[0])).toBe(false);
  });
});

describe('completedAt stamping', () => {
  it('stamps when the last set completes and clears when it goes incomplete', () => {
    let doc = docWith(1);
    expect(doc.sections[0].groups[0].completedAt).toBeUndefined();
    doc = patchSetActual(doc, 0, 0, 0, 0, { completed: true });
    expect(doc.sections[0].groups[0].completedAt).toBeTruthy();
    doc = patchSetActual(doc, 0, 0, 0, 0, { completed: false });
    expect(doc.sections[0].groups[0].completedAt).toBeUndefined();
  });

  it('clears when an incomplete set is added to a complete group', () => {
    let doc = docWith(1);
    doc = patchSetActual(doc, 0, 0, 0, 0, { completed: true });
    expect(doc.sections[0].groups[0].completedAt).toBeTruthy();
    doc = addSet(doc, 0, 0, 0);
    expect(doc.sections[0].groups[0].completedAt).toBeUndefined();
  });

  it('does not move an existing completion timestamp when the group is touched again', () => {
    let doc = docWith(2);
    doc = patchSetActual(doc, 0, 0, 0, 0, { completed: true });
    doc = patchSetActual(doc, 0, 0, 0, 1, { completed: true });
    const stamp = doc.sections[0].groups[0].completedAt;
    expect(stamp).toBeTruthy();
    // A later edit that keeps the group complete must preserve the first stamp.
    doc = patchSetActual(doc, 0, 0, 0, 1, { weight: 100 });
    expect(doc.sections[0].groups[0].completedAt).toBe(stamp);
  });
});

describe('addSet', () => {
  it('marks the appended set as added and leaves prescribed sets unmarked', () => {
    let doc = docWith(2);
    doc = addSet(doc, 0, 0, 0);
    const sets = doc.sections[0].groups[0].items[0].sets;
    expect(sets.map((s) => s.added)).toEqual([undefined, undefined, true]);
  });

  it('marks a set grown by Copy to next off the end', () => {
    let doc = docWith(1);
    doc = patchSetActual(doc, 0, 0, 0, 0, { completed: true, distance: 20 });
    const { doc: next, outcome } = copyForward(doc, 0, 0, 0, 0);
    expect(outcome).toBe('added');
    expect(next.sections[0].groups[0].items[0].sets[1].added).toBe(true);
  });
});

describe('safeHref', () => {
  it('passes through http/https and promotes bare hosts', () => {
    expect(safeHref('https://a.test/x')).toBe('https://a.test/x');
    expect(safeHref('a.test/x')).toBe('https://a.test/x');
  });

  it('rejects non-http schemes and empty input', () => {
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref('')).toBeNull();
    expect(safeHref(undefined)).toBeNull();
  });
});

describe('toggleItemNotation', () => {
  const notes = (d: LogDocument) =>
    d.sections[0].groups[0].items[0].sets.map((s) => (s as { notations: string[] }).notations);

  it('turning (v) off also clears what the variation changed', () => {
    let d = toggleItemNotation(docWith(2), 0, 0, 0, '(v)');
    d = toggleItemNotation(d, 0, 0, 0, '(v:rom-)');
    d = toggleItemNotation(d, 0, 0, 0, '(p)');
    expect(notes(d)).toEqual([['(v)', '(v:rom-)', '(p)'], ['(v)', '(v:rom-)', '(p)']]);
    d = toggleItemNotation(d, 0, 0, 0, '(v)');
    expect(notes(d)).toEqual([['(p)'], ['(p)']]);
  });

  it('a kind toggles on its own without touching (v)', () => {
    let d = toggleItemNotation(docWith(1), 0, 0, 0, '(v)');
    d = toggleItemNotation(d, 0, 0, 0, '(v:assist)');
    d = toggleItemNotation(d, 0, 0, 0, '(v:assist)');
    expect(notes(d)).toEqual([['(v)']]);
  });
});
