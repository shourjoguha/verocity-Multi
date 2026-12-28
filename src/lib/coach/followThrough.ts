// Did the step the athlete said they took reach the log?
//
// The coach used to believe the button. "Did it" was also the only polite way
// to clear a finding — there was no plain acknowledgement until 'acknowledged'
// existed — so an old "Did it" may only ever have meant "seen". That is why this
// states what the log shows and never says the athlete was wrong.
//
// Load steps only. Every other rule's follow-up is its own drift series
// (./recurrence.ts); a load step is the one advice with a yes or no in the log.

import { buildLiftMemory, topLoad } from '@/lib/coach/liftMemory';
import { normalizeMovementName } from '@/lib/movementTaxonomy';
import type { EvidencePayload } from '@/lib/coach/types';
import type { Recommendation, WorkoutLog } from '@/lib/types';

const RULE = 'training.progression.load-step-due';

export interface FollowedLift {
  movement: string;
  state: 'taken' | 'not-taken' | 'not-trained';
  /** Top load at the finding, and the best since. 0 is no added weight. */
  from: number;
  to: number | null;
}

export interface FollowThrough {
  on: string;
  lifts: FollowedLift[];
}

/** The newest load-step finding marked done, read back against the log. */
export function followThrough(
  recs: readonly Recommendation[],
  logs: readonly WorkoutLog[],
  today: Date,
): FollowThrough | null {
  const rec = recs
    .filter(
      (r) =>
        r.rule_id === RULE &&
        r.status === 'acted' &&
        (r.disposition === 'acted_as_prescribed' || r.disposition === 'acted_modified'),
    )
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0];
  const raw = (rec?.evidence as Partial<EvidencePayload> | null)?.observed?.lifts;
  if (!rec || typeof raw !== 'string') return null;

  const on = rec.created_at.slice(0, 10);
  const memory = buildLiftMemory(logs, today.toISOString().slice(0, 10));
  const lifts: FollowedLift[] = [];
  for (const entry of raw.split('|')) {
    const movement = entry.slice(0, entry.lastIndexOf(':'));
    const sessions = memory.get(normalizeMovementName(movement)) ?? [];
    const before = sessions.filter((s) => s.logDate <= on).at(-1);
    if (!before) continue;
    const after = sessions.filter((s) => s.logDate > on);
    const from = topLoad(before);
    const to = after.length ? Math.max(...after.map(topLoad)) : null;
    lifts.push({
      movement,
      from,
      to,
      state: to == null ? 'not-trained' : to > from ? 'taken' : 'not-taken',
    });
  }
  return lifts.length ? { on, lifts } : null;
}
