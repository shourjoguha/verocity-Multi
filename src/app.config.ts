// Domain configuration — single source of truth (SPEC §9).
// No hardcoded domain constants in components; read from here.

// kg-only for v1 (ROADMAP decision 4); config-driven for a future toggle.
export const UNITS = {
  weight: 'kg',
} as const;

// Training blocks (mesocycle phase markers) with token colors (HSL).
export const BLOCKS = {
  accumulation: { label: 'Accumulation', color: 'hsl(210 9% 64%)' },
  intensification: { label: 'Intensification', color: 'hsl(38 92% 60%)' },
  realization: { label: 'Realization', color: 'hsl(8 90% 60%)' },
  deload: { label: 'Deload', color: 'hsl(150 30% 55%)' },
} as const;

// Logger sections in canonical order.
export const SECTIONS = [
  'warmup',
  'primary',
  'secondary',
  'accessory',
  'conditioning',
  'cooldown',
] as const;

// Sections that prepare for or wind down from the work rather than being it.
// They are logged, count toward plan adherence and show in session summaries,
// but are left out of every volume, work, set-count, e1RM and RPE measure — a
// 500m easy row or a band pull-apart is not training load, and counting it let
// a longer warm-up read as a bigger session. A session with NOTHING outside
// these sections (a yoga class logged as one cooldown block) still counts in
// full: it is the work. See `workingSections` in lib/stats.ts.
export const PREP_SECTIONS: readonly (typeof SECTIONS)[number][] = ['warmup', 'cooldown'];

// Section name aliases → canonical section (parser normalization).
export const SECTION_ALIASES: Record<string, (typeof SECTIONS)[number]> = {
  'warm up': 'warmup',
  'warm-up': 'warmup',
  activation: 'warmup',
  main: 'primary',
  'main lift': 'primary',
  assistance: 'accessory',
  accessories: 'accessory',
  metcon: 'conditioning',
  cardio: 'conditioning',
  finisher: 'conditioning',
  'cool down': 'cooldown',
  mobility: 'cooldown',
};

// Per-set metrics.
export const METRICS = {
  weight: { label: 'Weight', unit: UNITS.weight, step: 2.5 },
  reps: { label: 'Reps', unit: '', step: 1 },
  time: { label: 'Time', unit: 's', step: 5 },
  distance: { label: 'Distance', unit: 'm', step: 10 },
  // Calories — the scoring unit for erg/row/ski/stairmaster-style zone 2
  // machines when a workout prescribes "calorie X" rather than a distance.
  cal: { label: 'Calories', unit: 'cal', step: 5 },
  rpe: { label: 'RPE', unit: '', step: 0.5 },
} as const;

// Which metrics may be a movement's PRIMARY metric.
//
// `weight` and `rpe` stay in METRICS -- they are still real per-set fields, and
// every stored row that named one as its primary must keep resolving -- but
// neither is offered as a choice any more:
//
//   `weight` was the only primary that carried a second field (weight AND reps),
//   which made it the only way to record load. That is now backwards: weight is
//   an always-on field on any of WEIGHTED_PRIMARIES, so a loaded carry is
//   distance + weight and a loaded squat is reps + weight, rather than everything
//   loaded being forced through `weight` and its reps box.
//
//   `rpe` was never coherent as a primary: SetEntrySheet has always rendered an
//   RPE stepper for EVERY metric, and the `rpe` case rendered nothing else, so
//   picking it gave a movement with no primary field at all. It is not persisted
//   as a primaryMetric anywhere.
//
// A set logged with no weight, or with 0, is bodyweight -- see bwLoad in
// MovementProfile for how that is priced.
export const PRIMARY_METRICS = ['reps', 'time', 'distance', 'cal'] as const;

// The primaries that show the always-on weight field. `cal` is excluded: an erg
// scores calories against its own resistance, and there is no external load to
// name.
export const WEIGHTED_PRIMARIES = ['reps', 'time', 'distance'] as const;

// `pickerMin` is where the Logger focus card's inline RPE row starts: the row
// shows pickerMin–max so nine cells fit a phone at a readable size. The scale
// itself still runs from `min`; lower values stay reachable in the set sheet.
export const RPE = { min: 5, max: 10, step: 0.5, default: 7, pickerMin: 6 } as const;

/**
 * What the points on the RPE dial mean to THIS athlete, and how much of the
 * scale is actually in play.
 *
 * THIS IS OPERATOR CALIBRATION, NOT EVIDENCE. It does not belong in
 * lib/coach/knowledge.ts, which holds external claims with a named speaker and a
 * quote. The coaching literature talks in reps-in-reserve and in failure; this is
 * the athlete's own reading of their own dial, and the coach must use it rather
 * than impose a generic mapping:
 *
 *   7  three reps in reserve — "not too bad", ordinary working effort
 *   8  the last GOOD rep — the practical near-failure mark
 *   9  almost failure, half a rep — deliberately avoided on resistance work
 *
 * `nearFailure: 8` is therefore the bar a hypertrophy set should clear, and 9 is
 * NOT a target to push toward: a rule that chased it would be pushing the athlete
 * into something they consciously avoid. Conditioning is a separate case — an
 * all-out interval is meant to be all-out — so `allOut` stays higher and is
 * applied only to timed conditioning bouts.
 *
 * `default` above is the logger's PREFILL, and that is what makes this block
 * load-bearing rather than decorative: a set left at 7 is indistinguishable from
 * a set never rated, so anything reading effort must treat a session that never
 * moved the dial as missing data rather than as easy work. See
 * `rpeWasRated` in lib/coach/signals.ts.
 */
export const RPE_LADDER = {
  nearFailure: 8,
  allOut: 9,
  /** Below this many distinct RPE values, a session never really used the dial. */
  minDistinctPerSession: 2,
} as const;

// Heart rate as the all-out read for conditioning (TRAINING.vo2AllOut says the
// bar is touching max heart rate, and that hr_max is the better read than RPE).
// The reference is the athlete's own highest logged hr_max, never 220-minus-age
// (TRAINING.maxHrObserved). Both numbers are this app's choices:
//   - `fractionOfPeak`: a session whose hr_max reaches this share of the peak
//     counts as having touched max. A strap reads the top of a bout, not a
//     sustained plateau, so the line sits a little under the peak rather than
//     on it.
//   - `minSessionsForPeak`: below this many sessions carrying hr_max, the peak
//     is one reading and not a reference, and the HR channel stays silent.
export const ALL_OUT_HR = {
  fractionOfPeak: 0.9,
  minSessionsForPeak: 5,
} as const;

// Jump marks — how high or how far a plyometric rep went, in centimetres.
//
// Only jumps whose outcome is a measurable mark: a box (height) or a landing
// spot (distance). Not every plyometric: a snatch carries load, a med-ball
// throw usually hits a wall, and a pogo or jump rope stays in place. The name
// patterns pick the default; the athlete can switch any movement on or off in
// its options, which is what makes the list a default rather than a gate.
export const JUMP_MARK = {
  /** Checked first: a name matching any of these never gets a mark by default. */
  exclude: ['jump rope', 'rope', 'skipping', 'pogo', 'tuck jump', 'jump squat', 'jumping jack', 'step up', 'step-up'],
  height: ['box jump', 'depth jump', 'hurdle'],
  distance: ['broad jump', 'long jump', 'triple jump', 'lateral bound', 'bound', 'skater', 'hop'],
  /** Common box heights, in inches because that is how boxes are sold. */
  boxPresetsIn: [12, 16, 20, 24, 30],
  /** −/+ step in the set sheet, cm. */
  step: { height: 1, distance: 5 },
} as const;

// Timer tunables (seconds).
export const TIMERS = {
  defaultRestSeconds: 120,
  autosaveSeconds: 15,
  restPresets: [0, 30, 45, 60, 75, 90, 120, 180, 300],
  // Wall-clock cap on a live session. A workout left running is auto-ended
  // here so a stale session never racks up a 9-hour duration, and Home stops
  // offering to resume one past it. The user can edit the time later.
  maxWorkoutSeconds: 2 * 60 * 60,
  // Top of the hours wheel in the Logger's finish sheet. Above the live cap on
  // purpose: the sheet is where a session that ran long gets its real time.
  finishMaxHours: 5,
} as const;

// The finish sheet's heart-rate wheels. Same range HeartRate.tsx and
// ActivityLogger.tsx clamp to. With no earlier session carrying a heart rate,
// the wheels rest on these — a typical working value, so the first flick is
// short — but nothing is saved until the athlete scrolls or taps.
export const HR_WHEEL = { minBpm: 30, maxBpm: 230, restAvg: 140, restMax: 175 } as const;

// Subroutines: free-text blocks (title + description + optional link) that sit
// among movements in a section. The description cap is shared by the editing
// UI (maxLength) and the plan validator.
export const SUBROUTINE = {
  maxDescriptionChars: 300,
  // Movements a saved subroutine may hold. Mirrored by the
  // movements_routine_shape check (0056): one movement is not a superset.
  minMovements: 2,
  maxMovements: 8,
  defaultRounds: 3,
  maxRounds: 10,
} as const;

