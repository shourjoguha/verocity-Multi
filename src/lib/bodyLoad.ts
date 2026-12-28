// Aggregates logged work into per-region / per-modality / per-plane totals.
//
// UNIT: WORKING MINUTES. Tonnage (weight × reps) is deliberately not the
// primary currency — it is exactly zero for Ski-Erg Intervals, Box Jump and
// Side Plank, which is why `sessionVolume` in lib/stats.ts cannot answer this
// question. Minutes are the one unit that spans resistance, endurance,
// plyometric, isometric and mobility work without a per-modality fudge factor
// that nobody could defend when the chart looks wrong.
//
// Tonnage and hard sets still ship as secondary readouts, restricted to
// resistance work, so the numbers reconcile with Stats.
//
// This walks the log itself rather than reusing `flattenSets` because it needs
// `section` and `primaryMetric` for the modality fallback, and widening
// `FlatSet` would touch a type stats.test.ts asserts on.

import {
  BODY_LENSES,
  BODY_LENS_KEYS,
  ENDURANCE,
  ENDURANCE_INTENSITY,
  LOAD,
  MODALITY_KEYS,
  MUSCLE_KEYS,
  MUSCLE_REGION_KEYS,
  PLANE_KEYS,
  ROM,
  RPE,
  SESSION_CLOCK,
  VOLUME,
  WORK,
  type BodyLensKey,
  type ModalityKey,
  type MovementProfile,
  type MuscleKey,
  type PlaneKey,
  type RegionKey,
  type RotaryRole,
  type SectionKey,
} from '@/app.config';
import { classifyMovement, isPlaceholder, type OverrideMap } from '@/lib/movementTaxonomy';
import { isHeld, isVariant } from '@/lib/notations';
import { setClockSeconds, setWorkSeconds } from '@/lib/setTime';
import { isActivity, itemIntensity } from '@/lib/enduranceIntensity';
import { workingSections } from '@/lib/stats';
import { isSubroutine } from '@/lib/subroutine';
import type { LogItem, LogSet, WorkoutLog } from '@/lib/types';

export interface UnmappedMovement {
  name: string;
  minutes: number;
  sessions: number;
}

/**
 * Tunables the walkers accept. Every field is optional and every default
 * reproduces the pre-bodyweight behaviour exactly, so a caller with no
 * `user_stats` row — including the anon showcase client, which cannot read the
 * table at all — gets the same numbers it always did.
 */
export interface BodyLoadOptions {
  /** Kg-equivalent of one unweighted rep. From `unweightedRepKg(stats)`. */
  unweightedKg?: number;
  /** For an activity's heart-rate effort (lib/enduranceIntensity.ts). */
  restingHr?: number | null;
  peakHr?: number | null;
}

export interface BodyLoadSummary {
  regionMinutes: Record<RegionKey, number>;
  /**
   * Scaled training volume distributed across regions on the SAME profile
   * weights as `regionMinutes`. Unlike `resistanceTonnage` this is non-zero for
   * ergs, jumps and planks — `setVolume` prices unweighted work — which is what
   * made minutes the only viable currency before it existed. A scaled index,
   * not kilograms: render it without a unit.
   */
  regionVolume: Record<RegionKey, number>;
  /**
   * The same two currencies, split by BODY_LENSES.
   *
   * ADDITIVE on purpose. `regionMinutes` and `regionVolume` above keep their
   * all-modality meaning, because they are read by nothing outside the body map
   * and changing them in place would have been indistinguishable, at the call
   * site, from changing what the radar and the coach see — those read
   * `totalMinutes`, `modalityMinutes`, `resistanceSets` and `coverage` off this
   * same summary. Adding a field cannot move them; filtering an existing one
   * could have.
   *
   * Every lens's minutes sum to `regionMinutes`, and its volume to
   * `regionVolume`, except for work whose modality could not be inferred at all.
   */
  byLens: Record<
    BodyLensKey,
    { minutes: Record<RegionKey, number>; volume: Record<RegionKey, number>; work: Record<RegionKey, number> }
  >;
  modalityMinutes: Record<ModalityKey, number>;
  planeMinutes: Record<PlaneKey, number>;
  rotaryMinutes: Record<RotaryRole, number>;
  systemicMinutes: number;
  /**
   * Fractional share of each resistance set, per region. Sums across regions to
   * the total completed resistance-set count.
   *
   * KEPT AS IT WAS, and read by the body map. `hardSetsByRegion` below is the
   * one the coach reads; the two answer different questions and the previous
   * bug was using this one to answer the other's.
   */
  resistanceSets: Record<RegionKey, number>;
  /**
   * WHOLE sets per region — one per set for every region the movement
   * meaningfully trains (see meaningfulRegionShare), across every loaded set
   * whatever its modality (see isLoadedSet).
   *
   * This is the currency `TRAINING.hypertrophyWeeklySets` is stated in, and it
   * does NOT sum to the session's set count: a squat set legitimately counts
   * once for quads and once for glutes. Never total it.
   */
  hardSetsByRegion: Record<RegionKey, number>;
  /**
   * Minutes each region spent in the cardio lens (conditioning blocks and
   * endurance activities — sled, ski, padel, a ride), by movement. The work
   * hard sets deliberately leave out, kept so the coach can say a region short
   * of its set floor was not idle. Sums per region to `byLens.cardio.minutes`.
   */
  cardioSourcesByRegion: Record<RegionKey, Record<string, number>>;
  resistanceTonnage: Record<RegionKey, number>;
  /**
   * WORK — the body map's default currency. Every loaded working set (see
   * isLoadedSet; prep sections excluded) is ONE unit, split across regions by
   * the profile's region weights, so it sums to the loaded working-set count:
   * ten squat sets at quads 0.5 / glutes 0.3 / core 0.2 are quads 5, glutes 3,
   * core 2. Time-only work (runs, rides, yoga, timed holds) contributes none.
   *
   * NEW, not a reuse of `resistanceSets`, which is the same arithmetic gated on
   * `modality === 'resistance'` — the gate CLAUDE.md forbids for loaded work,
   * because a loaded carry is `endurance` by modality. `resistanceSets` keeps
   * its old meaning for the reader that already shows it. Nor is it
   * `hardSetsByRegion`, which counts whole sets per region and must never be
   * totalled; this one is fractional and is MEANT to be totalled.
   *
   * Counted independently of the session clock: an item the allocation left
   * with no minutes still did its sets.
   */
  regionWork: Record<RegionKey, number>;
  /**
   * PER-MUSCLE TWINS of the region outputs above (docs/MUSCLE_MAP_PLAN.md
   * Phase D). Same walk, same allocated minutes, same prep exclusion, read from
   * `profile.muscles` instead of `profile.regions`. Because a profile's muscles
   * sum per parent to its regions, summing any of the ADDITIVE ones —
   * minutes, volume, byLens, resistanceSets — over a region's muscles
   * reproduces that region's number to floating point (asserted).
   *
   * Additive fields only: nothing above changed, and the coach reads none of
   * these. Regions stay the coach's unit (ground rule 1).
   */
  muscleMinutes: Record<MuscleKey, number>;
  muscleVolume: Record<MuscleKey, number>;
  byLensMuscle: Record<
    BodyLensKey,
    { minutes: Record<MuscleKey, number>; volume: Record<MuscleKey, number>; work: Record<MuscleKey, number> }
  >;
  /** Fractional, sums to 1 per loaded working set — the twin of `regionWork`. */
  muscleWork: Record<MuscleKey, number>;
  /** Fractional, sums to 1 per resistance set — the twin of `resistanceSets`. */
  resistanceSetsByMuscle: Record<MuscleKey, number>;
  /**
   * WHOLE sets per muscle that clears `meaningfulMuscleShare`, every loaded set
   * whatever its modality. Never total it, and do NOT expect a region's
   * muscles to sum to `hardSetsByRegion` — the cutoffs are separate judgements
   * at separate granularity, and a squat set counts once for every muscle above
   * its cutoff.
   */
  hardSetsByMuscle: Record<MuscleKey, number>;
  /**
   * The part of each muscle output that came from `muscleSource: 'authored'`
   * profiles. `muscleX[k] - muscleAuthored.x[k]` is the estimated part (from
   * MUSCLE_DEFAULT_SPLIT), so the map can mark a muscle estimated per muscle.
   */
  muscleAuthored: {
    minutes: Record<MuscleKey, number>;
    volume: Record<MuscleKey, number>;
    resistanceSets: Record<MuscleKey, number>;
    hardSets: Record<MuscleKey, number>;
    work: Record<MuscleKey, number>;
  };
  /**
   * 0..1 per output: authored total / total (plan decision D4). 0 when every
   * contributing profile is `split`, 1 when every one is `authored`, and 0 when
   * the output is empty. The hard-set ratio is a share of set-credits, the only
   * place that field is ever summed.
   */
  muscleCoverage: { minutes: number; volume: number; resistanceSets: number; hardSets: number; work: number };
  unmapped: UnmappedMovement[];
  totalMinutes: number;
  // classified / (classified + unmapped), 0..1
  coverage: number;
  sessions: number;
  /** Minutes of conditioning blocks inside training sessions, by the modality
   *  of the movement. All of it serves endurance (owner, 2026-11-17), so the
   *  goal chart moves it out of its modality's pool. Activities never land
   *  here: they are stored as a conditioning block but route by movement. */
  conditioningBlockMinutes: Record<ModalityKey, number>;
  /** The endurance pool — endurance-modality minutes plus every conditioning
   *  block in a training session — split by intensity (ENDURANCE_INTENSITY). */
  enduranceTiers: { light: number; hard: number };
}

