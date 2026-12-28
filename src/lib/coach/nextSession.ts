// The day the athlete is about to train, against their own history of each lift.
//
// IT SPEAKS ONLY WHERE THERE IS SOMETHING TO SAY. A card that restates the plan
// is the plan with extra steps, so a lift trained recently and prescribed in
// line with that goes to `quiet` and the page folds it.
//
// READINGS ONLY (see ./liftMemory.ts): what the plan asks, what was done, and
// where the two disagree. It never proposes a load the plan does not state.

import { PREP_SECTIONS, SORENESS } from '@/app.config';
import {
  buildLiftMemory,
  closestSession,
  describeSession,
  lastSession,
  topLoad,
  type LiftSession,
} from '@/lib/coach/liftMemory';
import { measureLoadSteps } from '@/lib/coach/loadStep';
import { COACH_WINDOW_DAYS } from '@/lib/coach/signals';
import { formatDate } from '@/lib/format';
import { parsePlanned } from '@/lib/logBuilder';
import { classifyMovement, normalizeMovementName, type OverrideMap } from '@/lib/movementTaxonomy';
import { blockForWeek, planCycles, planWeekCount } from '@/lib/progression';
import { daysBetween, soreLabel, soreRegions } from '@/lib/soreness';
import { isSubroutine } from '@/lib/subroutine';
import type { ParsedPlan, Plan, PlanDay, WorkoutLog } from '@/lib/types';

/**
 * Extra reps in hand, at the planned load or heavier, before the card says a
 * prescription reads light. A gate on speaking, not a training threshold: RPE
 * is good to about a rep either way on both sides of the comparison, so
 * anything smaller could be noise in the rating.
 */
export const LIGHT_BY_REPS = 5;

export interface NextLift {
  movement: string;
  /** "3×8–12 at 50 kg, RPE 8". */
  target: string;
  /** What the log says, or null when it says nothing. */
  last: string | null;
  /** Why this lift is worth reading about today. Null on a quiet lift. */
  note: string | null;
}

export interface NextSession {
  dayKey: string;
  label: string;
  week: number;
  weeks: number;
  /** Set only while the plan has not started yet. */
  startsOn: string | null;
  lead: NextLift[];
  quiet: NextLift[];
  sore: string | null;
}

/** The first day not yet logged in this cycle, looking on from the last one. */
export function nextPlanDay(
  plan: Plan,
  logs: WorkoutLog[],
): { day: PlanDay; week: number } | null {
  const days = plan.parsed.days;
  if (days.length === 0) return null;
  const cycles = planCycles(plan.id, logs);
  const logged = [...cycles.loggedInCurrent].filter((k) => days.some((d) => d.dayKey === k));
  const complete = days.every((d) => cycles.loggedInCurrent.has(d.dayKey));
  const week = complete ? cycles.current + 1 : cycles.current;
  if (week > planWeekCount(plan.parsed)) return null;
  if (complete || logged.length === 0) return { day: days[0], week };
  const from = days.findIndex((d) => d.dayKey === logged[logged.length - 1]);
  for (let i = 1; i <= days.length; i += 1) {
    const day = days[(from + i) % days.length];
    if (!cycles.loggedInCurrent.has(day.dayKey)) return { day, week };
  }
  return null;
}

interface Target {
  text: string;
  kg: number | null;
  lowReps: number | null;
  rpe: number | null;
}

export function readTarget(planned: string, unit: 'reps' | 'cal' | 'm' | 's' | null): Target {
  const { count, label } = parsePlanned(planned);
  const kg = label.match(/@\s*([\d.]+)\s*kg/i);
  const rpe = label.match(/RPE\s*([\d.]+)/i);
  const amount = label
    .replace(/@\s*[\d.]+\s*kg/i, '')
    .replace(/RPE\s*[\d.]+/i, '')
    .trim()
    .replace(/(\d)\s*-\s*(\d)/, '$1–$2');
  const low = amount.match(/^\d+/);
  const suffix = unit && unit !== 'reps' && /^\d+(–\d+)?$/.test(amount) ? ` ${unit}` : '';
  return {
    text: `${count}×${amount}${suffix}${kg ? ` at ${kg[1]} kg` : ''}${rpe ? `, RPE ${rpe[1]}` : ''}`,
    kg: kg ? Number(kg[1]) : null,
    lowReps: unit === 'reps' && low ? Number(low[0]) : null,
    rpe: rpe ? Number(rpe[1]) : null,
  };
}

/**
 * The set that shows a prescription is light, or null. Compared at the planned
 * load or heavier and in reps, so no 1RM formula is involved — those come apart
 * on the high-rep sets where this matters most. Only an RPE the athlete rated.
 */
function lightAgainst(t: Target, s: LiftSession) {
  if (t.kg == null || t.lowReps == null || t.rpe == null) return null;
  const asked = t.lowReps + (10 - t.rpe);
  return (
    s.sets.find(
      (a) =>
        a.rpeRated === true &&
        a.rpe != null &&
        a.reps != null &&
        (a.weight ?? 0) >= t.kg! &&
        a.reps + (10 - a.rpe) - asked >= LIGHT_BY_REPS,
    ) ?? null
  );
}

