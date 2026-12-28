# Verocity v2 — Build Specification

> Status: **built and shipped.** This is the design record, not a plan. Where it
> describes intent and the code disagrees, the code wins — check
> `docs/LESSONS.md` before assuming a section here is current.
> Hard rules live in `CLAUDE.md` and are not restated here.

---

## 1. Vision

Rebuild Verocity — a strength/training logger — as a faster, better-looking,
multi-profile app with a public **view-only showcase**. Keep the distinctive
Swiss-minimalist identity but elevate the visuals and motion, run nearly all
compute off Vercel (to preserve free-tier headroom for other apps), and put real
per-profile auth in front of the data so the read-only guarantee is enforced by
the database, not the UI.

"Modeled after the original" = **feature parity baseline, then enhance.** The
original's full feature inventory is captured in §9; v2 enhancements in §10.

---

## 2. Constraints (non-negotiable)

- **Vercel free tier must stay light.** Vercel should mostly serve static assets.
  Push DB, auth, realtime, and any server compute to Supabase / Railway so we can
  keep adding apps to the same Vercel account without exhausting function
  invocations or bandwidth.
- **View-only profile must be truly read-only** — no path to write the DB, served
  fast at/near the edge.
- **Scale target: < 100 profiles.** Small, known user set. This permits an
  invite-gated signup without heavy multi-tenant machinery.
- **No vendor lock-in we can't escape.** Supabase is plain Postgres underneath;
  data is portable.

---

## 3. Decisions (LOCKED)

| Area | Decision |
|---|---|
| Frontend | **Astro + React islands.** Static-first HTML; React islands only for interactive screens (Logger, Stats, pickers). |
| Data/Auth/Realtime | **Supabase** (Postgres + Auth + RLS + Realtime + Edge Functions). |
| Heavy jobs | **Railway**, only where Supabase Edge Functions fall short (e.g. future scheduled "coach" engine). Not needed for the core app. |
| Auth | **Real per-profile auth** (Supabase Auth) + a **public read-only role** for the showcase profile. RLS enforces read-only server-side. |
| Visibility | **Private by default** — each profile reads only its own data. Cross-user access is explicit, via **share links** (read-only tokens) or a **friend-addressed snapshot** (§7C). |
| View-only | **Both**: one always-on **public showcase** profile *and* **per-profile share links** for any profile/plan/log. |
| Signup | **Invite codes** — new profiles require a valid code (caps at <100). |
| Visual | **Keep & elevate** the Swiss-minimalist identity (no fresh redesign). |
| AI | **Deferred to later phases.** Build the core logging app first; plan-parsing and the recommendations "coach" come later (see §12). |
| Hosting | Astro static/edge output on **Vercel**; Supabase managed; Railway optional. |

---

## 4. Target Architecture


```
                         ┌─────────────────────────────┐
   Browser (PWA)         │  Vercel (static + edge)     │
   ───────────────       │  Astro build output         │
   Astro pages    ◄──────┤  - static HTML/CSS/JS        │
   + React islands       │  - tiny edge SSR (optional)  │
        │                └─────────────────────────────┘
        │  supabase-js (authed user key  OR  anon read-only key)
        ▼
   ┌──────────────────────────────────────────────────────────┐
   │  Supabase                                                  │
   │  - Postgres (RLS-enforced)                                 │
   │  - Auth (email magic-link / password)                      │
   │  - Realtime (workout_logs)                                 │
   │  - Edge Functions (Deno) — future: parse-plan, coach hooks │
   └──────────────────────────────────────────────────────────┘
        ▲ (future, only if needed)
        │  scheduled / long-running jobs
   ┌──────────────┐
   │  Railway     │  future: recommendations engine, cron
   └──────────────┘
```



**Key principle:** the browser talks **directly to Supabase**. Vercel does no
per-request DB work for the authenticated app, so authenticated usage costs
Vercel ~nothing beyond static hosting.

---

## 5. Resource Budget — keeping Vercel light

- **Authenticated app:** pure static Astro shell + client islands → Supabase.
  **Zero Vercel functions** on the hot path.
- **View-only showcase:** default to **static shell + client-side read-only
  Supabase fetch** (zero Vercel compute). Upgrade *specific* pages to Vercel Edge
  SSR only if SEO/social-preview of showcase data becomes a goal (see Open Q).
- **Images/assets:** ship optimized at build (Astro asset pipeline), avoid
  Vercel Image Optimization (it bills against the free tier).
- **AI / heavy work:** Supabase Edge Functions or Railway — never Vercel.

---

## 6. Auth & Access Model

This is the biggest upgrade over the original (which had *no* real auth — a single
shared key plus a name picker, with fully-open RLS).

### Roles
1. **Authenticated profile** — a real Supabase Auth user. One `auth.users` row ↔
   one `profiles` row. Owns their plans/logs/movements.
2. **Anonymous / public (view-only)** — uses the Supabase **anon** key. RLS grants
   it `SELECT` **only** on the designated showcase profile's rows, and **no**
   insert/update/delete anywhere.
3. **Share-link holder** — anyone presenting a valid, non-expired read-only token
   (see §7). Gets read-only access to exactly the shared resource.

### Signup gating (caps at < 100) — LOCKED: invite codes
- Signup requires a valid **invite code** (an `invites` row; repurposes the old
  `app_settings` global-key idea). Without a valid code, no profile is created.
  Code redemption happens in a signup Edge Function (service-role), not the client.

### Visibility policy — LOCKED: private by default
- **Reads (authenticated):** **own rows only** (`owner_user_id = auth.uid()`).
  No implicit cross-user visibility.
- **Writes (authenticated):** own rows only. → Real per-profile protection.
- **Cross-user access is explicit**, granted through **share links** (§7B) or a
  **friend-addressed snapshot** (§7C), never ambient. This replaces the original's
  communal model. A friendship is an address book: it permits *sending* and grants
  no read of anything, and **no RLS policy may reference `friendships`** — any
  future friend read goes through a grant-scoped `security definer` RPC.
- **Shared movement library** (`movements` with `owner_user_id IS NULL`) remains
  readable by all authenticated users — it's curated reference data, not personal.
- **Anonymous:** `SELECT` restricted to `owner_user_id = <SHOWCASE_PROFILE_ID>`;
  everything else denied.

> Consequence: the original's "adopt another user's plan" feature no longer browses
> anyone's plans. A plan reaches you only when a friend sends it (§7C) or from the
> curated `plan_templates` catalogue (§8); share tokens are read-only views and do
> not adopt — see §10.

---

## 7. View-Only / Edge Strategy  (LOCKED: both)

Two read-only surfaces:

### A. Public showcase (always-on, one designated profile)
A new visitor can browse **everything** on the showcase profile (plan, calendar,
stats, session detail) but cannot edit or write.
- **Enforcement:** anon Supabase key + SELECT-only RLS scoped to
  `owner_user_id = <SHOWCASE_PROFILE_ID>`. The DB refuses any write.