function zeroed<K extends string>(keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
}

// Minutes of work represented by one set. Only completed sets count —
// DELIBERATELY unlike sessionVolume, which counts every set. A planned-but-not-
// performed set is not work done to a region.
//
// A rep-counted set is priced by lib/setTime.ts (the owner's SET_TIME), not a
// flat 3 s a rep: a paused back squat and a rear-delt fly no longer cost the
// same. Work only — setup and rest are the clock split's business.
export function setMinutes(set: LogSet, profile: MovementProfile | null = null, sectionKey?: string): number {
  return setWorkSeconds(set, profile, sectionKey) / 60;
}

/**
 * Does this region take enough of a movement to count as trained by it?
 *
 * THE UNIT BUG THIS EXISTS TO FIX. `resistanceSets` adds a region's SHARE of
 * each set (`+= weight`), and `normalizeWeights` makes those shares sum to
 * exactly 1.0 per movement. So one squat set is 0.6 quads + 0.18 glutes + the
 * rest — while the evidence it is compared against
 * (`TRAINING.hypertrophyWeeklySets`, "10 sets per muscle group per week")
 * counts that same set as 1 for quads AND 1 for glutes. A share was measured
 * against a whole, which understates every region by roughly the number of
 * muscles the movement touches.
 *
 * On one real log the effect was not subtle: shoulders read 2.7 sets a week
 * fractionally and 14.8 counted properly, so the coach reported "no muscle
 * group reaches 10" when three of them did. Its own suggested fix —
 * "you need roughly 51 more hard sets a week" — was `9 regions x 10` minus a
 * FRACTIONAL total, subtracting two different units in one expression.
 *
 * WHY THIS IS RELATIVE AND NOT A FLAT NUMBER. The first attempt used a flat
 * 0.2 and was wrong on the very movements it existed for: Back Squat carries
 * `glutes 0.18` and Sled Push `calves 0.15`, so a squat counted for quads alone
 * and 26 sets of sled contributed nothing to calves. A flat floor also
 * penalises exactly the movements that spread widest — a loaded carry, whose
 * largest region is 0.35, would lose almost everything.
 *
 * So a region counts when it takes at least a QUARTER of what the movement's
 * biggest region takes, with an absolute floor so a nearly-flat profile cannot
 * enrol every muscle in the body. Both numbers are this product's editorial
 * judgement about when a muscle is really being trained — like the impact
 * weights, and unlike anything in knowledge.ts, which is why they live here and
 * not there.
 */
export const REGION_SHARE_OF_PRIMARY = 0.25;
export const REGION_SHARE_FLOOR = 0.1;

/** The cutoff for one movement's region profile. */
export function meaningfulRegionShare(regions: Partial<Record<string, number>>): number {
  const top = Math.max(0, ...Object.values(regions).map((v) => v ?? 0));
  return Math.max(REGION_SHARE_FLOOR, REGION_SHARE_OF_PRIMARY * top);
}

/**
 * The muscle twin of `meaningfulRegionShare`: a muscle counts as trained by a
 * movement when it takes at least MUSCLE_SHARE_OF_PRIMARY of the movement's
 * TOP MUSCLE, and never below MUSCLE_SHARE_FLOOR.
 *
 * THE RATIO CARRIES OVER (0.25). It is a statement about profile SHAPE —
 * "a quarter of what the prime mover takes" — and is scale-free, so moving
 * from 9 buckets to 21 does not change what it means. The top muscle is lower
 * than the top region (a region's share is spread across its muscles), and the
 * relative cutoff drops with it, which is the point of making it relative.
 *
 * THE FLOOR DOES NOT (0.1 -> 0.05). The region floor sits just under a flat
 * 9-way share (1/9 = 0.11); the same intent at 21 muscles is ~0.05 (1/21 =
 * 0.048). Kept at 0.1 it would silently drop most of a carry. Worked on the
 * authored profiles (docs/muscle-map-review.csv):
 *
 *   Back Squat — quads 0.50, gluteMax 0.18, adductors 0.10, hamstrings 0.10,
 *   abs 0.07, obliques 0.05.
 *   Cutoff max(0.05, 0.25 x 0.50) = 0.125: quads and gluteMax count, the
 *   same two muscles behind the two regions the region cutoff (0.15) counts.
 *   The floor is not in play; the ratio does the work, as it does for regions.
 *
 *   Farmer Carry — obliques 0.35, forearms 0.25, gluteMed 0.12, traps 0.12,
 *   abs 0.06, gluteMax 0.05, lowerBack 0.05.
 *   0.25 x 0.35 = 0.0875, above the floor, so the ratio decides: four muscles
 *   count — obliques, forearms (the grip event), gluteMed and traps. The
 *   flatter split-profile carry this floor was tuned on had eleven; the
 *   authored one is a sharper claim, and the floor now only guards a
 *   profile whose top muscle is below 0.2.
 *
 * A muscle exactly on the cutoff counts, because the comparison is `>=`, as it
 * is for regions.
 * Editorial judgement, like the region pair — which is why they live here.
 */
