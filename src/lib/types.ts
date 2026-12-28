import type {
  AspectKey,
  BlockKey,
  DisciplineKey,
  EquipmentKey,
  ExperienceKey,
  GenderKey,
  MealKindKey,
  MealSizeKey,
  MealSourceKey,
  MetricKey,
  MovementProfile,
  RegionKey,
  SectionKey,
  SoreAreaKey,
} from '@/app.config';

// ---- DB row types (mirror supabase/migrations) ----

// `needs_review` (0052): accepted from a friend, not yet confirmed. Counts
// NOWHERE — every metric reads `done` (completedLogs in lib/stats.ts), and
// planCycles excludes it explicitly. It is never a live session.
export type LogStatus = 'planned' | 'in_progress' | 'paused' | 'done' | 'cancelled' | 'needs_review';
export type ShareScope = 'profile' | 'plan' | 'log';
export type LogSource = 'manual' | 'garmin';

export interface Profile {
  id: string;
  display_name: string;
  is_showcase: boolean;
  created_at: string;
}

/**
 * One entry in `user_stats.injuries`. `region` is a MUSCLE_REGIONS key rather
 * than free text so /app/body can later flag load on an injured region without
 * a data migration — nothing reads it today. `null` means "not localised".
 */
export interface Injury {
  id: string;
  region: RegionKey | null;
  label: string;
  year?: number;
  notes?: string;
}

/**
 * One entry in `user_stats.goals`. LIST ORDER IS THE RANK — `weight` grades how
 * much each goal matters, order decides ties and which goal claims a `primary`
 * slot first.
 *
 * `label` is authoritative, not `id`. GoalsEditor accepts free-text goals, whose
 * `id` is a uuid that matches nothing in GOALS, and the prompt renders labels so
 * an athlete's own wording reaches the AI intact.
 */
export interface Goal {
  id: string;
  label: string;
  weight: number;
}

/**
 * Owner anthropometrics, injury history and training preferences — one current
 * row, never a time series (migration 0020 explains why). Deliberately NOT
 * columns on `profiles`: the showcase RLS policy grants anon a whole-row read,
 * so age/gender/injuries/goals there would be public.
 *
 * Two fields reach a metric (`body_weight_kg`, `birth_year`). Most of the rest
 * exists to be rendered into the plan-authoring prompt by `buildPlanAiPrompt`
 * — including `height_cm`, `gender` and `injuries`, which had no consumer
 * before migration 0030, and `disciplines` (migration 0031). `body_type` is
 * still deliberately unread; `onboarded_at` is a first-run flag, read only by
 * the post-signup redirect, never by the prompt.
 */
export interface UserStats {
  owner_user_id: string;
  body_weight_kg: number | null;
  height_cm: number | null;
  /** Beats per minute at rest (0055). Null: heart-rate effort stays off. */
  resting_hr: number | null;
  birth_year: number | null;
  gender: GenderKey | null;
  body_type: string | null;
  injuries: Injury[];
  goals: Goal[];
  experience: ExperienceKey | null;
  days_per_week: number | null;
  equipment: EquipmentKey[];
  preferred_plan_weeks: number | null;
  disciplines: DisciplineKey[];
  onboarded_at: string | null;
  updated_at: string;
  created_at: string;
}

export interface Movement {
  id: string;
  name: string;
  category: string | null;
  tags: string[];
  default_metrics: MetricKey[];
  primary_metric: MetricKey;
  default_rest_seconds: number;
  notes: string | null;
  owner_user_id: string | null; // null = shared library
  // Library subroutines (kind === 'subroutine'): name holds the title, notes the
  // ≤300-char description, url an optional link. Absent kind ⇒ a normal movement.
  kind: ItemKind;
  url: string | null;
  // Per-user taxonomy correction (movements.taxonomy jsonb), matched to logged
  // movements by NORMALISED NAME because logs carry no FK to this table. Null
  // for the vast majority of rows — the static rules in lib/movementTaxonomy.ts
  // are the main road; this is the escape hatch for names they cannot resolve
  // (e.g. the truncated "Wtd"). Nullable and optional so a client reading a
  // database without the column still typechecks.
  taxonomy?: MovementTaxonomyOverride | null;
  /** Subroutines only (0056): movements inserted together. Null = text and link. */
  routine?: SubroutineRoutine | null;
}