// Friends and send-to (the retired friends plan (git show edd9f53:docs/FRIENDS_SHARING_PLAN.md; now SPEC §7C)). The numeric caps
// below are MIRRORED in the latest SQL definition of their function
// (migrations 0052, 0053) as `c_* constant` lines tagged `-- FRIENDS.<key>`,
// and codeLength by the friend_codes check constraint; friendsConfig.test.ts
// fails when the two disagree — the RPC is the cap, this is what the UI says
// about it.
export const FRIENDS = {
  // Logs or plans in one send (a date-range send is one batch). Sized so a
  // 6-day x 12-week plan's logs go in one send.
  batchMaxItems: 120,
  // Items one sender may send in a rolling 24h, across all friends.
  dailySendCap: 200,
  // Outgoing friend requests a user may have waiting at once.
  pendingRequestCap: 20,
  // FAILED request_friend calls per user per rolling 24h. Past it every
  // attempt, even a valid code, is refused with too_many_attempts.
  failedCodeAttemptsPerDay: 20,
  // Largest log `data` a send will snapshot, in bytes of JSON.
  maxLogPayloadBytes: 262_144,
  // Largest plan a send will snapshot: parsed JSON + source_markdown, in bytes.
  maxPlanPayloadBytes: 1_048_576,
  codeLength: 8,
  // Dice overlap (2·matched / (logged + prescribed)) a plan day must reach
  // before a shared log is attached to it automatically. Matching is
  // compareMovements (same or minor), never familyOf. An app choice.
  planMatchThreshold: 0.6,
  // What validateLogDocument accepts from another user. Reject past these,
  // never truncate.
  limits: {
    groupsPerSection: 60,
    itemsPerGroup: 30,
    setsPerItem: 60,
    nameChars: 120,
    notesChars: 2000,
    plannedChars: 120,
    urlChars: 2048,
    notations: 12,
    notationChars: 24,
    tags: 20,
    tagChars: 40,
    movements: 200,
    totalSeconds: 24 * 60 * 60,
  },
} as const;


// ---------------------------------------------------------------------------
// Owner stats (`user_stats`, edited on /app/you).
//
// Only two of these fields reach a metric: `body_weight_kg` prices unweighted
// work through VOLUME.bodyweightFraction, and `birth_year` supplies the HR
// ceiling when no hr_max has ever been observed. Height, gender and body type
// are STORED AND READ BY NOTHING — see the note on BODY_TYPES.
// ---------------------------------------------------------------------------

export const GENDERS = {
  female: { label: 'Female' },
  male: { label: 'Male' },
  other: { label: 'Other' },
  unspecified: { label: 'Prefer not to say' },
} as const;

// Body-shape vocabulary, per gender because the conventional shape names differ.
// Captured because it was asked for, and deliberately wired to NOTHING: somatotype
// has no defensible role in load estimation, and routing it into the radar would
// bury a guess inside a number that reads as measured. If it ever earns a
// consumer, that is a separate change with its own ASPECT_METRICS_VERSION bump.
export const BODY_TYPES = {
  female: [
    { key: 'hourglass', label: 'Hourglass' },
    { key: 'pear', label: 'Pear' },
    { key: 'apple', label: 'Apple' },
    { key: 'rectangle', label: 'Rectangle' },
    { key: 'invertedTriangle', label: 'Inverted triangle' },
  ],
  male: [
    { key: 'rectangle', label: 'Rectangle' },
    { key: 'triangle', label: 'Triangle' },
    { key: 'invertedTriangle', label: 'Inverted triangle' },
    { key: 'oval', label: 'Oval' },
    { key: 'trapezoid', label: 'Trapezoid' },
  ],
  other: [
    { key: 'ectomorph', label: 'Ectomorph' },
    { key: 'mesomorph', label: 'Mesomorph' },
    { key: 'endomorph', label: 'Endomorph' },
  ],
  unspecified: [
    { key: 'ectomorph', label: 'Ectomorph' },
    { key: 'mesomorph', label: 'Mesomorph' },
    { key: 'endomorph', label: 'Endomorph' },
  ],
} as const;

// ---------------------------------------------------------------------------
// Training preferences (`user_stats`, migration 0030).
//
// Unlike BODY_TYPES below, these all have a consumer: every one is rendered
// into the ATHLETE PROFILE block of the plan-authoring prompt
// (`buildPlanAiPrompt`, src/lib/planTemplate.ts) and matched against the rules
// in src/lib/planRubric.ts. Absence is meaningful — a field with no value
// becomes a question the AI asks the athlete before it writes anything.
// ---------------------------------------------------------------------------

// Suggested goals. NOT a closed set: GoalsEditor lets the athlete add free text,
// which stores a uuid id with their own label. So `label` is what downstream
// reads — see the note on Goal in lib/types.ts.
export const GOALS = {
  strength: { label: 'Strength' },
  hypertrophy: { label: 'Hypertrophy' },
  endurance: { label: 'Endurance' },
  mobility: { label: 'Mobility' },
  skill: { label: 'Skill work' },
} as const;

// Default rank + weighting, used when an athlete has never saved goals. Order
// is the rank, so this is an array and not a map.
export const GOAL_DEFAULTS = [
  { id: 'strength', weight: 70 },
  { id: 'hypertrophy', weight: 50 },
  { id: 'endurance', weight: 40 },
  { id: 'mobility', weight: 30 },
  { id: 'skill', weight: 20 },
] as const;

export const GOAL_WEIGHT = { min: 0, max: 100, step: 5, default: 40 } as const;

// First-run onboarding asks for a primary and a secondary goal only; ranking
// all of them is what GoalsEditor on the You page is for.
export const ONBOARDING = { maxGoals: 2 } as const;

// Training age. `blurb` is the helper text under the You page's select AND the
// gloss sent to the AI, so the athlete and the model are told the same thing.
export const EXPERIENCE_LEVELS = {
  beginner: { label: 'Beginner', blurb: 'Under a year of consistent lifting' },
  intermediate: { label: 'Intermediate', blurb: 'One to three years, familiar with the main lifts' },
  advanced: { label: 'Advanced', blurb: 'Three years or more, training around known weak points' },
} as const;

// What the athlete can actually train with. Drives the substitution ladders in
// planRubric.ts, so the vocabulary here must stay in step with the equipment
// words those rules use.
export const EQUIPMENT = [
  { key: 'barbell', label: 'Barbell' },
  { key: 'rack', label: 'Squat rack' },
  { key: 'bench', label: 'Bench' },
  { key: 'dumbbells', label: 'Dumbbells' },
  { key: 'kettlebells', label: 'Kettlebells' },
  { key: 'machines', label: 'Machines' },
  { key: 'cables', label: 'Cables' },
  { key: 'pullupBar', label: 'Pull-up bar' },
  { key: 'bands', label: 'Resistance bands' },
  { key: 'rower', label: 'Rower' },
  { key: 'bike', label: 'Bike' },
  { key: 'treadmill', label: 'Treadmill' },
  { key: 'sled', label: 'Sled' },
] as const;

// Training disciplines the athlete identifies with. Unlike EQUIPMENT this does
// not drive substitution rules — it biases suggestions and is rendered into the
// ATHLETE PROFILE block of buildPlanAiPrompt. Open-ended in spirit but a fixed
// vocabulary here so the onboarding chips and the You page editor stay in step; add
// an option by editing this list, not a migration (there is no check
// constraint, same call goals/experience/equipment made).
export const DISCIPLINES = [
  { key: 'weightlifting', label: 'Weightlifting' },
  { key: 'powerlifting', label: 'Powerlifting' },
  { key: 'bodybuilding', label: 'Bodybuilding' },
  { key: 'calisthenics', label: 'Calisthenics' },
  { key: 'crossfit', label: 'CrossFit' },
  { key: 'hyrox', label: 'Hyrox' },
  { key: 'endurance', label: 'Endurance / Running' },
  { key: 'mobility', label: 'Mobility & Recovery' },
] as const;

// Plan length bounds. 6 is the shortest span a block structure can express
// (accumulation / intensification / deload); 12 is where the rubric's block
// tables stop. The prompt asks the athlete to confirm a length inside this.
export const PLAN_LENGTH = { minWeeks: 6, maxWeeks: 12, defaultWeeks: 8 } as const;

// Bounds for the You page stats form. Wide enough to be a typo guard, not a judgement.
export const STATS_LIMITS = {
  weightKg: { min: 25, max: 300 },
  heightCm: { min: 100, max: 250 },
  birthYear: { min: 1920, max: 2020 },
  restingHr: { min: 25, max: 120 },
  maxInjuries: 20,
  injuryLabelChars: 80,
  daysPerWeek: { min: 1, max: 7 },
  maxGoals: 12,
  goalLabelChars: 40,
} as const;

// 220 − age, the standard estimate. Only ever a FALLBACK: an hr_max the user has
// actually hit beats a formula, so this sits below `observedHrMax` in the chain
// (see lib/aspects.ts).
export const HR_MAX_FROM_AGE = { base: 220 } as const;

// Activity tags with accent colors — used to shade activities across the app
// (progress ribbon, stats heatmap, calendar fills). The colours are --tag-*
// tokens in global.css, one value per theme: the original brand hexes in
// light, lifted values in dark where the hexes vanished on carbon.
export const ACTIVITY_TAGS = {
  strength: { label: 'Strength', color: 'var(--tag-strength)' },
  recovery: { label: 'Recovery', color: 'var(--tag-recovery)' },
  endurance: { label: 'Endurance', color: 'var(--tag-endurance)' },
  mobility: { label: 'Mobility', color: 'var(--tag-mobility)' },
  sport: { label: 'Sport', color: 'var(--tag-sport)' },
  hyrox: { label: 'Hyrox', color: 'var(--tag-hyrox)' },
  crossfit: { label: 'CrossFit', color: 'var(--tag-crossfit)' },
} as const;

// Log tab calendar + month chart (MonthCalendar, MonthArea).
// fullFillSeconds: a day's cell fills completely at this much logged time.
// minFill: floor so a short or undated session still shows a fill.
export const LOG_CALENDAR = { fullFillSeconds: 7200, minFill: 0.2, washPct: 14, fillPct: 72 } as const;

// Quick-pick activity types for the lightweight non-strength ActivityLogger.
// Each is written VERBATIM as the log's movement name, so each is classifier
// input as much as a label (asserted in movementTaxonomy.test.ts). With no
// court sport on offer, padel was logged as 'Run' and read as sagittal running.
// Tennis resolves through the same rule:racket-sport as Padel. Sauna is the one
// deliberate exception: passive heat trains no muscle, so it resolves to nothing
// and shades nothing on the body map; its Recovery tag below keeps it out of the
// coach's training-day counts (isRecovery in lib/coach/signals.ts).
export const ACTIVITY_TYPES = [
  'Run',
  'Walk',
  'Cycle',
  'Row',
  'Swim',
  'Hike',
  'Padel',
  'Tennis',
  'Yoga',
  'Mobility',
  'Sauna',
] as const;