export const MUSCLE_SHARE_OF_PRIMARY = REGION_SHARE_OF_PRIMARY;
export const MUSCLE_SHARE_FLOOR = 0.05;

/** The cutoff for one movement's muscle profile. */
export function meaningfulMuscleShare(muscles: Partial<Record<string, number>>): number {
  const top = Math.max(0, ...Object.values(muscles).map((v) => v ?? 0));
  return Math.max(MUSCLE_SHARE_FLOOR, MUSCLE_SHARE_OF_PRIMARY * top);
}

/**
 * Did this set carry external or bodyweight load?
 *
 * Decides whether a set counts toward hard-set volume, and deliberately asks
 * about the SET rather than the movement's modality. A loaded carry classifies
 * as `endurance` and a kettlebell swing as `plyometric` — correct for the body
 * map and the radar, which is why neither is being changed — but both are
 * weight moved by muscle, and excluding them from the hypertrophy count dropped
 * 50 of one athlete's 204 completed sets, Farmer Carry's fourteen among them.
 *
 * Bodyweight resistance still counts: a pull-up has no `weight` and is
 * obviously loaded. What does not count is work with neither load nor reps —
 * a mobility flow, a stretch, a timed erg piece.
 */
export function isLoadedSet(set: LogSet, profile: { bwLoad?: number } | null): boolean {
  const a = set.actual;
  if (!a.completed) return false;
  if ((a.weight ?? 0) > 0) return true;
  // No external load: it only counts if the movement loads bodyweight AND the
  // set was counted in reps. A 20-minute row logs `time`, not reps, and is not
  // a set of anything.
  return (profile?.bwLoad ?? 0) > 0 && (a.reps ?? 0) > 0;
}

const clamp = (n: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, n));
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

// How many reps' worth of work a set represents. Time and distance convert
// through the same LOAD constants `setMinutes` uses, so every modality lands in
// one currency rather than needing a per-modality fudge factor.
function repEquivalents(a: LogSet['actual']): number {
  if (a.reps != null) return a.reps;
  if (a.time != null) return a.time / LOAD.repSeconds;
  if (a.distance != null) return (a.distance / LOAD.metersPerMinute) * 60 / LOAD.repSeconds;
  if (a.calories != null) return (a.calories * LOAD.secondsPerCalorie) / LOAD.repSeconds;
  return 1;
}

/**
 * Scaled training volume for one set — the currency of the strength and power
 * axes. Only completed sets count, deliberately unlike `sessionVolume`, which
 * counts every set: a planned-but-not-performed set is not work done.
 *
 * The three scalars are the point. All of them are already in the LogDocument
 * and none of them were being read:
 *
 * - `/side`  reps are logged PER SIDE and nothing in the app doubles them, so
 *            the second side has always been uncounted work.
 * - `(p)`    a paused rep is more time under tension than a touch-and-go one.
 * - `rpe`    near-failure work is a bigger stimulus at equal tonnage. Absent
 *            RPE scores 1.0 — never a penalty, or the metric would reward the
 *            habit of logging RPE rather than the training itself.
 *
 * Note both notations are ITEM-level in practice: `toggleItemNotation` writes
 * them to every set in the item. Reading them per set is still correct, just
 * finer than the UI can currently express.
 *
 * `unweightedKg` is what one rep of unloaded work costs. It defaults to the
 * flat constant so every existing caller and test is unchanged; pass
 * `unweightedRepKg(stats)` to price it against the lifter's own mass instead.
 */
export function setVolume(
  set: LogSet,
  unweightedKg: number = VOLUME.unweightedRepKg,
  rom: number = 1,
  bwLoad: number = VOLUME.bodyweightFraction,
): number {
  const a = set.actual;
  if (!a.completed) return 0;

  // ADDITIVE, not a replacement. External weight sits ON TOP of the part of the
  // athlete the movement makes them carry, so a loaded set can never price below
  // the same movement unloaded — which the old `a.weight ?? unweightedKg` did,
  // routinely: at 86kg it put a bodyweight squat at 55.9 and a squat with 20kg
  // on the bar at 20.
  //
  // `unweightedKg` already carries VOLUME.bodyweightFraction baked in, so
  // dividing it back out recovers the athlete's mass (or the flat fallback when
  // no bodyweight is on file) before applying THIS movement's share. A pull-up
  // (bwLoad 1) therefore costs exactly bodyweight, a bench (bwLoad 0) costs only
  // the plate, and a movement with no estimate lands on unweightedKg — precisely
  // its old value, so unmapped work is unchanged.
  //
  // `|| 0` and not `?? 0`: a set logged with 0 is bodyweight, the same as one
  // logged with no weight at all. The retired voice input wrote 0 for
  // "bodyweight" (stored logs still carry it), and under the old `??` that
  // priced the set at zero work.
  const borne = unweightedKg * (bwLoad / VOLUME.bodyweightFraction);
  const external = a.weight || 0;
  // A completed set is never zero work. `borne` is 0 for a movement that carries
  // none of the athlete — a seated erg, a machine — and if nothing external was
  // logged either, the additive sum is 0 and the set would vanish. An erg
  // interval is real work performed against resistance the logger never records
  // as weight, so fall back to the generic unloaded-rep price, exactly as an
  // unestimated movement does. Absence is never a penalty (docs/LESSONS.md).
  const load = borne + external > 0 ? borne + external : unweightedKg;
  const reps = repEquivalents(a);
  const side = set.notations.includes('/side') ? 2 : 1;
  // Paused and tempo reps alike: more time under tension at the same load.
  const pause = isHeld(set.notations) ? VOLUME.pauseFactor : 1;
  const rpe =
    a.rpe != null
      ? clamp(1 + (a.rpe - RPE.default) * VOLUME.rpePerPoint, VOLUME.rpeFactorRange)
      : 1;

  return load * reps * side * pause * rpe * rom;
}

