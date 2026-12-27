// Helpers for subroutine items — free-text blocks (title + description + link)
// that live among movements. See ItemKind / the `kind` field in lib/types.ts.
import { METRICS, SUBROUTINE } from '@/app.config';
import type { ItemKind, SubroutineRoutine, SubroutineRoutineItem } from '@/lib/types';

export function isSubroutine(item: { kind?: ItemKind }): boolean {
  return item.kind === 'subroutine';
}

// Resolve a user-entered URL to a safe href, or null if it can't be one. Only
// http/https is allowed (blocks javascript:, data:, etc.); a bare host like
// "example.com/x" is promoted to https://. Returns null for empty/invalid input
// so callers can decide whether to render a "Link".
export function safeHref(url?: string | null): string | null {
  const raw = url?.trim();
  if (!raw) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

/**
 * A subroutine's movements, made safe to insert: blank names dropped, rounds in
 * range, unknown metrics read as reps. Null when what is left is not a group —
 * one movement on its own is a movement, not a superset. Used on what the
 * editor saves AND on what the database returns, because `routine` is JSON.
 */
export function cleanRoutine(raw: Partial<SubroutineRoutine> | null | undefined): SubroutineRoutine | null {
  if (!raw || !Array.isArray(raw.items)) return null;
  const items = raw.items
    .filter((it): it is SubroutineRoutineItem => typeof it?.movement === 'string' && it.movement.trim() !== '')
    .slice(0, SUBROUTINE.maxMovements)
    .map((it) => ({
      movement: it.movement.trim(),
      primaryMetric: it.primaryMetric in METRICS ? it.primaryMetric : ('reps' as const),
      planned: typeof it.planned === 'string' && it.planned.trim() ? it.planned.trim() : null,
    }));
  if (items.length < SUBROUTINE.minMovements) return null;
  const rounds = Math.round(Number(raw.rounds));
  return {
    kind: raw.kind === 'circuit' ? 'circuit' : 'superset',
    rounds: Number.isFinite(rounds) ? Math.min(SUBROUTINE.maxRounds, Math.max(1, rounds)) : SUBROUTINE.defaultRounds,
    items,
  };
}

/** "3 rounds · Pull-up, Dips" — one line for a list row or a sheet. */
export function routineSummary(r: SubroutineRoutine): string {
  return `${r.rounds} ${r.rounds === 1 ? 'round' : 'rounds'} · ${r.items.map((it) => it.movement).join(', ')}`;
}