// The tag a quick-pick switches on by itself in the ActivityLogger. Court sports
// and Sauna: court sports were always tagged Sport by hand, and the tag was the
// ONLY thing that told a padel session from a run while both were typed 'Run'.
// Sauna is Recovery so a heat session never counts as a training day. Types
// with no entry leave the tags alone.
export const ACTIVITY_TYPE_TAGS: Partial<Record<(typeof ACTIVITY_TYPES)[number], ActivityTagKey>> = {
  Padel: 'sport',
  Tennis: 'sport',
  Sauna: 'recovery',
};

// ----------------------------------------------------------------
// Holidays (migration 0049) — planned breaks, stored as date ranges
// ----------------------------------------------------------------
// A holiday is never training: no volume, no body map, no sessionLens. It
// changes exactly two things — the week streak treats a mostly-away week as
// a pause, and the coach leaves the days out of every weekly rate and is told
// whether the break was ACTIVE (moving, not sedentary) or plain rest.
// Keys must match the CHECK on holidays.kind.
export const HOLIDAY_KINDS = {
  hike: { label: 'Hiking', active: true },
  dive: { label: 'Diving', active: true },
  ski: { label: 'Skiing', active: true },
  beach: { label: 'Beach', active: false },
} as const;
export type HolidayKindKey = keyof typeof HOLIDAY_KINDS;

export const HOLIDAY = {
  // Mirrors the holidays_length CHECK. A longer break is split in two.
  maxDays: 60,
  // A Mon–Sun week with at least this many holiday days and no session neither
  // extends nor breaks the streak. Three, not one: a long weekend away is not
  // a reason to skip a week, a half-week abroad is.
  streakPauseDays: 3,
} as const;

// ----------------------------------------------------------------
// Meals
// ----------------------------------------------------------------
// Three INDEPENDENT axes, deliberately not one list. "Takeaway" is a source,
// not a kind — a takeaway can also be a snack — and collapsing them would make
// "how often do I eat out?" unanswerable without also answering "how often do I
// snack?".
//
// No check constraints back these (see 0032_meal_logs.sql). Adding an option is
// a config edit; the read boundary in getMealLogs guards the column.

export const MEAL_SIZES = {
  light: { label: 'Light' },
  medium: { label: 'Medium' },
  heavy: { label: 'Heavy' },
} as const;

export const MEAL_KINDS = {
  snack: { label: 'Snack' },
  meal: { label: 'Meal' },
} as const;

export const MEAL_SOURCES = {
  home: { label: 'Home' },
  out: { label: 'Out' },
  takeaway: { label: 'Takeaway' },
} as const;

// The fixed tag vocabulary. There are no free-text tags: a meal you repeat is a
// saved meal (meal_presets, 0047), not a tag. Macros (protein/carbs/fat) lead;
// sweet/coffee are yes/no extras that never enter the split. Tags carry no
// colour: the macros are drawn in the --color-macro-* ink ramp, and the Meals
// page states tag shares as text.
//
// `veg` is gone from this list on purpose. It could be ticked with no carbs at
// all, and nuts or fruit had nowhere to go. Fibre is now a share OF the carbs —
// MEAL_CARB_FIBRE_STEPS below. Old rows still carry the `veg` tag; the coach
// reads it as history (lib/coach/mealText.ts).
export const MEAL_TAGS = [
  { key: 'protein', label: 'Protein' },
  { key: 'carbs', label: 'Carbs' },
  { key: 'fat', label: 'Fat' },
  { key: 'sweet', label: 'Sweet' },
  { key: 'coffee', label: 'Coffee' },
] as const;

// The macros: the only tags that enter the split (`tag_mix`), in canonical
// P → C → F order. A subset of MEAL_TAGS.
export const MEAL_MACRO_TAGS = ['protein', 'carbs', 'fat'] as const;

// Share of a meal's carbs that came from fibrous sources (veg, fruit, legumes,
// nuts) rather than starchy ones (rice, pasta, bread, potato). Quarter steps
// because nobody can read 37% off a plate. Must stay in step with the check
// constraints on meal_logs/meal_presets.carb_fibre_pct (0047).
export const MEAL_CARB_FIBRE_STEPS = [0, 25, 50, 75, 100] as const;
export const MEAL_CARB_FIBRE_LABELS: Record<(typeof MEAL_CARB_FIBRE_STEPS)[number], string> = {
  0: 'None',
  25: '¼',
  50: '½',
  75: '¾',
  100: 'All',
};

// The Home fuel chart (FuelBars.tsx). The track runs 06:00 → 24:00; a meal
// outside it is pinned to the nearer edge. Bar height is the portion
// (sizeWeight × barMaxPx). Bars closer than minGapPct of the track are nudged
// apart to sit side by side — ~13px at 320px wide, one bar plus a hairline gap.
export const MEAL_FUEL_CHART = {
  startHour: 6,
  endHour: 24,
  ticks: [6, 12, 18, 24],
  barMaxPx: 40,
  minGapPct: 4,
  // The Meals page draws the same chart once per day, thinner and shorter.
  dayRowBarMaxPx: 18,
} as const;

// Split-bar divider step, in percent. Coarse on purpose, like the fibre steps.
export const MEAL_MIX_STEP = 5;

// How many saved meals the Home rail shows before it stops; the rest are one
// tap away in the manage sheet. The rail scrolls, so this is about signal.
export const MEAL_PRESET_RAIL_LIMIT = 6;

// Saved-meal name length; must match the check on meal_presets.name (0047).
export const MEAL_PRESET_NAME_MAX = 60;

// Hunger before / after. Must stay in step with the check constraints in
// 0032_meal_logs.sql — widening this without a migration writes rejected rows.
export const MEAL_SCALE = { min: 1, max: 5 } as const;

// Draft defaults, per the product spec. Unlike most of this app, a meal draft
// arrives PREFILLED: the whole point is that a common meal is one tap plus
// Save.
export const MEAL_DEFAULTS = {
  size: 'medium',
  kind: 'meal',
  source: 'home',
  hungerBefore: 4,
  hungerAfter: 1,
  // A draft not started from a saved meal arrives with every macro ticked:
  // most meals carry all three, so unticking the absent one is one tap where
  // ticking the present ones was three. A saved meal keeps its own tags.
  tags: ['protein', 'carbs', 'fat'],
} as const;

// Photo handling. maxEdgePx/quality put a 4000px phone photo at roughly 150KB.
// maxBytes is the ceiling for the fallback path where the browser cannot decode
// the file (HEIC from the iOS library) and the original is uploaded as-is.
export const MEAL_PHOTO = {
  bucket: 'meal-photos',
  maxEdgePx: 1280,
  quality: 0.75,
  maxBytes: 5_000_000,
} as const;

// Default time is now, rounded — nobody ate at exactly 10:37.
export const MEAL_TIME_ROUND_MINUTES = 5;

// Garmin activity-type → ActivityTagKey. Garmin emits lowercase type codes
// (e.g. "running", "lap_swimming", "strength_training"); these project onto our
// five activity tags so synced sessions colour correctly across the app. The
// normalizer lowercases the incoming type and also falls back to keyword matching
// for codes not listed here (see src/lib/garmin/normalize.ts), defaulting to
// GARMIN_DEFAULT_TAG when nothing matches.
export const GARMIN_ACTIVITY_TAG_MAP: Record<string, ActivityTagKey> = {
  running: 'endurance',
  treadmill_running: 'endurance',
  trail_running: 'endurance',
  track_running: 'endurance',
  indoor_running: 'endurance',
  cycling: 'endurance',
  road_biking: 'endurance',
  mountain_biking: 'endurance',
  gravel_cycling: 'endurance',
  indoor_cycling: 'endurance',
  virtual_ride: 'endurance',
  swimming: 'endurance',
  lap_swimming: 'endurance',
  open_water_swimming: 'endurance',
  rowing: 'endurance',
  indoor_rowing: 'endurance',
  elliptical: 'endurance',
  cardio: 'endurance',
  indoor_cardio: 'endurance',
  walking: 'endurance',
  hiking: 'endurance',
  strength_training: 'strength',
  indoor_climbing: 'strength',
  bouldering: 'strength',
  yoga: 'mobility',
  pilates: 'mobility',
  stretching: 'mobility',
  mobility: 'mobility',
  breathwork: 'recovery',
  meditation: 'recovery',
  hiit: 'sport',
  soccer: 'sport',
  basketball: 'sport',
  tennis: 'sport',
  pickleball: 'sport',
};

// Tag used when a Garmin activity type is neither mapped nor keyword-matched.
export const GARMIN_DEFAULT_TAG: ActivityTagKey = 'sport';

// Movement families for stats roll-up.
export const MOVEMENT_FAMILIES = {
  squat: ['back squat', 'front squat', 'goblet squat', 'box squat'],
  hinge: ['deadlift', 'romanian deadlift', 'rdl', 'good morning', 'hip thrust'],
  press: ['bench press', 'overhead press', 'incline press', 'push press'],
  pull: ['pull-up', 'chin-up', 'row', 'lat pulldown'],
  lunge: ['lunge', 'split squat', 'step-up'],
  carry: ['farmer carry', 'suitcase carry'],
} as const;

// ---- Movement taxonomy (region / modality / plane) ------------------------
// Deliberately SEPARATE from MOVEMENT_FAMILIES above. That map is the Stats
// RPE-fingerprint roll-up, it is matched by substring in lib/stats.ts, and it
// carries known misfires on real data ("Med-Ball Throw" → pull, because
// "th-row" contains "row"). Those misfires are pinned by test on purpose:
// correcting them would change rendered Stats output for existing logs. The
// taxonomy below is the additive replacement for NEW surfaces only.
// Matching rules live in lib/movementTaxonomy.ts — same split as
// GARMIN_ACTIVITY_TAG_MAP (config) vs lib/garmin/normalize.ts (matcher).