/** One movement inside a saved subroutine. Named, not referenced, like every
 *  other movement in this app; `planned` is a per-set label ("10", "5 @20kg"). */
export interface SubroutineRoutineItem {
  movement: string;
  primaryMetric: MetricKey;
  planned: string | null;
}

/** `movements.routine`: a saved superset or circuit. */
export interface SubroutineRoutine {
  kind: 'superset' | 'circuit';
  rounds: number;
  items: SubroutineRoutineItem[];
}

// A partial profile: setting only `modality` leaves the rule-derived regions in
// place, which is what the classifier's shallow merge relies on. May carry
// `regions` (the shape stored to date) or `muscles`; applyOverride in
// lib/movementTaxonomy.ts reconciles the two at read time. `muscleSource` is
// computed on read, never stored. Same shape as TaxonomyOverride there.
export type MovementTaxonomyOverride = Partial<Omit<MovementProfile, 'muscleSource'>>;

export interface Plan {
  id: string;
  owner_user_id: string;
  name: string;
  start_date: string | null;
  end_date: string | null;
  source_markdown: string | null;
  parsed: ParsedPlan;
  is_active: boolean;
  is_public: boolean;
  created_at: string;
}

// Curated ParsedPlan snapshot a user can adopt (0050). Read-only; adopting
// copies `parsed` into a new owned `plans` row with re-based dates.
export interface PlanTemplate {
  id: string;
  name: string;
  summary: string | null;
  parsed: ParsedPlan;
  sort_order: number;
  retired: boolean;
  created_at: string;
}

export interface WorkoutLog {
  id: string;
  owner_user_id: string;
  plan_id: string | null;
  session_id: string | null;
  log_date: string;
  day_key: string | null;
  week_number: number | null;
  status: LogStatus;
  started_at: string | null;
  ended_at: string | null;
  total_seconds: number | null;
  hr_avg: number | null;
  hr_max: number | null;
  notes: string | null;
  activity_type: string | null;
  tags: string[];
  data: LogDocument;
  source: LogSource; // 'garmin' rows are projected from garmin_activities (mig 0014)
  garmin_activity_id: string | null;
  created_at: string;
  // The shared_items row this log was accepted from (0052) — provenance, and
  // with a unique index the guard against a retried accept inserting twice.
  // Optional so fixtures and pre-0052 rows still typecheck.
  shared_item_id?: string | null;
}

export interface MovementSub {
  id: string;
  owner_user_id: string;
  plan_id: string | null;
  day_key: string | null;
  original: string;
  replacement: string;
  count: number;
  last_used_at: string;
  dismissed_at: string | null;
}

export interface Share {
  id: string;
  token_hash: string;
  owner_user_id: string;
  scope: ShareScope;
  resource_id: string | null;
  label: string | null;
  created_at: string;
  expires_at: string | null;
  revoked: boolean;
}

// ---- friends and send-to (migration 0052, the retired friends plan (git show edd9f53:docs/FRIENDS_SHARING_PLAN.md; now SPEC §7C)).
// Friendship permits SENDING only; it grants no read of anything. Every write
// is an RPC. ----

export type FriendshipStatus = 'pending' | 'accepted' | 'blocked';
export type FriendDirection = 'incoming' | 'outgoing';

/** A `friendships` row as RLS returns it to either party. */
export interface Friendship {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: FriendshipStatus;
  blocked_by: string | null;
  created_at: string;
  responded_at: string | null;
}

/**
 * One row of `list_friends()` — the only way a friend's name is read. An
 * OBJECT on purpose (§12.6): a later friend-read feature adds fields (e.g.
 * grants) here without changing what existing ones mean. A blocked pair is
 * listed only to whoever blocked.
 */
export interface FriendSummary {
  friendship_id: string;
  /** The other party. */
  user_id: string;
  display_name: string;
  status: FriendshipStatus;
  /** outgoing = the caller sent the request. */
  direction: FriendDirection;
  created_at: string;
  responded_at: string | null;
}

export type SharedItemKind = 'log' | 'plan';
export type SharedItemStatus = 'pending' | 'accepted' | 'dismissed' | 'removed';

/** A sender's custom movement row named in a shared log (allow-listed). */
export interface SharedMovementPayload {
  name: string;
  category: string | null;
  tags: string[];
  default_metrics: MetricKey[];
  primary_metric: MetricKey;
  default_rest_seconds: number;
  taxonomy: MovementTaxonomyOverride | null;
}

