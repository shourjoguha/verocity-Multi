// The gate a plan passes before anyone sees it, let alone uploads it.
// Parses the CSV with the app's importer, then asks the questions a green
// import does not answer: is the weekly dose what was promised, how long are
// the sessions really, will the coach's load-step rule read the lifts, and
// does the body map know every movement.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { summarizeBodyLoad } from '@/lib/bodyLoad';
import { measureLoadSteps } from '@/lib/coach/loadStep';
import { buildLogFromPlanDay } from '@/lib/logBuilder';
import { classifyMovement } from '@/lib/movementTaxonomy';
import { computePlanAdherence } from '@/lib/planAdherence';
import { parsePlanTabular, validateParsedPlan } from '@/lib/planTemplate';
import { setClockSeconds } from '@/lib/setTime';
import type { LogDocument, Plan, WorkoutLog } from '@/lib/types';

const [csv, outDir, cycle] = process.argv.slice(2);
const cycleDays = Number(cycle ?? 7);
// Set time and rest add up to less than a session does: walking, loading and
// talking are not priced. 1.2 is one athlete's logged clock over the estimate;
// it is a planning allowance, not a measurement.
const REAL_CLOCK = 1.2;

const { plan, issues } = parsePlanTabular(readFileSync(csv, 'utf8'));
const problems = [...issues, ...validateParsedPlan(plan)];
console.log(problems.length ? `IMPORT PROBLEMS\n- ${problems.join('\n- ')}` : 'import: clean');

const weeks = Math.max(1, ...plan.days.flatMap((d) => d.exercises.flatMap((e) => Object.keys(e.plannedByWeek).map(Number))));
const seconds = (doc: LogDocument) =>
  doc.sections.reduce(
    (t, s) =>
      t +
      s.groups.reduce(
        (a, g) =>
          a +
          g.items.reduce((b, it) => {
            const profile = classifyMovement(it.movement).profile;
            return b + it.sets.reduce((c, set) => c + setClockSeconds(set, profile, s.key) + (it.restSeconds ?? 0), 0);
          }, 0),
        0,
      ),
    0,
  );

// Every set done, reps at `end` of its range, so a log exists to measure.
function simulate(week: number, end: 'low' | 'high', stamp: (i: number) => string): WorkoutLog[] {
  return plan.days.flatMap((d, i) => {
    const doc = buildLogFromPlanDay(d, week);
    let sets = 0;
    for (const s of doc.sections)
      for (const g of s.groups)
        for (const it of g.items)
          for (const x of it.sets) {
            sets += 1;
            const n = (x.planned ?? '').match(/^(\d+)(?:\s*[-–]\s*(\d+))?/);
            const kg = (x.planned ?? '').match(/@\s*([\d.]+)\s*kg/i);
            Object.assign(x.actual, { completed: true, rpe: 7, [it.primaryMetric]: Number((end === 'high' && n?.[2]) || n?.[1] || 1) });
            // A machine set logged without a weight counts as no set at all.
            if (it.primaryMetric === 'reps') x.actual.weight = kg ? Number(kg[1]) : 50;
          }
    if (!sets) return [];
    const at = stamp(i);
    return [
      {
        id: `${d.dayKey}-${week}`, plan_id: 'p', day_key: d.dayKey, status: 'done', log_date: at.slice(0, 10), started_at: at,
        created_at: at, total_seconds: Math.round(seconds(doc) * REAL_CLOCK), data: doc, tags: [], activity_type: null,
      } as unknown as WorkoutLog,
    ];
  });
}

let n = 0;
const stamp = () => new Date(Date.UTC(2020, 0, 1) + n++ * 86_400_000).toISOString();
const logs: WorkoutLog[] = [];
const muscles = ['quads', 'hamstrings', 'gluteMax', 'calves', 'pecs', 'lats', 'biceps', 'triceps'] as const;
console.log(`\nPER WEEK AT ${cycleDays} DAYS A CYCLE (hard sets; minutes per day are for the whole session)`);
for (let w = 1; w <= weeks; w++) {
  const l = simulate(w, 'low', stamp);
  logs.push(...l);
  const s = summarizeBodyLoad(l, {});
  console.log(
    `${String(w).padStart(2)}  ${muscles.map((m) => `${m} ${Math.round((s.hardSetsByMuscle[m] * 70) / cycleDays) / 10}`).join(', ')}  |  ${l.map((x) => Math.round(x.total_seconds! / 60)).join('/')} min`,
  );
}

const a = computePlanAdherence('p', plan, logs, new Date('2030-01-01'), {}, true);
console.log(`\nadherence if followed exactly: ${a?.pct}% (anything under 100 means a day or movement the app cannot credit)`);

n = 0;
const topped = Array.from({ length: Math.min(5, weeks) }, (_, i) => simulate(i + 1, 'high', stamp)).flat();
const steps = measureLoadSteps(topped, { id: 'p', parsed: plan } as Plan, new Date('2030-01-01')).value;
const ranged = plan.days.flatMap((d) => d.exercises.filter((e) => Object.values(e.plannedByWeek).some((p) => /\d+\s*[-–]\s*\d+/.test(p))));
console.log(`lifts written as a rep range: ${ranged.length}; the coach's load-step rule reads ${steps.tracked}`);
const noStep = steps.entries.filter((e) => !e.step).map((e) => e.movement);
if (noStep.length) console.log(`no load step stated in a cycle note ("… then +2.5 kg and restart at 8"): ${noStep.join(', ')}`);

const unknown = [...new Set(plan.days.flatMap((d) => d.exercises.filter((e) => e.kind !== 'subroutine').map((e) => e.movement)))].filter(
  (m) => classifyMovement(m).source === 'unknown',
);
if (unknown.length) console.log(`the body map does not know: ${unknown.join(', ')} (loggable, counted for no muscle)`);

if (outDir) {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'parsed.json'), JSON.stringify(plan));
  console.log(`\nwrote ${join(outDir, 'parsed.json')}`);
}
if (problems.length) process.exitCode = 1;
