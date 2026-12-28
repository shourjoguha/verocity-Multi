# Verocity v2 — Build Roadmap (living tracker)

Companion to `docs/SPEC.md`. Tracks phase status and records decisions made
while building. Update as work lands.

## Decisions locked while building (resolving SPEC §15 open questions)

| # | Question | Decision | Rationale |
|---|----------|----------|-----------|
| 1 | Showcase rendering | Static shell + client-side read-only fetch | Zero Vercel compute (SPEC §5 default). SSR can be added per-route later if SEO matters. |
| 2 | Plan adoption | Friend-sent plans (Phase 18) and the `plan_templates` catalogue; share links are read-only and do not adopt | The original share-token adoption was never built and the `?adopt=` route could not work through RLS. `is_public` stays unused: every `plans` read relies on owner scoping. |
| 3 | PWA / offline | Installable PWA shell, no offline-first sync in v1 | Offline log sync is a large state-design cost; defer to Phase 4+. |
| 4 | Units | kg-only, config-driven | Matches original; `app.config.ts` holds the unit so a toggle is additive. |
| 5 | Auth method | Email + password, invite-gated | Deterministic to build/test; magic-link is an additive Supabase option. |

> Note: no original codebase is present in this repo. Everything is built from
> `docs/SPEC.md` descriptions, not ported from source.

## External blockers

**None.** All cleared: Supabase provisioned and migrated, v1 data imported, the
showcase profile flagged, and Vercel deploying `main` to `lift.shourjoguha.com`.
Operational detail lives in `docs/HANDOVER.md`.


## Phases

### Phase 0 — Foundations  `[done]`
- [x] Astro 6 + React 19 islands + TS strict scaffold
- [x] Tailwind v4 (PostCSS pipeline) + design tokens (HSL) per SPEC §11
- [x] `app.config.ts` (blocks, sections, metrics, RPE, timers, tags+colors, families, touch tunables, units)
- [x] `src/lib/types.ts` (domain types, `ParsedPlan`, `LogDocument`)
- [x] Supabase client (`src/lib/supabase.ts`), `.env.example`
- [x] `supabase/migrations` — schema (0001) + RLS (0002) (SPEC §8)
- [x] Edge functions: `signup` (invite redeem), `share-read`
- [x] `astro check` + `astro build` green (0 errors)
- verify: ✓ build + check pass. NOTE: SQL migrations are written but not yet
  applied/verified against a live Postgres (no DB available in this env).

### Phase 1 — Read paths + showcase  `[done]`
- [x] Base + App layouts, design-system primitives, nav, landing
- [x] Data-access layer (`src/lib/queries.ts`) relying on RLS scoping
- [x] Domain utils: e1RM (Brzycki), week-from-date, formatters, stats, tags
- [x] Auth: login page + session handling; client-side `/app` guard (`useAuthedQuery`)
- [x] Home dashboard (read): inline stats, active plan, recent sessions + set-shape strips
- [x] Public showcase route (`/showcase`) via session-less anon client
- [x] Calendar (month grid + per-session bars, click → session detail)
- [x] Stats (summary, consistency heatmap, weekly table, RPE-by-family, top movements e1RM)
- [x] Body map (`/app/body`): movement → region/modality/plane taxonomy, working-minutes
  roll-up, CSS-3D rotating silhouette, per-user overrides. Additive — `familyOf` untouched.
- [x] Library (browse/search/filter movements)
- [x] Plan view (week-by-week progression table with block markers)
- [x] Session detail page (`/app/session?id=`)
- verify: ✓ build (9 pages) + check clean (0/0/0); all routes serve SSR'd shells
  (curl 200). NOTE: e1RM sparkline trend deferred to polish; live data needs
  Supabase env.

### Phase 2 — Logger (core write path)  `[done]`
- [x] Logger island: sections/items/sets, completion, autosave (15s)
- [x] WeightWheel (drag-scrub), RepsStepper, inline RPE, rest countdown, session stopwatch
- [x] Build from plan day (`logBuilder`) + last-performance prefill; custom (blank) session
- [x] Create/resume/finish/cancel session; write mutations (`createLog`/`updateLog`)
- [x] Entry points: dashboard "Start workout" + per-day "Start" in Plan view
- [x] ~~Voice input~~ — retired 2026-11: never usable in practice; the mic button, its speech hook and transcript parser were removed. Grouping (superset/circuit merge/ungroup + kind toggle), metric swap
- [x] Movement swap/add/remove via library picker, substitution suggestions (`bump_movement_sub` RPC + getMovementSubs)
- [x] VibeCheck on start, ActivityLogger (`/app/activity`, lightweight non-strength)
- [x] Leave a session running: Logger Home button (flushes, keeps `in_progress`),
  Home's CTA becomes a shimmering "Resume …" (`lib/activeSession.ts`), and a
  second start is confirmed rather than silently opening a parallel log