/**
 * `shared_items.payload` for a log, built server-side by send_shared_items.
 * `data` carries `sections` only — never `session` (the sender's sleep /
 * energy / soreness). Written by ANOTHER USER: run it through
 * validateSharedLogPayload (lib/sharedLog.ts) before anything reads it.
 */
export interface SharedLogPayload {
  log_date: string;
  started_at: string | null;
  ended_at: string | null;
  total_seconds: number | null;
  activity_type: string | null;
  tags: string[];
  data: LogDocument;
  movements: SharedMovementPayload[];
}

/** `shared_items.payload` for a plan. Goes through validateParsedPlan only. */
export interface SharedPlanPayload {
  name: string;
  start_date: string | null;
  end_date: string | null;
  parsed: ParsedPlan;
  source_markdown: string | null;
}

interface SharedItemBase {
  id: string;
  sender_id: string;
  recipient_id: string;
  /** display_name at send time. */
  sender_name: string;
  batch_id: string;
  title: string | null;
  item_date: string | null;
  status: SharedItemStatus;
  created_at: string;
  acted_at: string | null;
  sender_seen_at: string | null;
  accepted_log_id: string | null;
  accepted_digest: string | null;
}

/** An inbox row. `payload` is null once the item was acted on. */
export type SharedItem =
  | (SharedItemBase & { kind: 'log'; payload: SharedLogPayload | null })
  | (SharedItemBase & { kind: 'plan'; payload: SharedPlanPayload | null });

/** One row of `list_acceptances()`: a batch of the caller's sent items that a
 *  friend accepted. Never carries payload or receiver data beyond the name. */
export interface Acceptance {
  batch_id: string;
  recipient_id: string;
  recipient_name: string;
  kind: SharedItemKind;
  accepted_count: number;
  last_acted_at: string | null;
  seen: boolean;
}

/** One row of `list_inbox_batches()` (0053): a batch of the caller's inbox
 *  with items in the asked-for statuses. The inbox pages by these, never by row. */
export interface InboxBatch {
  batch_id: string;
  sender_name: string;
  kind: SharedItemKind;
  item_count: number;
  created_at: string;
}

// ---- sessions: saved workout templates (SPEC §8). A standalone, named, tagged
// frame — a plan day without the per-week dimension (one planned string per
// exercise). owner-scoped; `tags` are ActivityTagKey strings. ----

export interface Session {
  id: string;
  // Shared-library sessions (seeded via migration, visible to all users) have
  // `owner_user_id === null`. See supabase/migrations/0023_hyrox_sessions.sql.
  owner_user_id: string | null;
  name: string;
  tags: string[];
  frame: SessionFrame;
  source_plan_id: string | null;
  source_day_key: string | null;
  is_mini: boolean;
  created_at: string;
  // Structured-session metadata (added 0023). NULL on legacy strength sessions;
  // populated on Hyrox / metcon templates so the card can show a format badge
  // and the Logger can start a live time cap.
  session_type: SessionType | null;
  time_cap_seconds: number | null;
  duration_seconds: number | null;
  rounds: number | null;
  partner: boolean;
  instructions: string | null;
  source: string | null;
  source_text: string | null;
  // Stable per-workout provenance key (e.g. 'benchmark/fran'), set on imported
  // rows so a re-import is idempotent. NULL on hand-authored / user sessions.
  // Deduped by the partial unique index (source, source_ref) — see
  // supabase/migrations/0027_session_source_ref.sql.
  source_ref: string | null;
}

// Workout scoring formats. Union values are stored verbatim in
// `sessions.session_type` (checked by a CHECK constraint in 0023).
export type SessionType =
  | 'AMRAP'
  | 'EMOM'
  | 'FOR_TIME'
  | 'FOR_TOTAL_REPS'
  | 'FOR_TOTAL_DISTANCE'
  | 'FOR_LOAD'
  | 'INTERVALS'
  | 'ROUNDS_FOR_TIME'
  | 'CHIPPER'
  | 'PARTNER'
  | 'OTHER';