- **Routing:** dedicated public routes, e.g. `/showcase/*` (or a subdomain), that
  never mount edit affordances and use the anon client.
- **Rendering (default):** static Astro shell + client-side read-only fetch → zero
  Vercel compute, fast, cacheable. Optional Vercel Edge SSR per route if SEO /
  social previews matter (open Q §15).
- **Live**, reading current DB via the read-only key (safe to expose; RLS is the
  boundary).

### B. Per-profile share links (any profile, opt-in)
Any authenticated profile can mint a **read-only share token** for their whole
profile, a single plan, or a single log.
- **Model:** a `shares` row holds `token_hash`, `owner_user_id`, `scope`
  (`profile|plan|log`), `resource_id`, `expires_at`, `revoked`.
- **Read path:** `/share/:token` → a Supabase **Edge Function** (`share-read`)
  validates the token (hash + not expired/revoked) and returns the scoped data via
  **read-only SELECTs** (service-role, but the function only ever reads). Keeps
  Vercel uninvolved; share traffic is low so Supabase function cost is negligible.
  - *Alternative considered:* RLS using a request-header GUC + `SECURITY DEFINER`
    check. More moving parts; the edge function is simpler and equally safe.
- **Read-only guarantee:** holders never receive a writable key; the function
  exposes no mutations. Revocation = flip `revoked` / set `expires_at`.
- **Share tokens do not adopt.** `ShareView` is read-only and `share-read` has no
  copy path. An earlier `?adopt=<plan id>` route read `plans` through RLS and so
  worked only for own or `is_public` rows; it was removed. Adoption is §7C (a
  friend's plan) or `plan_templates`.
- `share-read` never returns a `needs_review` log (§7C), so a friend's unreviewed
  copy cannot appear on a public profile link.

### C. Friends and send-to (friend-addressed snapshots)
People who train together hand each other a log or a plan inside the app. Not
messaging, a feed, groups or a directory.
- **Friendship permits sending only.** Added by a short rotatable **friend code**
  (`friend_codes`); `friendships` is `pending|accepted|blocked`. Every write, and
  every read of another user's name, goes through a `security definer` RPC
  (`request_friend`, `respond_friend`, `remove_friend`, `list_friends`) that
  answers a bad code, self, duplicate and blocked with one generic error, so a
  code cannot be probed. Friends panel: You → Friends (`#friends`).
  **Code rate limit** *(0053)*: at most `FRIENDS.failedCodeAttemptsPerDay` (20)
  failed `request_friend` calls per user per rolling 24h; past it every attempt,
  even a valid code, gets `too_many_attempts` ("try again tomorrow").
  `request_friend` **returns** `{ ok, id | error }` instead of raising, because a
  raise would roll back the failure row it records (`friend_code_attempts`: no
  client policies, pruned per caller on each call).
- **Delivery is a snapshot.** `send_shared_items(recipient, kind, ids[])` verifies
  the accepted friendship and ownership, builds `payload` **server-side from an
  allow-list** (never `select *`) and inserts one `shared_items` row per id under
  one `batch_id`. Caps (`FRIENDS` in `app.config.ts`, mirrored in the RPC and
  pinned by `friendsConfig.test.ts`): 120 items a send (a 6-day x 12-week plan's
  logs), 200 a day, 256 KB per log `data`, 1 MB per plan (`parsed` +
  `source_markdown`). **No silent refusal**: every refusal is a specific code
  (`SEND_ERRORS` in `friendCopy.ts`, test-checked against the SQL) and
  `not_owned` / `not_done` / `payload_too_large` name the refused ids in the
  error detail, which `SendToSheet` maps to a date or plan title. Later edits by
  the sender change nothing.
  Logs drop `data.session` (readiness), heart rate, plan link, Garmin ids and
  row notes, and carry the sender's custom movements; plans carry `parsed`.
  Entry points: the session page, a date-range send on the history surface, and
  the plan page's actions menu (`SendToSheet`, one plan per send; and **Send this
  plan's logs**, every `done` log of that plan — over 120 the sheet says so and
  the user opts in to the most recent 120, never a silent cut).
- **Inbox** (`/app/inbox`, bell in the header, counted on load only): To review,
  Friend requests, Shared with you, Accepted by friends. **One batch per page**
  (`list_inbox_batches`, newest first; Newer batch / Older batch, "Batch 2 of 5 ·
  from Sam · 72 logs"); a batch is never split, the history pages the same way,
  and the batch's Accept / Review / Dismiss bar is `sticky bottom-0` inside the
  scroll root. Changing page or following a link with logs selected asks first:
  Accept selected / Discard selection / Stay. The recipient reads only their own
  rows; status changes go through `set_shared_item_status`, which nulls
  `payload`.
- **Untrusted input.** The payload was written by another user. Logs go through
  `validateSharedLogPayload` then `sanitiseSharedLog` (`src/lib/sharedLog.ts`:
  reject never repair, fresh ids, sets `prefilled`, `rpeRated: false`, safe
  `http(s)` links only). Plans go through `readSharedPlanPayload` and
  `validateParsedPlan` (`src/lib/sharedPlan.ts`) — never bypassed.
- **Logs: two accept paths.** *Accept & review* inserts a `needs_review` row
  (provenance `shared_item_id`, unique per owner, so a retry cannot double-insert)
  and opens the Logger in review mode: Confirm saves it `done`, Discard deletes
  it. *Accept all / selected* inserts `done` at once, except a same-day conflict
  with the receiver's own log, which lands as `needs_review`. A same-day review
  shows the duplicates sheet (x% of movements overlap): keep mine, combine, or
  use shared. Custom movements resolve by name, else copy into the receiver's
  library. The plan link is nulled, then re-attached to the receiver's active
  plan by `choosePlanDay` (`compareMovements`, never `familyOf`; never before
  their first log on that plan, so a backdated row cannot renumber weeks).
- **`needs_review` rows count nowhere** — stats, body map, coach, adherence,
  `planCycles`, the profile share. They show in history with a Review marker.
- **Plans.** *Accept & review* opens a sheet; nothing is inserted until Save:
  name, day count, a start date defaulting to the sender's (the end date shifts
  with it, `shiftPlanStart` in `src/lib/planRebase.ts`), and pick-one
  **Make it my active plan / Save for later**. Save validates, calls
  `createPlan(parsed, md, { activate })`, then `set_shared_item_status(id,
  'accepted')` with no log id. `createPlan` still activates by default.
- **Sender notice, and taking logs back.** `list_acceptances` tells the sender
  "Sam accepted 5 of your logs" (never payload; dismissals are not reported;
  suppressed once blocked). Accepted logs stay after unfriend or block; the inbox
  history offers **Remove from my logs** (`remove_accepted_items`, with a dry run
  that counts logs the receiver edited since accepting).
- **Room for later.** `list_friends()` returns an object, and
  `friendships.status` can gain values, so a grants-based read is additive. Not
  built; do not add a grants table or any read path without that decision.

