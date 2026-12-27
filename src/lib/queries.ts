import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { clearQueryCache } from '@/lib/queryCache';
import {
  ASPECT_METRICS_VERSION,
  isExperienceKey,
  isMealKindKey,
  isMealSizeKey,
  isMealSourceKey,
  MEAL_CARB_FIBRE_STEPS,
  MEAL_DEFAULTS,
  type MetricKey,
} from '@/app.config';
import { normalizeMovementName } from '@/lib/movementTaxonomy';
import { rebasePlanDates } from '@/lib/planRebase';
import type {
  Acceptance,
  AspectScores,
  AspectSnapshot,
  AspectSnapshotInput,
  CoachAthleteNote,
  CoachBrief,
  CoachObservation,
  CoachObservationInput,
  CoachRuleNote,
  FitnessAssessment,
  FriendSummary,
  InboxBatch,
  GarminActivity,
  GarminConnectionInfo,
  GarminHealthDaily,
  Holiday,
  HolidayKind,
  ItemKind,
  MealLog,
  MealLogInput,
  MealPreset,
  MealPresetInput,
  MealTagMix,
  Movement,
  MovementSub,
  MovementTaxonomyOverride,
  SubroutineRoutine,
  ParsedPlan,
  Plan,
  PlanTemplate,
  Profile,
  Recommendation,
  RxDeepResult,
  Session,
  SessionFrame,
  SessionType,
  Share,
  ShareScope,
  SharedItem,
  SharedItemKind,
  SharedItemStatus,
  UserStats,
  WorkoutLog,
} from '@/lib/types';
import type { CoachRecInput } from '@/lib/coach/evaluate';

// All queries rely on RLS for scoping: the authenticated client returns the
// user's own rows; the session-less public client returns the showcase
// profile's rows. Pass `supabasePublic` for showcase reads.

export async function getCurrentProfile(client: SupabaseClient = supabase): Promise<Profile | null> {
  const { data } = await client.from('profiles').select('*').maybeSingle();
  return (data as Profile) ?? null;
}

/**
 * Owner anthropometrics. Returns null for the showcase/public client by design:
 * `user_stats` has no anon RLS policy, so every consumer must degrade to the
 * constants in app.config.ts rather than assume a row exists.
 *
 * NORMALISES the row before anyone sees it.
 *
 * `UserStats` types `experience` as `ExperienceKey | null` and the four jsonb
 * columns as arrays, but the database guarantees neither: `experience` is a
 * bare `text` column with no check constraint (deliberately — see migration
 * 0031's comment), so any string can be in there, and a row written before a
 * column existed can still surface a null. The TypeScript type is a claim about
 * the schema, not about the data.
 *
 * That gap crashed `/app/you` to a blank page: the UI indexes straight into
 * `EXPERIENCE_LEVELS[row.experience]` and reads `.blurb`/`.label` off the
 * result, and calls `.length` on the arrays. An unrecognised experience string
 * is `undefined.blurb`; a null array is `null.length`. Either takes the whole
 * island down, and a user cannot fix their own data from a page that will not
 * render.
 *
 * Normalising HERE rather than at each callsite is the point: this is the one
 * door the row comes through, so every present and future consumer is covered
 * instead of whichever ones someone remembered to guard.
 */
export async function getUserStats(client: SupabaseClient = supabase): Promise<UserStats | null> {
  const { data } = await client.from('user_stats').select('*').maybeSingle();
  if (!data) return null;
  const row = data as UserStats;
  const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  return {
    ...row,
    experience: isExperienceKey(row.experience) ? row.experience : null,
    equipment: arr(row.equipment),
    disciplines: arr(row.disciplines),
    goals: arr(row.goals),
    injuries: arr(row.injuries),
  };
}

/**
 * Partial on purpose. Two forms write this one row — UserStatsPanel owns the
 * anthropometrics and preferences, GoalsEditor owns `goals` — and each must be
 * able to save without resending (and so without clobbering) the other's
 * fields. PostgREST's upsert only SETs the columns present in the payload, so
 * an omitted key is left alone on update and takes its column default on
 * insert.
 */
export type UserStatsInput = Partial<Omit<UserStats, 'owner_user_id' | 'updated_at' | 'created_at'>>;

/**
 * Upsert on the owner PK — there is exactly one stats row per profile, so this
 * is both the create and the update path. The owner comes from the session,
 * never from the caller.
 *
 * Clears the read-path cache: bodyweight reprices every unweighted set, so the
 * body map and the radar are stale the moment this succeeds.
 */
export async function upsertUserStats(input: UserStatsInput): Promise<boolean> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { error } = await supabase.from('user_stats').upsert(
    { ...input, owner_user_id: user.id, updated_at: new Date().toISOString() },
    { onConflict: 'owner_user_id' },
  );
  if (!error) clearQueryCache();
  return !error;
}

export async function getActivePlan(client: SupabaseClient = supabase): Promise<Plan | null> {
  const { data } = await client.from('plans').select('*').eq('is_active', true).maybeSingle();
  return (data as Plan) ?? null;
}

export async function getPlanById(
  id: string,
  client: SupabaseClient = supabase,
): Promise<Plan | null> {
  const { data } = await client.from('plans').select('*').eq('id', id).maybeSingle();
  return (data as Plan) ?? null;
}

export async function getRecentLogs(
  limit = 10,
  client: SupabaseClient = supabase,
): Promise<WorkoutLog[]> {
  const { data } = await client
    .from('workout_logs')
    .select('*')
    .neq('status', 'cancelled')
    .order('log_date', { ascending: false })
    .limit(limit);
  return (data as WorkoutLog[]) ?? [];
}

export async function getLogsInRange(
  from: string,
  to: string,
  client: SupabaseClient = supabase,
): Promise<WorkoutLog[]> {
  const { data } = await client
    .from('workout_logs')
    .select('*')
    .neq('status', 'cancelled')
    .gte('log_date', from)
    .lte('log_date', to)
    .order('log_date', { ascending: true });
  return (data as WorkoutLog[]) ?? [];
}