// sessions.frame JSONB contract. Two shapes coexist:
//
// - Legacy (strength-style): a flat, ordered `exercises[]` list — grouping
//   is reconstructed in the Logger as `single`-kind groups per exercise.
// - Structured (Hyrox / metcon): an ordered `groups[]` array that carries
//   round/circuit structure directly; `exercises` is a flattened mirror kept
//   only for back-compat readers that ignore `groups`.
//
// When both are present, `groups` is authoritative.
//
// Scaling variants (added for CrossFit-style imports): when `variants` is set,
// the session ships multiple scaled versions (Rx / Intermediate / Beginner) and
// the user picks one when opening it in the Logger. The chosen variant's
// `groups` are unfolded; `variants` wins over the top-level `groups`/`exercises`,
// which stay as the Rx mirror for pre-variant readers. Stored inside the
// existing `frame` JSONB — no new SQL column, same as `groups[]` was.
export interface SessionFrame {
  exercises: SessionExercise[];
  groups?: SessionGroup[];
  variants?: SessionVariant[];
}

// CrossFit-style workout scaling. Orthogonal to `session_type` (the scoring
// format is shared across levels; only the prescription changes).
export type ScalingLevel = 'rx' | 'intermediate' | 'beginner';

// One scaled version of a session. `groups` uses the same shape as
// `SessionFrame.groups`. `timeCapSeconds` overrides the session's time cap when
// a scaled version caps differently; `instructions` overrides the prose.
export interface SessionVariant {
  level: ScalingLevel;
  label?: string;
  groups: SessionGroup[];
  timeCapSeconds?: number;
  instructions?: string;
}

// A group of items opened together in the Logger — mirrors `LogGroup` on the
// log side (types below). `rounds` expands into repeated set counts on each
// item's `planned` when the frame is unfolded by logBuilder.
export interface SessionGroup {
  kind: GroupKind;
  section: SectionKey;
  items: SessionExercise[];
  rounds?: number;
  restSeconds?: number;
  label?: string;
}

export interface SessionExercise {
  movement: string;
  section: SectionKey;
  primaryMetric: MetricKey;
  planned: string; // single planned-set string, e.g. "3x5" (no per-week dimension)
  notes?: string;
  // Subroutine fields (kind === 'subroutine'): movement holds the title,
  // description the ≤300-char body, url an optional link. planned stays "".
  kind?: ItemKind;
  description?: string;
  url?: string;
}

// ---- fitness_assessments: dated 1–10 self-ratings per fitness aspect (Stats
// spider chart). `scores` is keyed by AspectKey; missing axes are unrated. ----

export type AspectScores = Partial<Record<AspectKey, number>>;

export interface FitnessAssessment {
  id: string;
  owner_user_id: string;
  taken_at: string;
  scores: AspectScores;
  created_at: string;
}

// ---- aspect_snapshots: derived per-window measurements for the radar. Both
// columns are keyed by AspectKey. `metrics` is the load-bearing one — the radar
// scores an axis against the distribution of the owner's own past metrics, so
// this is the history that makes a score mean "typical for you". `scores` is a
// presentation of `metrics` against that baseline, stored only so a past reading
// can be shown as it was drawn. Computed in lib/aspects.ts. ----

/**
 * Raw, unit-ful measurements for one window. Units matter here because these
 * land in JSONB and a bare number is unreadable six months later:
 *
 * - `strength`     scaled resistance volume per week, weighted by load relative
 *                  to each movement's own best e1RM
 * - `endurance`    per week: HR-weighted aerobic minutes + dense strength work
 *                  + heart-rate spread × session length
 * - `power`        scaled plyometric volume per week, biased toward low-rep sets
 * - `mobility`     mobility working-minutes per week, scaled by plane variety
 * - `consistency`  training days per week × set-completion adherence
 * - `recovery`     0–1 index — vibe damped by acute:chronic workload ratio
 *
 * "Scaled volume" is `setVolume` in lib/bodyLoad.ts: load × rep-equivalents,
 * adjusted for `/side`, `(p)` paused reps and RPE.
 *
 * CHANGING ANY OF THESE INVALIDATES STORED SNAPSHOTS. The baseline is a median
 * over past values, so mixing two definitions of `strength` yields a median that
 * describes neither — silently, with nothing on screen to show it. A definition
 * change must come with a migration that clears the table (see 0019).
 */
export type AspectMetrics = Partial<Record<AspectKey, number>>;

export interface AspectSnapshot {
  id: string;
  owner_user_id: string;
  period_end: string;
  window_days: number;
  /** Which definition of computeAspectMetrics produced `metrics`. */
  metrics_version: number;
  metrics: AspectMetrics;
  scores: AspectScores;
  computed_at: string;
  created_at: string;
}