// Eight coarse regions. Deliberately not muscle-level: much of the logged
// vocabulary is whole-region or full-body work, and a finer grain would force
// guesses (Gorilla Row vs Face Pull vs Band pull-apart all land in `back`).
// How the body map is SLICED. Minutes and scaled volume are meaningful within a
// lens and misleading across one, so the map shows a lens at a time.
//
// This exists because "volume" had quietly become a second, worse spelling of
// "minutes". `setVolume` converts duration into rep-equivalents through
// LOAD.repSeconds, which is right for a 30-second plank and wrong by orders of
// magnitude for a 105-minute run: one minute of jogging priced at roughly nine
// tenths of a working back-squat set. On real data that put endurance and
// mobility at 80% of total scaled volume, left 22 sets of back squat at 2.6%,
// and — because running, cycling and hip flows are all leg-weighted — showed
// quads ahead of the posterior chain when the athlete's own loaded work runs
// 1.5:1 the other way.
//
// Splitting by modality is the fix: within `strength` the number means load
// moved, within `cardio` it means duration. Comparing a squat to a bike ride was
// never a question the currency could answer.
//
// `isometric` sits with strength because a plank is loaded core work, not
// conditioning. `mobility` keeps its own lens rather than being dropped: a
// collapsed default with no expansion is a removed feature (CLAUDE.md).
export const BODY_LENSES = {
  strength: { label: 'Strength', modalities: ['resistance', 'plyometric', 'isometric'] },
  cardio: { label: 'Cardio', modalities: ['endurance'] },
  mobility: { label: 'Mobility', modalities: ['mobility'] },
} as const;

export const BODY_LENS_KEYS = Object.keys(BODY_LENSES) as (keyof typeof BODY_LENSES)[];

// What the map opens on: the lens where "volume" means what it claims to.
export const DEFAULT_BODY_LENS = 'strength';

export const MUSCLE_REGIONS = {
  chest: { label: 'Chest', short: 'Chest' },
  back: { label: 'Back', short: 'Back' },
  shoulders: { label: 'Shoulders', short: 'Delts' },
  arms: { label: 'Arms', short: 'Arms' },
  core: { label: 'Trunk', short: 'Core' },
  glutes: { label: 'Glutes', short: 'Glutes' },
  hamstrings: { label: 'Hamstrings', short: 'Hams' },
  quads: { label: 'Quads', short: 'Quads' },
  calves: { label: 'Calves', short: 'Calves' },
} as const;

// The 21 muscles the body map draws (docs/MUSCLE_MAP_PLAN.md, decision D1).
// Each has exactly ONE parent region, and a region's weight is the sum of its
// muscles' weights — regions stay the coach's unit (decision D6), so adding a
// muscle under the region it was already filed in moves no coach number.
export const MUSCLES = {
  pecs: { label: 'Pecs', short: 'Pecs', region: 'chest' },
  frontDelts: { label: 'Front delts', short: 'F. delts', region: 'shoulders' },
  sideDelts: { label: 'Side delts', short: 'S. delts', region: 'shoulders' },
  rearDelts: { label: 'Rear delts', short: 'R. delts', region: 'shoulders' },
  biceps: { label: 'Biceps', short: 'Biceps', region: 'arms' },
  triceps: { label: 'Triceps', short: 'Triceps', region: 'arms' },
  forearms: { label: 'Forearms', short: 'Forearms', region: 'arms' },
  traps: { label: 'Traps', short: 'Traps', region: 'back' },
  lats: { label: 'Lats', short: 'Lats', region: 'back' },
  upperBack: { label: 'Upper back', short: 'Up. back', region: 'back' },
  lowerBack: { label: 'Lower back', short: 'Lo. back', region: 'back' },
  abs: { label: 'Abs', short: 'Abs', region: 'core' },
  obliques: { label: 'Obliques', short: 'Obliques', region: 'core' },
  hipFlexors: { label: 'Hip flexors', short: 'Hip flex.', region: 'core' },
  gluteMax: { label: 'Glute max', short: 'Glute max', region: 'glutes' },
  gluteMed: { label: 'Glute med', short: 'Glute med', region: 'glutes' },
  quads: { label: 'Quads', short: 'Quads', region: 'quads' },
  adductors: { label: 'Adductors', short: 'Adductors', region: 'quads' },
  hamstrings: { label: 'Hamstrings', short: 'Hams', region: 'hamstrings' },
  calves: { label: 'Calves', short: 'Calves', region: 'calves' },
  tibialis: { label: 'Tibialis', short: 'Tibialis', region: 'calves' },
} as const satisfies Record<string, { label: string; short: string; region: keyof typeof MUSCLE_REGIONS }>;

// Region → muscle split (decision D4). Used ONLY where a weight exists at region
// level and nothing finer: a stored region-only override, and any profile not
// yet re-authored in muscles. Muscles filled from here render as ESTIMATED.
// Each entry sums to 1 and names only that region's own muscles (asserted).
export const MUSCLE_DEFAULT_SPLIT: Record<RegionKey, MuscleWeights> = {
  chest: { pecs: 1 },
  shoulders: { frontDelts: 0.4, sideDelts: 0.35, rearDelts: 0.25 },
  arms: { biceps: 0.4, triceps: 0.4, forearms: 0.2 },
  back: { lats: 0.4, upperBack: 0.25, traps: 0.2, lowerBack: 0.15 },
  core: { abs: 0.5, obliques: 0.35, hipFlexors: 0.15 },
  glutes: { gluteMax: 0.8, gluteMed: 0.2 },
  quads: { quads: 0.9, adductors: 0.1 },
  hamstrings: { hamstrings: 1 },
  calves: { calves: 0.85, tibialis: 0.15 },
};

// How the work was performed. `mobility` and `isometric` are separate from
// `resistance` because ~9 logged entries are pure prep/stretch work and would
// otherwise inflate resistance and skew the load metric; and because Pallof
// Press (the canonical anti-rotation movement) filed under "mobility" would
// bury the rotary axis.
export const MOVEMENT_MODALITIES = {
  resistance: { label: 'Resistance' },
  endurance: { label: 'Endurance' },
  plyometric: { label: 'Plyometric' },
  isometric: { label: 'Isometric' },
  mobility: { label: 'Mobility' },
} as const;

// Anatomical planes. Rotation is NOT a fourth plane — see ROTARY_ROLES.
export const MOVEMENT_PLANES = {
  sagittal: { label: 'Sagittal' },
  frontal: { label: 'Frontal' },
  transverse: { label: 'Transverse' },
} as const;

// Rotary role is orthogonal to plane, not a member of it. Landmine Twist
// (produces transverse torque) and Pallof Press (resists it) are BOTH
// transverse-plane; collapsing the five into one enum would make them mutually
// exclusive with "transverse" and destroy the distinction.
export const ROTARY_ROLES = {
  rotational: { label: 'Rotational' },
  antiRotational: { label: 'Anti-rotational' },
} as const;

// Range of motion, as an estimated path length per rep for a ~175cm lifter.
//
// WHY A RATIO AND NOT KG·M. True work — load × distance — reads zero for every
// isometric: a Side Plank has load and duration and no displacement at all.
// That is the same hole that stopped tonnage being a currency, so displacement
// is applied as a DIMENSIONLESS FACTOR (`metres ÷ referenceM`) on top of scaled
// volume. Nothing can zero out, and the readout stays the relative index it
// already claims to be rather than a unit the model cannot honour (it ignores
// the eccentric, path curvature and the limb's own mass).
//
// A movement with no `rom` on its profile scores 1.0. Absence is neutral, never
// a penalty — the same rule RPE follows in VOLUME below.
//
// HEIGHT IS DELIBERATELY NOT APPLIED. It is one global scalar per lifter, so it
// cancels out of a dimensionless factor exactly as it cancels out of every
// score measured against that lifter's own history. It would only mean
// something if this were reported in absolute metres.
export const ROM = {
  // A typical compound bar path — bench, row, overhead press. The denominator.
  referenceM: 0.45,
  // Load travel per rep, in metres. Estimates, and reviewable as estimates:
  // change one and every movement built on it moves together.
  squat: 0.55,
  hinge: 0.45,
  lunge: 0.45,
  kneeIsolation: 0.35,
  hipIsolation: 0.35,
  calf: 0.12,
  pushHorizontal: 0.42,
  pushVertical: 0.55,
  dip: 0.4,
  pullVertical: 0.6,
  pullHorizontal: 0.4,
  deltIsolation: 0.5,
  armIsolation: 0.35,
  prehab: 0.3,
  coreDynamic: 0.3,
  jump: 0.55,
  // A rope skip clears the floor by a few centimetres. Without an estimate it
  // inherited the reference bar path and priced 100 double-unders as 100 near-
  // squats, which is the exact failure `rom` exists to prevent.
  skip: 0.05,
  // Chest to the floor, stand, jump: a long path, and the reason a burpee is
  // not a push-up.
  burpee: 0.7,
  // Squat depth, then the ball travels on up to the target.
  wallBall: 0.9,
} as const;

