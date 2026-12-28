import { describe, expect, it } from 'vitest';
import { runCoach } from '@/lib/coach/evaluate';
import { followThrough } from '@/lib/coach/followThrough';
import { openGap } from '@/lib/coach/gap';
import { buildLiftMemory, closestSession, describeSession, lastSession } from '@/lib/coach/liftMemory';
import { measureLoadSteps } from '@/lib/coach/loadStep';
import { buildNextSession, nextPlanDay, readTarget } from '@/lib/coach/nextSession';
import { isLiveRec } from '@/lib/coachSignal';
import { summarizeBodyLoad } from '@/lib/bodyLoad';
import type { Plan, PlanExercise, Recommendation, SetActual, UserStats, WorkoutLog } from '@/lib/types';

const TODAY = new Date('2026-10-20T12:00:00Z');
const NONE = new Set<string>();

const ex = (movement: string, week1: string, over: Partial<PlanExercise> = {}): PlanExercise => ({
  movement,
  section: 'primary',
  primaryMetric: 'reps',
  plannedByWeek: { 1: week1, 2: week1 },
  ...over,
});

const plan = (days: Record<string, PlanExercise[]>, over: Partial<Plan> = {}): Plan =>
  ({
    id: 'new',
    start_date: null,
    parsed: {
      blocks: [{ type: 'accumulation', startWeek: 1, endWeek: 2 }],
      days: Object.entries(days).map(([dayKey, exercises]) => ({ dayKey, label: dayKey, exercises })),
    },
    ...over,
  }) as unknown as Plan;

const set = (weight: number | undefined, reps: number, rpe = 8): SetActual => ({
  weight,
  reps,
  rpe,
  rpeRated: true,
  completed: true,
  prefilled: false,
});

let n = 0;
const log = (date: string, movement: string, sets: SetActual[], over: Partial<WorkoutLog> = {}): WorkoutLog =>
  ({
    id: `l${++n}`,
    plan_id: 'old',
    day_key: 'x',
    status: 'done',
    log_date: date,
    created_at: `${date}T10:00:00Z`,
    tags: [],
    data: {
      sections: [
        {
          key: 'primary',
          groups: [
            {
              id: 'g',
              kind: 'single',
              items: [{ id: 'i', movement, primaryMetric: 'reps', sets: sets.map((actual) => ({ planned: null, notations: [], actual })) }],
            },
          ],
        },
      ],
    },
    ...over,
  }) as unknown as WorkoutLog;

describe('lift memory', () => {
  it('spans plans and unfinished sessions, but not a friend’s rows or today’s live one', () => {
    const m = buildLiftMemory(
      [
        log('2026-10-01', 'Front Squat', [set(80, 5)]),
        log('2026-10-05', 'Front Squat', [set(85, 5)], { status: 'in_progress', plan_id: null }),
        log('2026-10-10', 'Front Squat', [set(200, 5)], { status: 'needs_review' }),
        log('2026-10-20', 'Front Squat', [set(90, 5)], { status: 'in_progress' }),
      ],
      '2026-10-20',
    );
    expect(m.get('front squat')?.map((s) => s.logDate)).toEqual(['2026-10-01', '2026-10-05']);
  });

  it('finds a near name only when the words AND the muscles agree', () => {
    const m = buildLiftMemory(
      [log('2026-05-04', 'Deficit Trap Bar DL', [set(105, 5)]), log('2026-05-05', 'Leg Press Calf Raise', [set(100, 12)])],
      '2026-10-20',
    );
    expect(closestSession(m, 'Trap Bar DL')?.movement).toBe('Deficit Trap Bar DL');
    expect(closestSession(m, 'Leg Press')).toBeNull();
  });

  it('describes the sets at the top load', () => {
    const m = buildLiftMemory([log('2026-10-01', 'Front Squat', [set(80, 3), set(90, 4), set(90, 5)])], '2026-10-20');
    expect(describeSession(lastSession(m, 'Front Squat')!)).toBe('90 kg for 4, 5');
  });
});