/** What a client computes and upserts. The owner comes from the session. */
export type AspectSnapshotInput = Pick<
  AspectSnapshot,
  'period_end' | 'window_days' | 'metrics' | 'scores'
>;

// ---- Garmin integration (plan §6). Reads are owner-scoped by RLS; rows are
// written only by the ingestion worker / import function (service-role). The
// browser sees connection state only through `garmin_connection_status` (a safe
// view that never exposes token columns). ----

export type GarminConnectionStatus =
  | 'pending'
  | 'connected'
  | 'needs_reconnect'
  | 'revoked'
  | 'error';

export type GarminBackfillStatus = 'pending' | 'running' | 'done' | 'error';

// Safe status subset exposed to the client (the garmin_connection_status view).
export interface GarminConnectionInfo {
  owner_user_id: string;
  status: GarminConnectionStatus;
  connected_at: string | null;
  last_sync_at: string | null;
  backfill_status: GarminBackfillStatus;
  backfill_from: string | null;
  backfill_to: string | null;
  scopes: string[];
  last_error: string | null;
}

export interface GarminActivity {
  id: string;
  owner_user_id: string;
  provider_activity_id: string;
  activity_type: string | null;
  start_time: string | null;
  duration_seconds: number | null;
  distance_m: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  calories: number | null;
  avg_speed: number | null;
  elevation_gain_m: number | null;
  raw: Record<string, unknown>;
  garmin_updated_at: string | null;
  created_at: string;
}

export interface GarminHealthDaily {
  id: string;
  owner_user_id: string;
  calendar_date: string;
  resting_hr: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  hrv_ms: number | null;
  stress_avg: number | null;
  body_battery_high: number | null;
  body_battery_low: number | null;
  sleep_seconds: number | null;
  sleep_score: number | null;
  deep_sleep_seconds: number | null;
  rem_sleep_seconds: number | null;
  light_sleep_seconds: number | null;
  awake_seconds: number | null;
  respiration_avg: number | null;
  spo2_avg: number | null;
  steps: number | null;
  calories: number | null;
  vo2max: number | null;
  raw: Record<string, unknown>;
  garmin_updated_at: string | null;
  created_at: string;
}

// ---- plans.parsed JSONB contract: ParsedPlan (SPEC §8) ----

export interface ParsedPlan {
  title: string;
  startDate: string | null;
  endDate: string | null;
  blocks: PlanBlock[];
  weeklyTemplate: string[]; // ordered day keys, e.g. ["mon","wed","fri"]
  days: PlanDay[];
  // Plan-wide note per program week: how that week progresses as a whole.
  weekNotes?: Record<number, string>;
}

export interface PlanBlock {
  type: BlockKey;
  startWeek: number;
  endWeek: number;
}

export interface PlanDay {
  dayKey: string;
  label: string;
  exercises: PlanExercise[];
  // Short guidance for this day, keyed by 1-based program week (= cycle). The
  // Logger shows the note for the cycle it opens; PlanView shows it per week.
  notesByWeek?: Record<number, string>;
}

export interface PlanExercise {
  movement: string;
  section: SectionKey;
  primaryMetric: MetricKey;
  // per-week planned-set strings, keyed by 1-based week number
  plannedByWeek: Record<number, string>;
  notes?: string;
  // Per-week progression cue, keyed like plannedByWeek ("+2.5 kg", "hold").
  // The Logger leads the movement's note with the one for the week it opens on.
  notesByWeek?: Record<number, string>;
  // Subroutine fields (kind === 'subroutine'): movement holds the title,
  // description the ≤300-char body, url an optional link. No sets/weeks.
  kind?: ItemKind;
  description?: string;
  url?: string;
  // Optional link to neighbouring exercises of the same day and section:
  // consecutive exercises sharing `group.id` open in the Logger as one
  // superset or circuit. Absent ⇒ a single, as every plan before it.
  group?: PlanGroupRef;
  // Prescribed rest after each set, carried onto the logged item.
  restSeconds?: number;
}

export interface PlanGroupRef {
  id: string;
  kind: Exclude<GroupKind, 'single'>;
}

// ---- workout_logs.data JSONB contract: LogDocument (SPEC §8) ----