- verify: ✓ check/build clean; pure edit logic in `lib/logEdits.ts`. Authed write
  path (create/update log, RPC) verified against the live DB via role simulation.
  Exit/resume observed end to end in Chromium against the stub fixtures — clock
  seeded from `started_at` (25:03, not 00:00), the flush PATCH carrying
  `in_progress` with no `ended_at`, the gate creating nothing while open. Neither
  standing audit can see any of that; both were run and are green.

### Phase 3 — Plan authoring  `[done]`
- [x] Strict markdown plan parser (`planParser.ts`) → ParsedPlan
- [x] **Unit tests for the parser (6 passing — vitest)** ← genuinely verified
- [x] PlanUpload: paste markdown → Parse → preview → Save & activate
- [x] `createPlan` (the adopt-by-id route and its `?adopt=<id>` URL were removed in Phase 18: it read `plans` by id through RLS, so it only ever worked for own or `is_public` rows)
- [x] Plan edit mode (`/app/plan/edit`): inline-edit title/labels/movements/sections + per-week cells, drag handles + up/down reorder for days & exercises, add/delete, "+ Week" (blank or a copy of any existing week), per-movement "copy from" an earlier week, explicit Save (no autosave; leaving with unsaved edits asks first). Pure helpers in `lib/planEdits.ts` (unit-tested); `dayKey` stays stable across renames. Block-phase editing (add/remove/type/week-range) now exposed in the editor (unit-tested).
- verify: ✓ parser + planEdits unit-tested; check/build clean. updatePlan save path
  verified against the live DB.

### Phase 4 — Polish  `[done]`
- [x] Astro View Transitions (ClientRouter)
- [x] PWA install shell (manifest, SVG icons, network-first app-shell service worker) + a11y/perf pass (skip link, `<main>`, nav `aria-current`, focus-visible, `prefers-reduced-motion`, font preconnects)
- [x] Enhancements from SPEC §10: custom-movement CRUD in Library (shared library read-only), data export (JSON full backup + flattened CSV), share-link UI (`/app/shares` mint/revoke + public read-only `/share?token=`)
- [x] Client realtime subscription on `workout_logs` (Home re-fetches on change)
- [ ] Self-host fonts — still outstanding, needs licensed font files
- verify: ✓ check/build clean; deployed and in daily use on a phone.

### Phase 5 — AI  `[partly done]`
- [x] **Coach** — on-demand Supabase Edge Function (`supabase/functions/coach`),
  not the scheduled Railway service originally planned. Drift signals from the
  caller's own logs → Claude → `recommendations`. UI at `/app/coach`; claim
  bounds in `lib/deepGovernors.ts`. See SPEC §12.
- [x] **Coach: trajectory, cycling and closing the loop.** `coach_observations`
  (0042) records a drift reading per rule per check-in whether or not the rule
  spoke, and `src/lib/coach/recurrence.ts` scores re-speaking off that series —
  persistence, relapse from the athlete's own best, and a one-time
  `outcome.resolved.*` finding when advice that was taken actually worked. This
  replaced a gate that demanded a finding get *worse* before it could be
  repeated, which had silenced all thirteen decided rules on the live account.
- [x] **Coach: findings group by theme.** `src/lib/coach/themes.ts` puts the
  rules that are one story on one card, so three endurance findings cost one
  slot rather than the whole headline. Retired `MAX_SURFACED_PER_FAMILY`.
- [x] **Coach: the two intelligences.** `coach_briefs` and `coach_rule_notes`
  (0043) let a Claude Code session write narrative the app renders and context
  the engine reads, bounded by `src/lib/coach/governor.ts` at read time. The
  Check-in button stays fully deterministic.
- [x] **Coach: readings, slice one.** Next-session card, load-step follow-through,
  the gap question and a Got it answer. Swapped lifts are followed by the
  load-step rule, shin raises left the calf set count, and mild soreness moved
  from a finding to a line on the card.
- [ ] Coach: rest. The rest tag cannot support a finding (no link to reps lost in
  real data); it needs an optional time on each ticked set.
- [ ] parse-plan Edge Function — not built. `lib/planTemplate.ts` gives the user
  a copyable authoring prompt instead, and the strict local parser stays the
  only ingest path.

### Phase 6 — Beyond the original  `[shipped, unplanned]`
Built after the roadmap above was written, so it has no phase entry of its own:
Garmin integration (`garmin-connect` / `garmin-ingest`, `GarminPanel`), heart
rate and fitness assessments, library subroutines, PR detection, the three-way
theme toggle, `/app/settings` (folded into `/app/you` in Phase 17), and the mobile UX pass (bottom tab bar, set-entry
sheet, 44px targets) with its two standing audits.

The fitness radar was then reworked end to end: raw measurement split from
scoring (`computeAspectMetrics` → `scoreAspects`), every axis derived from logs
including power and mobility via the movement taxonomy, heart rate folded into
the endurance axis, and scores made **relative to the user's own history** held
in `aspect_snapshots` — replacing an absolute clamped model that saturated at 10
and stopped moving.