/**
 * How far the load travels on this movement, relative to a reference compound
 * bar path (`ROM.referenceM`). A calf raise moves the bar a quarter as far as a
 * squat at identical tonnage, and without this they scored the same.
 *
 * Dimensionless on purpose — see the note on `ROM` in app.config.ts. A movement
 * with no estimate scores 1.0: absence is neutral, never a penalty, so an
 * isometric is not priced at zero work for displacing nothing.
 */
/**
 * What fraction of the athlete this movement makes them lift, for `setVolume`.
 *
 * Absent means "not estimated" and falls back to the global
 * `VOLUME.bodyweightFraction`, never to zero — the same rule `rom` follows, and
 * for the same reason: absence must not be a penalty, or every unmapped
 * bodyweight movement would price at nothing. A 0 in the table is a positive
 * claim (a bench bears none of you) and is honoured.
 */
export function bwLoadFactor(profile: { bwLoad?: number } | null | undefined): number {
  const v = profile?.bwLoad;
  if (v == null || !Number.isFinite(v) || v < 0) return VOLUME.bodyweightFraction;
  return v;
}

export function romFactor(profile: { rom?: number } | null | undefined): number {
  const m = profile?.rom;
  if (m == null || !Number.isFinite(m) || m <= 0) return 1;
  return m / ROM.referenceM;
}

/** How heavy a set was relative to that movement's own best, as a multiplier. */
function intensityFactor(a: LogSet['actual'], best: number | undefined): number {
  // `!a.weight` rather than a null check: a bodyweight set has no external
  // intensity to compare against a best e1RM, whether it stored 0 or nothing.
  if (!a.weight || best == null || best <= 0) return 1;
  return clamp(a.weight / best / VOLUME.refIntensity, VOLUME.intensityFactorRange);
}

/** Low-rep sets are the explosive ones; junk-rep sets are not. */
function explosiveFactor(a: LogSet['actual']): number {
  const reps = repEquivalents(a);
  if (reps <= 0) return 1;
  return clamp(VOLUME.explosiveRefReps / reps, VOLUME.explosiveFactorRange);
}

export interface TrainingVolumeSummary {
  /** Scaled volume per modality, with the axis weighting already applied. */
  modalityVolume: Record<ModalityKey, number>;
  /** Working minutes of resistance work, for the endurance density term. */
  resistanceMinutes: number;
  /** 0..1 — how much of this window's resistance work was on short rests. */
  density: number;
}

/**
 * One walk over the logs producing the volume figures the radar's strength and
 * power axes need. Separate from `summarizeBodyLoad` because it applies
 * axis-specific weighting (intensity, explosiveness) that the body map must not
 * inherit — but it lives here so everything that classifies movements while
 * walking a LogDocument stays in one file.
 *
 * `bests` maps movement name → best e1RM, from `bestE1rmByMovement`.
 */
export function summarizeTrainingVolume(
  logs: WorkoutLog[],
  overrides: OverrideMap = {},
  bests: Map<string, number> = new Map(),
  opts: BodyLoadOptions = {},
): TrainingVolumeSummary {
  const unweightedKg = opts.unweightedKg ?? VOLUME.unweightedRepKg;
  const modalityVolume = zeroed(MODALITY_KEYS);
  let resistanceMinutes = 0;
  let denseMinutes = 0;
  let restedMinutes = 0;

  for (const log of logs) {
    if (log.status !== 'done') continue;

    // Measured density: working minutes against wall-clock elapsed. Actual rest
    // is never recorded anywhere, so this and the prescribed `restSeconds` below
    // are the only two reads available. NOTE total_seconds is capped at 7200 by
    // migration 0015, so a very long session reads as denser than it was.
    const elapsedMinutes = (log.total_seconds ?? 0) / 60;
    let logWorkingMinutes = 0;
    let logResistanceMinutes = 0;
    let logDenseMinutes = 0;

    // Warm-up and cooldown are not load: see PREP_SECTIONS.
    for (const section of workingSections(log)) {
      for (const group of section.groups ?? []) {
        for (const item of group.items ?? []) {
          if (isSubroutine(item) || isPlaceholder(item.movement)) continue;

          const c = classifyMovement(item.movement, { overrides });
          const minutes = item.sets.reduce((acc, s) => acc + setMinutes(s, c.profile, section.key), 0);
          if (minutes <= 0) continue;
          logWorkingMinutes += minutes;

          if (Object.keys(c.profile.regions).length === 0) continue;

          const modality =
            c.profile.modality ?? inferModality(item.sets, item.primaryMetric, section.key);
          if (!modality) continue;

          const best = bests.get(item.movement);
          const rom = romFactor(c.profile);
          const bw = bwLoadFactor(c.profile);
          for (const s of item.sets) {
            const base = setVolume(s, unweightedKg, rom, bw);
            if (base <= 0) continue;
            const weighted =
              modality === 'resistance'
                ? base * intensityFactor(s.actual, isVariant(s.notations) ? undefined : best)
                : modality === 'plyometric'
                  ? base * explosiveFactor(s.actual)
                  : base;
            modalityVolume[modality] += weighted;
          }

          if (modality === 'resistance') {
            logResistanceMinutes += minutes;
            // Prescribed rest: user-set intent, defaulting to 120, so an
            // untouched item reads as un-dense whatever actually happened.
            if (item.restSeconds != null && item.restSeconds < ENDURANCE.denseRestSeconds) {
              logDenseMinutes += minutes;
            }
          }
        }
      }
    }

    if (logResistanceMinutes <= 0) continue;
    resistanceMinutes += logResistanceMinutes;

    const clockDensity =
      elapsedMinutes > 0 ? Math.min(1, logWorkingMinutes / elapsedMinutes) : null;
    const restDensity = logResistanceMinutes > 0 ? logDenseMinutes / logResistanceMinutes : null;
    // Neither read is complete on its own, so average them where both exist.
    const signals = [clockDensity, restDensity].filter((n): n is number => n != null);
    const sessionDensity = signals.length > 0 ? mean(signals) : 0;
    denseMinutes += logResistanceMinutes * sessionDensity;
    restedMinutes += logResistanceMinutes;
  }

  return {
    modalityVolume,
    resistanceMinutes,
    density: restedMinutes > 0 ? denseMinutes / restedMinutes : 0,
  };
}

// Modality fallback, used ONLY when the taxonomy is silent on a name. Static
// classification always wins: a Back Squat inside a conditioning circuit is
// still resistance. The taxonomy answers "what kind of movement is this", not
// "how did this session feel" — which is exactly why the session tag is the
// last resort and never overrides.
function inferModality(
  sets: LogSet[],
  primaryMetric: string,
  section: SectionKey,
): ModalityKey | null {
  const done = sets.filter((s) => s.actual.completed);
  const looksEndurance = done.some(
    (s) => (s.actual.time != null || s.actual.distance != null) && !s.actual.weight,
  );
  if (looksEndurance) return 'endurance';
  if (primaryMetric === 'time' || primaryMetric === 'distance') {
    return section === 'warmup' || section === 'cooldown' ? 'mobility' : 'endurance';
  }
  if (primaryMetric === 'weight') return 'resistance';
  if (section === 'conditioning') return 'endurance';
  if (section === 'warmup' || section === 'cooldown') return 'mobility';
  return null;
}