export interface LogDocument {
  sections: LogSection[];
  session?: { vibe?: VibeCheck };
}

export interface VibeCheck {
  sleep: number;
  energy: number;
  soreness: number;
  // Optional, additive: where it is sore — a key of SORE_AREAS. Absent on every
  // log written before it existed, and whenever soreness is below
  // SORENESS.askAreaFrom. Feeds lib/soreness.ts.
  sore?: SoreAreaKey[];
}

export interface LogSection {
  key: SectionKey;
  groups: LogGroup[];
}

export type GroupKind = 'single' | 'superset' | 'circuit';

// Item discriminator. Absent ⇒ a normal movement (back-compat with existing
// JSONB). A 'subroutine' item carries free text (title + description + link)
// instead of sets/metric.
export type ItemKind = 'movement' | 'subroutine';

export interface LogGroup {
  id: string;
  kind: GroupKind;
  items: LogItem[];
  restSeconds?: number;
  // ISO timestamp set when the group first became fully complete; cleared if it
  // later goes incomplete. Drives the Logger's completion-ordered "Done" list.
  completedAt?: string;
}

/** What a jump's mark measures. 'off' is the athlete switching a default off. */
export type JumpMarkKind = 'height' | 'distance';
export type ItemMarkKind = JumpMarkKind | 'off';

export interface LogItem {
  id: string;
  movement: string;
  primaryMetric: MetricKey;
  sets: LogSet[];
  restSeconds?: number;
  /** Jump mark setting chosen in movement options. Absent ⇒ the default from
   *  the movement name (lib/jumpMark.ts). */
  markKind?: ItemMarkKind;
  notes?: string;
  // Subroutine fields (kind === 'subroutine'): movement holds the title,
  // description the ≤300-char body, url an optional link. sets stays [].
  kind?: ItemKind;
  description?: string;
  url?: string;
}

export interface LogSet {
  planned: string | null;
  actual: SetActual;
  notations: string[];
  /** True on a set the athlete appended beyond the prescription (Add set, or
   *  Copy to next off the end). `planned` is copied from the set before it, so
   *  without this an extra set is indistinguishable from a prescribed one.
   *  Absent on every set written before this field existed — absence does NOT
   *  mean prescribed for those logs. */
  added?: true;
}

export interface SetActual {
  weight?: number;
  reps?: number;
  rpe?: number;
  distance?: number;
  time?: number;
  calories?: number;
  /** Jump mark in cm — box height or jump distance, per the item's markKind.
   *  Never priced as work: it records the outcome of a jump, not its load. */
  mark?: number;
  /** Rest taken AFTER this set, in seconds, when it differs from the item's
   *  `restSeconds` tag ("vary by set" in movement options). Absent ⇒ the item's
   *  tag applies. In a superset it is the wait before the PARTNER's next set.
   *  Stated, not timed — see `restGap` in lib/coach/intent.ts.
   *  Until 2026-11-01 the picker's aria-label said "before"; its visible label
   *  only ever said "Set N", and values are read as "after" without a shift. */
  rest?: number;
  completed: boolean;
  prefilled: boolean;
  /**
   * Whether the athlete set THIS set's RPE themselves. `prefilled` cannot answer
   * that: it is stamped when any value is seeded and never cleared, and the
   * seeded RPE is last session's, so a single rating used to echo forward for
   * weeks. True when the RPE stepper, the focus card's RPE row or a spoken RPE
   * wrote the value, or when the athlete pressed the focus card's copy key on a
   * set whose own RPE was rated (an explicit, visible choice they can change
   * before logging). False when seeded, defaulted, or carried by Copy to next. ABSENT means the set predates the
   * field — readers fall back to the session-level `rpeWasRated` heuristic.
   */
  rpeRated?: boolean;
  /**
   * When this set was ticked, ISO 8601. Written only while a session is live and
   * removed when the set is un-ticked; ABSENT on sets logged before the field,
   * on sets ticked while editing a past workout, and on copied or shared sets.
   *
   * It is the time of the TAP, not of the last rep. Real rest is the gap to the
   * next set's tap minus that set's own working time, and a gap shorter than
   * the working time means the sets were ticked in a batch: read that rest as
   * unknown, never as short.
   */
  doneAt?: string;
}

// ---- recommendations (Coach, SPEC §12) ----