export async function getMovements(client: SupabaseClient = supabase): Promise<Movement[]> {
  const { data } = await client.from('movements').select('*').order('name');
  return (data as Movement[]) ?? [];
}

export type MovementMatch = {
  movement: Movement;
  canonical_name: string;
  match_confidence: 'exact' | 'normalized';
  match_reason: string;
};

// Resolve a free-text (imported/source) movement name against the movement
// library. Case-insensitive exact match on `name` wins first (confidence
// 'exact'); otherwise falls back to comparing normalizeMovementName() forms
// (confidence 'normalized') so plural/hyphen/abbreviation variants still
// match. Never collapses two movements whose normalized forms differ — a
// miss returns null rather than a guess.
export function resolveMovement(name: string, library: Movement[]): MovementMatch | null {
  const raw = name.trim();
  const exact = library.find((m) => m.name.toLowerCase() === raw.toLowerCase());
  if (exact) {
    return {
      movement: exact,
      canonical_name: exact.name,
      match_confidence: 'exact',
      match_reason: 'case-insensitive exact match',
    };
  }

  const normalizedIncoming = normalizeMovementName(raw);
  if (!normalizedIncoming) return null;
  const normalized = library.find((m) => normalizeMovementName(m.name) === normalizedIncoming);
  if (normalized) {
    return {
      movement: normalized,
      canonical_name: normalized.name,
      match_confidence: 'normalized',
      match_reason: 'plural/hyphen/abbrev normalized',
    };
  }

  return null;
}

// Full owned sets (no limit), used by the data export.
export async function getAllPlans(client: SupabaseClient = supabase): Promise<Plan[]> {
  const { data } = await client.from('plans').select('*').order('created_at', { ascending: true });
  return (data as Plan[]) ?? [];
}

export async function getAllLogs(client: SupabaseClient = supabase): Promise<WorkoutLog[]> {
  const { data } = await client
    .from('workout_logs')
    .select('*')
    // Matches getRecentLogs / getLogsInRange. This was the one log query of the
    // three that did not filter cancelled, which is how a discarded session
    // still reached /app/you. Discard now deletes the row outright, so this is
    // for rows cancelled before that change.
    .neq('status', 'cancelled')
    .order('log_date', { ascending: true });
  return (data as WorkoutLog[]) ?? [];
}

export async function getLogById(
  id: string,
  client: SupabaseClient = supabase,
): Promise<WorkoutLog | null> {
  const { data } = await client.from('workout_logs').select('*').eq('id', id).maybeSingle();
  return (data as WorkoutLog) ?? null;
}

// The caller's log accepted from this shared item, if any. The
// (owner_user_id, shared_item_id) unique index makes it at most one, and RLS
// scopes the read to the caller's own rows.
export async function getLogBySharedItem(
  sharedItemId: string,
  client: SupabaseClient = supabase,
): Promise<WorkoutLog | null> {
  const { data } = await client
    .from('workout_logs')
    .select('*')
    .eq('shared_item_id', sharedItemId)
    .maybeSingle();
  return (data as WorkoutLog) ?? null;
}

// ---- movement library writes (custom movements only; RLS forbids touching the
// shared library, where owner_user_id IS NULL — see migration 0005) ----

export type MovementInput = {
  name: string;
  category: string | null;
  primary_metric: MetricKey;
  default_rest_seconds: number;
  // Set for library subroutines: kind 'subroutine', notes = description, url = link.
  kind?: ItemKind;
  notes?: string | null;
  url?: string | null;
  // Optional so every existing call site compiles unchanged.
  taxonomy?: MovementTaxonomyOverride | null;
  /** Movements inside a subroutine (0056). Omit it unless it is set or changing. */
  routine?: SubroutineRoutine | null;
};

// `copy` keeps a SENDER's tags and default metrics when a friend's custom
// movement is copied into the receiver's library (§5.7). Every other caller
// omits it and gets what it always got: no tags, the primary metric only.
export async function createMovement(
  input: MovementInput,
  copy?: { tags: string[]; default_metrics: MetricKey[] },
): Promise<Movement | null> {
  // getSession, not getUser: getUser is a network round-trip to the auth
  // server before the insert, which doubled the chance a gym-signal phone lost
  // the write. RLS checks owner_user_id = auth.uid() on the insert regardless.
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) return null;
  const { data, error } = await supabase
    .from('movements')
    .insert({
      ...input,
      tags: copy?.tags ?? [],
      default_metrics: copy?.default_metrics.length ? copy.default_metrics : [input.primary_metric],
      owner_user_id: user.id,
    })
    .select('*')
    .single();
  if (error) return null;
  return data as Movement;
}

/**
 * Save a body-map mapping for a logged name. Logging a new name already creates
 * an owner row with no taxonomy, and movements_owner_name_unique (0045) allows
 * one row per owner per lower(trim(name)) — so an insert alone failed for
 * nearly every unmapped movement, and the sheet just stayed open. Update that
 * row when it exists; create one (from `input`) only when it does not.
 */
export async function saveMovementTaxonomy(
  input: MovementInput & { taxonomy: MovementTaxonomyOverride },
): Promise<boolean> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) return false;
  const { data: rows, error } = await supabase
    .from('movements')
    .select('id, name')
    .eq('owner_user_id', user.id);
  if (error) return false;
  const key = input.name.trim().toLowerCase();
  const existing = (rows ?? []).find((r) => r.name.trim().toLowerCase() === key);
  if (!existing) return (await createMovement(input)) !== null;
  const { error: updateError } = await supabase
    .from('movements')
    .update({ taxonomy: input.taxonomy })
    .eq('id', existing.id);
  return !updateError;
}

export async function updateMovement(id: string, patch: MovementInput): Promise<boolean> {
  const { error } = await supabase
    .from('movements')
    .update({ ...patch, default_metrics: [patch.primary_metric] })
    .eq('id', id);
  return !error;
}

export async function deleteMovement(id: string): Promise<boolean> {
  const { error } = await supabase.from('movements').delete().eq('id', id);
  return !error;
}

// ---- favourites (0056): movements and subroutines the athlete starred ----