// Working-minutes model (lib/bodyLoad.ts). Tonnage is deliberately not the
// primary currency: weight × reps is zero for Ski-Erg, Box Jump and Side Plank.
// Session-clock allocation (`summarizeBodyLoad` in lib/bodyLoad.ts).
//
// THE UNIT PROBLEM THIS SOLVES. `setMinutes` prices a resistance set at its
// time under tension — reps x LOAD.repSeconds — while an endurance block is
// logged as its real duration. A 5x5 back squat therefore scored 1.25 minutes
// against a 90-minute run's 90, and the modality mix read 51% endurance for an
// athlete whose training is mostly resistance. The two numbers were never in
// the same unit.
//
// THE FIX IS NOT A PER-MODALITY MULTIPLIER — that is the coefficient nobody can
// defend when the chart looks wrong, and the taxonomy skill forbids it. It is
// to spend a quantity that was already measured: the session's own wall clock.
// Every session distributes `total_seconds` across the modalities it contains,
// so a 60-minute lift contributes 60 minutes and a 60-minute ride contributes
// 60, whatever the logger recorded inside them.
//
// Blocks that are NOT the session's main work claim an explicit share first,
// and the remainder goes to whatever the session mostly was:
//
//   mobilitySetMinutes    a warmup/cooldown set with no logged duration. 30s.
//   enduranceSetMinutes   a conditioning set with no logged duration. 1 min —
//                         which also covers circuits, because each movement in
//                         a circuit is its own LogItem with its own sets.
//
// A set that logged real time always overrules the stand-in.
//
// FLOORS are a guard, not a tuning knob. Measured over 48 real sessions the
// lowest remainder on a strength-tagged session was 76% and the lowest on a
// hyrox one 79%, so neither floor fired. They exist so a session stuffed with
// conditioning cannot claim away the lifting it was mostly made of.
export const SESSION_CLOCK = {
  // Below this the clock is not a measurement. Real data holds sessions at 0s
  // and 203s carrying 13-20 completed sets: the timer was not running, the work
  // was. Those fall back to working minutes rather than being discarded —
  // discarding them would delete real training to fix a clock problem.
  minPlausibleMinutes: 5,
  // Sections that are, by definition, not the session's main work. They claim
  // their share off the clock; the remainder belongs to whatever is left.
  claimSections: ['warmup', 'cooldown', 'conditioning'],
  mobilitySetMinutes: 0.5,
  enduranceSetMinutes: 1,
  // Rest is part of what a set costs the session clock, and is the better key
  // for spreading the remainder across items. Absent on ~44% of logged items,
  // so it needs the same default the logger writes.
  restFallbackSeconds: TIMERS.defaultRestSeconds,
  resistanceFloor: 0.5,
  // Hyrox and CrossFit are genuinely half conditioning, so their resistance
  // work is allowed to claim less of the session before the guard trips.
  mixedFloor: 0.25,
  mixedTags: ['hyrox', 'crossfit'],
  // Which modality owns the remainder when the movements themselves cannot say.
  // A TIEBREAK ONLY: the classifier wins wherever it has an answer, because a
  // tag is what the session was called and the taxonomy is what was performed.
  // Two of five mobility-tagged sessions in real data are mostly dips, carries
  // and band work — a tag-first rule would file all of it under mobility.
  tagModality: {
    strength: 'resistance',
    endurance: 'endurance',
    sport: 'endurance',
    mobility: 'mobility',
    recovery: 'mobility',
  },
} as const;

// How long a set takes — the owner's numbers (2026-11-17, set in the Time &
// Effort Model page). No set is timed: the session clock is the measurement,
// and these only decide how it is DIVIDED — between movements (the body map's
// minutes, Stats) and between strength and hypertrophy (Review's goal chart).
//   work  = reps x sides x (repSeconds + pause + tempo) x intent x effort
//   clock = setupSeconds + work + rest
// `kinds` is read off the movement's profile in lib/setTime.ts. The two share
// cutoffs (`isolationTopShare`, `coreShare`) are this file's, not the owner's.
// (t) is only a flag in the log, never digits, so tempo adds a flat amount.
export const SET_TIME = {
  kinds: {
    lower: { label: 'Compound lower', repSeconds: 4, setupSeconds: 20 },
    upper: { label: 'Compound upper', repSeconds: 3, setupSeconds: 15 },
    isolation: { label: 'Isolation', repSeconds: 2.5, setupSeconds: 5 },
    core: { label: 'Core', repSeconds: 2.5, setupSeconds: 5 },
    ballistic: { label: 'Ballistic', repSeconds: 1.5, setupSeconds: 10 },
  },
  sideSwitchSeconds: 5,
  pauseSecondsPerRep: 2,
  tempoSecondsPerRep: 3,
  intent: { strength: 1.25, hypertrophy: 1, conditioning: 0.75 },
  nearFailureRpe: 8.5,
  nearFailureFactor: 1.15,
  isolationTopShare: 0.85,
  coreShare: 0.5,
} as const;

// How hard endurance minutes were — the owner's numbers (2026-11-17, Time &
// Effort Model page). Endurance time on Review's goal chart stays in MINUTES,
// split Light / Hard, so every goal is still measured in one unit.
//   intensity = RPE the athlete rated, else (activities only) RPE inferred from
//   heart rate, else the default for the kind of work below.
// A conditioning block INSIDE a training session is endurance whatever its
// movements, and is already warm. An activity (tennis, a run) is routed by its
// movement and gets `warmupMinutes` of light time before its intensity counts.
// `hrZones` is % of heart-rate reserve, (avg - resting) / (peak - resting),
// with peak the athlete's highest logged (ALL_OUT_HR). The edges are this
// app's convention, not a claim: the pack defines zone 2 by talk test, not bpm.
export const ENDURANCE_INTENSITY = {
  defaults: { sport: 7.5, steady: 6, intervals: 9, circuit: 9 },
  hardFromRpe: 8,
  warmupMinutes: 10,
  hrZones: [
    { zone: 5, fromReserve: 0.9, rpe: 9.5 },
    { zone: 4, fromReserve: 0.8, rpe: 8.5 },
    { zone: 3, fromReserve: 0.7, rpe: 7 },
    { zone: 2, fromReserve: 0.6, rpe: 6 },
    { zone: 1, fromReserve: 0, rpe: 5 },
  ],
  // Activity Finish: ask when logged effort and heart rate disagree by this much.
  mismatchRpe: 1.5,
} as const;

export const LOAD = {
  repSeconds: 3,
  metersPerMinute: 150,
  // An erg piece logged in calories, as time. Calibrated, not chosen: one
  // athlete's ski-erg sets logged both ways averaged 13 cal and 33 s, which is
  // ~2.5 s a calorie at the intensity intervals are done at. Without it a
  // calorie-logged set fell through to `fallbackSetMinutes` for its minutes
  // and to ONE rep-equivalent for its volume — the same 30 s on the same
  // machine priced ~10x apart depending on which box the logger filled.
  secondsPerCalorie: 2.5,
  fallbackSetMinutes: 0.5,
} as const;

// Scaled training volume (`setVolume` in lib/bodyLoad.ts), the currency of the
// radar's strength and power axes. Volume is `load × repEquivalents` adjusted by
// what the logger actually recorded about the set.
//
// Time and distance convert into rep-equivalents through LOAD.repSeconds and
// LOAD.metersPerMinute — the same constants `setMinutes` uses — so a plank, a
// carry and a set of squats stay commensurable the way they already do on the
// body map.
// When one movement counts as having done another, for plan adherence.
// See `lib/movementSimilarity.ts` for why region cosine and not MOVEMENT_FAMILIES.
export const SIMILARITY = {
  // Region-profile cosine at or above which a substitution counts as minor.
  //
  // CALIBRATED, not chosen. Over the classifier, the swaps a lifter calls minor
  // land at 0.95-1.00 (Pull-up → Lat Pulldown 1.000, DB → BB Bench 1.000,
  // Incline → Flat Press 1.000, Back Squat → Front Squat 0.952, Walking Lunge →
  // Bulgarian Split Squat 0.995) and the ones they do not land at 0.17-0.42
  // (Bench → Overhead Press 0.421, Back Squat → RDL 0.330, Row → Med-Ball Throw
  // 0.169). Nothing measured falls between 0.43 and 0.95, so this sits in an
  // empty band with half a point of margin on each side — moving it anywhere
  // inside that gap changes no verdict. The pairs are pinned in
  // movementSimilarity.test.ts, which is what would catch a taxonomy edit
  // closing the gap.
  minRegionCosine: 0.85,
} as const;

export const VOLUME = {
  // Kg-equivalent for one unweighted rep (box jump, push-up, plank second) when
  // the owner's bodyweight is unknown. A UNIT CONVERSION, not a norm: it says
  // nothing about any person, and because every axis is scored against the
  // user's own history its absolute value cancels out. It only sets how
  // weighted and unweighted work trade off.
  unweightedRepKg: 40,
  // With a bodyweight on `user_stats`, an unweighted rep costs this fraction of
  // the lifter's own mass instead. Deliberately ONE global number rather than a
  // per-movement leverage table: a pull-up and a push-up load different
  // fractions, but pricing that difference needs a constant for every movement
  // in the vocabulary, for an effect that is second-order against getting the
  // mass right at all.
  bodyweightFraction: 0.65,
  // A paused rep is more time under tension than a touch-and-go one.
  pauseFactor: 1.2,
  // Per point of RPE above/below RPE.default. Near-failure work is a larger
  // stimulus at equal tonnage. Sets with no logged RPE score 1.0 — absence must
  // never be a penalty, or the axis rewards the habit of logging RPE rather
  // than the training.
  rpePerPoint: 0.05,
  rpeFactorRange: [0.85, 1.2] as [number, number],
  // Strength weights each set by load relative to that movement's own best e1RM.
  // `refIntensity` is the fraction of 1RM that scores 1.0; without this, pure
  // tonnage would make a peaking block read as a strength *drop* (5×10 @ 60kg
  // beats 5×3 @ 140kg on volume alone).
  refIntensity: 0.7,
  intensityFactorRange: [0.6, 1.5] as [number, number],
  // Power favours low-rep sets: real explosive work is 3–6 reps, and plain
  // volume would let 20 sloppy box jumps outrank 6 sharp ones.
  explosiveRefReps: 5,
  explosiveFactorRange: [0.4, 1.5] as [number, number],
} as const;