// Which lens a modality belongs to. Null for an un-inferrable modality, which
// is deliberate — see the note at the accumulation site.
/**
 * A CONDITIONING STATION: a whole-body (`systemic`) movement inside a
 * conditioning block — a sled push, a snatch, a swing, a carry. It is trained
 * for the conditioning, whatever its modality says, so it lands in the cardio
 * lens and is not a hard set. Lensing by modality alone booked one athlete's
 * stations as a third of their Strength sets and 42% of the quads.
 *
 * Systemic, and not "anything in the block", on purpose: the same athlete puts
 * ab-wheel rollouts, toes-to-bar and landmine rows in their circuits as rested,
 * progressed strength work, and dropping the whole block took their core from
 * 14.8 hard sets a week to 3.3.
 */
function isConditioningStation(section: string, profile: MovementProfile): boolean {
  return (WORK.cardioSections as readonly string[]).includes(section) && profile.systemic;
}

function itemLens(
  modality: ModalityKey | null,
  section: string,
  profile: MovementProfile,
): BodyLensKey | null {
  if (isConditioningStation(section, profile) && modality !== 'mobility') return 'cardio';
  return lensFor(modality);
}

function lensFor(modality: ModalityKey | null): BodyLensKey | null {
  if (!modality) return null;
  for (const key of BODY_LENS_KEYS) {
    if ((BODY_LENSES[key].modalities as readonly string[]).includes(modality)) return key;
  }
  return null;
}

// ---- session-clock allocation ---------------------------------------------
//
// See SESSION_CLOCK in app.config.ts for why minutes are allocated from the
// session's own wall clock rather than summed from `setMinutes`.

/**
 * The key the remainder is spread by: what this item plausibly COST the clock —
 * setup, work and rest per set (lib/setTime.ts, the owner's SET_TIME).
 *
 * Rest is in it deliberately: `restSeconds` is real logged intent on most items.
 * Setup and seconds-per-rep differ by kind of movement, which is what the old
 * compound factor (0.8-1.4 by region count) approximated; it is gone, because
 * keeping both would count the compound difference twice. Only a distribution
 * key, never a total: it decides how the remainder splits, never how big it is.
 */
function itemShareWeight(item: LogItem, profile: MovementProfile, sectionKey: string): number {
  let seconds = 0;
  for (const s of item.sets) {
    if (!s.actual.completed) continue;
    const rest = s.actual.rest ?? item.restSeconds ?? SESSION_CLOCK.restFallbackSeconds;
    seconds += setClockSeconds(s, profile, sectionKey) + rest;
  }
  return seconds / 60;
}

/**
 * Minutes a non-remainder block claims off the clock before the split.
 * A set that logged real time always beats the stand-in — a 5-minute rower
 * interval in a conditioning block is 5 minutes, not the 1-minute default.
 */
function claimMinutes(item: LogItem, modality: ModalityKey | null): number {
  let logged = 0;
  let done = 0;
  for (const s of item.sets) {
    if (!s.actual.completed) continue;
    done += 1;
    if (s.actual.time != null) logged += s.actual.time / 60;
  }
  if (logged > 0) return logged;
  return (
    done *
    (modality === 'mobility' ? SESSION_CLOCK.mobilitySetMinutes : SESSION_CLOCK.enduranceSetMinutes)
  );
}

function tagModality(tags: string[] | null | undefined): ModalityKey | null {
  const table = SESSION_CLOCK.tagModality as Record<string, ModalityKey | undefined>;
  for (const t of tags ?? []) {
    const m = table[t];
    if (m) return m;
  }
  return null;
}

function remainderFloor(tags: string[] | null | undefined): number {
  const t = tags ?? [];
  return (SESSION_CLOCK.mixedTags as readonly string[]).some((k) => t.includes(k))
    ? SESSION_CLOCK.mixedFloor
    : SESSION_CLOCK.resistanceFloor;
}

/** One item of a session, after classification and before allocation. */
interface WalkItem {
  item: LogItem;
  section: SectionKey;
  profile: MovementProfile;
  hasRegions: boolean;
  modality: ModalityKey | null;
  /** Raw `setMinutes` — the OLD currency, kept only to rank modalities. */
  raw: number;
  /** Allocated share of the session clock. The currency everything else reads. */
  minutes: number;
}

/**
 * What the session was mostly about — the modality that owns its clock.
 *
 * Ranked over the session's MAIN WORK — the items outside warmup, cooldown and
 * conditioning — because those three sections are by definition not what the
 * session was, and a session that has no main work at all (a run logged as one
 * conditioning block, a yoga class logged as one cooldown block) falls back to
 * ranking everything.
 *
 * Ranked by `itemShareWeight`, NOT by raw setMinutes. Ranking by raw minutes
 * reproduces the exact bias being fixed: two sets of stretching out-score a set
 * of squats on time under tension, so a lift with a cooldown would elect
 * mobility as its own main work.
 *
 * Extracted from `allocateSession` so `sessionLens` can ask the same question
 * without allocating anything. Unchanged in behaviour — allocation still calls
 * it for the remainder owner.
 */
function ownerModality(log: WorkoutLog, walk: WalkItem[]): ModalityKey | null {
  const main = walk.filter(
    (w) => !(SESSION_CLOCK.claimSections as readonly string[]).includes(w.section),
  );
  const candidates = main.length > 0 ? main : walk;

  const byModality = new Map<ModalityKey, number>();
  for (const w of candidates) {
    if (w.modality) {
      byModality.set(w.modality, (byModality.get(w.modality) ?? 0) + itemShareWeight(w.item, w.profile, w.section));
    }
  }
  const ranked = [...byModality.entries()].sort((a, b) => b[1] - a[1]);
  const tagged = tagModality(log.tags);
  const top = ranked[0];
  const tiedAtTop = top != null && ranked.filter(([, v]) => v === top[1]).length > 1;
  return top == null
    ? tagged
    : tiedAtTop && tagged != null && byModality.get(tagged) === top[1]
      ? tagged
      : top[0];
}

/**
 * Spend one session's wall clock across its items, in place.
 *
 * Warmup, cooldown and conditioning claim an explicit share first; whatever is
 * left goes to what the session mostly WAS, spread across its items by
 * `itemShareWeight`. The owner is chosen by the classifier — a tag only breaks
 * a tie or fills a silence — because a tag is what a session was called and the
 * taxonomy is what was performed, and real logs disagree often enough to matter.
 */