describe('next session', () => {
  const p = plan({
    a: [ex('Front Squat', '3x5 @75kg RPE7'), ex('Leg Curl', '3x8 @85kg RPE7'), ex('Belt Squat', '2x10 RPE7')],
    b: [ex('Pull-up', '4x5 RPE8')],
  });

  it('reads a prescription', () => {
    expect(readTarget('3x8-12/side @50kg RPE8', 'reps')).toEqual({
      text: '3×8–12/side at 50 kg, RPE 8',
      kg: 50,
      lowReps: 8,
      rpe: 8,
    });
    expect(readTarget('6x12 RPE8', 'cal').text).toBe('6×12 cal, RPE 8');
  });

  it('is the next day not yet logged in the cycle, wrapping past a skipped one', () => {
    const three = plan({ a: [], b: [], c: [] });
    const on = (d: string, day_key: string) => log(d, 'x', [], { plan_id: 'new', day_key });
    expect(nextPlanDay(three, [])?.day.dayKey).toBe('a');
    expect(nextPlanDay(three, [on('2026-10-01', 'a'), on('2026-10-02', 'c')])?.day.dayKey).toBe('b');
    const all = [on('2026-10-01', 'a'), on('2026-10-02', 'b'), on('2026-10-03', 'c')];
    expect(nextPlanDay(three, all)).toMatchObject({ day: { dayKey: 'a' }, week: 2 });
  });

  it('remembers lifts from the plan before, and speaks only where there is something to say', () => {
    const next = buildNextSession(
      p,
      [log('2026-08-20', 'Front Squat', [set(90, 5, 9)]), log('2026-10-18', 'Leg Curl', [set(90, 15, 8)])],
      TODAY,
    )!;
    const by = Object.fromEntries(next.lead.map((l) => [l.movement, l.note]));
    expect(by['Front Squat']).toBe('8 weeks ago. Today is 15 kg lighter.');
    expect(by['Leg Curl']).toBe('You did 90 kg for 15 at RPE 8, so this should feel easier than RPE 7.');
    expect(by['Belt Squat']).toMatch(/^Never logged/);
  });

  it('keeps an ordinary lift quiet, and never calls a prescription light on an unrated RPE', () => {
    const near = buildNextSession(p, [log('2026-10-18', 'Leg Curl', [set(90, 10, 8)])], TODAY)!;
    expect(near.quiet.map((l) => l.movement)).toEqual(['Leg Curl']);
    const seeded = { ...set(90, 15, 8), rpeRated: false };
    const unrated = buildNextSession(p, [log('2026-10-18', 'Leg Curl', [seeded])], TODAY)!;
    expect(unrated.quiet.map((l) => l.movement)).toEqual(['Leg Curl']);
  });

  it('mentions soreness only where the day trains it', () => {
    const vibe = (sore: string[]) => ({ session: { vibe: { sleep: 4, energy: 4, soreness: 2, sore } } });
    const run = (sore: string[]) => {
      const l = log('2026-10-19', 'Yoga', []);
      return buildNextSession(p, [{ ...l, data: { ...l.data, ...vibe(sore) } } as WorkoutLog], TODAY)!.sore;
    };
    expect(run(['quads'])).toMatch(/quads\. This session trains it/);
    expect(run(['chest'])).toBeNull();
  });
});

describe('load steps follow a swap', () => {
  it('reads the lift that filled the slot, under its own name', () => {
    const p = plan({ a: [ex('Seated Calf Raise', '3x15-20 RPE8')] });
    const on = (d: string, movement: string, reps: number, kg?: number) =>
      log(d, movement, [set(kg, reps, 7), set(kg, reps, 7), set(kg, reps, 7)], { plan_id: 'new', day_key: 'a' });
    const m = measureLoadSteps(
      [on('2026-10-01', 'Seated Calf Raise', 15, 30), on('2026-10-08', 'Standing Calf Raise', 40), on('2026-10-16', 'Standing Calf Raise', 50)],
      p,
      TODAY,
    );
    expect(m.value.entries).toMatchObject([
      { movement: 'Standing Calf Raise', insteadOf: 'Seated Calf Raise', state: 'missed', step: null },
    ]);
  });
});