/** Starred movement ids. Null when they could not be read, so a caller can keep
 *  what it already shows instead of wiping every star. */
export async function getFavoriteIds(): Promise<string[] | null> {
  const { data, error } = await supabase.from('movement_favorites').select('movement_id');
  if (error) return null;
  return ((data as { movement_id: string }[]) ?? []).map((r) => r.movement_id);
}

export async function setFavorite(movementId: string, on: boolean): Promise<boolean> {
  // getSession, not getUser — same gym-signal reason as createMovement.
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) return false;
  const table = supabase.from('movement_favorites');
  const { error } = on
    ? await table.upsert(
        { owner_user_id: user.id, movement_id: movementId },
        { onConflict: 'owner_user_id,movement_id', ignoreDuplicates: true },
      )
    : await table.delete().eq('owner_user_id', user.id).eq('movement_id', movementId);
  return !error;
}

// ---- sessions (saved workout templates; owner-scoped by RLS) ----

export async function getSessions(client: SupabaseClient = supabase): Promise<Session[]> {
  const { data } = await client
    .from('sessions')
    .select('*')
    .order('created_at', { ascending: false });
  return (data as Session[]) ?? [];
}

export async function getSessionById(
  id: string,
  client: SupabaseClient = supabase,
): Promise<Session | null> {
  const { data } = await client.from('sessions').select('*').eq('id', id).maybeSingle();
  return (data as Session) ?? null;
}

export type SessionInput = {
  name: string;
  tags: string[];
  frame: SessionFrame;
  source_plan_id?: string | null;
  source_day_key?: string | null;
  is_mini?: boolean;
  // Structured-session fields (0023). Optional; legacy strength sessions omit them.
  session_type?: SessionType | null;
  time_cap_seconds?: number | null;
  duration_seconds?: number | null;
  rounds?: number | null;
  partner?: boolean;
  instructions?: string | null;
  source?: string | null;
  source_text?: string | null;
  // Stable per-workout provenance key (e.g. 'benchmark/fran'), set on imported
  // rows so a re-import is idempotent — see supabase/migrations/0027.
  source_ref?: string | null;
};

export async function createSession(input: SessionInput): Promise<Session | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase
    .from('sessions')
    .insert({ ...input, owner_user_id: user.id })
    .select('*')
    .single();
  if (error) return null;
  return data as Session;
}

export async function updateSession(
  id: string,
  patch: Partial<SessionInput>,
): Promise<boolean> {
  const { error } = await supabase.from('sessions').update(patch).eq('id', id);
  return !error;
}

export async function deleteSession(id: string): Promise<boolean> {
  const { error } = await supabase.from('sessions').delete().eq('id', id);
  return !error;
}

// ---- fitness assessments (Stats spider chart; owner-scoped by RLS, anon reads
// only the showcase profile's snapshots) ----

export async function getAssessments(
  client: SupabaseClient = supabase,
): Promise<FitnessAssessment[]> {
  const { data } = await client
    .from('fitness_assessments')
    .select('*')
    .order('taken_at', { ascending: false });
  return (data as FitnessAssessment[]) ?? [];
}

export async function createAssessment(scores: AspectScores): Promise<FitnessAssessment | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase
    .from('fitness_assessments')
    .insert({ owner_user_id: user.id, scores })
    .select('*')
    .single();
  if (error) return null;
  // A check-in overrides the derived radar for the next ASPECT_OVERRIDE_DAYS, so
  // it changes what Stats should draw. Without this the cached read-path would
  // keep serving the pre-check-in radar on any screen reached by link rather
  // than by reload — the same staleness the log writers below clear for.
  clearQueryCache();
  return data as FitnessAssessment;
}

// ---- aspect_snapshots (derived radar history; owner-scoped by RLS, anon reads
// only the showcase profile's rows) ----

/**
 * Snapshots in an inclusive ymd range, oldest first.
 *
 * Filtered to the current ASPECT_METRICS_VERSION. Migration 0019 clears stale
 * rows, but this is the guard that matters: a row written under an older
 * definition of a metric must never reach a baseline, because the median of two
 * different definitions of "strength" describes neither and looks entirely
 * normal on the chart.
 */
export async function getAspectSnapshots(
  from: string,
  to: string,
  client: SupabaseClient = supabase,
): Promise<AspectSnapshot[]> {
  const { data } = await client
    .from('aspect_snapshots')
    .select('*')
    .eq('metrics_version', ASPECT_METRICS_VERSION)
    .gte('period_end', from)
    .lte('period_end', to)
    .order('period_end', { ascending: true });
  return (data as AspectSnapshot[]) ?? [];
}

/**
 * Idempotent upsert on (owner_user_id, period_end, window_days) — recomputing a
 * period overwrites it rather than accumulating duplicates. The owner comes from
 * the session, never from the caller.
 */
export async function upsertAspectSnapshots(rows: AspectSnapshotInput[]): Promise<boolean> {
  if (rows.length === 0) return true;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { error } = await supabase.from('aspect_snapshots').upsert(
    rows.map((r) => ({
      ...r,
      owner_user_id: user.id,
      metrics_version: ASPECT_METRICS_VERSION,
      computed_at: new Date().toISOString(),
    })),
    { onConflict: 'owner_user_id,period_end,window_days' },
  );
  return !error;
}

// ---- write paths (authenticated only; owner_user_id is set from the session) ----

// The three log writers below clear the read-path cache in queryCache.ts. That
// Map survives every ClientRouter navigation, and until this was added its only
// invalidation was signOut() — so a log written here stayed invisible on any
// screen reached by link rather than by reload, which is one of the ways Home's
// stats appeared frozen. Clearing wholesale is deliberate: a log write also
// moves the streak, the program week and the timeline, so evicting by key would
// just be a list to forget to update.
export async function createLog(
  row: Partial<WorkoutLog> & { log_date: string },
): Promise<WorkoutLog | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase
    .from('workout_logs')
    .insert({ ...row, owner_user_id: user.id })
    .select('*')
    .single();
  if (error) return null;
  clearQueryCache();
  return data as WorkoutLog;
}