const UNIT_OF: Record<string, 'reps' | 'cal' | 'm' | 's'> = {
  reps: 'reps',
  weight: 'reps',
  cal: 'cal',
  distance: 'm',
  time: 's',
};

function soreLine(day: PlanDay, logs: WorkoutLog[], today: string, overrides?: OverrideMap): string | null {
  const report = logs
    .filter((l) => l.status === 'done' && l.log_date.slice(0, 10) <= today)
    .sort((a, b) => (a.log_date < b.log_date ? 1 : -1))[0];
  const vibe = report?.data?.session?.vibe;
  // Two days: the cited peak of the soreness itself (SORENESS.lagWeights 1–2).
  if (!vibe?.sore?.length || vibe.soreness < SORENESS.askAreaFrom) return null;
  if (daysBetween(report.log_date, today) > 2) return null;
  const trained = new Set<string>();
  for (const ex of day.exercises) {
    if (isSubroutine(ex) || (PREP_SECTIONS as readonly string[]).includes(ex.section)) continue;
    if (ex.section === 'conditioning') continue;
    const { regions } = classifyMovement(ex.movement, { overrides }).profile;
    // What the lift is FOR, not all it touches: a front squat holds the bar with
    // the upper back, and "sore upper, this session trains it" is wrong of a leg day.
    const top = Math.max(0, ...Object.values(regions).map((w) => w ?? 0));
    for (const [r, w] of Object.entries(regions)) if (top > 0 && w === top) trained.add(r);
  }
  const hit = vibe.sore.filter((a) => soreRegions([a]).some((r) => trained.has(r)));
  if (hit.length === 0) return null;
  return `Sore on ${formatDate(report.log_date.slice(0, 10))}, ${vibe.soreness}/5: ${hit.map((a) => soreLabel(a).toLowerCase()).join(', ')}. This session trains ${hit.length > 1 ? 'them' : 'it'}.`;
}

export function buildNextSession(
  plan: Plan | null,
  logs: WorkoutLog[],
  today: Date,
  overrides?: OverrideMap,
): NextSession | null {
  if (!plan?.parsed?.days) return null;
  const next = nextPlanDay(plan, logs);
  if (!next) return null;
  const { day, week } = next;
  const parsed: ParsedPlan = plan.parsed;
  const now = today.toISOString().slice(0, 10);
  const deload = blockForWeek(parsed.blocks, week) === 'deload';
  const memory = buildLiftMemory(logs, now);
  const steps = new Map(
    measureLoadSteps(logs, plan, today, overrides).value.entries.map((e) => [
      `${e.dayKey}|${normalizeMovementName(e.movement)}`,
      e,
    ]),
  );

  const lead: NextLift[] = [];
  const quiet: NextLift[] = [];
  for (const ex of day.exercises) {
    if (isSubroutine(ex) || (PREP_SECTIONS as readonly string[]).includes(ex.section)) continue;
    const planned = ex.plannedByWeek[week];
    if (!planned) continue;
    const target = readTarget(planned, UNIT_OF[ex.primaryMetric] ?? null);
    const own = lastSession(memory, ex.movement);
    const base = { movement: ex.movement, target: target.text };
    if (!own) {
      const near = closestSession(memory, ex.movement, overrides);
      lead.push({
        ...base,
        last: near ? `${near.movement}, ${formatDate(near.logDate)}: ${describeSession(near)}` : null,
        note: near
          ? 'Not logged under this name. The nearest lift is shown.'
          : 'Never logged. What you lift becomes the baseline.',
      });
      continue;
    }
    const last = `${formatDate(own.logDate)}: ${describeSession(own)}`;
    const step = steps.get(`${day.dayKey}|${normalizeMovementName(ex.movement)}`);
    const light = deload ? null : lightAgainst(target, own);
    const weeksAgo = Math.floor(daysBetween(own.logDate, now) / 7);
    const diff = target.kg != null && topLoad(own) > 0 ? target.kg - topLoad(own) : 0;
    let note: string | null = null;
    if (light) {
      note = `You did ${light.weight} kg for ${light.reps} at RPE ${light.rpe}, so this should feel easier than RPE ${target.rpe}.`;
    } else if (step && !deload) {
      note = `Top of the range ${step.state === 'missed' ? 'twice running' : 'last time'}: your plan says ${step.step ?? 'add load'}, then restart at ${step.range.low}.`;
    } else if (weeksAgo * 7 >= COACH_WINDOW_DAYS) {
      note = `${weeksAgo} weeks ago.${diff ? ` Today is ${Math.abs(diff)} kg ${diff < 0 ? 'lighter' : 'heavier'}.` : ''}`;
    }
    (note ? lead : quiet).push({ ...base, last, note });
  }

  return {
    dayKey: day.dayKey,
    label: day.label,
    week,
    weeks: planWeekCount(parsed),
    startsOn: plan.start_date && plan.start_date > now ? plan.start_date : null,
    lead,
    quiet,
    sore: soreLine(day, logs, now, overrides),
  };
}