---

## 8. Data Model

Port the original schema, plus auth-backed ownership. Postgres on Supabase.

### Tables
- **`profiles`** — 1:1 with `auth.users`. `id (uuid, = auth.uid())`,
  `display_name`, `created_at`, optional `is_showcase boolean`. Replaces the
  original `app_users`.
- **`movements`** — shared (null owner) + per-profile custom. Same shape as today:
  `name, category, tags[], default_metrics[], primary_metric, default_rest_seconds,
  notes, owner_user_id → profiles.id`, plus `kind`/`url` for library subroutines
  and `taxonomy jsonb` (nullable) — a per-user muscle-region/modality/plane
  override, matched to logged movements by **normalised name** because logs
  carry no FK here. See §8.1. `routine jsonb` (0056, subroutines only) is a saved
  superset or circuit: `{kind, rounds, items: [{movement, primaryMetric,
  planned}]}`, 2–8 movements, read through `cleanRoutine` (`src/lib/subroutine.ts`).
  `addRoutine` inserts it into a log as **one group** whose first item is the
  subroutine's own title/text/link, so `LogDocument` is unchanged.
- **`movement_favorites`** (0056) — `(owner_user_id, movement_id)`, one row per
  star, subroutines included. Owner-only select/insert/delete, no anon policy.
  A table and not a column because most starred movements are the shared
  library, which no client may write.
- **`plans`** — `owner_user_id, name, start_date, end_date, source_markdown,
  parsed jsonb, is_active`. (Multi-week structured program.)
- **`plan_templates`** (0050) — curated, read-only catalogue of `ParsedPlan`
  snapshots (`name, summary, parsed, sort_order, retired`). Authenticated
  SELECT only, no write policies; seeded by `scripts/plan-templates/seed.sql`.
  `/app/plan/upload` opens on a **Ready plan | Build my own** switch; the
  picker's default is the first row by `sort_order` (curation lives in data).
  Adopting copies `parsed` into a new owned `plans` row with dates re-based to
  today (`src/lib/planRebase.ts`). Deliberately **not** `plans.is_public`:
  every `plans` read relies on RLS for owner scoping, so a public row would
  leak into every user's active plan and history.
- **`workout_logs`** — `owner_user_id, plan_id, log_date, day_key, week_number,
  status (planned|in_progress|paused|done|cancelled|needs_review), started_at, ended_at,
  total_seconds, notes, activity_type, tags[], data jsonb`. Realtime enabled.
  `in_progress` means **live right now**, not merely "the Logger is open": the
  Logger's Home button leaves the row in that state so you can browse the app
  mid-workout, and Home's primary CTA turns into "Resume …" while one exists
  (`src/lib/activeSession.ts`). A row is only offered for resume inside
  `TIMERS.maxWorkoutSeconds` of `started_at`, so a session left behind by a
  closed tab ages out rather than shimmering forever. `paused` is unused.
- **`holidays`** (0049) — planned breaks: `owner_user_id, kind
  (hike|dive|ski|beach), name, starts_on, ends_on` (inclusive), owner-only RLS on
  all four verbs and **no anon policy**. An exclusion constraint forbids two
  overlapping holidays per owner. A holiday is never training and is never a
  `workout_logs` row: only the week streak, the coach's weekly denominators and
  the drawing on the calendar, consistency grid, Review's week grid and Home's
  day list read it (`src/lib/holidays.ts`).
- **`movement_subs`** — substitution memory: `(owner, plan, day_key, original,
  replacement, count, last_used_at, dismissed_at)` with the `bump_movement_sub`
  RPC. Drives Logger's "you usually swap X→Y" suggestion.
- **`sessions`** *(new)* — saved workout templates ("Sessions" library):
  `owner_user_id, name, tags[] (activity tags), frame jsonb, source_plan_id,
  source_day_key, created_at`. A standalone, named, tagged workout — a plan day
  without the per-week dimension. Created from scratch, from any plan day
  (active or historic), or from a finished workout. `workout_logs.session_id`
  links a logged workout back to the template it was launched from.
- **`recommendations`** — coach output (status, drift_score, confidence, tldr,
  action, body_md, disposition fields, snooze fields…). **Kept in schema but
  unused until the AI phase.**
- **`fitness_assessments`** — dated 1–10 self-ratings from the retired Stats
  check-in: `owner_user_id, taken_at, scores jsonb (keyed by AspectKey),
  created_at`. **Kept in schema, read by nothing.** Ratings used to override the
  derived radar score; the check-in button was removed and, with it, the
  override, since an override the user can no longer see or change is a number
  with no source on screen.
- **`aspect_snapshots`** — derived radar history: `owner_user_id, period_end,
  window_days, metrics_version, metrics jsonb, scores jsonb, computed_at,
  created_at`, unique on `(owner_user_id, period_end, window_days)`. One row per
  **completed week** per measurement window. `metrics_version` records which
  definition of `computeAspectMetrics` produced the row; reads filter on
  `ASPECT_METRICS_VERSION` so a stale definition can never enter a baseline, and
  redefining a metric means bumping it plus a migration in the shape of `0019`. `metrics` is the load-bearing column — raw, unit-ful
  measurements — because the radar scores each axis **relative to the owner's own
  past values** for that metric, so the middle of the scale means "typical for
  you" and nothing else. `scores` is a presentation of `metrics` against that
  baseline, stored only so a past reading can be shown as drawn.
  `window_days` keeps each selectable window (the `TRAINING_PERIODS` day counts:
  28 / 42 / 56 / 84 / 182) as a separate series: a 28-day reading is only ever
  scored against 28-day samples. New lengths backfill client-side once; rows
  under retired lengths (45 / 60 / 90) are never read.
  Below `ASPECT_MIN_BASELINE` samples an axis is **unscored** — there is no
  absolute fallback, and the chart shows the raw measurement instead. Written by
  the browser on demand (owner-scoped, RLS is the boundary); there is no
  scheduler in this project.
- **`user_stats`** — owner anthropometrics, injury history and training
  preferences, 1:1 with `profiles` on the PK: `body_weight_kg, height_cm,
  birth_year, gender, body_type, injuries jsonb` (migration 0020) plus
  `goals jsonb, experience, days_per_week, equipment jsonb,
  preferred_plan_weeks` (migration 0030).
  Edited on `/app/you` (`UserStatsPanel.tsx`; `goals` is owned by
  `GoalsEditor.tsx`). `/app/settings` is only a redirect there now.
  **A separate table, not columns on `profiles`, for one reason:**
  `profiles_select_showcase` grants `anon` a **whole-row** read of the showcase
  profile and `getCurrentProfile` is `select('*')`, so a column added to
  `profiles` is published the moment it exists. `user_stats` has **no anon
  policy at all** — never add one.
  Two fields reach a metric: `body_weight_kg` prices unweighted work
  (`VOLUME.bodyweightFraction`, replacing a flat 40kg that was identical for a
  55kg and a 110kg lifter) and `birth_year` gives `220−age` as the HR ceiling —
  ranked **below** an observed `hr_max`, never above it.
  Everything else — height, gender, injuries and all five preference columns —
  is read by `buildPlanAiPrompt`, which renders it into the plan-authoring
  prompt (§ below). `Injury.region` is a `RegionKey`, which is what lets the
  prompt name a region the rubric has substitution rules for. `body_type`
  remains the deliberate exception, stored and read by nothing.
  `goals` is a **jsonb array, not an object**: list order is the priority rank.
  `shared_item_id` (0052, nullable, `on delete set null`, unique per owner) marks
  a log that came from a friend's snapshot.
  `UserStatsInput` is `Partial` because two forms write this one row and neither
  may clobber the other's columns.
  One current row, **not a time series** — a six-month-old log is priced with
  today's bodyweight, and a bodyweight history is the known next step.
  Derivations are single-sourced in `src/lib/userStats.ts` and all accept `null`.