A second pass then removed the last of the invented numbers: the six absolute
anchors a thin baseline used to fall back on are gone, so an axis without enough
of the user's own history is simply unscored and shows its raw measurement.
Snapshots sample weekly rather than monthly (a real baseline in ~4 weeks, not ~4
months), an ASPECT_WINDOWS list adds a selectable measurement window as the
responsiveness control (later replaced by the shared `TRAINING_PERIODS`, Phase 15), and `AspectExplainer` documents the scale in the UI. It
also fixed a latent trap that affected every sheet: `Modal` now portals to
`<body>`, because a filling CSS animation on `transform` made `.stagger-item` a
containing block and broke `position: fixed` inside it.

A third pass changed what three axes measure. Strength and power became **scaled
training volume** (`setVolume`), reading the parts of a set the app had been
discarding — `/side`, which nothing had ever doubled, `(p)` paused reps, and RPE
— with strength weighted by load relative to each movement's own best e1RM and
power biased toward low-rep sets. Endurance became a blend of aerobic minutes,
dense strength work and heart-rate spread. Metrics now carry
`ASPECT_METRICS_VERSION`, because redefining one poisons the stored baseline
silently.

A fourth pass gave the app its first user-level data. `user_stats` (owner-only,
deliberately not columns on `profiles` — the showcase RLS policy grants `anon` a
whole-row read) holds bodyweight, height, birth year, gender, body type and past
injuries, edited from the **You** group on `/app/settings` (now `/app/you`). Two of those close
gaps the config had been carrying comments about: unweighted work is priced
against the owner's own mass instead of a flat 40kg, and the HR ceiling falls
back to `220−age` instead of a flat 190. `/app/body` gained a **Volume**
currency alongside working minutes — `setVolume` distributed across the region
weights, which unlike raw tonnage is non-zero for ergs, jumps and planks — and
the e1RM cards on `/app/stats` show `×BW` multiples. `ASPECT_METRICS_VERSION`
went to 3.

**Deferred here, on purpose** (so the next agent does not have to guess):
- **Range of motion / work in kg·m.** No displacement field on
  `MovementProfile`, no per-movement path-length table, no Joules readout.
  Height is stored and feeds nothing — a single global scalar cancels out of
  every self-normalised score, so it only matters for cross-user comparison,
  which this app does not do. Wiring it needs a constant per movement in the
  vocabulary, which is the real cost.
- **Per-movement bodyweight leverage** (pull-up ≈ 1.0×BW, push-up ≈ 0.64×BW).
  One global `VOLUME.bodyweightFraction` instead, for the same reason.
- **A bodyweight time series.** One current row today, so a six-month-old log is
  priced with today's mass. Would be a new table, not a change to `user_stats`.
- **Anything reading `body_type`.** Stored only, and deliberately so — see the
  note on `BODY_TYPES` in `app.config.ts`. (`gender`, `injuries` and `height_cm`
  were also stored-only until the plan-prompt pass below; `body_type` is now the
  sole remaining unread field.)
- **lb / ft-in input.** `UNITS` is kg-only and the repo has no conversion layer;
  this would be the first thing to need one.