export async function updateLog(id: string, patch: Partial<WorkoutLog>): Promise<boolean> {
  const { error } = await supabase.from('workout_logs').update(patch).eq('id', id);
  if (!error) clearQueryCache();
  return !error;
}

export async function deleteLog(id: string): Promise<boolean> {
  const { error } = await supabase.from('workout_logs').delete().eq('id', id);
  if (!error) clearQueryCache();
  return !error;
}

// Insert a plan and make it the active one (the partial unique index allows a
// single active plan per owner, so deactivate any existing active first).
// `{ activate: false }` inserts it inactive and leaves the current plan alone —
// "Save for later" on a plan a friend sent. Callers never validate here:
// validateParsedPlan runs before this, always.
export async function createPlan(
  parsed: ParsedPlan,
  sourceMarkdown: string,
  opts: { activate?: boolean } = {},
): Promise<Plan | null> {
  const activate = opts.activate ?? true;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  if (activate) {
    await supabase
      .from('plans')
      .update({ is_active: false })
      .eq('owner_user_id', user.id)
      .eq('is_active', true);
  }
  const { data, error } = await supabase
    .from('plans')
    .insert({
      owner_user_id: user.id,
      name: parsed.title,
      start_date: parsed.startDate,
      end_date: parsed.endDate,
      source_markdown: sourceMarkdown,
      parsed,
      is_active: activate,
    })
    .select('*')
    .single();
  if (error) return null;
  return data as Plan;
}

// Overwrite a plan's parsed content (plan edit mode autosave). Owner-scoped by RLS.
export async function updatePlan(id: string, parsed: ParsedPlan): Promise<boolean> {
  const { error } = await supabase.from('plans').update({ parsed }).eq('id', id);
  return !error;
}

// Substitution memory for the current plan (newest/most-used first), used to
// surface "you usually swap X → Y" suggestions in the Logger.
export async function getMovementSubs(planId: string | null): Promise<MovementSub[]> {
  const base = supabase.from('movement_subs').select('*').is('dismissed_at', null);
  const scoped = planId ? base.eq('plan_id', planId) : base.is('plan_id', null);
  const { data } = await scoped.order('count', { ascending: false });
  return (data as MovementSub[]) ?? [];
}

// Record a substitution (insert or bump count) via the security-invoker RPC.
export async function bumpMovementSub(
  planId: string | null,
  dayKey: string | null,
  original: string,
  replacement: string,
): Promise<void> {
  await supabase.rpc('bump_movement_sub', {
    p_plan_id: planId,
    p_day_key: dayKey,
    p_original: original,
    p_replacement: replacement,
  });
}

// Dismiss a substitution suggestion so it stops surfacing in the picker.
export async function dismissMovementSub(id: string): Promise<void> {
  await supabase.from('movement_subs').update({ dismissed_at: new Date().toISOString() }).eq('id', id);
}

// ---- plan templates (0050): the curated catalogue a new user can start from
// instead of authoring a plan. Separate from `plans` on purpose — see the
// migration header. ----

export async function getPlanTemplates(): Promise<PlanTemplate[]> {
  const { data } = await supabase
    .from('plan_templates')
    .select('*')
    .order('sort_order', { ascending: true });
  return (data as PlanTemplate[]) ?? [];
}

// Copy a template into a new owned plan and activate it. The template's dates
// are the author's; the Logger derives the program week from start_date, so
// they are re-based to today or a new user would open the plan mid-program.
export async function adoptPlanTemplate(template: PlanTemplate): Promise<Plan | null> {
  return createPlan(rebasePlanDates(template.parsed, new Date()), '');
}

// ---- friends and send-to (migrations 0052, 0053; SPEC §7C).
// Thin wrappers over the security-definer RPCs: every write, and every read of
// another user's name, goes through one of them. send_shared_items raises a
// bare error code as the message ('not_friends', 'payload_too_large', ...) and
// names what it refused in the DETAIL (ids, or a number), surfaced here as
// `error` / `detail`. request_friend RETURNS its refusal instead (so the
// attempt it records for the rate limit is not rolled back), and request
// failures are deliberately ONE code — unknown code, self, already paired and
// blocked all look alike, so a code cannot be probed. The full code lists are
// FRIEND_REQUEST_ERRORS / SEND_ERRORS in components/friends/friendCopy.ts.
// ----

/** RPC error code from a PostgREST error (the exception message), or 'failed'. */
function rpcError(error: { message?: string } | null): string {
  const m = error?.message ?? '';
  return /^[a-z_]+$/.test(m) ? m : 'failed';
}

/** The caller's friend code, created on first use; `rotate` replaces it. */
export async function getMyFriendCode(rotate = false): Promise<string | null> {
  const { data, error } = await supabase.rpc('my_friend_code', { p_rotate: rotate });
  return error ? null : (data as string);
}

export type RpcResult<T = undefined> = { ok: true; value: T } | { ok: false; error: string; detail?: string };

/** 'friend_request_failed' covers every reason about the code; the others are
 *  the caller's own state ('request_cap', 'too_many_attempts'). */
export async function requestFriend(code: string): Promise<RpcResult<string>> {
  const { data, error } = await supabase.rpc('request_friend', { p_code: code });
  if (error) return { ok: false, error: rpcError(error) };
  const res = data as { ok?: boolean; id?: string; error?: string } | null;
  if (!res?.ok || !res.id) return { ok: false, error: res?.error ?? 'failed' };
  clearQueryCache();
  return { ok: true, value: res.id };
}

export async function respondFriend(friendshipId: string, accept: boolean): Promise<boolean> {
  const { error } = await supabase.rpc('respond_friend', { p_id: friendshipId, p_accept: accept });
  if (!error) clearQueryCache();
  return !error;
}

/** Unfriend / cancel / decline, or block. Block deletes that person's pending
 *  items to you; neither touches a log you already accepted. */
export async function removeFriend(friendshipId: string, block = false): Promise<boolean> {
  const { error } = await supabase.rpc('remove_friend', { p_id: friendshipId, p_block: block });
  if (!error) clearQueryCache();
  return !error;
}