- **`invites`** *(new)* — invite codes for signup gating: `code_hash, used_by,
  used_at, expires_at`.
- **`shares`** *(new)* — read-only share tokens: `id, token_hash, owner_user_id,
  scope (profile|plan|log), resource_id (nullable), label, created_at, expires_at,
  revoked boolean`.
- **`friend_codes`, `friendships`, `shared_items`** *(0052, §7C)*, and
  **`friend_code_attempts`** *(0053: failed code attempts, RLS on, zero
  policies, reached only by `request_friend`)* — the address
  book and the inbox. `friend_codes` (one rotatable code per user) and
  `friendships` take **no client write**; `friendships` is selectable by either
  party; `shared_items` is selectable by its **recipient only** (no sender view)
  and holds the snapshot `payload` (null once accepted or dismissed) with status
  `pending|accepted|dismissed|removed`. Reached through RPCs, all `security
  definer`, `auth.uid()` checked first, `authenticated` only.
- **`meal_logs`** *(new, migration 0032)* — capture only, nothing derives
  anything from these rows: `owner_user_id, log_date (date), eaten_time (time),
  size, kind, source, tags[], note, hunger_before, hunger_after (1-5),
  photo_path, created_at, updated_at`. `log_date`/`eaten_time` store the
  **wall-clock reading**, not a `timestamptz` — you ate at 10:30 wherever you
  were, and a timestamptz would redisplay that as a different hour after a
  timezone change. `size`/`kind`/`source` are unconstrained `text`, matched by
  `MEAL_SIZES`/`MEAL_KINDS`/`MEAL_SOURCES` in `app.config.ts` rather than a
  check constraint, so adding an option is a config edit; `getMealLogs`
  normalises an unknown stored value back to `MEAL_DEFAULTS` at the read
  boundary. `tags` is the fixed `MEAL_TAGS` vocabulary only; `tag_mix` is the
  optional protein/carbs/fat split (NULL until the athlete sets it — a seeded
  split is never saved); `carb_fibre_pct` (0047) is the share **of the carbs**
  from fibrous sources in quarter steps, NULL without carbs. Repeat meals are
  **saved meals** in `meal_presets` (0047, owner-only, same no-anon rule): a
  named bundle a draft is prefilled from, copied on log, so editing or deleting
  one never rewrites history (`meal_logs.preset_id` is provenance, `on delete
  set null`). They replaced shortcuts derived from free-text "custom" tags,
  which shared `tags` with the macros and could not be edited. Owner-only, all four
  RLS verbs, **no anon `_select` policy** — `profiles_select_showcase` grants
  `anon` a whole-row read of the showcase profile and what someone eats must
  never travel that route (same reasoning as `user_stats` above). Never add
  one. Photos live in the private `meal-photos` Storage bucket (migration
  0033, bucket only), path `<owner uuid>/<uuid>.jpg`; reads go through a
  short-lived signed URL. The bucket's four `storage.objects` policies cannot
  be created from a migration on this project (`postgres` is not an owner or
  member of `supabase_storage_admin` here) and must be created by hand from
  Dashboard → Storage → Policies — see `0033_meal_photos_bucket.sql`'s
  comment block for the verbatim SQL. Backs §7B share links.

### 8.1 Movement taxonomy (region · modality · plane)

Classifies a logged movement for the body map at `/app/body`. **Additive** — it
sits alongside `MOVEMENT_FAMILIES`/`familyOf`, which keep their existing (and
in three cases wrong) answers so Stats output for existing logs is unchanged.

- **Vocabulary** in `src/app.config.ts`: nine coarse `MUSCLE_REGIONS`
  (chest, back, shoulders, arms, core, glutes, hamstrings, quads, calves) with a
  separate `systemic` flag; five `MOVEMENT_MODALITIES`; three
  `MOVEMENT_PLANES`; and `ROTARY_ROLES` (rotational / anti-rotational) modelled
  **orthogonally** to plane, since both are transverse-plane.
- **Matching** in `src/lib/movementTaxonomy.ts`: normalise → exact table →
  rules (longest matched fragment wins) → `unknown`. Never falls back to a
  bucket; unresolvable names surface in the UI's unmapped list.
- **Aggregation** in `src/lib/bodyLoad.ts`, in **three currencies**
  (`BodyCurrency` = `'work' | 'minutes' | 'volume'`). **Work** is the Body page's
  default: `regionWork` / `muscleWork` / `byLens.work`, where each loaded working
  set (`isLoadedSet`, prep sections excluded) counts as ONE unit split across the
  movement's region and muscle weights, so it sums to the loaded-set count;
  time-only work contributes none. `resistanceSets` and `hardSetsBy*` are
  unchanged and are not this. The page-level toggle offers **Work / Volume**;
  **minutes** is no longer a toggle option but is the display fallback for a
  lens with no sets (cardio, mobility), and the page says so. **Working
  minutes** remains the only unit that survives for unloaded mobility work.
  **Volume** (`regionVolume`) is
  `setVolume` distributed across the same `profile.regions` weights — load ×
  rep-equivalents, with unloaded reps priced against the owner's bodyweight.
  Raw **tonnage** (`weight × reps`) still cannot be a currency: it is zero for
  erg intervals, jumps and planks, which is what `setVolume` exists to fix.
  Tonnage and hard sets remain resistance-only secondary readouts.
  Shading is each muscle's **share of the active measure's total**, quantised
  into seven bands (edges 1 / 2.5 / 5 / 8 / 12 %) by `src/lib/bodyMapShade.ts`,
  so map, vertical legend, callouts and list read one unit. The period is the
  shared `TRAINING_PERIODS` pick (below), not a Body-only control.
- **Rendering prefs** (per device, `src/lib/bodyMapPrefs.ts`): style `plates`
  (default) / `engraved` / `thermal`, and for Plates an ink of `mono` (default)
  or `colour` (`--bm-mango`). Plate faces are opaque; the silhouette is dotted.
- **Classification of run-named movements.** The `run-named` rule makes Easy
  Run, Zone 2 Run and Running classify like `run`.