// Work done (lib/work.ts), the currency of the Stats screen.
//
// WORK = FORCE x DISPLACEMENT. That is the whole model, and the two factors are
// already in the taxonomy: `forceFactor`/`bwLoad` is the force term, `rom` is
// the displacement term. They are not double counting -- they are the two
// halves of one product, and the output is kg.m ("this much weight, this far").
//
// DELIBERATELY NOT `setVolume`. That function prices STIMULUS: it multiplies in
// RPE and load-relative-to-e1RM, neither of which is work performed, and it
// converts time and distance into rep-equivalents through one global pace. The
// pace constant is what made the same sled push score 4.5x differently
// depending on whether the logger filled the distance box or the time box.
//
// TIME IS NOT A WORK UNIT and is excluded from both lanes. A minute says
// nothing about how much was moved; reps and distance say it directly. An
// isometric therefore scores zero work here and keeps its minutes on the body
// map, which is the honest split rather than an invented displacement.
//
// TWO LANES, never summed for display:
//   resistance  reps  -> force x romMetres x reps x side x tempo
//   cardio      distance or calories -> force x metres x horizFactor
// ...in `addSetWork`. The Stats cardio LANE no longer reads kg.m at all: it is
// conditioning load, working minutes x RPE (lib/conditioningLoad.ts), because
// kg.m made a sled dwarf a ski interval of the same effort. The cardio formula
// above still prices distance work booked to the LIFTING lane (a carry in an
// accessory block).
// A run and a bench press are both kg.m, but an 8km run would swamp a strength
// week in a single total, so Stats reports them side by side.
export const WORK = {
  // Load travel per rep when a movement carries no `rom` estimate. The
  // reference compound bar path, so an unestimated movement is priced as a
  // typical one -- absence is never a penalty (the rule `bwLoad` follows).
  defaultRomM: ROM.referenceM,
  // How many vertical metres one HORIZONTAL metre costs. Lifting 1kg through
  // 1m is ~9.8 J; carrying 1kg through 1m of level locomotion is ~1 J, so a
  // running metre is worth about a tenth of a lifting metre. Per-movement
  // overrides live in HORIZ_FACTOR (lib/movementTaxonomy.ts): a sled metre is
  // worth ~5 running metres because friction eats a large share of the load.
  defaultHorizFactor: 0.1,
  // Equivalent metres per calorie, for erg work scored in calories. Rowing is
  // the ballpark the others are calibrated against; per-machine overrides live
  // in CAL_METRES.
  defaultCalMetres: 15,
  // Bodyweight to assume when `user_stats` has none. Derived from the same two
  // constants `unweightedRepKg` falls back through, so the two models disagree
  // about nothing when the row is missing.
  fallbackBodyWeightKg: VOLUME.unweightedRepKg / VOLUME.bodyweightFraction,
  // Which LANE a set's work lands in follows the BLOCK it was logged in, not
  // its metric: a snatch in a conditioning block is conditioning, a farmer
  // carry in an accessory block is lifting. The metric still picks the FORMULA
  // (reps or distance). Warm-up and cooldown are not in either list: they only
  // count at all for a session that is nothing but prep, and then the metric
  // decides, as it always did.
  liftingSections: ['primary', 'secondary', 'accessory'],
  cardioSections: ['conditioning'],
} as const;

// Endurance blends aerobic work, dense strength work and heart-rate spread
// (lib/aspects.ts). Dense strength work is conditioning by any reasonable
// reading, and hr_max − hr_avg is the interval signature that separates a
// threshold session from steady state at the same average HR.
export const ENDURANCE = {
  // Rest below this reads as conditioning-style density.
  denseRestSeconds: 90,
  // How much a fully dense minute of resistance work counts against an aerobic
  // minute. Raising this turns endurance into a strength proxy — the single
  // most consequential constant here.
  densityWeight: 0.6,
  // Multiplier on the HR-spread term when the session logged a conditioning
  // block, where a wide spread is most clearly interval work. Unchanged in v5 —
  // what v5 changed is what the spread is scaled BY (endurance minutes rather
  // than the whole session's wall clock), not this weighting between sessions
  // that already carry endurance minutes.
  conditioningBoost: 1.5,
} as const;

// Mobile-PWA touch model tunables (SPEC §9 cross-cutting).
// The consistency grid's bars (lib/work.ts). Each lane of a session is
// scored against that tag's `referencePercentile` session of the same lane, all
// time — "full" means better than 90% of your own sessions with that tag. A lane
// with fewer than `minSessions` sessions draws dotted ("building baseline")
// instead of a fill that would mean nothing: against 2 sessions, everything is
// big.
//
// `groups` widens the comparison where tags do the same kind of work, per lane.
// Lifting: Hyrox and Crossfit lift alike (3-6.5k kg.m a session) and both well
// below a strength day (median 5.4k, 90th 7.7k), so they share a group and
// strength keeps its own — pooled with strength, every Hyrox day would read as
// a light strength day. Conditioning: the three use the same tools (sled,
// carries, ergs) and land in the same range, so they share one group, which
// also means 13 sessions set the reference instead of 2-7. A tag not listed is
// its own group; endurance stays out on purpose (rides and runs are 25-68k).
export const CONSISTENCY = {
  referencePercentile: 0.9,
  minSessions: 5,
  groups: {
    resistance: { hyrox: 'hyrox+crossfit', crossfit: 'hyrox+crossfit' },
    cardio: { strength: 'gym-conditioning', hyrox: 'gym-conditioning', crossfit: 'gym-conditioning' },
  } as Record<'resistance' | 'cardio', Record<string, string>>,
} as const;

// The tap/hover detail on Stats. It wraps rather than running off-screen: a
// single nowrap line centred on the finger clipped on the grid's last column.
// `holdMs` is how long it stays after a tap — long enough to read two lines.
export const TOOLTIP = {
  maxWidthPx: 240,
  edgePx: 8,
  holdMs: 4000,
} as const;

// The date range shown above a history chart while it is scrolled sideways
// (ui/HistoryScroller.tsx). It fades out `noteHoldMs` after the last scroll.
export const HISTORY_SCROLL = {
  noteHoldMs: 2000,
} as const;

export const TOUCH = {
  longPressMs: 450,
  minTargetPx: 44,
  minInputPx: 16,
  scrubSensitivity: 0.5,
  hapticsEnabled: true,
} as const;

// Notation glossary.
export const NOTATIONS = {
  '(p)': 'paused rep',
  '(t)': 'tempo',
  '(v)': 'variation',
  '+5%': 'add 5% to last',
  '/side': 'per side',
  '→': 'then / superset into',
} as const;

// What a `(v)` variation changes, picked under the [v] notation. Annotation
// only: a kind is written ALONGSIDE `(v)`, never instead of it, so every
// reader that keeps variations apart keeps reading `(v)` and none of these is
// ever priced. A variation that trains different muscles (heel-elevated squat,
// machine-assisted pull-up) is a different movement — rename it instead, so the
// taxonomy classifies it.
export const VARIATION_KINDS = {
  '(v:rom-)': { label: 'ROM−', desc: 'shorter range — partial, box, pins' },
  '(v:rom+)': { label: 'ROM+', desc: 'longer range — deficit, elevated' },
  '(v:assist)': { label: 'Assisted', desc: 'band assisted' },
  '(v:unstable)': { label: 'Unstable', desc: 'unstable surface or stance' },
} as const;

// e1RM estimate uses Brzycki (see src/lib/e1rm.ts).
export const E1RM = { formula: 'brzycki' } as const;

// Set prefill. The Logger seeds a movement's sets from the last time it was
// performed; these bound how that reference is chosen and re-priced.
//   `roundKg`     — prefilled loads round DOWN to this increment (plates).
//   `maxRefReps`  — above this, Brzycki is too unreliable to re-price a load,
//                   so the reference weight is copied across unchanged.
// Deload weeks are excluded from the reference outright (see lastPerformance):
// a deload's reduced load is not the base the next hard week builds on.
export const PREFILL = { roundKg: 2.5, maxRefReps: 12 } as const;

// Comparing one session of a lift with another when the sets were not the same
// kind of set (the review page's staple lifts). A PRODUCT estimate, not a cited
// claim — keep it conservative, because over-crediting a harder variant hides
// exactly the stall the comparison exists to catch.
//   `pauseTempo`       — a (p) or (t) set counts as this much heavier. The
//                        athlete's own estimate was 10–15%; this is its floor.
//                        Deliberately NOT VOLUME.pauseFactor: that one prices
//                        time under tension, this one prices load.
//   `maxEffectiveReps` — reps plus reps-in-reserve above this are too many for
//                        Brzycki to say anything; the set is not estimated.
//                        Higher than PREFILL.maxRefReps (12) because this only
//                        compares two sets by ratio, but not much higher: on
//                        real logs a 20 cap read 25×12 → 30×20 calf raises as
//                        +61%, because the formula runs away past ~15.
//   `maxRir`           — reps-in-reserve credited to one set, at most. Self-rated
//                        RPE is accurate near failure and drifts far from it,
//                        and one optimistic @6.5 on the first session read every
//                        later rep gain as a drop. A cap, not a cutoff at RPE 8:
//                        crediting @8 and nothing at @7 tilts a comparison the
//                        moment its ends sit either side of the line.
// A (v) variation is never priced: some variations are easier at the same load
// (heel-elevated, machine), so it is compared only with itself.
export const LOAD_EQUIVALENCE = { pauseTempo: 1.1, maxEffectiveReps: 15, maxRir: 2 } as const;

// Fitness-profile radar axes (Stats spider chart). All six derive from logged
// data (lib/aspects.ts); a recent check-in overrides any of them. There is no
// `auto` flag any more — power and mobility used to carry `auto: false` and so
// only moved when the user opened the check-in, which is exactly the staleness
// the taxonomy-driven derivation removed.
// `unit` labels the RAW metric (AspectMetrics in lib/types.ts), which the chart
// prints verbatim on any axis it cannot yet score. An unlabelled 112 is
// meaningless; "112 kg" is a real measurement the user can act on.
export const FITNESS_ASPECTS = [
  { key: 'strength', label: 'Strength', unit: 'load/wk' },
  { key: 'endurance', label: 'Endurance', unit: 'min/wk' },
  { key: 'power', label: 'Power', unit: 'load/wk' },
  { key: 'mobility', label: 'Mobility', unit: 'min/wk' },
  { key: 'consistency', label: 'Consistency', unit: 'days/wk' },
  { key: 'recovery', label: 'Recovery', unit: 'index' },
] as const;

export const ASPECT_SCALE = { min: 1, max: 10 } as const;

// The one period selector shared by Body and Stats, so choosing "12W" on one
// tab is still "12W" on the other. Saved per device (lib/periodPrefs.ts).
// Never hardcode these day counts in a component.
export const TRAINING_PERIODS = [
  { key: '4w', label: '4W', days: 28 },
  { key: '6w', label: '6W', days: 42 },
  { key: '8w', label: '8W', days: 56 },
  { key: '12w', label: '12W', days: 84 },
  { key: '6m', label: '6M', days: 182 },
] as const;