export async function listFriends(): Promise<FriendSummary[]> {
  const { data, error } = await supabase.rpc('list_friends');
  return error ? [] : ((data as FriendSummary[]) ?? []);
}

/** Snapshot own `done` logs (or plans) to one accepted friend, as one batch.
 *  Errors: SEND_ERRORS; `detail` is the refused ids (comma-separated) for
 *  not_owned / not_done / payload_too_large, the cap for batch_size, and the
 *  items still sendable today for daily_cap. */
export async function sendSharedItems(
  recipientId: string,
  kind: SharedItemKind,
  ids: string[],
): Promise<RpcResult<string>> {
  const { data, error } = await supabase.rpc('send_shared_items', {
    p_recipient: recipientId,
    p_kind: kind,
    p_ids: ids,
  });
  if (error) return { ok: false, error: rpcError(error), detail: (error as { details?: string }).details ?? undefined };
  return { ok: true, value: data as string };
}

/** Recipient acts on a pending item. An accepted LOG must pass the id of the
 *  caller's own row that carries this shared_item_id; a plan passes none. */
export async function setSharedItemStatus(
  itemId: string,
  status: Extract<SharedItemStatus, 'accepted' | 'dismissed'>,
  logId: string | null = null,
): Promise<boolean> {
  const { error } = await supabase.rpc('set_shared_item_status', {
    p_id: itemId,
    p_status: status,
    p_log_id: logId,
  });
  if (!error) clearQueryCache();
  return !error;
}

/** Batches of the caller's sent items a friend accepted (§12.4). */
export async function listAcceptances(): Promise<Acceptance[]> {
  const { data, error } = await supabase.rpc('list_acceptances');
  return error ? [] : ((data as Acceptance[]) ?? []);
}

export async function markAcceptancesSeen(batchIds: string[]): Promise<boolean> {
  if (batchIds.length === 0) return true;
  const { error } = await supabase.rpc('mark_acceptances_seen', { p_batch_ids: batchIds });
  if (!error) clearQueryCache();
  return !error;
}

/** Delete the caller's logs that came from these accepted items (§12.5).
 *  `dryRun` only counts: `edited` = logs changed since they were accepted. */
export async function removeAcceptedItems(
  itemIds: string[],
  dryRun: boolean,
): Promise<{ total: number; edited: number } | null> {
  const { data, error } = await supabase.rpc('remove_accepted_items', {
    p_ids: itemIds,
    p_dry_run: dryRun,
  });
  if (error) return null;
  if (!dryRun) clearQueryCache();
  return data as { total: number; edited: number };
}

export interface InboxPage {
  /** Every row of the one batch on this page, in send order. */
  items: SharedItem[];
  batch: InboxBatch | null;
  /** 0-based position of `batch` among `total` batches, newest first. */
  index: number;
  total: number;
  /** Neighbouring batch ids, so a caller can move to a batch by id after the
   *  list has changed under it (an accept that empties this batch). */
  newerId: string | null;
  olderId: string | null;
}

/**
 * One BATCH of the caller's inbox per page — a batch is never split across
 * pages. Reads the batch list (list_inbox_batches, newest first), then the
 * rows of one batch in `statuses`. `batchId`, when it is still listed, wins
 * over `page`; `page` is clamped to the list. RLS scopes both reads to rows
 * where the caller is the recipient.
 */
export async function getInboxPage(
  page: number,
  statuses: SharedItemStatus[] = ['pending'],
  batchId?: string | null,
): Promise<InboxPage> {
  const { data: list } = await supabase.rpc('list_inbox_batches', { p_statuses: statuses });
  const batches = (list as InboxBatch[] | null) ?? [];
  const byId = batchId ? batches.findIndex((b) => b.batch_id === batchId) : -1;
  const index = byId >= 0 ? byId : Math.min(Math.max(0, Math.floor(page)), Math.max(0, batches.length - 1));
  const batch = batches[index] ?? null;
  let items: SharedItem[] = [];
  if (batch) {
    const { data } = await supabase
      .from('shared_items')
      .select('*')
      .eq('batch_id', batch.batch_id)
      .in('status', statuses)
      .order('item_date', { ascending: true, nullsFirst: true })
      .order('id', { ascending: true });
    items = (data as SharedItem[]) ?? [];
  }
  return {
    items,
    batch,
    index,
    total: batches.length,
    newerId: batches[index - 1]?.batch_id ?? null,
    olderId: batches[index + 1]?.batch_id ?? null,
  };
}

/** Sender names for the caller's inbox rows by id — the To review list's
 *  "from Sam", which no longer depends on which history batch is on screen. */
export async function getSharedItemSenders(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  const { data } = await supabase.from('shared_items').select('id, sender_name').in('id', ids);
  for (const r of (data as { id: string; sender_name: string }[] | null) ?? []) out.set(r.id, r.sender_name);
  return out;
}

/** One inbox row by id (recipient only, under RLS) — the Logger reads the
 *  sender's name for a review row from it. */
export async function getSharedItem(
  id: string,
  client: SupabaseClient = supabase,
): Promise<SharedItem | null> {
  const { data } = await client.from('shared_items').select('*').eq('id', id).maybeSingle();
  return (data as SharedItem) ?? null;
}

export interface InboxCounts {
  pendingItems: number;
  friendRequests: number;
  needsReview: number;
  unseenAcceptances: number;
  /** What the bell shows. */
  total: number;
}

/** Bell count, read on page load only (no realtime, no polling). */
export async function getInboxCounts(): Promise<InboxCounts> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const zero = { pendingItems: 0, friendRequests: 0, needsReview: 0, unseenAcceptances: 0, total: 0 };
  if (!user) return zero;
  const [items, requests, review, acceptances] = await Promise.all([
    supabase.from('shared_items').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    supabase
      .from('friendships')
      .select('id', { count: 'exact', head: true })
      .eq('addressee_id', user.id)
      .eq('status', 'pending'),
    supabase.from('workout_logs').select('id', { count: 'exact', head: true }).eq('status', 'needs_review'),
    listAcceptances(),
  ]);
  const counts = {
    pendingItems: items.count ?? 0,
    friendRequests: requests.count ?? 0,
    needsReview: review.count ?? 0,
    unseenAcceptances: acceptances.filter((a) => !a.seen).length,
  };
  return {
    ...counts,
    total: counts.pendingItems + counts.friendRequests + counts.needsReview + counts.unseenAcceptances,
  };
}