- **Geometry** in `src/lib/bodyRegions.ts`, renderer-agnostic path data.
- **Overrides** on `movements.taxonomy`, matched by normalised name. An override
  may carry `muscles` (new, authored at muscle level) or `regions` (old); a
  `regions` override is expanded through `MUSCLE_DEFAULT_SPLIT` at read time, so
  saved rows need no migration.
- **Muscle level.** A `MovementProfile` carries `muscles` (21 `MUSCLES`, each
  with one parent region) and `muscleSource` (`authored` or `split`); `regions`
  is derived from `muscles` and never authored. Geometry ids are muscle ids.

Owned by the `movement-taxonomy` skill; `npm test` is the only check that can
see a regression, and it cannot see whether a mapping is anatomically correct.

### JSONB documents (unchanged contract)
- `plans.parsed` → `ParsedPlan` (title, dates, blocks, weeklyTemplate, days[] with
  exercises[] and per-week planned-set strings). Additive, all optional: an
  exercise may carry `group {id, kind}` — neighbours in one section sharing an
  id open in the Logger as one superset or circuit — and `restSeconds`, which
  pre-fills the movement's rest tag; a day may carry `notesByWeek`, shown by the Logger
  for the cycle it opens and by PlanView per week; an exercise may carry its
  own `notesByWeek`, a short progression cue that leads that movement's note in
  the Logger for the cycle it opens; the plan may carry
  `weekNotes`, one plan-wide note per week. A planned-set label may state a
  target load and effort (`8 @27.5kg RPE8`), which the Logger prefills until the
  movement has a logged set to prefill from.
- `workout_logs.data` → `LogDocument` (sections → groups → items → sets; each set
  has `planned`, `actual {weight,reps,rpe,distance,time,completed,prefilled}`,
  `notations[]`; plus optional `session.vibe {sleep,energy,soreness,sore?}`, where
  `sore` names `SORE_AREAS` keys (coarse, or specific incl. upper/lower back) so `lib/soreness.ts` can trace DOMS
  to the session 1–4 days earlier that most likely caused it).
