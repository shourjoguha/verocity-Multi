// Everything the logs can say before a plan is written: all time, the last 13
// weeks, the last 6, and each plan — from the same functions the app uses.
// Prints facts, not advice. A gap is reported as a gap: whether it was a trip,
// an injury or avoidance is a question for the athlete (see the skill).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Movement, MovementSub, Plan, UserStats, WorkoutLog, Holiday } from '@/lib/types';
import { isActivity } from '@/lib/enduranceIntensity';
import { summarizeBodyLoad } from '@/lib/bodyLoad';
import { e1rm } from '@/lib/e1rm';
import { holidayDayKeys } from '@/lib/holidays';
import { classifyMovement, normalizeMovementName, type OverrideMap } from '@/lib/movementTaxonomy';
import { buildReview, type ReviewPeriod } from '@/lib/review';
import { completedLogs, flattenWorkingSets } from '@/lib/stats';
import { isSubroutine } from '@/lib/subroutine';

const dir = process.argv[2];
const read = <T>(f: string, fallback: T): T =>
  existsSync(join(dir, f)) ? ((JSON.parse(readFileSync(join(dir, f), 'utf8')) as T) ?? fallback) : fallback;

const logs = read<WorkoutLog[]>('logs.json', []);
const plans = read<Plan[]>('plans.json', []);
const stats = read<UserStats | null>('stats.json', null);
const movements = read<Pick<Movement, 'name' | 'taxonomy'>[]>('movements.json', []);
const holidays = read<Holiday[]>('holidays.json', []);
const subs = read<MovementSub[]>('subs.json', []);
const favorites = read<string[]>('favorites.json', []);
if (!logs.length) throw new Error(`no logs.json in ${dir}`);

const overrides: OverrideMap = {};
for (const m of movements) if (m.taxonomy) overrides[normalizeMovementName(m.name)] = m.taxonomy;

const DAY = 86_400_000;
const today = new Date();
const ymd = (n: number) => new Date(n).toISOString().slice(0, 10);
const one = (n: number) => Math.round(n * 10) / 10;
const pct = (n: number) => `${Math.round(n * 100)}%`;
const h = (t: string) => console.log(`\n## ${t}`);
const done = completedLogs(logs).sort((a, b) => a.log_date.localeCompare(b.log_date));

h('Athlete');
if (stats) {
  console.log(`goals now: ${stats.goals.map((g) => `${g.label} ${g.weight}`).join(', ') || 'none'}`);
  console.log(
    `experience ${stats.experience}, asks for ${stats.days_per_week} days, ${stats.preferred_plan_weeks} weeks, ${stats.body_weight_kg} kg, injuries: ${stats.injuries.map((i) => i.label).join(', ') || 'none recorded'}`,
  );
  console.log(`equipment: ${stats.equipment.join(', ') || 'none recorded'}`);
}
console.log(`favourites: ${favorites.join(', ') || 'none'}`);

h('Periods');
const periods: [string, ReviewPeriod][] = [
  ['All time', { kind: 'all' }],
  ['Last 13 weeks', { kind: 'quarter' }],
  ...plans.map((p): [string, ReviewPeriod] => [`Plan: ${p.name}${p.is_active ? ' (active)' : ''}`, { kind: 'plan', planId: p.id }]),
];
for (const [name, period] of periods) {
  const r = buildReview(period, { logs, plans, stats, overrides, today });
  if (!r) continue;
  console.log(`\n### ${name}: ${r.window.start} to ${r.window.end}, ${one(r.window.weeks)} weeks`);
  console.log(
    `${r.sessions} sessions, ${one(r.activeDaysPerWeek)} active days/wk, ${one(r.liftsPerWeek)} lifts/wk${r.plannedLiftsPerWeek ? ` of ${r.plannedLiftsPerWeek}` : ''}, ${one(r.hours)} h`,
  );
  if (r.goals.length) console.log(`time vs goal: ${r.goals.map((g) => `${g.label} ${pct(g.actual)} vs ${pct(g.intent)}`).join(', ')}`);
  if (r.unmeasuredGoals.length) console.log(`goals the app cannot measure: ${r.unmeasuredGoals.join(', ')}`);
  console.log(`staples: ${r.staples.map((s) => `${s.movement} ${s.first.weight}x${s.first.reps} to ${s.last.weight}x${s.last.reps}`).join('; ') || '-'}`);
  const a = r.adherence;
  if (a) {
    const p = (n: number) => pct(n / a.prescribedSets);
    console.log(
      `adherence ${a.pct}% (main work ${a.mainPct ?? a.pct}%): as written ${p(a.exactSets)}, swapped ${p(a.swapSets)}, made up elsewhere ${p(a.makeUpSets)}, missed ${p(a.missedSets)}; cycle ${a.elapsedWeeks} of ${a.planWeeks} over ${one(a.calendarWeeks)} calendar weeks`,
    );
    const low = a.rows.filter((x) => x.pct < 60 && x.prescribedSets >= 4);
    if (low.length) console.log(`  under 60%: ${low.map((x) => `${x.label} / ${x.movement} ${x.pct}%`).join('; ')}`);
  }
}