// ---- share tokens (SPEC §7B). The client stores only the token_hash; the raw
// token is shown once and resolved later by the share-read edge function. ----

export type ShareInput = {
  token_hash: string;
  scope: ShareScope;
  resource_id: string | null;
  label: string | null;
  expires_at: string | null;
};

export async function createShare(input: ShareInput): Promise<Share | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase
    .from('shares')
    .insert({ ...input, owner_user_id: user.id })
    .select('*')
    .single();
  if (error) return null;
  return data as Share;
}

export async function getShares(): Promise<Share[]> {
  const { data } = await supabase
    .from('shares')
    .select('*')
    .order('created_at', { ascending: false });
  return (data as Share[]) ?? [];
}

export async function revokeShare(id: string): Promise<boolean> {
  const { error } = await supabase.from('shares').update({ revoked: true }).eq('id', id);
  return !error;
}

// ---- recommendations (Coach). Reads are owner-scoped by RLS; owner insert/
// update enabled in migration 0007 for on-demand generation + dispositions. ----

export async function getRecommendations(
  client: SupabaseClient = supabase,
): Promise<Recommendation[]> {
  const { data } = await client
    .from('recommendations')
    .select('*')
    .order('created_at', { ascending: false });
  return (data as Recommendation[]) ?? [];
}

/**
 * Write the deterministic coach's findings, one row per (rule, period).
 *
 * UPSERT, NOT INSERT. Re-running a check-in the same week must refresh the live
 * row for a rule rather than mint a second one; the conflict target is the
 * partial unique index added in migration 0036. (The `coach` edge function still
 * inserts its own rows server-side, with no rule_id, which is why that index is
 * partial rather than a table constraint.)
 *
 * `status` is set only ON INSERT. Re-opening a row the athlete has already
 * acted on or dismissed would undo their decision, and the cooldown in
 * lib/coach/evaluate.ts is what keeps the coach quiet in that case — so the
 * update path deliberately leaves status, disposition and snooze_until alone.
 */
export async function upsertCoachFindings(rows: CoachRecInput[]): Promise<boolean> {
  if (rows.length === 0) return true;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { error } = await supabase.from('recommendations').upsert(
    rows.map((r) => ({ ...r, owner_user_id: user.id, status: 'open' })),
    // The conflict target is `recommendations_rule_period_idx`, which migration
    // 0038 had to make NON-PARTIAL: PostgREST can only send a column list here,
    // and Postgres refuses to infer a partial index without repeating its
    // predicate (42P10). Do not re-add a `where` clause to that index.
    { onConflict: 'owner_user_id,rule_id,period_key', ignoreDuplicates: false },
  );
  // Log the real Postgres error. Returning a bare boolean is what let 42P10
  // reach the user as an unexplained "Check-in failed" for every run between
  // 0036 and 0038, with nothing anywhere saying why.
  if (error) console.error('upsertCoachFindings failed', error);
  return !error;
}

/**
 * Persist this check-in's drift readings — every rule that could be measured,
 * whether or not it spoke.
 *
 * UPSERT ON (owner, rule, day). Two check-ins on one day are two views of the
 * same 28-day window, not two samples; collapsing them is what stops an anxious
 * afternoon of tapping from out-voting a month of training in the trajectory.
 *
 * Failure is logged and reported, never swallowed. A write path that cannot
 * report failure hides a schema fault indefinitely — the lesson `user_stats`
 * taught this codebase (docs/LESSONS.md), and the reason `upsertCoachFindings`
 * logs its Postgres error rather than returning a bare boolean.
 */
export async function upsertCoachObservations(
  rows: CoachObservationInput[],
): Promise<boolean> {
  if (rows.length === 0) return true;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { error } = await supabase.from('coach_observations').upsert(
    rows.map((r) => ({ ...r, owner_user_id: user.id })),
    // Non-partial unique index `coach_observations_rule_day_idx`. Do not add a
    // predicate to it: PostgREST can only send a column list here and Postgres
    // refuses to infer a partial index without repeating it (42P10, migration
    // 0038's bug).
    { onConflict: 'owner_user_id,rule_id,observed_on', ignoreDuplicates: false },
  );
  if (error) console.error('upsertCoachObservations failed', error);
  return !error;
}

/**
 * The trajectory substrate: readings from the last `days` days, oldest first.
 *
 * Oldest-first because every consumer in recurrence.ts walks the series
 * forward — sorting it there instead would mean each caller re-deriving the
 * order the query already knows.
 */
export async function getCoachObservations(
  days = 180,
  client: SupabaseClient = supabase,
): Promise<CoachObservation[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const { data } = await client
    .from('coach_observations')
    .select('*')
    .gte('observed_on', since)
    .order('observed_on', { ascending: true });
  return (data as CoachObservation[]) ?? [];
}

// ---- LLM cross-pollination (0043). Rows are written out of band by a Claude
// Code session against the athlete's own data — the same shape as
// `rx_deep_results`. There is no client path that AUTHORS one: every row here is
// either narrative the app renders or calibration the engine reads, and both are
// reviewed by src/lib/coach/governor.ts at read time rather than trusted at
// write. The only client writes are the athlete's answer to a brief (0044). ----