export type RecStatus = 'open' | 'snoozed' | 'acted' | 'dismissed';
/** 'acknowledged' is "Got it": seen, no claim that anything was done. Free text
 *  in the database (0001), so it needed no migration. */
export type RecDisposition = 'acted_as_prescribed' | 'acted_modified' | 'skipped' | 'acknowledged';

export interface Recommendation {
  id: string;
  owner_user_id: string;
  status: RecStatus;
  drift_score: number | null;
  confidence: number | null;
  tldr: string | null;
  action: string | null;
  body_md: string | null;
  disposition: RecDisposition | null;
  disposition_note: string | null;
  linked_log_id: string | null;
  snooze_until: string | null;
  created_at: string;
  // ---- migration 0036, deterministic coach. NULL on every row written before
  // it and on anything the AI edge function writes, which is why the unique
  // index on (owner, rule_id, period_key) is partial. ----
  /** Stable dotted slug of the rule that produced this. See Finding.ruleId. */
  rule_id: string | null;
  /** ISO week ('2026-W34') or month ('2026-08') the finding is about. */
  period_key: string | null;
  /** Knowledge-pack version the thresholds came from. */
  pack_version: string | null;
  /** Frozen citation payload — EvidencePayload in lib/coach/types.ts. */
  evidence: unknown | null;
}

/**
 * One drift reading per coach rule per check-in day (migration 0042).
 *
 * The record of what the coach MEASURED, as against `Recommendation`, which is
 * the record of what it SAID. Written for every rule that could be measured,
 * whether or not it spoke, because improvement is only visible in the samples
 * between two decisions — and before this existed there were none.
 *
 * `drift: 0` means measured and clean. A rule that could NOT be measured has no
 * row for that day at all; see the family adequacy gate in runCoach. Never
 * collapse the two.
 */
export interface CoachObservation {
  id: string;
  owner_user_id: string;
  rule_id: string;
  /** 'YYYY-MM-DD', the local day the check-in ran. */
  observed_on: string;
  drift: number;
  confidence: number | null;
  /** 'ok' | 'partial' — never 'insufficient', which writes no row. */
  sufficiency: string;
  /** Did the rule produce a finding this run? Not derivable from drift. */
  fired: boolean;
  /** Completed sessions in the measurement window at the time of reading. */
  sessions: number;
  observed: Record<string, number | string | null> | null;
  created_at: string;
}

/** What a check-in writes. Owner comes from the session, never the caller. */
export type CoachObservationInput = Omit<
  CoachObservation,
  'id' | 'owner_user_id' | 'created_at'
>;

// ---- LLM cross-pollination (migration 0043) ----
// Rows a Claude Code session writes. `CoachBrief` is narrative and nothing in
// src/lib/coach/** reads it; `CoachRuleNote` is the ONLY model-written row the
// engine reads, and is validated at read time by src/lib/coach/governor.ts.

/** Narrative synthesis shown above the deterministic findings, labelled with
 *  its author and age so it can never be mistaken for a cited finding. */
export interface CoachBrief {
  id: string;
  owner_user_id: string;
  /** ThemeKey from lib/coach/themes.ts, or null for a whole-picture brief. */
  theme: string | null;
  rule_ids: string[];
  headline: string;
  body_md: string;
  window_start: string | null;
  window_end: string | null;
  author: string;
  expires_at: string | null;
  created_at: string;
  // ---- migration 0044. Athlete-set; never read by src/lib/coach/**. Deleting
  // a brief is a row DELETE, so there is no 'dismissed'. ----
  status: CoachBriefStatus;
  disposition: Exclude<RecDisposition, 'skipped' | 'acknowledged'> | null;
  disposition_note: string | null;
  snooze_until: string | null;
}

export type CoachBriefStatus = Exclude<RecStatus, 'dismissed'>;

/**
 * Migration 0048. The athlete's context on a finding ("Noted"), for the weekly
 * coach-tuning routine. Decides nothing — the finding stays open — and is never
 * read by src/lib/coach/**. The athlete inserts and deletes; `reviewed_*` are
 * set only by the routine.
 */
export interface CoachAthleteNote {
  id: string;
  owner_user_id: string;
  recommendation_id: string | null;
  rule_id: string | null;
  body: string;
  created_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  /** What the note became: a brief or rule-note id, or e.g. 'no change'. */
  review_ref: string | null;
}

export type CoachNoteKind = 'context' | 'edge';