A fifth pass grouped the six flat Training/Progress routes into two sliding
pages. `src/lib/appNav.ts` holds the shared Training (Plan/Sessions/Library)
and Progress (Stats/Body/Coach) definitions; `GroupPager.tsx` mounts each
sibling view once (lazily, on first visit) behind a segmented control
(`SegmentedTabs.tsx`, the app's first) and switches between them with a
CSS-first directional slide (`.group-panel--left`/`.group-panel--right` in
`global.css`), syncing the URL via `replaceState` so a refresh or a direct link
to `/app/sessions` still opens on the right tab. The bottom ribbon dropped its
"More" slot for **Training** and **Progress**, each reopening whichever
sub-page was last viewed there (`sessionStorage`); the drawer opener moved to a
menu icon in the header alongside a new Settings icon. The drawer's own
content and behaviour are unchanged.

A sixth pass made the plan-authoring prompt personal. `buildPlanAiPrompt` took
no arguments and returned one string for every user; it now takes the caller's
`user_stats` row and renders an **ATHLETE PROFILE** block, with absent fields
listed under `UNKNOWN` so the model interviews rather than assumes. Migration
`0030` added the inputs that were missing entirely — `goals` (a ranked, weighted
jsonb array; `GoalsEditor` was a `useState` mock that saved nothing),
`experience`, `days_per_week`, `equipment`, `preferred_plan_weeks` — all on
`user_stats`, for the same anon-exposure reason as `0020`. The prompt gained a
two-phase shape (propose and confirm, *then* emit the CSV), a conditional
prescription rubric (`docs/PLAN_RUBRIC.md`, imported `?raw` by
`src/lib/planRubric.ts` so there is one copy, not two), a self-check list, and
`buildPlanCsvTemplate()` embedded as a worked example — pulled back out of the
finished prompt by a test and parsed, so the example cannot drift from the
parser. When the importer still rejects a file, **Copy fix request**
(`buildPlanFixPrompt`) hands the exact validator errors back to the AI.
`height_cm`, `gender` and `injuries` stopped being stored-only in the process.

**Deferred here, on purpose:**
- **Sessions get format hardening only.** `buildSessionAiPrompt` gained the
  self-check, the worked example and `buildSessionFixPrompt`, but not the
  two-phase interview or the rubric — a single session is a one-shot ask.
- **Nothing validates the rubric's clinical content.** `planRubric.test.ts`
  proves the markdown parses and speaks the domain vocabulary; it cannot know
  whether a rep range is *right*. That is a human review, and
  `docs/PLAN_RUBRIC_PROMPT.md` is where a regeneration starts.
- **The coach still ignores the profile.** `supabase/functions/coach/index.ts`
  builds its `signals` payload from `workout_logs` alone — no age, sex, goals or
  injuries. Same data, same argument for using it; separate change. (The
  deterministic engine in `src/lib/coach/` does read goals and stats; this is
  about the edge function, which is no longer on the check-in path.)
- **Seventeen rules is a small vocabulary, and cycling will not enlarge it.**
  The live account burned thirteen in four weeks. `recurrence.ts` fixes *when* a
  rule may speak again; it cannot invent a rule that was never written. The
  `coach_observations` series is also the evidence for which direction to grow
  in — a rule that never fires for anyone is dead weight, and that is now
  measurable rather than a guess.

### Phase 7 — Guidance upkeep  `[ongoing]`
`npm run audit:docs` fails if the docs name code that no longer exists. It was
added after a five-PR bug hunt that these documents actively misdirected; see
`docs/LESSONS.md` § Superseded for the full account.

### Phase 8 — Visual redesign  `[shipped]`
Adopted the Magic Patterns direction across the app. Shipped in four merged
PRs (#125 tokens/fonts/flattening/primitives/chrome, #126 the Body and Stats
layouts, #127 the Home layout, #128 You + tap targets) plus this one.

**What changed.** Archivo Black + Space Grotesk; light and dark authored as
equals with `system` still the default; all three shadow families retired to
`none`; a 3px/4px/6px radius scale replacing "sharp corners by default" (6/8/12
since Phase 17); a
shared layout vocabulary in `ui/primitives.tsx` (`StatStrip`, `ListCard`,
`Takeaway`, `TickProgress`, `DistributionBar`, `SegmentMeter`, `StackedBar`,
`Delta`); `ui/SegmentedTabs` restyled and five hand-rolled copies folded into
it. Body and Stats now lead with one visual and collapse the rest; You leads
with a summary card; Home kept its original layout by request, gaining the
week-progress dashes and a five-row Recent.

`npm run audit:mobile` passes for the first time — the 22 sub-44px tap targets
it had been red on since before this phase are gone.

**Not done here, and deliberately:**
- **`StatCard`'s size tier is still unmeasured against the real font.** It was
  chosen against Clash Display with 2.2px of headroom; Archivo Black is wider.
  The fonts do not load in the Playwright harness (`document.fonts` is empty),
  so no audit here can settle it — it needs a `white-space: nowrap` probe at
  375px in a real browser.
- **The iOS bottom bar is unverified as ever.** `audit:shell` asserts the
  invariants; only a phone can observe the symptom.

### Phase 9 — Log and Plan layouts  `[shipped]`
The second Magic Patterns pass, taking the two gaps Phase 8 left open.

**The Logger's information architecture, which Phase 8 explicitly skipped.**
The clock row and the full-width "Session details" bar are now one header, with
a session-wide `done/total sets` counter in its meta row and on the Finish
button; sections carry a group count; each movement card puts its checkbox,
name, per-movement count and chip row on one line; set rows are a
hairline-divided list rather than gapped cards; notes clamp to one line and
expand on tap. The mockup's `sticky top-0` header was **not** taken — `App.astro`
already sticks a header that auto-hides, and the rest-timer bar already sticks
beneath it, so a third sticky bar would need a hard offset that detaches. The
sheet contract, autosave, rest timer and voice input are untouched.
A follow-on pass compressed the **"Done" pile** to match: a parked group is now
one 44px row per movement — `✓ name [notations] 60 × 8, 60 × 8` — inside a
single bordered list, the shape `LogQuickView` and `SessionDetail` already used
for a finished workout, with a superset's movements listed indented instead of
hidden behind "2 movements". Any row expands back to the full editable card.

**Plan is a week at a time.** A `role="tablist"` week rail with phase stripes
and a `set`/`open` state selects the active week; days are collapsible cards
carrying `All weeks` (which swaps in the original matrix table verbatim) and
`Start →`. The planned-vs-actual e1RM overlay and the `lastCompletedWeek`
highlight survive unchanged. The rail is deliberately not `ui/SegmentedTabs`
and the day header deliberately not `ui/Disclosure`; both carry a comment
saying why.

**Home** dropped the activity strip's subscript labels and 20px of dead space
above it.

`npm run audit:mobile` stays green — 24/24, zero sub-44px targets — and
`audit:flicker` is 8/8 with **zero skips**, which is the assertion that matters:
the restyle kept `aria-label="Movement options"` and `Edit set — …`, and a
probe scenario that stops matching prints `[skip]` and still reads as a pass.

**Not done here:** the mockup's inline tap-to-log set rows and its `⋯` dropdown
(both would have replaced the sheet contract), and its concentric-ring backdrop
component, which would be a second fixed layer competing with the one preset
list in `src/lib/background.ts`.

### Phase 10 — Meal logging  `[shipped]`
Capture only. This phase records when you ate, how big it was, what kind of
meal, and optionally a photo, tags, hunger before/after and a note — nothing
here derives a judgment from that data.

**What shipped.** A `meal_logs` table (migration 0032) and a private
`meal-photos` Storage bucket (migration 0033, bucket only — see `docs/SPEC.md`
§8 for why the four object policies had to be created by hand instead). A
`MealChipRail` inside the active-plan card, directly below Start workout:
saved meals (newest-first) → Meal → Snack, each opening a bottom drawer
(`MealDrawer`) prefilled per opener, plus the rail's bowl (pencil-badged) that opens
`SavedMealsSheet` to edit or delete saved meals (migration 0047 replaced the
original free-text custom-tag shortcuts; applied 2026-10-03, with the pre-backfill
rows kept in `backup.meal_logs_pre_0047`). `Today's meals`
sits on Home below the activity chart. A dedicated `/app/meals/log` page
(`FullMealLogger`) is the drawer's "expand" target and shows every field flat;
`/app/meals` (`MealsView`) is the day-grouped history, tap to edit, delete
removes the row and its photo. `ui/Modal` gained an opt-in `keyboardInset`
prop (default `false`, the five pre-existing sheets are unchanged) so the
drawer survives the software keyboard; `ui/SegmentedTabs` gained
`as="radiogroup"` and `size="compact"` for the size/kind/source pickers — 36px
visual height, 44px hit box, same hit-box-with-negative-margin resolution the
`sm` variant already used.

`npm run audit:mobile` stays green at 24/24 and `audit:flicker` stays 8/8 with
zero skips against the production preview build (`npm run build && npm run
preview` — the dev server does not reproduce the probe's timing).

**Deliberately not done:** no calorie targets, macros, meal scores,
nutritional judgment or AI recommendations of any kind — this is capture and
retrieval only. No calendar integration, no Coach input, one photo per meal
(no multiple photos, cropping or analysis), no offline queue.

**Blocked at ship time:** the four `storage.objects` policies on the
`meal-photos` bucket could not be created from a migration — `postgres` is not
the owner of `storage.objects` on this project and holds no membership on
`supabase_storage_admin`. Until they're created by hand from Dashboard →
Storage → Policies (verbatim SQL in `0033_meal_photos_bucket.sql`'s comment
block), every photo upload and signed-URL read is denied by RLS. Everything
else — the table, the drawer, the full logger, history — works without them.

### Phase 11 — Home-page force field  `[shipped]`
The landing hero at `/` was a static Echo Stack, and `/showcase` — the one
surface served to anyone with the URL — was printing the owner's real
`profiles.display_name`. Both are addressed, on the surfaces they belong to.

**What shipped.** The **home page hero** carries an interactive particle field:
`ForceFieldCanvas` is a p5 sketch (new dependency, `p5@1.11`) porting a
reference "force field" effect — a grid of particles takes its shade and weight
from an offscreen brightness map (the word, drawn in Archivo Black), repels from
the pointer, and springs back. It is monochrome and token-derived rather than
the reference's HSL palette, `clear()`s rather than painting black, and uses
scalars rather than the reference's two `p5.Vector` allocations per particle per
frame. Its pitch, dot weight and blur are all shares of the fitted type size, so
one component reads correctly from a 160px desktop wordmark down to a 48px phone
one. The particles form VEROCITY and the typographic Echo Stack crossfades out
once they paint — the `<h1>` stays in the DOM, and is what reduced-motion and
pre-hydration visitors see. `ForceField` is the ~1KB gate in front of it:
nothing is fetched under `prefers-reduced-motion`, and otherwise p5 arrives as
its own chunk after mount, so it is off the initial payload. `ReelDialog` is a
`ui/Modal` holding a `<video>`, opened by a third pill beside "Log in" and
"View showcase"; its asset paths live in `src/lib/reel.ts`.

**`/showcase` is otherwise untouched.** Its one change is `SHOWCASE_ALIAS`
(`src/lib/showcase.ts`, alongside `SHOWCASE_WINDOW`) — the row stays the
owner's, only the rendered name is swapped, and no showcase surface reads
`display_name` any more. An earlier pass gave that page a hero band of its own;
that was the wrong surface and it was removed.

**Verified.** `npm run check` 0 errors, `npm test` 620/620, `audit:mobile`
24/24, `audit:shell` and `audit:flicker` 8/8 with zero skips, `audit:docs`
clean — all against `npm run build && npm run preview` (the dev server cannot
hydrate; see `docs/LESSONS.md`). None of those four visit `/` or `/showcase`, so
both were observed directly in Chromium: the particle wordmark lands within 8px
of the type's width and centre at 1280px and at 375px in both themes, a cursor
sweep shifts ~11% of the painted mass and settles back to a 0.0% residual,
reduced motion mounts no canvas and fetches no p5, the reel pill is a 189x48 hit
box whose dialog opens and closes on Escape returning focus, and `/showcase`
renders its ordinary header reading Zeus with no canvas, no reel and the real
name nowhere in the DOM.

**Not done:** the reel's own asset. `public/reel.mp4` and `reel-poster.jpg` are
not in the repo — until they are, the dialog opens and says "The reel isn't up
yet." rather than showing a broken player. `/share/:token` still renders
`display_name`; that is a private link the owner mints deliberately, not the
public showcase, and was left alone.

### Phase 12 — Showcase as a live mirror  `[shipped, migration pending]`
`/showcase` looked like an old build because it was one. It was a parallel
implementation — five hand-written pages against the app's seventeen, a second
nav and ribbon hardcoded in `App.astro`, and ~34 `mode === 'app'` branches
stripping the activity strip, day accordion, month calendar and tabbed session
list. Nothing was broken; it had simply stopped being mirrored.

**What shipped.** `src/lib/surface.ts` is now the single definition of the
surface: which routes exist on it (`SHOWCASE_ROUTES`), which client to use,
how to rewrite an app href, and where the name is redacted. One dynamic route
(`src/pages/showcase/[...slug].astro`) mounts the same islands `/app/*` does —
including `TrainingGroup` and `ProgressGroup`, whose segmented pagers the old
pages bypassed entirely. `App.astro` derives its drawer and ribbon from
`appNav.ts` for both surfaces, so the ribbon keeps its five slots and its icons
on the showcase and a new tab appears on both at once. Write controls render
and refuse via `ui/ReadOnly` rather than disappearing, so a visitor sees the
real product; RLS refuses the write regardless. Progress omits Coach and Today
omits Meals — data-scope facts (`recommendations` is private by choice;
`meal_logs` and `user_stats` have no anon policy at all), not layout ones.

**Scope: training only.** Plans, logs, sessions, library, stats, body. Meals,
anthropometrics, Garmin health and coach output stay private.

**Verified.** `check` 0 errors, `test` 620/620, `audit:mobile` 24/24,
`audit:shell` and `audit:flicker` 8/8 zero skips, `audit:docs` clean, against
build + preview. Beyond them, in Chromium with the REST layer mocked: all seven
showcase routes render with a 5-slot ribbon, the ribbon's labels and icon count
are byte-identical to `/app`'s in the built HTML, the drawer drops exactly
Coach/Meals/You, no `/app` href appears anywhere on the showcase, inert
controls raise the notice without navigating, and the group pager rewrites the
URL to the showcase's own sessions route rather than into the app.

**Pending, and the showcase is NOT live until it is done:**
`supabase/migrations/0034_showcase_live.sql` has to be applied by hand — it
replaces 0009's fixed 2026-04-20…04-29 window on `logs_select_anon` with
`status <> 'cancelled'`. Until then the UI is current and the data is still the
frozen April window. Also confirm `is_showcase` is true on the intended
`profiles` row; every anon policy resolves through `showcase_profile_id()`.

### Phase 13 — One cycle counter for the whole plan  `[shipped]`
Plan days used to advance on their own counters (`nextWeekForDay` stamped the
Nth log of a day as week N), so a skipped day lagged instead of missing: in the
Endurance & Cut Block the upper day reached cycle 9 while full-body sat at 5,
and each day hit its deload at a different time. `planCycles` in
`src/lib/progression.ts` now walks the plan's logs in order and closes a cycle
when a day repeats; every log's program week is the cycle it fell in, and the
Logger, plan grid, coach load-step and adherence all read that one number.
`/app/plan` day cards show `−N` as cycles **missed**, not "behind". Adherence
counts the final in-flight week in full once the plan is inactive, so 3 days ×
8 weeks with one day logged 4 times reads 20 of 24.

**Backdating.** A finished session's start date and time are editable on the
session page and the calendar quick view (`SessionWhen`, `src/lib/logWhen.ts`),
moving `ended_at` with it so the duration holds. Cycle order is `log_date`, then
`started_at` (`byLoggedOrder`), so a session entered late sorts where it
happened. A live session shows its start read-only: `started_at` anchors the
stopwatch and the 2-hour auto-end, and backdating it mid-session would trip the
auto-end. The Logger's date field is unchanged.

**Deferred:** no explicit "skip" or "redo" action. Logging the same day twice
in a row closes the cycle on the other days; if that is a redo, delete or
cancel the first log. Stored `week_number` on existing rows is not backfilled —
nothing reads it for display, and the Logger stamps new logs correctly.

### Phase 14 — Muscle-level body map  `[shipped; owner iPhone check outstanding]`
Replace the 9-region body map with a 21-muscle Plates map (Engraved and Thermal
as per-device alternatives in Settings). Regions stay the coach's unit; each
muscle has one parent region and region weights become derived. Full phased
plan, owner decisions and open questions: `docs/MUSCLE_MAP_PLAN.md`.
- [x] A inventory: every production movement listed in `docs/muscle-map-inventory.csv`
- [x] B muscle-weight review CSV, owner-reviewed (`docs/muscle-map-review.csv`)
- [x] C types and transcription: 21 `MUSCLES`, every movement authored in muscles via `pm()`
- [x] D per-muscle aggregation (`hardSetsByMuscle`, per-muscle authored share)
- [x] E tap-to-pick editor: correct a movement by selecting muscles on the figure
- [x] F geometry, renderers and style picker: Plates (default), Engraved, Thermal, per device in Settings
- [x] G docs (this pass)
- [ ] Owner: iPhone check for slab-drag flicker, all three styles
- [x] Owner's 7 saved region-level corrections cleared after merge (2026-10-11); none remain

### Phase 15 — Body work measure and shared training period  `[shipped]`
PRs #255 and #256. Reads: `docs/LESSONS.md` Decisions (shade is % of total).
- [x] Body map legibility: opaque faces, extrusion ribs ~6% cumulative, dotted
  silhouette, vertical legend, seven shade bands on % of the period's total
  (`src/lib/bodyMapShade.ts`), Mono / Colour plate ink (`--bm-mango`,
  `src/lib/bodyMapPrefs.ts`), WCAG contrast test with hand-copied token values
- [x] Work measure in `src/lib/bodyLoad.ts` (`regionWork`, `muscleWork`,
  `byLens.work`): loaded working sets, prep excluded, split by muscle share;
  `BodyCurrency` gains `'work'`; page-level Work / Volume toggle replaces the
  Minutes / Volume toggle, lenses without sets fall back to time
- [x] Shared `TRAINING_PERIODS` (4W / 6W / 8W / 12W / 6M, default 8W) and
  `src/lib/periodPrefs.ts`, carried across Body and Stats; the old ASPECT_WINDOWS list
  removed; Stats reads 364 days; new radar baselines backfill client-side
- [x] Every Stats card follows the period; consistency grid capped at 8 weeks;
  `useAspectProfile` memoises the current / prior measurement
- [x] Taxonomy: `run-named` rule (Easy Run, Zone 2 Run, Running)
- [x] History scrolling on the Stats consistency grid and Home activity bars
  (`ui/HistoryScroller`): fixed in-view column count, date note fades 2s after
  scroll stops, Home headline follows the bars in view
- [ ] Owner iPhone check: Body in all three styles (see Phase 14), and history
  scrolling on WebKit (momentum, snap, vertical swipe from the chart)
- [ ] Tap-to-peek on Home's activity columns cancels itself on touch (LESSONS)

### Phase 16 — Holidays (planned breaks)  `[shipped]`
Reads: `src/lib/holidays.ts` header, `supabase/migrations/0049_holidays.sql`.
- [x] `holidays` table (0049): kind (hike / dive / ski / beach), optional name,
  inclusive dates, owner-only RLS, exclusion constraint against overlaps.
  A date range, never a `workout_logs` row, so it can never be read as training
- [x] Entry points: Log Activity's Session / Holiday switch (`?mode=holiday`,
  `?holiday=<id>` edits), the Holidays section of You (`/app/you#holidays`; the
  old `?tab=holidays` link redirects there), and tapping
  a holiday day on the Home calendar. One form, `HolidayForm.tsx`
- [x] Animated scenes (`lib/holidayScene.ts`, `HolidayScene.tsx`): calendar
  ribbons that wrap at the week boundary, hatched + glyph cells on the Stats
  consistency grid. Mono / Colour ink and On / Still motion per device
  (`lib/holidayPrefs.ts`); reduced motion always draws still
- [x] Week streak: a week with `HOLIDAY.streakPauseDays`+ holiday days and no
  session pauses rather than breaks it
- [x] Coach: holiday days leave every weekly denominator in `measureTraining`;
  a window under two available weeks has no frequency reading; the page names
  the break and whether it was active. Deliberately not a `DEFINITION_CHANGES`
  entry (see the comment there)
- [x] 0049 applied to the live project (2026-11-03); advisors show no new findings beyond the new, not-yet-used indexes
- [x] Motion is Auto / On / Still: Auto follows the device's reduced motion, On overrides it. On used to be silently ignored under Reduce Motion
- [ ] Radar `consistency` axis still divides by calendar weeks: excluding
  holidays there means a new `ASPECT_METRICS_VERSION` and a re-backfill
- [ ] The deep coach edge function does not see holidays yet

### Phase 17 — Warm palette and the three-fill rule  `[shipped]`
Reads: the header of `src/styles/global.css`, `src/lib/themeTokens.test.ts`,
`CLAUDE.md` hard rules (palette, three fills, card outline, buttons, segmented).
Eight commits on `claude/ui-ux-improvements-m0578f`, `820d92d`..`f8086c3`, ~90 files.
- [x] Warm paper / warm carbon neutral scale; data colours unchanged. Radius
  6 / 8 / 12 (`--radius-chip` / `-control` / `-card`)
- [x] Role tokens in both themes: `--color-tappable`, `--color-tappable-hover`,
  `--color-outline` (transparent — cards are a tone step, not an outline)
- [x] Three fills app-wide: surface = content, tappable = can be tapped,
  accent = selected or the one primary. `.hill-btn[aria-pressed]` paints toggles;
  `Button` ghost is tappable; `ui/SegmentedTabs` is a filled track with an
  accent thumb; one `FIELD` class for inputs
- [x] Plan header actions move into `ui/ActionMenu`
- [x] `/app/settings` retired: a redirect to `/app/you`, Holidays at
  `#holidays`, the Settings view component deleted; audits load the You hashes instead
- [x] `themeTokens.test.ts` parses `global.css`: both themes define every
  `--color-*`, contrast targets met
- [ ] No check sees colour, radius or fill beyond that test — screenshots in
  both themes are the evidence (LESSONS § "Audits were green on a palette
  nobody had looked at")
- [ ] `LogShareControl.tsx` still aliases `FIELD` as a local `inputClass`

### Phase 18 — Friends, send-to and the inbox  `[shipped]`
Reads: `docs/SPEC.md` §7C. Merged in PR #289.
- [x] Schema and RPCs (`0052_friends_sharing.sql`): `friend_codes`, `friendships`,
  `shared_items`, `needs_review` log status, `shared_item_id` provenance
- [x] Limits (`0053_friends_limits.sql`): failed friend-code attempts capped per
  day, 120 logs per send, 256 KB per log and 1 MB per plan, refusals that name
  the item, inbox paged one batch at a time
- [x] Pure logic with tests: `sharedLog.ts` (validate, sanitise, overlap, union,
  `choosePlanDay`, bulk classification), `sharedPlan.ts`, `shiftPlanStart`
- [x] Friends panel (You → Friends), `SendToSheet` (session page, date range,
  plan page, a plan's logs), `/app/inbox` and the header bell
- [x] Logger review mode: Confirm / Discard, batch stepping, the same-day
  duplicates sheet, Counts toward
- [x] Plans in the inbox: Accept & review sheet (start date, active or save for
  later), send a plan from the plan page
- [x] `needs_review` excluded from `planCycles`, from `share-read`'s profile and
  log scopes, and from the showcase (a restrictive anon policy); every other
  metric reads `done` only
- [x] 0052 and 0053 applied to the live project 2026-11-16 (SQL editor, both
  recorded in `supabase_migrations.schema_migrations`); advisors run, no new
  finding beyond the intended RPC-only tables and definer functions
- [x] `share-read` redeployed (v2) with the `needs_review` filters
- [x] Live smoke test, 19 assertions, two throwaway users inside a rolled-back
  block: friend code, failed-attempt counting, send gated on acceptance,
  payload allow-list, no sender read, no direct insert, idempotent accept,
  acceptance notice, edited-count removal, block, anon refused
- [x] `0054_friends_fk_indexes.sql`: the three foreign keys the performance
  advisor flagged
- [ ] No check has driven the screens against the live API or on a real device;
  the audits ran against mocked REST in Chromium
- [ ] Live never received `0034_showcase_live`, so `logs_select_anon` still
  carries 0014's `source = 'manual'` guard. Left as is by the owner's decision
  (2026-11-16); applying 0034 would publish the showcase's Garmin rows

### Phase 19 — Favorites, subroutines with movements, logger sections  `[in progress]`
Reads: `supabase/migrations/0056_favorites_and_subroutine_movements.sql`,
`src/lib/logEdits.ts` (`addRoutine`, `nextSection`), LESSONS "The picker's search
field hides under the keyboard".
- [x] Logger offers every section when adding, not only those already in the
  log, defaults to the one after the last used, and the picker can change it
- [x] Movement picker hangs from the top of the screen
- [x] Stars on movements and subroutines, with a Favorites filter in the picker
  and the Library
- [x] A subroutine can hold 2–8 movements, inserted as one superset or circuit
- [x] Holidays on Review's week grid and as one card per break in Home's day list
- [x] Skill training-plan: read the history, ask, draft, check, upload
- [x] 0056 applied to the live project (2026-12-27); advisors show nothing new
  beyond the new, not-yet-used index
- [ ] Owner iPhone check: the picker's field with the real keyboard
- [x] Going back to a set or movement always lands on screen (LESSONS), guarded
  by `npm run audit:logger`
- [x] Every delete in the Logger can be undone for 6 seconds; a superset or
  circuit deletes in one tap from any member's options
- [x] Swipe a movement or superset row left to reveal Delete
  (`logger/SwipeRow.tsx`): native scrolling with two snap points, never deletes
  by itself. Sets are not swiped, by the owner's choice; a small trash sits
  beside "Set N ⋯" instead
- [ ] Owner iPhone check: how the swipe feels
- [ ] Hold and drag to reorder or superset: proposed, not decided

## Backlog

Open work that has been scoped but not started. Move an item into a phase when
it starts.