function allocateSession(log: WorkoutLog, walk: WalkItem[]): void {
  const rawTotal = walk.reduce((a, w) => a + w.raw, 0);
  if (rawTotal <= 0) return;

  // A clock below the floor is not a measurement — real data holds sessions at
  // 0s and 203s carrying 13-20 completed sets. Fall back to working minutes
  // rather than dropping the session: the timer was not running, the work was.
  //
  // Nothing is reallocated in that case. There is no session time to spend, so
  // every item keeps exactly what `setMinutes` gave it and the session behaves
  // as it did before this existed. Claiming and the floor both need a real
  // clock to mean anything: applied to a total that IS the sum of the parts,
  // the floor would reshape data that was never mismeasured.
  const elapsed = (log.total_seconds ?? 0) / 60;
  if (elapsed < SESSION_CLOCK.minPlausibleMinutes) {
    for (const w of walk) w.minutes = w.raw;
    return;
  }
  const sessionMinutes = elapsed;

  const owner = ownerModality(log, walk);

  const isClaim = walk.map((w) => w.modality != null && w.modality !== owner);
  const claims = walk.map((w, i) => (isClaim[i] ? claimMinutes(w.item, w.modality) : 0));
  let claimed = claims.reduce((a, b) => a + b, 0);

  // The guard: the session's main work can never be claimed below its floor.
  // Measured over 48 real sessions this never fires (lowest strength remainder
  // 76%, lowest hyrox 79%) — it is here so a conditioning-heavy log cannot
  // claim away the lifting it was mostly made of.
  const floor = owner === 'resistance' ? remainderFloor(log.tags) : 0;
  const maxClaim = sessionMinutes * (1 - floor);
  if (claimed > maxClaim) {
    const k = claimed > 0 ? maxClaim / claimed : 0;
    for (let i = 0; i < claims.length; i += 1) claims[i] *= k;
    claimed = maxClaim;
  }
  const remainder = Math.max(0, sessionMinutes - claimed);

  const weights = walk.map((w, i) => (isClaim[i] ? 0 : itemShareWeight(w.item, w.profile, w.section)));
  const weightTotal = weights.reduce((a, b) => a + b, 0);
  const rawRemainder = walk.reduce((a, w, i) => a + (isClaim[i] ? 0 : w.raw), 0);
  const remainderCount = isClaim.filter((x) => !x).length;

  for (let i = 0; i < walk.length; i += 1) {
    const w = walk[i];
    if (isClaim[i]) {
      w.minutes = claims[i];
      continue;
    }
    w.minutes =
      weightTotal > 0
        ? remainder * (weights[i] / weightTotal)
        : rawRemainder > 0
          ? remainder * (w.raw / rawRemainder)
          : remainderCount > 0
            ? remainder / remainderCount
            : 0;
    // Work the taxonomy could not place still consumed this session, and the
    // session's character is known. Unknown work in a lifting session is
    // lifting time. This does NOT touch `coverage`, which is about regions.
    if (w.modality == null) w.modality = owner;
  }
}

/**
 * Classify a session's items, before any minute is attributed. Shared by
 * `summarizeBodyLoad`'s first pass and by `sessionLens`, which needs the same
 * classification to ask what a session was without allocating its clock.
 */
function buildWalk(log: WorkoutLog, overrides: OverrideMap): WalkItem[] {
  const walk: WalkItem[] = [];
  for (const section of log.data?.sections ?? []) {
    for (const group of section.groups ?? []) {
      for (const item of group.items ?? []) {
        if (isSubroutine(item) || isPlaceholder(item.movement)) continue;

        const c = classifyMovement(item.movement, { overrides });
        const raw = item.sets.reduce((acc, s) => acc + setMinutes(s, c.profile, section.key), 0);
        if (raw <= 0) continue;

        walk.push({
          item,
          section: section.key,
          profile: c.profile,
          hasRegions: Object.keys(c.profile.regions).length > 0,
          modality: c.profile.modality ?? inferModality(item.sets, item.primaryMetric, section.key),
          raw,
          minutes: 0,
        });
      }
    }
  }
  return walk;
}

/**
 * Which lens a whole session belongs to — what you dedicated that block of time
 * to.
 *
 * WHY THIS IS NOT `summarizeBodyLoad().modalityMinutes`. That splits a session's
 * clock proportionally across the modalities inside it, which is the right
 * question for the body map: it shades muscles, so a lift that ended with ten
 * minutes of stretching really did spend ten minutes on mobility. It is the
 * wrong question for "where did my training time go", which is answered per
 * SESSION: an hour in the gym is an hour of lifting, rest and setup included,
 * and the warm-up does not make it partly a mobility session.
 *
 * Winner-take-all, therefore, and deliberately: a Hyrox session lands wholly in
 * one lens rather than being split. Falls back to the session's tags when
 * nothing classifies, which is what carries Garmin rows and empty documents —
 * they have no set data to rank.
 */
/**
 * How long a session actually took, in seconds.
 *
 * `total_seconds` when the clock is plausible, and the sum of its working sets
 * when it is not — real data holds sessions at 0s and 203s carrying 13-20
 * completed sets, where the timer was not running but the work was. Same floor
 * and same fallback `allocateSession` uses, so "where the time went" and "how
 * the minutes split" cannot disagree about how long a session was.
 */
export function sessionClockSeconds(log: WorkoutLog, overrides: OverrideMap = {}): number {
  const elapsed = log.total_seconds ?? 0;
  if (elapsed / 60 >= SESSION_CLOCK.minPlausibleMinutes) return elapsed;
  return buildWalk(log, overrides).reduce((a, w) => a + w.raw, 0) * 60;
}

export function sessionLens(log: WorkoutLog, overrides: OverrideMap = {}): BodyLensKey | null {
  const walk = buildWalk(log, overrides);
  return lensFor(walk.length > 0 ? ownerModality(log, walk) : tagModality(log.tags));
}