- `sessions.frame` → `SessionFrame` (`{ exercises: SessionExercise[] }`, a flat
  ordered list of `{movement, section, primaryMetric, planned, notes?}` — a plan
  day's exercises collapsed to a single `planned` string each). The Logger
  reconstructs grouping, exactly as it does for plan days.

Keeping these JSONB contracts means the parsing/logging logic ports with minimal
change.

#### Plan authoring surface (AI-friendly)

Beyond the original markdown format, users can also author plans via a tabular
wireframe so an external AI can produce a plug-and-play plan:

- **CSV/TSV template** — a rectangular file with the fixed header
  `kind,id,label,section,metric,week,planned,notes,group,rest` and six row kinds
  (`META`, `BLOCK`, `DAY`, `EX`, `SUB`, `NOTE`). `group` and `rest` are optional
  trailing columns, so a file with the older 8-column header still imports
  (`PLAN_CSV_LEGACY_HEADERS`). A `NOTE` row with a `label` is that movement's
  cue for the week on the day named by `id`. Built by `buildPlanCsvTemplate` /
  `buildPlanTsvTemplate` in `src/lib/planTemplate.ts`.
- **AI prompt** — generated by `buildPlanAiPrompt`, which takes a
  `PlanPromptContext` (`{ stats, today? }`) and defaults to a null profile, so
  it stays synchronous and every existing caller keeps working. It enumerates
  the canonical sections, metrics, units, and block keys read live from
  `app.config.ts`, and adds four things on top:
  - an **ATHLETE PROFILE** block rendered from the caller's `user_stats` row —
    age via `ageFrom`, sex, bodyweight, height, injuries, ranked goals,
    experience, days/week, equipment, preferred length. Goals render by
    **label**, not key, so free-text goals survive and the rubric's wording
    (`skill work`) matches the config key (`skill`). Fields with no value are
    listed under `UNKNOWN` — absence is what the interview asks about.
    `body_type` is never rendered.
  - a **two-phase structure**. Phase 1 is prose: propose a composition, justify
    it, ask for the plan length (bounded by `PLAN_LENGTH`, 6–12 weeks) and
    anything `UNKNOWN`, then wait for confirmation. Phase 2 is the CSV and
    nothing else. This replaced a bare "Produce ONLY the CSV" instruction, which
    made the generator a black box.
  - the **PRESCRIPTION RUBRIC** — `renderRubric()` from `src/lib/planRubric.ts`,
    which imports `docs/PLAN_RUBRIC.md` with `?raw`. The markdown is the single
    source; the module owns only the shape. `docs/PLAN_RUBRIC_PROMPT.md` records
    the prompt that generated it and says to regenerate wholesale, not patch.
  - a **SELF-CHECK** list and a **WORKED EXAMPLE**, where the example is
    `buildPlanCsvTemplate()` itself. The example must be the last thing in the
    prompt: `planTemplate.test.ts` slices it back out at the final header
    occurrence and asserts it parses with zero issues, which is what stops the
    example drifting from the parser. (Appending anything after it breaks that
    test — it already caught exactly this in `sessionTemplate.ts`.)
- **Repair loop** — when the checker reports issues, `PlanUpload` offers **Copy
  fix request**: `buildPlanFixPrompt(issues, csvText)` numbers the exact
  validator strings, restates the header and the legal vocabulary (the original
  prompt has usually scrolled out of the chat), and echoes the rejected CSV —
  omitting the echo for `.xlsx` uploads, where `csvText` is empty.
  `buildSessionFixPrompt` is the session mirror.
- **Upload + validation** — `parsePlanTabular` produces a `ParsedPlan` and a
  list of compatibility issues; `validateParsedPlan` is the final gate before
  save (also used for markdown uploads). The UI in `PlanUpload` blocks save
  while issues remain so a malformed plan cannot break silently.
- **Workbook uploads** — `.xlsx` files are read by `parsePlanWorkbook` (dynamic
  import of `exceljs` so the cost is only paid when a user actually uploads a
  workbook). The reader locates the canonical header row anywhere in the first
  sheet and feeds the data through `parsePlanTabular` — so validation and the
  domain vocabulary remain single-sourced. XLSB (binary Excel) is not supported
  in v1; export to XLSX or CSV.

When the plan structure, sections, metrics, units, or block vocabulary change,
update `planTemplate.ts` (sample rows + prompt) and its tests in the same
change. This is a hard rule in `CLAUDE.md`.

#### Session authoring surface (AI-friendly)

`/app/plan/upload` carries a `Plan | Sessions` target toggle. In Sessions mode
the same download/copy/upload row produces session-shaped output instead of
plan-shaped output, mirroring the plan authoring surface above but saving N
standalone `sessions` rows (`is_mini=false`, no `source_plan_id`) instead of
one `plans` row:

- **CSV/TSV template** — a rectangular file with the fixed header
  `kind,id,label,section,metric,rounds,planned,notes` and six row kinds
  (`META`, `SESSION`, `GROUP`, `EX`, `SUB`, `VARIANT`) — one file can bundle
  many sessions. Built by `buildSessionCsvTemplate` / `buildSessionTsvTemplate`
  in `src/lib/sessionTemplate.ts`.
- **AI prompt** — generated by `buildSessionAiPrompt`. It enumerates the
  canonical sections and metrics read live from `app.config.ts`, plus the
  `SessionType`/`ScalingLevel`/`GroupKind` unions from `lib/types.ts`.
- **Upload + validation** — `parseSessionTabular` produces `SessionInput[]`
  and a list of compatibility issues; `validateSessions` is the final gate
  before save. The `PlanUpload` UI blocks save while issues remain.
- **Workbook uploads** — `.xlsx` files are read by `parseSessionWorkbook`
  (dynamic `exceljs` import), same header-locating strategy as
  `parsePlanWorkbook`. No markdown source exists for sessions — CSV/TSV/XLSX
  only.
- **Full frame in v1** — a session's `frame` can carry metadata, `groups`
  (single/superset/circuit, with rounds and rest), and Rx/Intermediate/
  Beginner scaling `variants`, matching the `SessionFrame` contract exactly.

When the session/frame structure, sections, metrics, or the `SessionType` /
`ScalingLevel` / `GroupKind` unions change, update `sessionTemplate.ts`
(sample rows + prompt) and its tests in the same change. This is a hard rule
in `CLAUDE.md`.

### RLS sketch (private-by-default)

```sql
-- profiles
select: authenticated → id = auth.uid()      -- own only
        anon          → id = :SHOWCASE_ID
insert/update: id = auth.uid()

-- plans / workout_logs / movement_subs / recommendations
select: authenticated → owner_user_id = auth.uid()         -- own only
        anon          → owner_user_id = :SHOWCASE_ID
        (plans may also expose owner_user_id-agnostic rows where is_public = true)
-- friendships: select where auth.uid() is either party; no client writes
-- shared_items: select where recipient_id = auth.uid(); no client writes
-- (no policy anywhere references friendships — see §6)
insert/update/delete: owner_user_id = auth.uid()           -- anon: none

-- movements
select: authenticated → owner_user_id = auth.uid() OR owner_user_id IS NULL  -- own + shared library
        anon          → owner_user_id = :SHOWCASE_ID OR owner_user_id IS NULL
insert/update/delete: owner_user_id = auth.uid()

-- invites, shares
select/update: service-role only (signup + share-read edge functions)
-- shares: owners may INSERT/UPDATE(revoke) their own rows from the client
shares insert/update: owner_user_id = auth.uid()
```


Share-link reads (§7B) bypass ambient RLS by going through the `share-read` Edge
Function, which validates the token and performs scoped read-only queries.

> Note: the original migrations included a `claude_ro` DB role granted write
> access and an external process writing `recommendations` directly. v2 should
> **not** carry that over — the coach, when built, writes via a Supabase Edge
> Function or Railway service using the service-role key, not a shared DB login.

---

## 9. Feature Inventory (parity baseline)

> **Historical.** This is the parity target taken from the original app, kept as
> the record of what v2 set out to match. **It is not a list of what ships** —
> roughly a third of the current app was built after it and never added here.
> For what exists now, read the source: `src/pages/` for routes,
> `src/components/` for surfaces. Shipped since and absent below: the coach
> (`/app/coach`, `src/lib/coach/`), Garmin integration
> (`garmin-connect` / `garmin-ingest` + `GarminPanel`), heart-rate and fitness
> assessments, library subroutines, PR detection, the three-way theme toggle,
> and the You page's settings (`/app/settings`, now a redirect to `/app/you`).

### Pages
- **Home** — dashboard, ordered so the next workout leads: header meta (date ·
  program week · streak) over the name; one plan unit fusing the active plan,
  a fit-width day accordion (active day expanded, the rest collapsed to letters)
  and the primary "Start &lt;day&gt;" action with a chooser for everything else;
  an activity block: hours trained in a chosen window (2, 4, 8, 12 weeks, 6
  months, all time — picked from a hidden native select on the range label,
  remembered per device) over a strip of that window drawn to fit the width
  (a bar per day up to 12 weeks, a bar per week beyond; bar height = duration,
  rest days a hairline), with all-time sessions, time and top e1RM as one muted
  line under it (this block keeps its own 2 / 4 / 8 / 12 week, 6 month, all
  time picker, independent of the shared training period); recent sessions list
  (with set-shape strips + durations); recommendations badge.
- **Plan** — week-by-week (W1–W16) progression table per day; edit mode
  (drag-reorder days, inline-edit movements/cells, add via library, delete,
  autosave); block-type color markers; shows actual best-set from last log.
- **PlanUpload** — paste/upload markdown → strict local parse, AI fallback later;
  preview; save (activates, deactivates prior); a friend's plan arrives through the inbox (§7C).
- **Logger (core)** — sectioned, grouped (single/superset/circuit) movement
  logging; per-set weight/reps|time|distance/RPE/notes; completion checks;
  **WeightWheel** drum picker, **RepsStepper** (voice input was retired 2026-11); per-movement rest tag
  (tap a preset: 0/30/45/60/75/90/120/180/300s — logged, not timed; no countdown),
  optionally varied per set ("Vary by set": `SetActual.rest`, rest before that set); clone-forward on long-press; multi-select grouping; metric swapping;
  movement swap/add/remove via library; substitution suggestions; VibeCheck on
  start; session stopwatch with pause/resume/finish/cancel; autosave (15s);
  light-day "why" prompt; custom (plan-less) workouts.
- **ActivityLogger** — lightweight non-strength log (title, tags, date, duration,
  notes) → minimal `workout_logs` row.
- **Calendar** — month grid with per-session colored bars (by tag) + set-shape
  strips; click bar → log; click empty → AddSessionMenu; month list.
- **Stats** — summary cards (sessions, time, adherence), weekly table
  (count/time/volume), consistency heatmap (7 weekdays × up to 8 weeks: the last min(period, 8)
  weeks, so 12W and 6M still show 8), RPE fingerprint by
  movement family, top-movement e1RM sparklines (with family roll-up), and the
  **fitness profile radar** — six axes, all derived from logged data and each
  scored against the owner's own stored history. **Strength** and **power** are
  scaled training volume (`setVolume`: load × rep-equivalents, adjusted for
  `/side`, `(p)` paused reps and RPE), strength weighted by load relative to each
  movement's own best e1RM and power biased toward low-rep sets.
  **Endurance** blends HR-weighted aerobic minutes, dense strength work (short
  rests read as conditioning) and the `hr_max − hr_avg` spread scaled by session
  length, boosted when a conditioning block was logged. The measurement window
  is the page's **shared training period** (`TRAINING_PERIODS`: 4W / 6W / 8W /
  12W / 6M, default 8W, saved per device by `src/lib/periodPrefs.ts` and carried
  across Body and Stats); one picker at the top drives the tiles, mix bar, top
  lifts, effort and radar. The radar keeps one toggle: what the dashed
  comparison series is (previous block, or the oldest week held). Stats reads
  `ASPECT_READ_DAYS * 2` = 364 days so switching never refetches. Axes on a thin baseline
  render hollow; axes with no baseline show their raw measurement and no polygon
  is drawn. An always-available explainer (`AspectExplainer`) states what the
  scale means, since "typical for you" is a claim that needs its source shown.