h('Hard sets a week per muscle (whole sets, the unit the 10-set floor is stated in)');
const windows: [string, string, string][] = [
  ['last 6 weeks', ymd(+today - 42 * DAY), ymd(+today)],
  ['weeks 7-19', ymd(+today - 133 * DAY), ymd(+today - 43 * DAY)],
  ['all time', done[0].log_date.slice(0, 10), ymd(+today)],
];
const muscles = ['quads', 'hamstrings', 'gluteMax', 'calves', 'pecs', 'frontDelts', 'lats', 'upperBack', 'biceps', 'triceps', 'abs'] as const;
for (const [name, from, to] of windows) {
  const inWin = done.filter((l) => l.log_date >= from && l.log_date <= to);
  const weeks = (Date.parse(to) - Date.parse(from)) / DAY / 7 || 1;
  const s = summarizeBodyLoad(inWin, overrides);
  console.log(`${name} (${from} to ${to}, ${inWin.length} sessions): ${muscles.map((m) => `${m} ${one(s.hardSetsByMuscle[m] / weeks)}`).join(', ')}`);
}

h('Weeks, and the gaps to ASK about');
const away = holidayDayKeys(holidays);
const byWeek = new Map<string, string[]>();
const monday = (d: string) => ymd(Date.parse(d) - ((new Date(d).getUTCDay() + 6) % 7) * DAY);
for (let w = Date.parse(monday(done[0].log_date.slice(0, 10))); w <= +today; w += 7 * DAY) byWeek.set(ymd(w), []);
for (const l of done) byWeek.get(monday(l.log_date.slice(0, 10)))?.push(l.day_key ?? l.activity_type ?? 'free');
for (const [w, s] of byWeek) {
  const off = Array.from({ length: 7 }, (_, i) => ymd(Date.parse(w) + i * DAY)).filter((d) => away.has(d)).length;
  const flag = s.length === 0 ? (off ? '' : '  <- nothing logged, no holiday recorded') : '';
  console.log(`${w}  ${s.length}${off ? ` (holiday ${off}d)` : ''}  ${s.join(', ')}${flag}`);
}
const unclosed = logs.filter((l) => l.status === 'in_progress' || l.status === 'paused');
if (unclosed.length) console.log(`never finished, so counted nowhere: ${unclosed.map((l) => l.log_date).join(', ')}`);

h('Session length');
const mins = done.filter((l) => !isActivity(l) && l.total_seconds).map((l) => l.total_seconds! / 60).sort((a, b) => a - b);
const q = (p: number) => Math.round(mins[Math.floor((mins.length - 1) * p)] ?? 0);
console.log(`lifting sessions: median ${q(0.5)} min, middle half ${q(0.25)}-${q(0.75)}, longest tenth from ${q(0.9)}`);

h('Movements (sessions, sets, off-plan sessions, last logged, best estimated 1RM first and latest)');
type Row = { sessions: Set<string>; sets: number; free: Set<string>; last: string; best: { d: string; v: number }[] };
const rows = new Map<string, Row>();
for (const l of done) {
  for (const s of flattenWorkingSets(l)) {
    if (!s.completed) continue;
    const r = rows.get(s.movement) ?? { sessions: new Set(), sets: 0, free: new Set(), last: '', best: [] };
    r.sessions.add(l.id);
    r.sets += 1;
    if (!l.plan_id) r.free.add(l.id);
    r.last = l.log_date.slice(0, 10);
    const v = s.weight && s.reps && s.reps <= 12 ? e1rm(s.weight, s.reps) : null;
    if (v) {
      const tail = r.best[r.best.length - 1];
      if (tail?.d === r.last) tail.v = Math.max(tail.v, v);
      else r.best.push({ d: r.last, v });
    }
    rows.set(s.movement, r);
  }
}
for (const [m, r] of [...rows].sort((a, b) => b[1].sessions.size - a[1].sessions.size)) {
  const t = r.best.length > 1 ? `, ${one(r.best[0].v)} to ${one(r.best[r.best.length - 1].v)}` : '';
  console.log(`${m}: ${r.sessions.size}, ${r.sets}, ${r.free.size}, ${r.last}${t}`);
}

h('Swaps the athlete makes');
for (const s of [...subs].sort((a, b) => b.count - a.count).slice(0, 25)) console.log(`${s.original} -> ${s.replacement} x${s.count}, last ${s.last_used_at.slice(0, 10)}`);

h('Prescribed and never logged');
const logged = new Set([...rows.keys()].map((n) => n.toLowerCase()));
for (const p of plans) {
  const never = [...new Set(p.parsed.days.flatMap((d) => d.exercises.filter((e) => !isSubroutine(e)).map((e) => e.movement)))].filter((n) => !logged.has(n.toLowerCase()));
  if (never.length) console.log(`${p.name}: ${never.join(', ')}`);
}

h('Notes the athlete wrote');
for (const l of done) if (l.notes?.trim()) console.log(`${l.log_date.slice(0, 10)}: ${l.notes.trim().replace(/\s+/g, ' ')}`);

const unknown = [...rows.keys()].filter((n) => classifyMovement(n, { overrides }).source === 'unknown');
if (unknown.length) {
  h('Movements the app cannot classify (they count for no muscle)');
  console.log(unknown.join(', '));
}