export function summarizeBodyLoad(
  logs: WorkoutLog[],
  overrides: OverrideMap = {},
  opts: BodyLoadOptions = {},
): BodyLoadSummary {
  const unweightedKg = opts.unweightedKg ?? VOLUME.unweightedRepKg;
  const regionMinutes = zeroed(MUSCLE_REGION_KEYS);
  const regionVolume = zeroed(MUSCLE_REGION_KEYS);
  const modalityMinutes = zeroed(MODALITY_KEYS);
  const planeMinutes = zeroed(PLANE_KEYS);
  const rotaryMinutes = zeroed(['rotational', 'antiRotational'] as const);
  const resistanceSets = zeroed(MUSCLE_REGION_KEYS);
  const hardSetsByRegion = zeroed(MUSCLE_REGION_KEYS);
  const cardioSourcesByRegion = Object.fromEntries(
    MUSCLE_REGION_KEYS.map((k) => [k, {} as Record<string, number>]),
  ) as Record<RegionKey, Record<string, number>>;
  const resistanceTonnage = zeroed(MUSCLE_REGION_KEYS);
  const regionWork = zeroed(MUSCLE_REGION_KEYS);
  const byLens = Object.fromEntries(
    BODY_LENS_KEYS.map((k) => [
      k,
      { minutes: zeroed(MUSCLE_REGION_KEYS), volume: zeroed(MUSCLE_REGION_KEYS), work: zeroed(MUSCLE_REGION_KEYS) },
    ]),
  ) as BodyLoadSummary['byLens'];

  const muscleMinutes = zeroed(MUSCLE_KEYS);
  const muscleVolume = zeroed(MUSCLE_KEYS);
  const resistanceSetsByMuscle = zeroed(MUSCLE_KEYS);
  const hardSetsByMuscle = zeroed(MUSCLE_KEYS);
  const muscleWork = zeroed(MUSCLE_KEYS);
  const byLensMuscle = Object.fromEntries(
    BODY_LENS_KEYS.map((k) => [
      k,
      { minutes: zeroed(MUSCLE_KEYS), volume: zeroed(MUSCLE_KEYS), work: zeroed(MUSCLE_KEYS) },
    ]),
  ) as BodyLoadSummary['byLensMuscle'];
  const muscleAuthored: BodyLoadSummary['muscleAuthored'] = {
    minutes: zeroed(MUSCLE_KEYS),
    volume: zeroed(MUSCLE_KEYS),
    resistanceSets: zeroed(MUSCLE_KEYS),
    hardSets: zeroed(MUSCLE_KEYS),
    work: zeroed(MUSCLE_KEYS),
  };

  const conditioningBlockMinutes = zeroed(MODALITY_KEYS);
  const enduranceTiers = { light: 0, hard: 0 };
  const hr = { resting: opts.restingHr ?? null, peak: opts.peakHr ?? null };
  let systemicMinutes = 0;
  let classifiedMinutes = 0;
  let unmappedMinutes = 0;
  const unmapped = new Map<string, { minutes: number; sessions: Set<string> }>();
  const countedLogs = new Set<string>();

  for (const log of logs) {
    if (log.status !== 'done') continue;
    countedLogs.add(log.id);

    // PASS 1 — classify. Minutes cannot be attributed yet: the split depends on
    // the whole session, not on any one item.
    const walk = buildWalk(log, overrides);
    if (walk.length === 0) continue;

    // PASS 2 — spend the session clock across them.
    allocateSession(log, walk);

    // Warm-up and cooldown keep their MINUTES — time spent is time spent, and
    // the clock was already allocated with them in it — but carry no volume,
    // sets or tonnage. A band pull-apart is not a set for the shoulders. See
    // PREP_SECTIONS.
    const loadSections = new Set(workingSections(log).map((s) => s.key));

    // Endurance intensity. A session with no lifting in it (an activity, a
    // run) spends its first minutes warming up; a block after lifting does not.
    const activity = isActivity(log);
    const standalone =
      activity ||
      !walk.some((w) => w.modality === 'resistance' && !(SESSION_CLOCK.claimSections as readonly string[]).includes(w.section));
    let warmLeft = standalone ? ENDURANCE_INTENSITY.warmupMinutes : 0;

    // PASS 3 — attribute the allocated minutes.
    for (const { item, section, profile, hasRegions, modality, minutes } of walk) {
      const lens = itemLens(modality, section, profile);

      const inBlock = section === 'conditioning' && !activity;
      if (inBlock && modality) conditioningBlockMinutes[modality] += minutes;
      if ((inBlock || modality === 'endurance') && minutes > 0) {
        const warm = Math.min(warmLeft, minutes);
        warmLeft -= warm;
        const hard = itemIntensity(log, item, section, hr) >= ENDURANCE_INTENSITY.hardFromRpe;
        enduranceTiers.light += warm + (hard ? 0 : minutes - warm);
        enduranceTiers.hard += hard ? minutes - warm : 0;
      }

      // WORK, before the minutes gate on purpose: it counts sets, not clock,
      // so an item the allocation happened to leave at zero minutes still
      // did its sets. Unmapped work has no profile to split across and stays
      // out, exactly as its minutes stay out of every region.
      if (hasRegions && loadSections.has(section)) {
        const loaded = item.sets.filter((s) => isLoadedSet(s, profile)).length;
        if (loaded > 0) {
          for (const [region, weight] of Object.entries(profile.regions) as [RegionKey, number][]) {
            regionWork[region] += loaded * weight;
            if (lens) byLens[lens].work[region] += loaded * weight;
          }
          const authoredWork = profile.muscleSource === 'authored';
          for (const [muscle, weight] of Object.entries(profile.muscles) as [MuscleKey, number][]) {
            muscleWork[muscle] += loaded * weight;
            if (lens) byLensMuscle[lens].work[muscle] += loaded * weight;
            if (authoredWork) muscleAuthored.work[muscle] += loaded * weight;
          }
        }
      }

      if (minutes <= 0) continue;

      if (!hasRegions) {
        unmappedMinutes += minutes;
        const entry = unmapped.get(item.movement) ?? { minutes: 0, sessions: new Set<string>() };
        entry.minutes += minutes;
        entry.sessions.add(log.id);
        unmapped.set(item.movement, entry);
        continue;
      }

      classifiedMinutes += minutes;

      // Volume is a DIFFERENT currency — scaled load, not time — and is not
      // reallocated. Only minutes were ever in the wrong unit.
      const rom = romFactor(profile);
      const bw = bwLoadFactor(profile);
      // One cutoff per movement, not per region: it is a property of the
      // movement's own profile shape.
      const regionCutoff = meaningfulRegionShare(profile.regions);
      const isLoad = loadSections.has(section);
      // Hard sets are the hypertrophy currency, and a conditioning station is
      // not one: twenty metres of sled between ski intervals is trained for
      // something else. Its muscles still did the work — that is in the cardio
      // lens's minutes and in `cardioSourcesByRegion`, which the coach reads.
      const countsHard = isLoad && !isConditioningStation(section, profile);
      const itemVolume = isLoad
        ? item.sets.reduce((acc, s) => acc + setVolume(s, unweightedKg, rom, bw), 0)
        : 0;

      for (const [region, weight] of Object.entries(profile.regions) as [RegionKey, number][]) {
        regionMinutes[region] += minutes * weight;
        regionVolume[region] += itemVolume * weight;

        if (lens) {
          byLens[lens].minutes[region] += minutes * weight;
          byLens[lens].volume[region] += itemVolume * weight;
        }
        if (lens === 'cardio') {
          const src = cardioSourcesByRegion[region];
          src[item.movement] = (src[item.movement] ?? 0) + minutes * weight;
        }

        if (isLoad && modality === 'resistance') {
          for (const s of item.sets) {
            if (!s.actual.completed) continue;
            resistanceSets[region] += weight;
            resistanceTonnage[region] += (s.actual.weight ?? 0) * (s.actual.reps ?? 0) * weight;
          }
        }

        // Whole sets, every modality, gated on the set being loaded and on the
        // region taking a meaningful share. Outside the `resistance` branch on
        // purpose: a loaded carry is endurance by modality and still trains the
        // muscles holding the weight.
        // A shin raise is not a calf set. `tibialis` folds into `calves` because
        // that is the only lower-leg region, and shading the map by it is fine;
        // counted against a set floor it reports shin work as calf volume and
        // hides a real shortfall.
        const shinOnly = region === 'calves' && !((profile.muscles.calves ?? 0) > 0);
        if (countsHard && weight >= regionCutoff && !shinOnly) {
          for (const s of item.sets) {
            if (isLoadedSet(s, profile)) hardSetsByRegion[region] += 1;
          }
        }
      }

      // The muscle twins: the same arithmetic as the region loop above, read off
      // `profile.muscles`. Kept as a separate loop rather than nested so the
      // region outputs are computed by exactly the code they always were.
      const authored = profile.muscleSource === 'authored';
      const muscleCutoff = meaningfulMuscleShare(profile.muscles);
      const completedSets = item.sets.filter((s) => s.actual.completed).length;
      const loadedSets = countsHard ? item.sets.filter((s) => isLoadedSet(s, profile)).length : 0;
      for (const [muscle, weight] of Object.entries(profile.muscles) as [MuscleKey, number][]) {
        const m = minutes * weight;
        const v = itemVolume * weight;
        muscleMinutes[muscle] += m;
        muscleVolume[muscle] += v;
        if (lens) {
          byLensMuscle[lens].minutes[muscle] += m;
          byLensMuscle[lens].volume[muscle] += v;
        }
        const rs = isLoad && modality === 'resistance' ? completedSets * weight : 0;
        resistanceSetsByMuscle[muscle] += rs;
        const hs = weight >= muscleCutoff ? loadedSets : 0;
        hardSetsByMuscle[muscle] += hs;
        if (authored) {
          muscleAuthored.minutes[muscle] += m;
          muscleAuthored.volume[muscle] += v;
          muscleAuthored.resistanceSets[muscle] += rs;
          muscleAuthored.hardSets[muscle] += hs;
        }
      }

      for (const [plane, weight] of Object.entries(profile.planes) as [PlaneKey, number][]) {
        planeMinutes[plane] += minutes * weight;
      }

      if (modality) modalityMinutes[modality] += minutes;
      if (profile.rotary) rotaryMinutes[profile.rotary] += minutes;
      if (profile.systemic) systemicMinutes += minutes;
    }
  }

  const totalMinutes = classifiedMinutes + unmappedMinutes;

  const sum = (r: Record<MuscleKey, number>) => MUSCLE_KEYS.reduce((a, k) => a + r[k], 0);
  const share = (part: Record<MuscleKey, number>, whole: Record<MuscleKey, number>) => {
    const w = sum(whole);
    return w > 0 ? sum(part) / w : 0;
  };

  return {
    regionMinutes,
    regionVolume,
    byLens,
    modalityMinutes,
    planeMinutes,
    rotaryMinutes,
    systemicMinutes,
    resistanceSets,
    hardSetsByRegion,
    cardioSourcesByRegion,
    resistanceTonnage,
    regionWork,
    muscleMinutes,
    muscleVolume,
    byLensMuscle,
    muscleWork,
    resistanceSetsByMuscle,
    hardSetsByMuscle,
    muscleAuthored,
    muscleCoverage: {
      minutes: share(muscleAuthored.minutes, muscleMinutes),
      volume: share(muscleAuthored.volume, muscleVolume),
      resistanceSets: share(muscleAuthored.resistanceSets, resistanceSetsByMuscle),
      hardSets: share(muscleAuthored.hardSets, hardSetsByMuscle),
      work: share(muscleAuthored.work, muscleWork),
    },
    unmapped: [...unmapped.entries()]
      .map(([name, v]) => ({ name, minutes: v.minutes, sessions: v.sessions.size }))
      .sort((a, b) => b.minutes - a.minutes),
    totalMinutes,
    coverage: totalMinutes > 0 ? classifiedMinutes / totalMinutes : 0,
    sessions: countedLogs.size,
    conditioningBlockMinutes,
    enduranceTiers,
  };
}