export async function getCoachBriefs(
  client: SupabaseClient = supabase,
): Promise<CoachBrief[]> {
  const { data } = await client
    .from('coach_briefs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(20);
  return (data as CoachBrief[]) ?? [];
}

/**
 * The athlete's answer to a brief (migration 0044): did it, modified, snooze.
 * The one client write on these tables, and it is the athlete's, not a model's —
 * it decides whether a brief is shown and nothing in src/lib/coach/** reads it.
 */
export async function updateCoachBrief(
  id: string,
  patch: Partial<Pick<CoachBrief, 'status' | 'disposition' | 'disposition_note' | 'snooze_until'>>,
): Promise<boolean> {
  const { error } = await supabase.from('coach_briefs').update(patch).eq('id', id);
  if (error) console.error('updateCoachBrief failed', error);
  return !error;
}

/** Delete a brief outright. Owner-only under `cb_delete_own` (0043). */
export async function deleteCoachBrief(id: string): Promise<boolean> {
  const { error } = await supabase.from('coach_briefs').delete().eq('id', id);
  if (error) console.error('deleteCoachBrief failed', error);
  return !error;
}

export async function getCoachRuleNotes(
  client: SupabaseClient = supabase,
): Promise<CoachRuleNote[]> {
  const { data } = await client
    .from('coach_rule_notes')
    .select('*')
    .order('created_at', { ascending: false });
  return (data as CoachRuleNote[]) ?? [];
}

/** The athlete's notes on findings (migration 0048), newest first. */
export async function getCoachAthleteNotes(
  client: SupabaseClient = supabase,
): Promise<CoachAthleteNote[]> {
  const { data } = await client
    .from('coach_athlete_notes')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);
  return (data as CoachAthleteNote[]) ?? [];
}

/**
 * "Noted": attach context to a finding without deciding it. The finding's own
 * row is not touched, so it stays open and every cooldown is unaffected. The
 * weekly routine reads unreviewed notes; see docs/COACH_TUNING.md.
 */
export async function addCoachAthleteNote(
  rec: Pick<Recommendation, 'id' | 'rule_id'>,
  body: string,
): Promise<CoachAthleteNote | null> {
  const text = body.trim();
  if (!text) return null;
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return null;
  const { data, error } = await supabase
    .from('coach_athlete_notes')
    .insert({
      owner_user_id: u.user.id,
      recommendation_id: rec.id,
      rule_id: rec.rule_id,
      body: text,
    })
    .select('*')
    .single();
  if (error) console.error('addCoachAthleteNote failed', error);
  return (data as CoachAthleteNote) ?? null;
}

/** Delete one of your own notes. Owner-only under `can_delete_own` (0048). */
export async function deleteCoachAthleteNote(id: string): Promise<boolean> {
  const { error } = await supabase.from('coach_athlete_notes').delete().eq('id', id);
  if (error) console.error('deleteCoachAthleteNote failed', error);
  return !error;
}

export async function updateRecommendation(
  id: string,
  patch: Partial<Recommendation>,
): Promise<boolean> {
  const { error } = await supabase.from('recommendations').update(patch).eq('id', id);
  return !error;
}

// ---- Garmin integration (plan §6, §7). Reads are owner-scoped by RLS. Tokens
// are never exposed: connection state comes from the safe `garmin_connection_
// status` view (no token columns). All writes happen server-side (the import
// function / sync worker via service-role), so there are no client write paths
// here. ----

export async function getGarminConnection(
  client: SupabaseClient = supabase,
): Promise<GarminConnectionInfo | null> {
  const { data } = await client.from('garmin_connection_status').select('*').maybeSingle();
  return (data as GarminConnectionInfo) ?? null;
}

export async function getGarminActivities(
  limit = 50,
  client: SupabaseClient = supabase,
): Promise<GarminActivity[]> {
  const { data } = await client
    .from('garmin_activities')
    .select('*')
    .order('start_time', { ascending: false })
    .limit(limit);
  return (data as GarminActivity[]) ?? [];
}

export async function getGarminHealthDaily(
  from: string,
  to: string,
  client: SupabaseClient = supabase,
): Promise<GarminHealthDaily[]> {
  const { data } = await client
    .from('garmin_health_daily')
    .select('*')
    .gte('calendar_date', from)
    .lte('calendar_date', to)
    .order('calendar_date', { ascending: true });
  return (data as GarminHealthDaily[]) ?? [];
}

// ---- rx deep enrichment (retrieval-depth cross-door porting) ----
// Read-only here: rows are written by a Claude Code session via the
// `/rx-deep-retrieve|contradiction-check|counter-external --door fitness`
// commands. Owner-scoped by RLS, same as recommendations.
export async function getDeepResults(
  recId: string,
  client: SupabaseClient = supabase,
): Promise<RxDeepResult[]> {
  const { data } = await client
    .from('rx_deep_results')
    .select('*')
    .eq('rec_id', recId)
    .order('created_at', { ascending: false });
  return (data as RxDeepResult[]) ?? [];
}

// ---- meal_logs (owner-only by RLS; deliberately no anon read) ----

/**
 * The one door meal rows come through, so normalisation lives here rather than
 * at each callsite — the argument getUserStats makes. Two things are fixed here
 * and nowhere else:
 *
 *   1. Postgres `time` arrives as 'HH:MM:SS'. <input type="time"> requires
 *      'HH:MM' and renders BLANK for anything else, silently.
 *   2. size/kind/source are unconstrained text, so a value written by an older
 *      build may not be a key we know. Unknown falls back to the MEAL_DEFAULTS
 *      value rather than null — the columns are NOT NULL and the UI always has
 *      a selection.
 */
function normalizeMealLog(row: MealLog): MealLog {
  return {
    ...row,
    eaten_time: row.eaten_time.slice(0, 5),
    ...normalizeMealShape(row),
    preset_id: typeof row.preset_id === 'string' ? row.preset_id : null,
  };
}

// The fields meal_logs and meal_presets share, guarded identically.
function normalizeMealShape(row: {
  size: unknown;
  kind: unknown;
  source: unknown;
  tags: unknown;
  tag_mix: unknown;
  carb_fibre_pct?: unknown;
}) {
  return {
    size: isMealSizeKey(row.size) ? row.size : MEAL_DEFAULTS.size,
    kind: isMealKindKey(row.kind) ? row.kind : MEAL_DEFAULTS.kind,
    source: isMealSourceKey(row.source) ? row.source : MEAL_DEFAULTS.source,
    tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
    // Missing (pre-migration rows) or malformed reads as "no mix". Guarded here
    // so no component has to defend against a non-object.
    tag_mix:
      row.tag_mix && typeof row.tag_mix === 'object' && !Array.isArray(row.tag_mix)
        ? (row.tag_mix as MealTagMix)
        : null,
    // Pre-0047 rows have no column at all; anything off the step list is noise.
    carb_fibre_pct: (MEAL_CARB_FIBRE_STEPS as readonly unknown[]).includes(row.carb_fibre_pct)
      ? (row.carb_fibre_pct as number)
      : null,
  };
}