- **Library** — browse/search/filter movements (shared + custom), edit own
  (rest, primary metric, delete), create custom.
- **Sessions** — saved workout templates: browse/search/filter by activity tag,
  create from scratch (name, tags, movement frame editor), edit, delete; a
  "From your plans" browser to start or save any plan day (active or historic)
  as a session. Surfaced in the log-a-workout flow (AddSessionMenu) and via
  `/app/log?session=` / `?plan=&day=`.
- **Recommendations** — coach cards: open/snoozed/recent-decisions, drift/confidence
  bars, detail dialog with disposition (acted/modified/skipped/snooze), fit slider,
  linked session, outcome note. *(AI phase.)*

### Cross-cutting
- Activity tagging + per-tag colors; movement families roll-up; notation glossary
  ((p),(t),+5%,/side,→); e1RM (Brzycki); week-from-date derivation; prefill from
  last performance; realtime log sync; mobile-PWA touch model (haptics, 44px
  targets, 16px inputs — long-press and scrub were dropped in the mobile pass in
  favour of tap-to-open sheets).

### Domain config (port `app.config.ts`)
Single source of truth for blocks/sections, metrics, RPE, timers, activity tags
& colors, section aliases, movement families, touch tunables.

---

## 10. Enhancements ("new and enhanced")

1. **Real auth & per-profile data protection** (§6) — fixes the original's open-write model.
2. **Private-by-default + explicit sharing** (§6) — your data is yours; sharing is a deliberate act.
3. **Public showcase + per-profile share links** (§7) — net-new.
4. **Plan adoption via friends** — a friend sends you a plan (§7C) and you save it
   on your own start date (replaces the original's ambient "browse everyone's
   plans"). Share tokens are read-only and do not adopt. The `is_public` flag is
   not used for this: every `plans` read relies on RLS owner scoping.
5. **Better visuals** (§11) — elevated motion, depth, data-viz polish, Astro View Transitions.
6. **Performance** — static-first delivery, smaller JS (islands only), faster cold loads than the Vite SPA.
7. **Invite-gated signup** — caps profiles, removes the shared-password friction.
8. *(Candidates for discussion)* multi-unit (lb/kg), export (CSV/JSON), richer
   plan templates, PR celebrations, deeper Stats.

---

## 11. Visual / Design Direction

A **flat, typographic identity**: Archivo Black + Space Grotesk, HSL tokens,
no card outlines, a three-step radius (6px chips / 8px controls / 12px cards),
tabular numbers, uppercase tracking, the typographic **Echo Stack**, and bold
CSS-first motion. Monochrome in the chrome; colour only where it carries
information.

**Light and dark are equals** — both authored against the same token roles
rather than one derived from the other, and `system` is the default. Light is
warm paper (`hsl(40 22% 94%)` / ink `hsl(30 10% 9%)`), dark is warm carbon
(`hsl(30 10% 4%)` / `hsl(40 30% 96%)`): a low-saturation hue on the neutral
scale, with the data colours unchanged. Chrome reads in three fills — surface
for content, tappable for what responds to a tap, accent for selected or the
one primary.

This supersedes the earlier "Swiss-minimalist, light editorial, sharp corners,
3D pillow buttons" direction. Simulated depth is gone: every shadow token
resolves to `none`, and cards separate from the page by a surface-tone step
alone; a hairline is kept for dividers, edge bars and floating layers. `CLAUDE.md`'s hard rules are canonical on all of this.

Elevate via:
- **Astro View Transitions** for cheap, native page-to-page motion.
- Refined micro-interactions on the data-viz (set-shape strips, heatmaps, e1RM
  sparklines) — the original's best visual assets, made crisper.
- A polished, gallery-grade **showcase** presentation (the view-only profile is a
  portfolio piece).
- Considered, sparing use of activity-tag color as accent against the neutral base.

### Depth & backdrop

A `BackgroundLayer` Astro component sits behind every page at `z-index: -10`
and swaps presets via the `html[data-bg]` attribute. CSS presets (`grain`,
`hairlines`, `topography`) paint with token-derived SVG/gradient fills; the
`aurora` preset (labelled "Depth" in the UI) mounts `BackgroundScene3DCanvas`
— a `@react-three/fiber` scene composed of an ink-grey monolith, a mid-grey
plinth, a hairline wire frame, and a static paper veil, anchored by a real
cast shadow on a ground plane. Pointer parallax on the scene root group
(≈3.4°/2°, critically-damped 400ms settle) gives it life. The scene is
**lazy-loaded** via `client:idle` + dynamic import, so the three.js cost is
only paid when a user is actually on that preset.

The preference is stored in `localStorage` and applied pre-paint by an inline
script in `Base.astro` (no FOUC) that picks a **device-aware default** when
no explicit preference is stored: `aurora` on `(min-width: 768px) and
(pointer: fine)` without `prefers-reduced-motion`; otherwise `topography`.
This keeps WebGL off mobile / touch / reduced-motion devices while still
giving every user a depth cue out of the box.

**The `.lift` / `.hill-btn` / `EchoText` depth rules are stated once, in
`CLAUDE.md`.** They used to be duplicated here in full; the two copies drifted
(the flat-button size threshold said `h-5 / h-6` here and `h-5 to h-8` there,
with nothing saying which won) and the copy here went on recommending `.lift`
for modal panels long after `docs/LESSONS.md` recorded that it fights an
animated transform. One owner, one place to change.

> Open Q: keep the existing identity (recommended) vs. a fresh visual language.

---

## 12. Coach (shipped — deterministic)

**What shipped**, and it is not what this section originally predicted — twice.

- **The coach is deterministic and runs in the browser.** `src/lib/coach/` reads
  the athlete's own workout logs, meals and `user_stats` (all RLS-scoped), and
  emits findings by arithmetic. Same rows in, same findings out, every time. It
  covers three families: training-type adequacy, goal alignment, and nutrition
  timing/style.
- **Every threshold is cited.** `lib/coach/knowledge.ts` is a versioned pack in
  which each number carries the verbatim quote, the *named speaker*, the episode
  and the vault path it came from, plus the caveat that speaker put on it. This
  is how the coach holds an absolute at all without breaking the rule in
  `lib/aspects.ts` against invented reference values. A threshold with no quote
  does not go in the pack, and a citation never says "research shows".
- **Rules honour their caveats even when it costs them a finding.**
  `nutrition.timing.carb-window` is gated on Galpin's own precondition (timing
  starts to matter at daily training) and is therefore silent for an athlete
  training three or four times a week, by construction.
