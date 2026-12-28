// One history per lift, across plans, free sessions and unfinished sessions.
//
// WHY IT EXISTS. The only rule that read a lift's past was ./loadStep.ts, and it
// reads one plan. Starting a new plan emptied it, so on the day the athlete most
// needed "what did I lift last time" the coach knew nothing.
//
// A READING, NOT A CLAIM. Everything built on this compares the athlete with
// their own log or their own plan. That needs no citation, and in exchange it
// may not say what is enough, too much or better — see knowledge.ts for that.
//
// UNFINISHED SESSIONS COUNT HERE AND NOWHERE ELSE IN THE COACH. A set that was
// ticked was lifted, whether or not Finish was pressed; volume and rates still
// read `done` only. Today's unfinished session is left out: it may be running.
// `needs_review` rows are a friend's numbers and never enter.

import { classifyMovement, normalizeMovementName, type OverrideMap } from '@/lib/movementTaxonomy';
import { compareMovements } from '@/lib/movementSimilarity';
import { isVariant } from '@/lib/notations';
import { byLoggedOrder } from '@/lib/progression';
import { workingSections } from '@/lib/stats';
import { isSubroutine } from '@/lib/subroutine';
import type { SetActual, WorkoutLog } from '@/lib/types';

export interface LiftSession {
  movement: string;
  logDate: string;
  sets: SetActual[];
}

/** Sessions per lift, oldest first, keyed by normalised movement name. */
export type LiftMemory = Map<string, LiftSession[]>;

export function buildLiftMemory(logs: readonly WorkoutLog[], today: string): LiftMemory {
  const out: LiftMemory = new Map();
  const usable = logs
    .filter((l) => {
      const day = l.log_date.slice(0, 10);
      if (l.status === 'done') return day <= today;
      return (l.status === 'in_progress' || l.status === 'paused') && day < today;
    })
    .sort(byLoggedOrder);
  for (const log of usable) {
    const inLog = new Map<string, LiftSession>();
    for (const section of workingSections(log)) {
      for (const group of section.groups ?? []) {
        for (const item of group.items ?? []) {
          if (isSubroutine(item)) continue;
          const sets = item.sets
            .filter((s) => s.actual.completed && !isVariant(s.notations))
            .map((s) => s.actual);
          if (sets.length === 0) continue;
          const key = normalizeMovementName(item.movement);
          const seen = inLog.get(key);
          if (seen) seen.sets.push(...sets);
          else inLog.set(key, { movement: item.movement, logDate: log.log_date.slice(0, 10), sets });
        }
      }
    }
    for (const [key, s] of inLog) out.set(key, [...(out.get(key) ?? []), s]);
  }
  return out;
}

export function lastSession(memory: LiftMemory, movement: string): LiftSession | null {
  return memory.get(normalizeMovementName(movement))?.at(-1) ?? null;
}

/**
 * The newest session of a lift that is this one with a word added or dropped —
 * "Deficit Trap Bar DL" for "Trap Bar DL". Both conditions are needed: shared
 * words alone would pair Leg Press with Leg Press Calf Raise, and shared muscles
 * alone would pair two lifts whose loads say nothing about each other.
 */
export function closestSession(
  memory: LiftMemory,
  movement: string,
  overrides?: OverrideMap,
): LiftSession | null {
  const words = (n: string) => new Set(normalizeMovementName(n).split(/[\s-]+/).filter(Boolean));
  const want = words(movement);
  const within = (a: Set<string>, b: Set<string>) => [...a].every((w) => b.has(w));
  if (classifyMovement(movement, { overrides }).source === 'unknown') return null;
  let best: LiftSession | null = null;
  for (const sessions of memory.values()) {
    const s = sessions[sessions.length - 1];
    const have = words(s.movement);
    if (!within(want, have) && !within(have, want)) continue;
    if (compareMovements(movement, s.movement, overrides) !== 'minor') continue;
    if (!best || s.logDate > best.logDate) best = s;
  }
  return best;
}

/** Heaviest completed set; 0 for unloaded work. */
export function topLoad(s: LiftSession): number {
  return Math.max(0, ...s.sets.map((a) => a.weight ?? 0));
}

/** "90 kg for 4, 5, 4, 3" — the sets at the session's top load. */
export function describeSession(s: LiftSession): string {
  const kg = topLoad(s);
  const top = s.sets.filter((a) => (a.weight ?? 0) === kg);
  const load = kg > 0 ? `${kg} kg` : '';
  if (top.every((a) => a.reps != null)) {
    return `${load || 'no added weight'} for ${top.map((a) => a.reps).join(', ')}`;
  }
  const unit = (['calories', 'distance', 'time'] as const).find((k) => top.every((a) => a[k] != null));
  if (!unit) return `${top.length} set${top.length === 1 ? '' : 's'}${load ? ` at ${load}` : ''}`;
  const suffix = { calories: ' cal', distance: ' m', time: ' s' }[unit];
  const values = top.map((a) => a[unit] as number);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return `${top.length} × ${lo === hi ? lo : `${lo}–${hi}`}${suffix}${load ? ` at ${load}` : ''}`;
}