export type TrainingPeriodKey = (typeof TRAINING_PERIODS)[number]['key'];

export const DEFAULT_PERIOD: TrainingPeriodKey = '8w';

// The radar's measurement window IS the page's training period
// (TRAINING_PERIODS above): one picker at the top of Stats sets the tiles, the
// grid, the mix bar, top lifts and the radar together, and carries to Body.
// The window is still the radar's responsiveness control: one session is
// ~1/12th of a 4W window and ~1/75th of a 6M one, so the short window is what
// makes a single workout visibly move the shape. The *displayed* value has
// always rolled daily — what felt unresponsive was the window length, not how
// often anything recomputed.
//
// Each length keeps its OWN baseline series (aspect_snapshots.window_days).
// Scoring a 28-day reading against a distribution of 60-day readings would
// silently skew every axis. Every period is backfilled and maintained
// whichever is selected (useAspectProfile), so adding a length costs a
// cold-start rebuild of ASPECT_BACKFILL_WEEKS snapshots for it, once — which is
// what happened to 42/56/84/182 when these replaced 28/45/60/90. Rows stored
// under the retired 45/60/90 lengths are never read into a baseline (baselines
// filter on window_days) and are simply left in place.

// The basis of the Stats log fetch: the LONGEST period plus the block before
// it, so every period (and its comparison) is covered by one read and
// switching never refetches. The legend dates and the query bounds must move
// together.
export const ASPECT_READ_DAYS = Math.max(...TRAINING_PERIODS.map((p) => p.days));

// The window aspects.ts assumes when a caller names none. The default
// period's length, so a bare call measures what Stats shows on arrival.
export const ASPECT_WINDOW_DAYS: number =
  TRAINING_PERIODS.find((p) => p.key === DEFAULT_PERIOD)!.days;

// How far back the radar reads its baseline, in WEEKLY snapshots
// (aspect_snapshots). Scores are RELATIVE: an axis is placed against the
// distribution of your own past values for that same metric, so the midpoint
// means "typical for you" and the polygon can always move.
//
// Weekly, not monthly: the rolling metric barely moves day to day, so weekly
// captures effectively all of its variation — and it means a real baseline
// arrives after ~4 weeks instead of ~4 months, which is what let the invented
// reference values be deleted outright rather than merely deprecated.
export const ASPECT_BASELINE_WEEKS = 52;

// How many weeks a cold start reconstructs in one pass. Smaller than
// ASPECT_BASELINE_WEEKS on purpose: reading a year of snapshots is ~52 tiny
// rows, but *building* one needs the logs underneath it, and each week drags
// another window of LogDocument JSONB into the fetch. A quarter clears
// ASPECT_MIN_BASELINE immediately and the span thickens a week at a time.
export const ASPECT_BACKFILL_WEEKS = 12;

// Below this many baseline samples there is nothing to be relative TO, so the
// axis is reported UNSCORED and the chart shows its raw measurement instead.
// There is deliberately no absolute fallback: inventing a reference value and
// calling the midpoint "typical for you" was a claim the data could not support.
export const ASPECT_MIN_BASELINE = 4;

// Above ASPECT_MIN_BASELINE but below this, an axis is scored yet the baseline
// is thin — reported as low confidence and drawn with a hollow vertex, so it
// cannot be read with the same authority as a settled one.
//
// MUST stay comfortably above ASPECT_BACKFILL_WEEKS. Set equal to it, every
// successful backfill lands exactly on "settled" and the hollow state becomes
// unreachable — the distinction renders as dead code, which a probe across four
// baseline depths caught returning `hollow 0` every time. Half a year of weekly
// samples is the point at which a median is worth trusting without a caveat.
export const ASPECT_GOOD_BASELINE = 26;

// Beyond this many robust z-scores from the baseline median, an axis is scored
// but reported LOW CONFIDENCE — the baseline is thick enough to use and still
// contains nothing resembling the current value.
//
// Why it is needed at all: sample COUNT and sample SPREAD are different things.
// An athlete who logged no cardio for two months has an endurance baseline of
// near-identical near-zero values; its MAD is a fraction of a unit, so the first
// real ride lands tens of z-scores out and the logistic rounds to a flat 10.0
// for weeks. ASPECT_MIN_BASELINE cannot catch that — the samples are all there.
//
// 8 is chosen from the scale's own geometry rather than picked: z ≈ 4.3 already
// prints 9.5 and z ≈ 6.9 prints 9.9, so anything past 8 is deep in the asymptote
// where the score has stopped carrying information and is only reporting "off
// the top of your history".
export const ASPECT_MAX_Z = 8;

// Which definition of computeAspectMetrics is current. Stored on every snapshot
// so a row written under an older definition can never enter a baseline: the
// median of two different definitions of "strength" describes neither, and the
// chart gives no sign that it happened.
//
// BUMP THIS whenever computeAspectMetrics changes what a metric means, and add a
// migration deleting rows below the new value (0019 is the template).
//   1 — e1RM-based strength, plyometric minutes for power, aerobic-only endurance
//   2 — scaled training volume for strength/power, three-component endurance
//   3 — unweighted work priced against the owner's bodyweight; HR ceiling from age
//   4 — volume scaled by each movement's range of motion (ROM)
//   5 — HR spread scaled by a session's ENDURANCE minutes rather than its whole
//   6 — load is ADDITIVE: a movement's own bodyweight share (MovementProfile
//       .bwLoad) plus the external weight, so a loaded set can never price below
//       the same movement unloaded. Also treats a 0 weight as bodyweight rather
//       than as zero work.
//       wall clock, ending the channel by which resistance training scored as
//       endurance
//   7 — range-of-motion estimates added for the rope skips, burpees and wall
//       balls that had none, which moves `romFactor` off its neutral 1.0 for
//       them and so moves the strength and power axes. The skips are the big
//       mover: unestimated, 100 double-unders priced as 100 near-squats.
export const ASPECT_METRICS_VERSION = 7;

// Softness of the logistic that maps a robust z-score onto ASPECT_SCALE: ±1.5
// lands roughly ±2.2 points. The logistic is asymptotic, so scores approach 1
// and 10 without ever pinning to them.
export const ASPECT_SOFTNESS = { z: 1.5 } as const;

// Heart-rate model for the endurance axis. `maxFallback` stands in for an
// observed hr_max when a user has never logged one — there is no age field, so
// 220−age is not available. `defaultIntensity` is what an aerobic session with
// no hr_avg is assumed to have been worth.
export const HR = { maxFallback: 190, defaultIntensity: 0.65 } as const;

// The session-shape bar in the session lists (lib/sessionShape.ts). Width is a
// block's share of the session's completed sets; height compares that block
// with the same block across sessions carrying the same first tag.
//
// referencePercentile: 90, not the max — one outlier day would flatten every
//   other bar. 98 was tried on paper: below ~50 sessions per tag it IS the max.
// minHeight: floor so a small block stays visible next to a large one.
// hrTags: sessions whose height is heart-rate effort instead of set counts —
//   the athlete's call; their set counts mean nothing (one "Football" set).
// hrWeights: average dominates; a higher max is a slight bonus.
// hrFloorOfMax: heart rate never starts at zero, so height is measured from
//   this fraction of the highest recorded hr_max. At 0.5 every bar bunched
//   between ~75% and 100% height on sample data.
export const SESSION_SHAPE = {
  referencePercentile: 90,
  minHeight: 0.22,
  hrTags: ['sport', 'endurance'],
  hrWeights: { avg: 0.85, max: 0.15 },
  hrFloorOfMax: 0.65,
} as const;

// Acute:chronic workload ratio, the training-stress term in the recovery axis.
// Ratios inside the sweet spot cost nothing; the penalty ramps in above it and
// is fully applied `penaltySpan` beyond. Standard sports-science bounds.
export const ACWR = { acuteDays: 7, chronicDays: 28, sweetMax: 1.3, penaltySpan: 0.7 } as const;

// The vibe check is optional, so recovery needs a prior for sessions that carry
// no rating. 0.5 is deliberately neutral: assuming the best would make recovery
// collapse the day a user starts rating honestly.
export const RECOVERY = { neutralVibe: 0.5 } as const;

// Where the vibe check's soreness sits, so it can be traced to a session.
// Same-day sessions are excluded: the vibe check opens a session, and the
// order of two logs on one date is not recorded.
export const SORE_AREAS = {
  upper: { label: 'Upper', coarse: true, regions: ['chest', 'back', 'shoulders', 'arms'] },
  lower: { label: 'Lower', coarse: true, regions: ['glutes', 'hamstrings', 'quads', 'calves'] },
  core: { label: 'Core', coarse: true, regions: ['core'] },
  full: { label: 'Full', coarse: true, regions: Object.keys(MUSCLE_REGIONS) },
  chest: { label: 'Chest', coarse: false, regions: ['chest'] },
  upperBack: { label: 'Up back', coarse: false, regions: ['back'] },
  lowerBack: { label: 'Low back', coarse: false, regions: ['glutes', 'hamstrings', 'core'] },
  arms: { label: 'Arms', coarse: false, regions: ['arms'] },
  glutes: { label: 'Glutes', coarse: false, regions: ['glutes'] },
  hamstrings: { label: 'Hams', coarse: false, regions: ['hamstrings'] },
  quads: { label: 'Quads', coarse: false, regions: ['quads'] },
  calves: { label: 'Calves', coarse: false, regions: ['calves'] },
} as const satisfies Record<string, { label: string; coarse: boolean; regions: readonly string[] }>;