export async function getMealLogs(
  limit = 100,
  client: SupabaseClient = supabase,
): Promise<MealLog[]> {
  const { data } = await client
    .from('meal_logs')
    .select('*')
    .order('log_date', { ascending: false })
    .order('eaten_time', { ascending: false })
    .limit(limit);
  return ((data as MealLog[]) ?? []).map(normalizeMealLog);
}

export async function getMealLogsInRange(
  from: string,
  to: string,
  client: SupabaseClient = supabase,
): Promise<MealLog[]> {
  const { data } = await client
    .from('meal_logs')
    .select('*')
    .gte('log_date', from)
    .lte('log_date', to)
    .order('log_date', { ascending: false })
    .order('eaten_time', { ascending: false });
  return ((data as MealLog[]) ?? []).map(normalizeMealLog);
}

export async function createMealLog(input: MealLogInput): Promise<MealLog | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase
    .from('meal_logs')
    .insert({ ...input, owner_user_id: user.id })
    .select('*')
    .single();
  if (error) return null;
  clearQueryCache();
  return normalizeMealLog(data as MealLog);
}

export async function updateMealLog(id: string, patch: Partial<MealLogInput>): Promise<boolean> {
  const { error } = await supabase
    .from('meal_logs')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (!error) clearQueryCache();
  return !error;
}

export async function deleteMealLog(id: string): Promise<boolean> {
  const { error } = await supabase.from('meal_logs').delete().eq('id', id);
  if (!error) clearQueryCache();
  return !error;
}

// ---- meal_presets (saved meals; owner-only by RLS, no anon read — 0047) ----

function normalizeMealPreset(row: MealPreset): MealPreset {
  return { ...row, ...normalizeMealShape(row) };
}

/** Newest first: the spec's "newly created shortcuts go before older ones". */
export async function getMealPresets(client: SupabaseClient = supabase): Promise<MealPreset[]> {
  const { data } = await client
    .from('meal_presets')
    .select('*')
    .order('created_at', { ascending: false });
  return ((data as MealPreset[]) ?? []).map(normalizeMealPreset);
}

/** `duplicate` is the unique (owner, lower(trim(name))) index refusing the row. */
export type MealPresetWrite =
  | { ok: true; preset: MealPreset }
  | { ok: false; error: 'duplicate' | 'failed' };

const PG_UNIQUE_VIOLATION = '23505';

export async function createMealPreset(input: MealPresetInput): Promise<MealPresetWrite> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'failed' };
  const { data, error } = await supabase
    .from('meal_presets')
    .insert({ ...input, name: input.name.trim(), owner_user_id: user.id })
    .select('*')
    .single();
  if (error) return { ok: false, error: error.code === PG_UNIQUE_VIOLATION ? 'duplicate' : 'failed' };
  clearQueryCache();
  return { ok: true, preset: normalizeMealPreset(data as MealPreset) };
}

export async function updateMealPreset(id: string, input: MealPresetInput): Promise<MealPresetWrite> {
  const { data, error } = await supabase
    .from('meal_presets')
    .update({ ...input, name: input.name.trim(), updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single();
  if (error) return { ok: false, error: error.code === PG_UNIQUE_VIOLATION ? 'duplicate' : 'failed' };
  clearQueryCache();
  return { ok: true, preset: normalizeMealPreset(data as MealPreset) };
}

/** Logged meals keep their values; their preset_id is nulled by the FK. */
export async function deleteMealPreset(id: string): Promise<boolean> {
  const { error } = await supabase.from('meal_presets').delete().eq('id', id);
  if (!error) clearQueryCache();
  return !error;
}

// ---- Holidays (0049) ----
// A planned break is a date range, not a log — see the migration header. Reads
// degrade to [] on ANY error, including the table not existing yet: the
// migration ships in the same change as the UI, and every reader of holidays
// must keep working for an account (or a database) that has none.

export async function getHolidays(client: SupabaseClient = supabase): Promise<Holiday[]> {
  const { data, error } = await client
    .from('holidays')
    .select('*')
    .order('starts_on', { ascending: true });
  if (error) return [];
  return (data as Holiday[]) ?? [];
}

export type HolidayInput = {
  kind: HolidayKind;
  name: string | null;
  starts_on: string;
  ends_on: string;
};

/** `overlap` is the exclusion constraint refusing the range. */
export type HolidayWrite =
  | { ok: true; holiday: Holiday }
  | { ok: false; error: 'overlap' | 'failed' };

const PG_EXCLUSION_VIOLATION = '23P01';

function holidayRow(input: HolidayInput): HolidayInput {
  const name = input.name?.trim() ?? '';
  return { ...input, name: name.length > 0 ? name : null };
}

export async function createHoliday(input: HolidayInput): Promise<HolidayWrite> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'failed' };
  const { data, error } = await supabase
    .from('holidays')
    .insert({ ...holidayRow(input), owner_user_id: user.id })
    .select('*')
    .single();
  if (error) return { ok: false, error: error.code === PG_EXCLUSION_VIOLATION ? 'overlap' : 'failed' };
  clearQueryCache();
  return { ok: true, holiday: data as Holiday };
}

export async function updateHoliday(id: string, input: HolidayInput): Promise<HolidayWrite> {
  const { data, error } = await supabase
    .from('holidays')
    .update({ ...holidayRow(input), updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single();
  if (error) return { ok: false, error: error.code === PG_EXCLUSION_VIOLATION ? 'overlap' : 'failed' };
  clearQueryCache();
  return { ok: true, holiday: data as Holiday };
}

export async function deleteHoliday(id: string): Promise<boolean> {
  const { error } = await supabase.from('holidays').delete().eq('id', id);
  if (!error) clearQueryCache();
  return !error;
}
