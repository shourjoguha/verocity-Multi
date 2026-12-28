// A stretch with nothing finished, which the coach asks about before judging.
//
// The log cannot tell a trip or an illness from avoidance, and counting both
// against a weekly target scolds the athlete for the wrong one. So the frequency rule waits for the answer (evaluate.ts), and an
// answer of "away" or "ill" becomes a planned break, whose days every weekly
// rate already leaves out.

import { COACH_WINDOW_DAYS } from '@/lib/coach/signals';
import { addDays, holidayDayKeys, type HolidayRange } from '@/lib/holidays';
import { workingSections } from '@/lib/stats';
import type { WorkoutLog } from '@/lib/types';

/** A week: shorter gaps are ordinary between sessions at any weekly target. */
export const GAP_MIN_DAYS = 7;

export interface TrainingGap {
  /** First and last empty day, inclusive. `from` also identifies the gap. */
  from: string;
  to: string;
  /** Sessions in the coach's window with ticked sets that were never finished.
   *  They were training, so they end a gap; no rate counts them until finished. */
  unfinished: { id: string; logDate: string; sets: number }[];
}

const tickedSets = (l: WorkoutLog) =>
  workingSections(l).reduce(
    (n, s) => n + s.groups.reduce((m, g) => m + g.items.reduce((k, i) => k + i.sets.filter((x) => x.actual.completed).length, 0), 0),
    0,
  );

/** The newest unanswered gap that ended inside the coach's window, or null.
 *  An open-ended one is not asked about: it has no end to save yet. */
export function openGap(
  logs: readonly WorkoutLog[],
  holidays: readonly HolidayRange[],
  answered: ReadonlySet<string>,
  today: Date,
): TrainingGap | null {
  const now = today.toISOString().slice(0, 10);
  const windowFrom = addDays(now, 1 - COACH_WINDOW_DAYS);
  const open = logs
    .filter((l) => l.status === 'in_progress' || l.status === 'paused')
    .map((l) => ({ id: l.id, logDate: l.log_date.slice(0, 10), sets: tickedSets(l) }))
    .filter((l) => l.sets > 0);
  const trained = new Set([
    ...logs
      .filter((l) => l.status === 'done' && !l.tags?.includes('recovery'))
      .map((l) => l.log_date.slice(0, 10)),
    ...open.map((l) => l.logDate),
  ]);
  const away = holidayDayKeys(holidays);
  const first = [...trained].sort()[0];
  if (!first) return null;

  let to: string | null = null;
  // Back from the last training day, so an unfinished stretch at the end of the
  // log is skipped rather than reported.
  let day = [...trained].filter((d) => d <= now).sort().at(-1) ?? first;
  for (; day >= first; day = addDays(day, -1)) {
    if (!trained.has(day) && !away.has(day)) {
      to ??= day;
      continue;
    }
    if (to) {
      const from = addDays(day, 1);
      const inWindow = from > windowFrom ? from : windowFrom;
      if (to >= addDays(inWindow, GAP_MIN_DAYS - 1) && !answered.has(from)) {
        return {
          from,
          to,
          unfinished: open.filter((l) => l.logDate >= windowFrom && l.logDate < now),
        };
      }
      to = null;
    }
    if (day < windowFrom) return null;
  }
  return null;
}

const KEY = 'verocity:coach-gaps-answered';

// localStorage THROWS where site data is blocked; see lib/coachSignal.ts.
export function getAnsweredGaps(): Set<string> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    return new Set(Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function setGapAnswered(from: string): Set<string> {
  const next = getAnsweredGaps().add(from);
  try {
    window.localStorage.setItem(KEY, JSON.stringify([...next]));
  } catch {
    /* blocked: it will be asked again on this device, which is the safe side. */
  }
  return next;
}