/**
 * Per-rule context, or a proposed interaction between two rules.
 *
 * `context` is prose rendered beside the rule's own body — why the number reads
 * as it does for this athlete. `edge` feeds only the `interacting` term in
 * recurrence.ts, which by construction can raise a rule that is independently
 * true and can do nothing else. Neither may change a threshold.
 */
export interface CoachRuleNote {
  id: string;
  owner_user_id: string;
  rule_id: string;
  kind: CoachNoteKind;
  related_rule_id: string | null;
  note: string;
  confidence: number | null;
  author: string;
  expires_at: string;
  created_at: string;
}

// ---- rx deep enrichment (retrieval-depth cross-door porting) ----
// Out-of-band enrichment computed in a Claude Code session (deep retrieval /
// contradiction / external counter) and written to `rx_deep_results` for the
// Coach view to surface. The trust decisions (conflict banner, counter
// credibility) are pre-computed by a deterministic governor and carried in
// `payload.governor`.
export type RxDeepKind = 'deep_retrieval' | 'contradiction' | 'disconfirmation';

export interface RxDeepResult {
  id: string;
  owner_user_id: string;
  rec_id: string | null;
  query_hash: string | null;
  domain: string;
  kind: RxDeepKind;
  payload: Record<string, unknown>;
  created_at: string;
}

/**
 * meal_logs (0032). Capture only — nothing derives anything from these rows.
 *
 * `eaten_time` is 'HH:MM' and NOT the raw Postgres value. Postgres `time`
 * serialises as 'HH:MM:SS'; <input type="time"> only accepts 'HH:MM' and
 * silently renders BLANK for anything longer. getMealLogs trims it at the read
 * boundary so no component has to know that.
 *
 * `tags` is the fixed MEAL_TAGS vocabulary. Rows written before 0047 may
 * still carry `veg`; 0047 moved free-text "custom" tags into meal_presets.
 *
 * `tag_mix` is the optional macro split: integer percents per macro that sum
 * to 100 (e.g. { protein: 60, carbs: 40 }). NULL when no split was recorded.
 * Older rows may also carry sweet/coffee keys, so readers take the P/C/F keys
 * and renormalise — macroMix() in lib/mealInsights.ts.
 *
 * `carb_fibre_pct` is the share OF THE CARBS from fibrous sources, in
 * MEAL_CARB_FIBRE_STEPS. NULL = not recorded; always NULL without carbs.
 *
 * `preset_id` is the saved meal the row started from — provenance only, the
 * values were copied at log time (0047).
 */
export type MealTagMix = Record<string, number>;

export interface MealLog {
  id: string;
  owner_user_id: string;
  log_date: string; // 'YYYY-MM-DD'
  eaten_time: string; // 'HH:MM'
  size: MealSizeKey;
  kind: MealKindKey;
  source: MealSourceKey;
  tags: string[];
  tag_mix: MealTagMix | null;
  carb_fibre_pct: number | null;
  preset_id: string | null;
  note: string | null;
  hunger_before: number;
  hunger_after: number;
  photo_path: string | null;
  created_at: string;
  updated_at: string;
}

/** What the form writes. The owner comes from the session, never the caller. */
export type MealLogInput = Partial<
  Omit<MealLog, 'id' | 'owner_user_id' | 'created_at' | 'updated_at'>
> & { log_date: string; eaten_time: string };

/**
 * meal_presets (0047). A saved meal: the fields a meal draft is prefilled
 * from. Copied on log, so editing or deleting one never touches history.
 */
/** A planned break (migration 0049). Inclusive ymd dates. Never training —
 *  see src/lib/holidays.ts for every reader it is allowed to change. */
export type HolidayKind = 'hike' | 'dive' | 'ski' | 'beach';
export interface Holiday {
  id: string;
  owner_user_id: string;
  kind: HolidayKind;
  name: string | null;
  starts_on: string;
  ends_on: string;
  created_at: string;
  updated_at: string;
}

export interface MealPreset {
  id: string;
  owner_user_id: string;
  name: string;
  size: MealSizeKey;
  kind: MealKindKey;
  source: MealSourceKey;
  tags: string[];
  tag_mix: MealTagMix | null;
  carb_fibre_pct: number | null;
  created_at: string;
  updated_at: string;
}

export type MealPresetInput = Omit<MealPreset, 'id' | 'owner_user_id' | 'created_at' | 'updated_at'>;