describe('follow-through', () => {
  const rec = (over: Partial<Recommendation>): Recommendation =>
    ({
      id: 'r',
      rule_id: 'training.progression.load-step-due',
      status: 'acted',
      disposition: 'acted_as_prescribed',
      created_at: '2026-10-05T10:00:00Z',
      evidence: { observed: { lifts: 'Landmine Row:due|Face Pull:due|Leg Curl:due' } },
      ...over,
    }) as Recommendation;
  const logs = [
    log('2026-10-04', 'Landmine Row', [set(20, 15)]),
    log('2026-10-12', 'Landmine Row', [set(20, 10)]),
    log('2026-10-04', 'Face Pull', [set(24, 20)]),
    log('2026-10-12', 'Face Pull', [set(27.5, 14)]),
    log('2026-10-04', 'Leg Curl', [set(90, 15)]),
  ];

  it('reads the log, not the button', () => {
    expect(followThrough([rec({})], logs, TODAY)?.lifts.map((l) => l.state)).toEqual(['not-taken', 'taken', 'not-trained']);
  });

  it('does not hold "Got it" or "Skipped" to anything', () => {
    expect(followThrough([rec({ disposition: 'acknowledged' })], logs, TODAY)).toBeNull();
    expect(followThrough([rec({ disposition: 'skipped' })], logs, TODAY)).toBeNull();
  });
});

describe('the gap question', () => {
  const day = (d: string, over: Partial<WorkoutLog> = {}) => log(d, 'Front Squat', [set(80, 5)], over);
  const logs = [day('2026-10-01'), day('2026-10-02', { status: 'in_progress' }), day('2026-10-12'), day('2026-10-18')];

  it('asks about a closed week or more, naming sessions left open', () => {
    expect(openGap(logs, [], NONE, TODAY)).toMatchObject({
      // The unfinished day was training, so the gap starts after it.
      from: '2026-10-03',
      to: '2026-10-11',
      unfinished: [{ logDate: '2026-10-02', sets: 1 }],
    });
  });

  it('stops once answered, or once a planned break explains it', () => {
    expect(openGap(logs, [], new Set(['2026-10-03']), TODAY)).toBeNull();
    expect(openGap(logs, [{ kind: 'beach', starts_on: '2026-10-03', ends_on: '2026-10-11' }], NONE, TODAY)).toBeNull();
  });

  it('does not ask about a gap still running, or one before the window', () => {
    expect(openGap([day('2026-10-01'), day('2026-10-02')], [], NONE, TODAY)).toBeNull();
    expect(openGap([day('2026-08-01'), day('2026-10-14'), day('2026-10-18')].slice(0, 1), [], NONE, TODAY)).toBeNull();
  });

  it('holds the frequency rule, and records no clean reading for it', () => {
    const run = (gapUnanswered: boolean) =>
      runCoach({
        logs,
        meals: [],
        stats: { days_per_week: 5, goals: [] } as unknown as UserStats,
        existing: [{ id: 'r', rule_id: 'training.frequency.below-target', status: 'open', created_at: '2026-10-01T00:00:00Z' } as never],
        gapUnanswered,
        today: TODAY,
      });
    const id = 'training.frequency.below-target';
    expect(run(false).findings.map((f) => f.ruleId)).toContain(id);
    expect(run(true).findings.map((f) => f.ruleId)).not.toContain(id);
    expect(run(true).observations.map((o) => o.rule_id)).not.toContain(id);
  });
});

it('a shin raise is not a calf set, and a calf raise still is', () => {
  const sets = (m: string) => summarizeBodyLoad([log('2026-10-01', m, [set(10, 15)])], {}).hardSetsByRegion.calves;
  expect(sets('Tibialis Raise')).toBe(0);
  expect(sets('Standing Calf Raise')).toBe(1);
});

it('a mild soreness row from before the change is not live', () => {
  const row = (soreness: number) =>
    ({ status: 'open', rule_id: 'training.recovery.soreness-source', evidence: { observed: { soreness } } }) as unknown as Recommendation;
  expect(isLiveRec(row(2), 0)).toBe(false);
  expect(isLiveRec(row(4), 0)).toBe(true);
});