export const SORENESS = {
  // Soreness at or above this asks where. 1 is "not sore".
  askAreaFrom: 2,
  // Calendar days between the session that caused it and the one reporting it.
  // Days 1-2 weigh the same because they are the cited peak window — the coach
  // claim `recovery.domsPeak`, Galpin's 24-48h, pinned to these keys by test.
  // Days 3-4 are an UNCITED tail: the source names no time for soreness to
  // clear, so the session page still looks there, and the coach (which reads
  // the window from the claim, not from here) reports a tail match as outside
  // the peak rather than as the cause.
  lagWeights: { 1: 1, 2: 1, 3: 0.5, 4: 0.25 } as Record<number, number>,
  maxLagDays: 4,
  // A session is named as a contributor when it put at least this share of the
  // leading session's load on the sore area. An app choice, not a claim.
  contributorShare: 0.5,
  // The coach explains only a report this recent; an older one has moved on.
  reportFreshDays: 7,
  // Soreness from here up is a coach finding; below it, one line on the next
  // session card. Not a second threshold: it is the 1-5 score the claim
  // `recovery.sorenessCeiling` lands on, pinned to it by test.
  findingFrom: 4,
} as const;

export const appConfig = {
  units: UNITS,
  blocks: BLOCKS,
  sections: SECTIONS,
  sectionAliases: SECTION_ALIASES,
  metrics: METRICS,
  rpe: RPE,
  timers: TIMERS,
  subroutine: SUBROUTINE,
  activityTags: ACTIVITY_TAGS,
  activityTypes: ACTIVITY_TYPES,
  garminActivityTagMap: GARMIN_ACTIVITY_TAG_MAP,
  garminDefaultTag: GARMIN_DEFAULT_TAG,
  movementFamilies: MOVEMENT_FAMILIES,
  muscleRegions: MUSCLE_REGIONS,
  movementModalities: MOVEMENT_MODALITIES,
  movementPlanes: MOVEMENT_PLANES,
  rotaryRoles: ROTARY_ROLES,
  rom: ROM,
  genders: GENDERS,
  disciplines: DISCIPLINES,
  bodyTypes: BODY_TYPES,
  load: LOAD,
  touch: TOUCH,
  notations: NOTATIONS,
  e1rm: E1RM,
  prefill: PREFILL,
  mealSizes: MEAL_SIZES,
  mealKinds: MEAL_KINDS,
  mealSources: MEAL_SOURCES,
  mealTags: MEAL_TAGS,
  mealScale: MEAL_SCALE,
  mealDefaults: MEAL_DEFAULTS,
  mealPhoto: MEAL_PHOTO,
} as const;

export type MetricKey = keyof typeof METRICS;
export type BodyLensKey = keyof typeof BODY_LENSES;
export type PrimaryMetricKey = (typeof PRIMARY_METRICS)[number];
export type SectionKey = (typeof SECTIONS)[number];
export type BlockKey = keyof typeof BLOCKS;
export type ActivityTagKey = keyof typeof ACTIVITY_TAGS;
export type AspectKey = (typeof FITNESS_ASPECTS)[number]['key'];
export type RegionKey = keyof typeof MUSCLE_REGIONS;
export type MuscleKey = keyof typeof MUSCLES;
export type SoreAreaKey = keyof typeof SORE_AREAS;
export type ModalityKey = keyof typeof MOVEMENT_MODALITIES;
export type PlaneKey = keyof typeof MOVEMENT_PLANES;
export type RotaryRole = keyof typeof ROTARY_ROLES;
export type GenderKey = keyof typeof GENDERS;
export type GoalKey = keyof typeof GOALS;
export type ExperienceKey = keyof typeof EXPERIENCE_LEVELS;
export type EquipmentKey = (typeof EQUIPMENT)[number]['key'];
export type DisciplineKey = (typeof DISCIPLINES)[number]['key'];

export const GENDER_KEYS = Object.keys(GENDERS) as GenderKey[];
export const EXPERIENCE_KEYS = Object.keys(EXPERIENCE_LEVELS) as ExperienceKey[];

/**
 * `user_stats.experience` is an unconstrained `text` column, so a stored value
 * is NOT guaranteed to be one of these keys however the type says otherwise.
 * Anything that indexes EXPERIENCE_LEVELS with a database value must narrow it
 * first — `EXPERIENCE_LEVELS[unknown].blurb` is a crash, and it blanked
 * /app/you. Applied at the boundary in `getUserStats`.
 */
export function isExperienceKey(v: unknown): v is ExperienceKey {
  // hasOwnProperty, not `in`: `in` walks the prototype chain, so `'toString'`
  // and `'constructor'` would pass and hand callers a Function to read `.label`
  // off. Caught by userStatsRow.test.ts on the first run.
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(EXPERIENCE_LEVELS, v);
}
export const DISCIPLINE_KEYS = DISCIPLINES.map((d) => d.key) as DisciplineKey[];

export const MUSCLE_REGION_KEYS = Object.keys(MUSCLE_REGIONS) as RegionKey[];
export const MUSCLE_KEYS = Object.keys(MUSCLES) as MuscleKey[];
export const MODALITY_KEYS = Object.keys(MOVEMENT_MODALITIES) as ModalityKey[];
export const PLANE_KEYS = Object.keys(MOVEMENT_PLANES) as PlaneKey[];

export type MealSizeKey = keyof typeof MEAL_SIZES;
export type MealKindKey = keyof typeof MEAL_KINDS;
export type MealSourceKey = keyof typeof MEAL_SOURCES;
export type MealTagKey = (typeof MEAL_TAGS)[number]['key'];

export const MEAL_SIZE_KEYS = Object.keys(MEAL_SIZES) as MealSizeKey[];
export const MEAL_KIND_KEYS = Object.keys(MEAL_KINDS) as MealKindKey[];
export const MEAL_SOURCE_KEYS = Object.keys(MEAL_SOURCES) as MealSourceKey[];
export const MEAL_TAG_KEYS = MEAL_TAGS.map((t) => t.key) as MealTagKey[];

/**
 * `meal_logs.size` / `.kind` / `.source` are unconstrained `text`, so a stored
 * value is NOT guaranteed to be one of these keys however the TypeScript says
 * otherwise. Applied at the boundary in getMealLogs, exactly as isExperienceKey
 * is applied in getUserStats.
 *
 * hasOwnProperty, not `in`: `in` walks the prototype chain, so 'toString' and
 * 'constructor' would pass and hand callers a Function to read `.label` off.
 */
export function isMealSizeKey(v: unknown): v is MealSizeKey {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(MEAL_SIZES, v);
}
export function isMealKindKey(v: unknown): v is MealKindKey {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(MEAL_KINDS, v);
}
export function isMealSourceKey(v: unknown): v is MealSourceKey {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(MEAL_SOURCES, v);
}

// Normalised weight maps. Values are ≥0 and sum to 1, so a set's load
// distributes across regions rather than double-counting.
export type RegionWeights = Partial<Record<RegionKey, number>>;
export type PlaneWeights = Partial<Record<PlaneKey, number>>;
export type MuscleWeights = Partial<Record<MuscleKey, number>>;

export interface MovementProfile {
  /**
   * Region weights. Every existing reader (the coach, hardSetsByRegion, the
   * 9-region map) keeps reading these. For an `authored` profile they are
   * DERIVED from `muscles` by summing each muscle into its parent; for a
   * `split` profile they are the authored region weights, untouched.
   */
  regions: RegionWeights;
  /**
   * Muscle weights, summing to 1 like `regions`, and summing per parent to
   * exactly `regions` (asserted for every entry).
   */
  muscles: MuscleWeights;
  /**
   * `authored` — muscles were written by hand (pm() / a muscle override).
   * `split` — muscles were expanded from region weights via
   * MUSCLE_DEFAULT_SPLIT, so the map should mark them estimated.
   */
  muscleSource: 'authored' | 'split';
  modality: ModalityKey | null;
  planes: PlaneWeights;
  rotary: RotaryRole | null;
  /**
   * Estimated load travel per rep in metres (see `ROM`). Optional: absent means
   * "not estimated", which scores the neutral 1.0 rather than penalising the
   * movement. Isometrics leave it unset on purpose — a plank displaces nothing,
   * and pricing that as zero work would be wrong, not precise.
   */
  rom?: number;
  // Whole-organism demand. Additive to the region weights, never a substitute:
  // Run is systemic AND hamstrings/glutes/quads/calves.
  systemic: boolean;
  /**
   * Fraction of the athlete's own bodyweight this movement bears as load, per
   * rep — the bodyweight-borne component that `setVolume` ADDS to any external
   * weight (weighted ≥ bodyweight for the same movement, by construction).
   *
   * A pull-up moves ~all of bodyweight (≈1.0); a push-up ~0.65; a bench press
   * or a machine curl bears none (0), so only the external plate counts. Like
   * `rom?`, it is an ESTIMATE reviewable as an estimate. Absent means "not
   * estimated", which falls back to the global `VOLUME.bodyweightFraction` —
   * never treat absence as zero, or an unmapped bodyweight movement would price
   * at nothing. Reviewed values live in docs/bwload-review.csv.
   */
  bwLoad?: number;
  /**
   * Force generated as a fraction of the athlete's own bodyweight, for the
   * work model in lib/work.ts. Absent falls back to `bwLoad`, which is the
   * right answer for every movement where the force you generate IS the part
   * of you that you lift.
   *
   * It exists only for the machines where those two claims come apart. A row
   * erg has `bwLoad: 0` — correct, you lift none of yourself — but you are
   * still pulling hard against the flywheel, and a zero force term would price
   * a 2km erg at literally no work. Rowing 0.45, ski 0.3, bike 0.4.
   */
  forceFactor?: number;
  /**
   * How many vertical metres one metre of this movement costs (see
   * `WORK.defaultHorizFactor`). Only meaningful on a movement logged by
   * distance. Absent → the global default.
   */
  horizFactor?: number;
  /** Equivalent metres per calorie, for erg work scored in calories. */
  calMetres?: number;
  /**
   * Metres per minute WHILE WORKING, for turning a distance-logged set into
   * time (conditioning load, lib/conditioningLoad.ts). Only for movements far
   * off `LOAD.metersPerMinute`, which is a running pace: a heavy sled at that
   * pace priced a 20 m push at 8 s. Absent → that default.
   */
  paceMpm?: number;
}