/**
 * The currencies the body map can be read in. `work` (loaded working sets,
 * split by share) is the default the page shows; `minutes` stays for emptiness
 * checks and the no-sets fallback, where a lens holds time but no sets.
 */
export type BodyCurrency = 'work' | 'minutes' | 'volume';

// The single funnel every body-map surface reads — the silhouette heat, the
// region list and the callouts all come through here, so the lens only has to be
// threaded once. Omitting it keeps the old all-modality behaviour, which is what
// the tests that predate lenses assert.
export function regionTotals(
  summary: BodyLoadSummary,
  currency: BodyCurrency,
  lens?: BodyLensKey,
): Record<RegionKey, number> {
  const scope = lens
    ? summary.byLens[lens]
    : { minutes: summary.regionMinutes, volume: summary.regionVolume, work: summary.regionWork };
  return scope[currency];
}

// Region intensities normalised 0..1 against the busiest region, for the map.
// Normalisation is per currency: the heat map has to follow whichever the user
// is reading, or the shading would contradict the list beside it.
export function regionIntensities(
  summary: BodyLoadSummary,
  currency: BodyCurrency = 'minutes',
  lens?: BodyLensKey,
): Record<RegionKey, number> {
  const totals = regionTotals(summary, currency, lens);
  const max = Math.max(...Object.values(totals));
  const out = zeroed(MUSCLE_REGION_KEYS);
  if (max <= 0) return out;
  for (const k of MUSCLE_REGION_KEYS) out[k] = totals[k] / max;
  return out;
}

// The muscle twins of regionTotals / regionIntensities, for the per-muscle map.
// Same funnel, same per-currency normalisation, same lens threading.
export function muscleTotals(
  summary: BodyLoadSummary,
  currency: BodyCurrency,
  lens?: BodyLensKey,
): Record<MuscleKey, number> {
  const scope = lens
    ? summary.byLensMuscle[lens]
    : { minutes: summary.muscleMinutes, volume: summary.muscleVolume, work: summary.muscleWork };
  return scope[currency];
}

export function muscleIntensities(
  summary: BodyLoadSummary,
  currency: BodyCurrency = 'minutes',
  lens?: BodyLensKey,
): Record<MuscleKey, number> {
  const totals = muscleTotals(summary, currency, lens);
  const max = Math.max(...Object.values(totals));
  const out = zeroed(MUSCLE_KEYS);
  if (max <= 0) return out;
  for (const k of MUSCLE_KEYS) out[k] = totals[k] / max;
  return out;
}