- **Nutrition is timing and style only.** `meal_logs` holds no grams (migration
  0032), so no rule tests a meal against a g/kg threshold. The dose evidence
  appears once, converted into the athlete's own bodyweight as a target to aim
  at, and says so.
- **Identity and silence.** Migration 0036 adds `rule_id`, `period_key`,
  `pack_version` and `evidence` to `recommendations`, with a partial unique index
  so a repeated check-in upserts. Dismissing, acting on or snoozing a finding
  buys a COOLDOWN (`lib/coach/evaluate.ts`), because the data behind a finding
  cannot change for weeks and a uniqueness constraint alone would build a nag
  that survives being told no.
- **The AI edge function is off the path.** `supabase/functions/coach/index.ts`
  is still deployed and still works, but `CoachView` no longer calls it: its
  output could not be reproduced, could not carry a citation, and was fitness-only
  by its own system prompt. Claims a model may make are still bounded in
  `lib/deepGovernors.ts` for the `DeepEnrichment.tsx` surface.
- **RPE is a prefill before it is a measurement.** `RPE.default` is 7 and the
  logger fills it in, so 72.6% of sets in a real log read exactly 7.0 whether or
  not anyone rated them. Sessions that never move the dial are excluded as
  MISSING data (`rpeWasRated`), never counted as easy training, and
  `training.effort.rpe-calibration` answers the athlete's own question — is the
  RPE genuinely low, or unlogged? — by comparing soreness on the session AFTER a
  rated one against after an unrated one, since soreness cannot be left at a
  default.
- **Effort is judged fatigue-aware.** Stacking several movements on one muscle
  region forces the earlier ones to be held back so the later ones stay
  performable, so only the LAST movement to load each region in a session is
  judged. Averaging every set penalised correct programming.
- **The RPE ladder is operator calibration, not evidence** (`RPE_LADDER` in
  `app.config.ts`, deliberately not in the knowledge pack): 7 is three reps in
  reserve, 8 is the last good rep, 9 is almost-failure and avoided by design. So
  8 is the bar for hypertrophy work and 9 is never a target — the higher mark
  applies only to timed conditioning bouts, where all-out is the point.
- **Readings sit above findings.** `CoachReadings.tsx` shows the next plan day
  against the athlete's own history of each lift (`nextSession.ts`, over every
  plan, free session and unfinished session), whether load steps marked done
  reached the log (`followThrough.ts`), and one question about a closed gap of a
  week or more (`gap.ts`). They are computed on open, stored nowhere and cite
  nothing, because they compare the athlete only with themselves. Away or Ill
  saves a planned break; until the gap is answered the frequency rule is held.
- **Answers to a finding.** Did it, Modified, Skipped; Got it (`acknowledged`,
  seen and nothing claimed); Disagree (dismissed, with the note kept); or ask
  again later.
- **The UI** is `CoachView.tsx` at `/app/coach`.
- **parse-plan is still not built.** `lib/planTemplate.ts` gives the user a
  copyable authoring prompt instead, so the strict local parser in `PlanUpload`
  stays the only ingest path. That trade has held well; revisit only with a
  reason.

---

## 13. Phased Roadmap (multi-phase)

- **Phase 0 — Foundations.** New repo, Astro + TS + Tailwind + shadcn-equivalent,
  design tokens ported, Supabase project, schema + RLS + auth, invite gating,
  `.claude/` + `CLAUDE.md`, CI, deploy pipeline (Vercel + Supabase).
- **Phase 1 — Read paths + showcase.** Profiles, Home, Calendar, Stats, Library
  (read), Plan view, session detail. Build the **view-only showcase** here (it's
  read-only, so it validates the data + RLS + visuals early).
- **Phase 2 — Logger (core write path).** Full logging engine, autosave, timers,
  pickers, grouping, substitutions, custom workouts. Shipped as `logBuilder.ts`,
  `lastPerformance.ts`, `week.ts`, `useTimer.ts` (and a voice-input module, since retired) — long-press was
  dropped in the mobile pass (rows became tap-to-open sheets instead).
- **Phase 3 — Plan authoring.** PlanUpload (strict parser), Plan edit mode, adopt.
- **Phase 4 — Polish.** View Transitions, PWA/offline, perf pass, accessibility,
  enhancements from §10.
- **Phase 5 — AI.** parse-plan (Edge Fn), then the coach (Railway).

Each phase is independently shippable; the showcase is usable after Phase 1.

---

## 14. Repo Structure & Tooling (new repo)


```
/ (new repo)
├─ .claude/                 # agents, commands, settings for this project
├─ CLAUDE.md                # routing + hard rules + numbered principles
├─ docs/
│  ├─ SPEC.md               # this document
│  └─ ROADMAP.md            # living phase tracker
├─ src/                     # Astro pages + React islands + lib
├─ supabase/                # migrations, RLS, (future) edge functions
└─ ...
```


- **CLAUDE.md** — the entry point: a **Routing** table → project **Hard rules**
  → four numbered working principles. It is the single owner of those rules;
  this document deliberately does not restate them, because the copy that used
  to live here drifted from the original and nothing caught it.

---

## 15. Open Questions / Decisions Needed

**Resolved:** view-only = both public showcase + per-profile share
links · reads = private by default · signup = invite codes · visuals = keep &
elevate current identity · **repo = `shourjoguha/verocity-Multi`** · **CLAUDE.md =
modeled on the routing / hard-rules / numbered-principles template**.

**All five originally-open questions are settled** — the decisions table in
`docs/ROADMAP.md` is the canonical record. In short: showcase is static +
client-fetch; plan adoption is friend-sent only (§7C) or from `plan_templates`; the PWA ships with a
stale-while-revalidate shell (see the Caching entry in `docs/LESSONS.md`);
units are kg-only; auth is email + password.

---

## 16. Risks & Notes

- **Astro + a heavy interactive Logger.** The Logger is essentially a stateful SPA;
  as a single large island it's fine, but we must keep its state self-contained and
  avoid sprinkling many tiny islands (hydration cost). Mitigation: one Logger
  island, `client:load`, with internal routing/state.
- **Private-by-default migration of "adopt plan."** The original let users browse
  everyone's plans; v2 routes this through a friend sending the plan (§7C) or the
  template catalogue. Make sure the adoption UX stays easy despite the privacy default.
- **Read-only key & share tokens.** The anon key is public by design; safety rests
  entirely on RLS, and share tokens on the `share-read` function. Both need a
  **denied-write / denied-cross-read test suite**.
- **Realtime cost.** Supabase realtime on `workout_logs` is fine at <100 profiles.
- **Original artifacts to drop:** the `claude_ro` write-granted DB role and the
  external direct-DB recommendation writer — replace with service-role edge/Railway.
- **Secrets.** Service-role key never ships to the client; only the anon key and
  authed-session keys reach the browser.
