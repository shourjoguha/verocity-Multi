# CLAUDE.md — Verocity v2

A strength/training logger rebuilt on **Astro + React islands** and **Supabase**
(Postgres · Auth · RLS · Realtime · Edge Functions), deployed static-first on
**Vercel**, with **Railway** reserved for future heavy/scheduled jobs.
Full spec: `docs/SPEC.md`.

## Routing

Keyed on the symptom you can see, because that is how `docs/LESSONS.md` is
indexed. Visual bugs go there **first** — this file and `docs/SPEC.md` describe
intent, LESSONS describes what actually happened.

| About to...                                                              | Read first                                        |
|--------------------------------------------------------------------------|---------------------------------------------------|
| **Debug anything visual** — flicker, stutter, blink, hang, jump, flash, darken, repaint, overlap | **`docs/LESSONS.md` — grep the symptom**          |
| Touch a sheet, modal, drawer or overlay                                  | `docs/LESSONS.md` § Rendering, then `ui/Modal.tsx` |
| Debug stale content, or "my fix didn't work"                             | `docs/LESSONS.md` § Caching — it may not have shipped |
| Change mobile / touch behaviour                                          | `docs/LESSONS.md`, then `npm run audit:mobile`    |
| Claim something is verified                                              | `docs/LESSONS.md` § Testing — what each check *cannot* see |
| Touch the data model, RLS, or sharing                                    | `docs/SPEC.md` §6 (auth), §8 (data)               |
| **Touch friends, send-to, the inbox, the bell or accepting a shared log/plan** | `docs/SPEC.md` §7C, then `src/lib/sharedLog.ts`, `src/lib/sharedPlan.ts`, skill db-change |
| Build the public showcase or share links                                 | `docs/SPEC.md` §7                                 |
| Edit plan/log JSONB or domain types                                      | `docs/SPEC.md` §8, `lib/types.ts`                 |
| Touch saved sessions (templates / frames)                                | `docs/SPEC.md` §8, `SessionsView.tsx`             |
| Change visuals, tokens, or layout                                        | **Hard rules below** (canonical), then `app.config.ts` |
| **Change the palette, radius, card outline or what "selected" looks like** | `src/styles/global.css` token blocks + `.hill-btn` rules, then `themeTokens.test.ts` |
| Touch the AI coach                                                       | `supabase/functions/coach/index.ts`, `lib/deepGovernors.ts` |
| **Change what the coach says about the next session, a past lift, or a gap** | `src/lib/coach/liftMemory.ts` header first (a reading vs a claim), then `nextSession.ts`, `followThrough.ts`, `gap.ts` |
| **Change when a finding is allowed to speak again**                      | `src/lib/coach/recurrence.ts` — read its header first |
| **Change how a coach rule measures** (sections, sessions, a threshold)   | add a dated entry to `DEFINITION_CHANGES` in `src/lib/coach/outcome.ts` |
| **Count sets per muscle, or decide what counts as loaded work**          | `src/lib/bodyLoad.ts` — `meaningfulRegionShare`, `isLoadedSet` |
| **Measure how much of a plan was followed, or what counts as a swap**    | `src/lib/planAdherence.ts`, `src/lib/movementSimilarity.ts` |
| **Split training time by kind of work**                                  | `sessionLens` vs `modalityMinutes` — read the LESSONS entry first |
| **Change the Body page's measure, shading, or the shared period**        | `src/lib/bodyLoad.ts`, `src/lib/bodyMapShade.ts`, `src/lib/periodPrefs.ts`, then the hard rules below |
| Write coach output from a Claude Code session                            | `src/lib/coach/governor.ts` (the boundary), `supabase/migrations/0043_coach_briefs_notes.sql` |
| **Create or edit an athlete's training plan, or review their training** | skill training-plan — `.claude/skills/training-plan/SKILL.md` |
| **Run or change the weekly coach-tuning routine**                        | `docs/COACH_TUNING.md` (budget + boundary), `scripts/coach-tuning/scorecard.sql` |
| **Give someone an invite/promo code, or check how many signups are left** | skill invite-user — `.claude/skills/invite-user/SKILL.md` |
| **Change a feature users ask about, or a number on the Help page**     | `src/pages/app/help.astro` — answers are short and every number is read from `app.config.ts` / the pack, never typed in |
| Sequence work or check what shipped                                      | `docs/ROADMAP.md`                                 |
| **Change a component, sheet, token or layout**                           | skill ui-change — `.claude/skills/ui-change/SKILL.md` |
| **Add a migration, RLS policy, edge function or query helper**           | skill db-change — `.claude/skills/db-change/SKILL.md` |
| **Map a movement to a muscle, or edit muscle weights**                  | `docs/muscle-map-review.csv`, then skill movement-taxonomy |
| **Map a movement to a region/modality/plane, or edit the body map**      | skill movement-taxonomy — `.claude/skills/movement-taxonomy/SKILL.md` |
| **Map a movement to a demo, or switch demos back to the GIFs**          | `src/lib/movementDemos3d.ts` (`DEMO_SOURCE`), then `scripts/demos3d/sync.mjs` |
| Record a lesson, or reconcile the guidance docs                          | skill docs-upkeep — `.claude/skills/docs-upkeep/SKILL.md` |

**Checks:** `npm run audit:mobile` · `npm run audit:flicker` · `npm run audit:shell`
· `npm run audit:logger` · `npm run audit:docs`.
Each is narrow, and `docs/LESSONS.md` § Testing states what each is blind to.

**Record what bit you.** `docs/LESSONS.md` logs traps and the decisions taken in
response, symptom first so it can be grepped mid-debug. Add to it if something
cost you more than twenty minutes, or you were wrong before you were right.

**And demote what you replace.** It is a log, not an append-only pile: when your
fix supersedes an earlier one, move the old entry to `## Superseded` instead of
leaving two live answers. One bug reached five merged PRs partly because five
co-equal entries answered the same grep and four of them were wrong.

## Ownership

Three skills split the rules by surface, so a CSS tweak stops carrying the
migration discipline and a migration stops carrying the `.lift` rules. Each
one names the check that can observe *its own* symptom — the asymmetry matters,
because `npm run audit:flicker` cannot see a broken policy and `get_advisors`
cannot see a flicker.

- **skill ui-change** — `src/components/**`, `src/layouts/**`, `src/pages/**`
  markup, `src/styles/global.css`, `src/lib/theme.ts`, `src/lib/background.ts`,
  `src/lib/scrollLock.ts`. Verified by `npm run audit:mobile`,
  `npm run audit:flicker`, `npm run audit:shell` and, for the Logger,
  `npm run audit:logger`.
- **skill db-change** — `supabase/migrations/**`, `supabase/functions/**`,
  `src/lib/queries.ts`, `src/lib/supabase.ts`, `src/lib/auth.ts`,
  `src/lib/share.ts`, DB row types. Verified by `npm test`, `npm run check`
  and the Supabase advisors.
- **skill movement-taxonomy** — the region/modality/plane vocabulary in
  `app.config.ts`, `src/lib/movementTaxonomy.ts`, `src/lib/bodyLoad.ts`,
  `src/lib/bodyRegions.ts` and their tests. Verified by `npm test` — which
  cannot see whether a mapping is anatomically *right*, only that the rules
  fire in the intended order.
- **skill training-plan** — `scripts/training-plan/**` and the conversation that
  produces a plan. Verified by `run.mjs check`, which cannot see whether the plan
  is the right one, only that the app will measure it as written.
- **skill docs-upkeep** — the five guidance documents. Verified by
  `npm run audit:docs`.

Two agents delegate the first two with the same boundary: **ui-engineer** and
**backend-engineer** (`.claude/agents/`). ui-engineer holds no database tools
at all, so the boundary is enforced and not merely stated; backend-engineer is
unrestricted because the Supabase MCP tool names are not stable enough to pin,
and observes its half of the boundary by rule.

**Four files are shared, and backend leads on all four:** `lib/types.ts`
(DB rows and the frozen JSONB contracts), `src/lib/queries.ts` (signatures),
`app.config.ts` (domain truth), and `src/lib/planTemplate.ts` — the hard
handoff, where the wireframe, the authoring prompt, the checker in
`PlanUpload.tsx` and the tests must all move together. A change touching any
of them is a two-owner change: not done until `npm test` **and** the relevant
UI audit have both run.

## Hard rules

- **RLS is the security boundary.** The anon key is public; never rely on the UI to
  enforce read-only or access control.
- **Private by default.** Authenticated users read AND write only their own rows
  (`owner_user_id = auth.uid()`). The shared movement library
  (`owner_user_id IS NULL`) is the only ambient cross-user read.
- **Cross-user access is explicit** — via read-only share tokens served by the
  `share-read` Edge Function, or a friend-addressed snapshot (the `payload` that
  `send_shared_items` builds server-side from an allow-list). Never grant ambient
  cross-profile reads.
- **A friendship is an address book, not a grant.** It permits *sending* and reads
  nothing. **No RLS policy may reference `friendships`**; a future friend read goes
  through a grant-scoped `security definer` RPC like `list_friends`, so the boundary
  stays in one reviewable place. A shared payload is another user's input:
  `validateSharedLogPayload` / `readSharedPlanPayload` before anything is inserted,
  and `validateParsedPlan` is never bypassed.
- **`needs_review` rows count nowhere.** A friend's log accepted but not confirmed is
  their numbers, not yours: no stats, body map, coach, adherence, `planCycles` or
  share link. New metrics go through `completedLogs` in `src/lib/stats.ts` or filter
  `done` themselves; `getRecentLogs` and friends still return the rows, because
  history shows them with a Review marker.
- **Anon key reads only the showcase profile** (SELECT-only) plus the shared library.
- **Never ship the service-role key to the client.** It lives only in Edge Functions
  / Railway env.
- **Keep Vercel light.** The browser talks directly to Supabase; no Vercel
  serverless/edge functions on the authenticated hot path. Heavy/AI work → Supabase
  Edge Functions or Railway.
- **Islands, not a SPA.** Static Astro pages; hydrate React only where interaction is
  required (`client:load`/`client:visible`). The Logger is one large self-contained
  island — avoid many tiny islands.
- **Preserve the JSONB contracts** (`plans.parsed` = ParsedPlan, `workout_logs.data`
  = LogDocument) so the original's logic ports cleanly.
- **Plan-import surface stays in sync with the domain.** The CSV/TSV wireframe
  and the AI authoring prompt live in `src/lib/planTemplate.ts` and are derived
  from `app.config.ts` + `ParsedPlan` in `lib/types.ts`. Any change to the plan
  structure, blocks, sections, metrics, or units MUST update that module (and
  its tests) so the downloadable template, the copyable prompt, and the
  compatibility checker in `PlanUpload` move together. `validateParsedPlan` is
  the gate before save — never bypass it.
- **Design tokens only** (HSL); no raw colors in components — **this one MUST
  hold**, because a three-way light/dark/system theme ships (`lib/theme.ts`,
  `ThemeToggle.tsx`) and every dark override is a token value in `global.css`.
  A hardcoded hex breaks dark mode silently, and light and dark are now
  authored as **equals** rather than dark being derived — a token defined in
  only one theme block is the most expensive mistake available in `global.css`.
  Identity: **Archivo Black + Space Grotesk**, warm paper (light) / warm carbon
  (dark) — a low-saturation hue 30–40 on the neutral scale, data colours
  untouched — and a three-step radius: `--radius-chip` 6px, `--radius-control`
  8px, `--radius-card` 12px. Use the tokens, never `rounded-[4px]`, bare
  `rounded` or `rounded-sm` on chrome; `rounded-[1px]`/`[2px]` stay on data
  marks (chart cells, swatches, bars). Tabular numbers, the typographic Echo
  Stack, **CSS-first motion** (see the sheet entry in LESSONS for why JS-driven
  animation was removed from overlays).
  Archivo Black ships **one weight** — never pair `font-display` with a weight
  utility; the `.font-display` rule in `global.css` pins it and kills synthesis,
  because a synthesised bold is *wider* and blows the StatCard width budget.
- **Monochrome chrome; colour only on data.** Buttons, tabs, headers, cards,
  rows and every other piece of chrome stay on the neutral `--color-*` scale —
  warm-tinted now, not pure grey, but still one hue and no information. Colour
  is legal only where it *carries information*: activity/tone stripes, modality
  segments, the consistency grid, `--color-up` / `--color-down` on a delta, and
  the body map's Colour ink (`--bm-mango`, opt-in per device, Mono is the
  default).
  Anything colour-coded must also survive without colour — `Delta` renders an
  arrow and a signed number, not just a hue.
  **One exception, by the owner's decision:** the Home coach icon may render in
  colour (You → Appearance → Coach icon → Ink: Colour, the default). Its colours
  are the `--spr-*` tokens in `global.css`, defined in both themes — never raw
  values in `CoachSprite.tsx`. Mono stays available. Do not "fix" this back to
  greyscale.
  **A second, also by the owner's decision:** the bottom dock's sliding rail
  (`--color-rail`: deep mango on paper, teal on carbon, held to 3:1 on surface
  and bg by `themeTokens.test.ts`). It is the only coloured mark in the bar;
  the current tab also fills its icon and inks its label, so it survives
  without colour.
- **Three fills carry the chrome, and grey never means selected.**
  `bg-surface` = content (cards, rows, read-only values). `bg-tappable`
  (`--color-tappable`, hover `--color-tappable-hover`) = you can tap this —
  secondary buttons, fields, segmented tracks, unselected toggles — with **no
  visible border at rest**. `bg-accent text-accent-fg` = selected, or THE one
  primary action, at most one per card. Use those, not `bg-fg text-bg`.
  Pick-one is `ui/SegmentedTabs`, never a row of detached toggles; pick-many is
  toggles with `aria-pressed` (on = accent, off = tappable). A nested
  non-interactive box inside a card is a `bg-bg` well, never `bg-tappable` —
  the fill is a promise that it responds. The central lever is
  `.hill-btn[aria-pressed]` in `global.css`: it is **unlayered**, so it beats
  every `bg-`/`border-`/`text-` utility on the same element and a toggle needs
  no colour ternary of its own — and a control that needs its own radius or
  fill must not carry `.hill-btn` (`FilterChip`, `InfoPopover`).
  **The bottom dock follows this too:** the four destinations sit in a
  `bg-surface` pill with no selected fill (the rail and a filled icon mark the
  current page), and Log is the one accent cell, a square beside the pill
  (`LogTabButton`). The grey `.tab-bubble` exception is gone. The rail moves by
  `left`, never transform, because the nav carries `pointer-fine:backdrop-blur`.
- **Inputs use `FIELD`.** One shared class string exported from
  `ui/primitives.tsx` for every input, select and textarea: tappable fill,
  transparent border at rest, ink border on focus, `text-base` (16px — iOS zooms
  into anything smaller on focus). No local `inputClass` copies.
  `FIELD_DENSE` (same file: 36px, tighter padding, still `text-base`) is
  allowed only for the repeated rows of a tabular editor — the plan editor grid
  and the session form's movement rows — never for a standalone field.
- **Default to 3–4 things; collapse the rest.** A data-heavy screen leads with
  one headline and one primary visual. Everything else goes behind
  `ui/Disclosure` (native `<details>`, no JS state, no animation to get wrong)
  or an existing route. **A collapsed default with no expansion is a removed
  feature** — no audit can tell the two apart, so check by hand that each
  folded-away thing still opens.
  **Explainer text is a "!", never standing prose**: how a chart is measured
  goes in `ui/InfoPopover` beside its label (LESSONS "A chart or card grows a
  paragraph of muted explainer text").
- **Backdrop & depth.** The full-viewport backdrop is `BackgroundLayer.astro`
  mounted once in `Base.astro`. Six presets — `off`, `grain`, `dots`,
  `hairlines`, `topography`, `aurora` — listed in `lib/background.ts`, which is
  the single source of truth. CSS presets paint via
  `html[data-bg="<key>"] .bg-backdrop::before` rules in `global.css`; the
  `aurora` preset (labelled "Depth" in the UI) mounts `BackgroundScene3DCanvas`,
  lazy-loaded via `client:idle` + dynamic import. New backdrops stay monochrome
  and derived from the existing `--color-*` tokens. The user toggle is
  `BackgroundPicker.tsx`, rendered in You → Appearance (`YouView.tsx`).
  The body map has its own per-device style (`plates` default, `engraved`,
  `thermal`; `src/lib/bodyMapPrefs.ts`), also picked in Appearance. Plates also
  take an ink pref (`mono` default, `colour`).
  There is no Settings page: `/app/settings` is a redirect to `/app/you`
  (`?tab=holidays` → `#holidays`). `YouView`'s sections are rows in themed
  groups that each open a bottom sheet; `HASH_TO_SECTION` maps a hash to the
  sheet it opens, and a nested row (`#coach-icon`) opens inside it.
- **Body-map shade is a share of the TOTAL, in seven fixed bands.**
  `src/lib/bodyMapShade.ts`: untrained plus six worked bands with edges at
  1 / 2.5 / 5 / 8 / 12 % of the active measure's total, never relative to the
  busiest muscle. Map, vertical legend, callouts and list read the same unit.
  Plate faces are opaque (the extrusion ribs, ~6% cumulative, never show through
  them), and the silhouette outline is dotted so it stays distinct from the
  muscle outlines. The band opacities are guarded by a WCAG contrast test in
  `bodyMapShade.test.ts` whose token values (`--color-surface`, `--color-fg`,
  `--bm-mango`, both themes) are **copied from `global.css` by hand** — change
  a token and you must change the test, or it passes against stale colours.
  The palette as a whole is not hand-copied: `themeTokens.test.ts` parses
  `global.css` directly and fails if a `--color-*` token exists in one theme
  block and not the other, or if `muted`/`fg` on `bg`/`surface`/`tappable`,
  `accent-fg` on `accent`, or `tappable` against `surface` miss their ratios.
- **Default backdrop is device-gated.** Base.astro's pre-paint script picks
  `aurora` only when `(min-width: 768px) and (pointer: fine)` AND no
  `prefers-reduced-motion`. Touch / narrow / reduced-motion devices default
  to the `topography` CSS preset (still a depth cue, no WebGL). Never
  unconditionally default to the 3D scene — the three.js chunk is
  ~170KB gzip and would tank LCP on mobile.
- **Depth is retired; a card is a tone step, not an outline.**
  `--shadow-lift-rest`, `--shadow-lift-hover`, `--shadow-ledge` and all six
  `--hill-btn-*` resolve to `none` in **both** themes — never a cast shadow, and
  never an inlined `box-shadow` in a component. A card is
  `rounded-card border border-outline bg-surface` and separates from the page
  by the surface-tone step alone: `--color-outline` is `transparent` in both
  themes. The 1px border stays in layout so that token is **the single lever
  that puts card outlines back** without moving anything. `--color-border` now
  means dividers at screen edges (header, tab bar, Finish bar) and the edge of
  **floating** layers — popover, menu, toast — which keep a visible border
  because with no shadows nothing else separates them from the card beneath.
  `--color-border-soft` divides rows *inside* a card (see `ListCard`). A nested
  non-interactive box inside a card is a `rounded-control bg-bg` well, with no
  border.
  `.lift` is now the flat card treatment (radius + a fill/border transition);
  `.lift-interactive` changes fill and border on hover instead of tilting.
  **The two sibling classes survive on purpose, and their reasons outlive the
  shadows**: `.lift-fixed` means "no transform and no transform transition on a
  surface that is already animated" — about compositing, not depth, and just as
  true the next time someone adds a hover effect to a sheet panel. `.ledge`
  means "no transform on the bottom bar", which carries
  `pointer-fine:backdrop-blur-md` and would promote a composited layer.
  Rows inside a hairline-divider container stay flat; that now describes the
  default rather than the exception.
- **The app chrome does not scroll — `[data-scroll-root]` does.** `html`/`body`
  take `height: 100dvh; overflow: hidden` via `.app-shell` (opted into by
  `Base.astro`'s `shell` prop) and the scrolling lives in an inner box inside
  `src/layouts/App.astro`. Load-bearing, not tidiness: **anything anchored to
  the viewport's bottom edge detaches on iOS**, because WebKit resolves
  `bottom: 0` against the layout viewport, which lags the visual one while
  Safari retracts its address bar. `sticky bottom-0` is **not** exempt — it was
  shipped as the fix and did not work. A non-scrolling document never makes
  Safari retract anything, so the bar is simply the last flex child of a
  viewport-sized column with no offset left to resolve. Never restore document
  scrolling to `/app/*`, and never anchor a bottom bar to the *viewport*;
  `sticky bottom-0` **inside** `[data-scroll-root]` is fine and is what the
  Logger's Finish bar uses. Anything that locks or reads scroll must target the
  scroller, not `window` / `<body>` (`src/lib/scrollLock.ts`). Guarded by
  `npm run audit:shell` — see `docs/LESSONS.md` § "The bottom bar detaches" for
  what that check cannot see.
- **Buttons are flat.** The `Button` primitive (and most bespoke button-shaped
  surfaces) carries `.hill-btn`, which is now `--radius-control` plus a
  fill/border state change — no insets, no outer cast, and **no transform in any
  state**, because several of these sit inside surfaces carrying
  `pointer-fine:backdrop-blur-*`.
  **Toggle buttons MUST still set `aria-pressed`.** That used to be described
  here as the hook the pressed-in pillow needed, which undersold it: it is an
  accessibility contract, `ui/SegmentedTabs` depends on it, and the flat pressed
  state is keyed off it too. It did not go away with the shadows.
  `Button` primary is `bg-accent text-accent-fg`; ghost (secondary) is a
  `bg-tappable` fill with a transparent border, `hover:bg-tappable-hover`. Both
  carry a 1px border so the two variants measure the same side by side.
  `:active` is a border cue only and sets **no background** — it used to, and
  put a grey fill under the light text of every primary button for the length
  of the press. `.hill-btn-flush` is kept for callers that name it.
- **Segmented controls are `ui/SegmentedTabs`.** A filled tappable track (1px
  transparent border, so it still measures 36px) holding an accent thumb, in
  both `as="tabs"` and `as="radiogroup"`; five hand-rolled copies were
  consolidated into it. Do not roll a sixth. The `<button>` carries no
  `.hill-btn` — the thumb span paints the state. **Slim by default at every
  size** — the visible thumb is a ~26px inner row (`min-h-[26px]` on a `<span>`), so the whole control reads slim per the
  reference design. `size` (`md`/`sm`/`compact`) changes **type and padding
  only**, never height, and font size never shrinks to buy slimness. Do not add
  a per-caller height override (a `[&_button]:min-h-[26px]` on one instance is
  exactly what the slim default replaced). The `<button>` itself **stays
  `min-h-11`** (the real 44px tap target); a negative `-my` collapses that box
  to the 26px thumb in layout flow, so the control looks slim while the hit box
  does not — this is CLAUDE.md's "bigger hit box, not a bigger glyph" run in
  reverse, and audit:mobile rule 2 measures the button, so **never drop the
  button below `min-h-11`**. Use it only for **single**-select: a multi-select
  filter row is a set of toggle buttons, not a `role="tablist"`.
- **EchoText is 3D, and has two tiers.** Each shadow layer sits at a real
  `translateZ` offset behind the foreground (`--echo-tz`, -8px increments) and
  the parent `.echo` carries `perspective(800px)`. Any new echo layers MUST set
  both `--echo-dx` and `--echo-tz` so the stack stays coherent.
  `ECHO_HERO` keeps the full responsive ramp on the surfaces where the wordmark
  *is* the content — `/login`, `/signup`, `/reset-password`, `/share`, Landing,
  onboarding. Everything under `/app` uses `ECHO_APP_TITLE`, one size: the
  header and the tab bar already say where you are, and the ramp was spending
  ~120px of a 375px screen restating it.
- **Signup is invite-gated** (caps < 100), redeemed server-side.
- **The AI coach ships.** `supabase/functions/coach/index.ts` calls the Anthropic
  API with the caller's own logs and writes to `recommendations`; the UI is
  `CoachView.tsx` at `/app/coach`. It degrades to `{ok:false,error:'no_key'}`
  when `ANTHROPIC_API_KEY` is unset. Governors that bound what it may claim live
  in `lib/deepGovernors.ts` — enforce them in the UI, don't trust the model's
  output shape. (This surface was documented as "deferred" for weeks after it
  shipped, which made agents refuse to touch working code. If you defer
  something, say where.)
- **The check-in button is deterministic; a model may annotate, never measure.**
  `/app/coach`'s Check-in runs `runCoach` in the browser — no network call to a
  model — and every finding names the claim it rests on. A Claude Code session
  can write `coach_briefs` (narrative, rendered, read by nothing in
  `src/lib/coach/`) and `coach_rule_notes` (context prose, and proposed rule
  interactions that can raise how eagerly an **already-true** rule re-speaks).
  That is the whole surface. A model must never change a threshold, invent a
  rule, write a `recommendations` row, or silence one — `knowledge.ts` is
  claim-cited and pack-versioned, and a model that can edit it makes every
  citation in the app worthless. `src/lib/coach/governor.ts` enforces this at
  **read** time so tightening it disarms rows already written.
- **A coach message is a claim or a reading.** A claim says what is enough, too
  much or better, and needs a verbatim quote in `knowledge.ts`. A reading
  compares the athlete with their own log or their own plan (`liftMemory.ts` and
  the cards above the findings); it needs no quote and may give no advice the
  plan does not already state. Never let one drift into the other.
- **"Got it" is not "Did it".** `disposition: 'acknowledged'` means seen. It is
  never read as acted on: not by `followThrough.ts`, not by the scorecard's
  `stuck` verdict, not by the wording of a cleared finding.
- **Adherence is measured against the PLAN, and time is measured PER SESSION.**
  Two metrics that used to be computed from the log document alone, and could
  only ever flatter. `planAdherence.ts` reads `plans.parsed`: the denominator is
  paced by logging (`planCycles`, so a ten-day week costs nothing) but
  advances for the **whole** plan, because a per-day cursor never grows for a
  day you stopped showing up to. **One cycle counter for every day**: a cycle
  closes when a day repeats, and every log's program week is the cycle it fell
  in — never a per-day count, which let skipped days lag and hit their deloads
  late. The in-flight week counts only days already logged in it, until the
  plan is finished (inactive), when it counts in full. Overshoot is capped **per exercise** — not a penalty, just so
  extra squats cannot pay for a skipped press. A substitution counts when
  `movementSimilarity.ts` calls it minor; **never use `familyOf` for that**, it
  is substring-matched with misfires pinned by test (`Med-Ball Throw` → `pull`).
  For time, `sessionLens` is winner-take-all over the whole clock and
  `modalityMinutes` stays proportional — **two splits on purpose**: the body map
  shades muscles, the Stats rail answers what you spent an evening on. Rest
  counts for the second and must not for the first.
- **Per-muscle set counts are WHOLE sets, and `resistanceSets` is not them.**
  `resistanceSets` splits each set across the muscles it trains and sums to 1.0
  per set; `TRAINING.hypertrophyWeeklySets` counts a squat as a set for quads
  AND a set for glutes. Reading the fractional field against that floor
  understated every region by roughly the number of muscles a movement touches,
  and shipped "No muscle group reaches 10 sets/week" to an athlete for whom
  three did. The coach reads `hardSetsByRegion`; `resistanceSets` stays as the
  fractional field and no longer drives the map. **Never total `hardSetsByRegion`** — a squat counts twice on
  purpose — and `hardSetsByMuscle` follows the same whole-set rule and must not be summed into
  a region figure; never gate loaded volume on `modality === 'resistance'`: a
  loaded carry is `endurance` by modality and still weight moved by muscle
  (`isLoadedSet`). A region's cutoff is **relative to that movement's own
  primary region**, because a flat one drops Back Squat's glutes (0.18) and a
  carry's whole profile (top region 0.35).
  **A conditioning station is not a hard set**: a `systemic` movement in a
  conditioning block (sled, snatch, swing, carry) lands in the body map's
  cardio lens and out of `hardSetsByRegion`, by the owner's decision. Its
  muscles' minutes go to `cardioSourcesByRegion`, which the set-floor finding
  names alongside the shortfall. Local work placed in a circuit (ab wheel,
  landmine row) still counts — "the whole block" took one athlete's core from
  14.8 sets a week to 3.3.
- **Conditioning load is effort x time, not kg.m.** The Stats cardio lane is
  working minutes x per-set RPE (`src/lib/conditioningLoad.ts`, `RPE·min`);
  kg.m made a 20 m sled push read ~2.5x a ski interval of the same effort and
  a time-logged interval read zero. Distance work needs a working pace
  (`paceMpm` in the taxonomy) — `LOAD.metersPerMinute` is a running pace.
- **How long a set took is estimated in ONE place, and endurance time carries
  intensity.** `src/lib/setTime.ts` prices every rep-counted set from
  `SET_TIME` (the owner's numbers): setup + reps × sides × (seconds per rep for
  the movement's kind + pause + tempo) × intent × effort. The body map's
  minutes, Stats, conditioning `RPE·min`, superset rest (`restGap`) and the
  goal chart all read it — **never price set time with `LOAD.repSeconds`**,
  which now survives only in volume's rep-equivalents. On Review's goal chart,
  lifting time splits between strength and hypertrophy by
  `loadedIntent.seconds` (setup + work + rest), not set count; **every minute
  of a conditioning block inside a workout is endurance**; activities route by
  movement — they are stored as a conditioning block, so reading the section
  alone files a yoga class under endurance. Endurance minutes split Light /
  Hard (`ENDURANCE_INTENSITY`): rated RPE, then heart rate (activities only,
  from `user_stats.resting_hr` and the observed peak), then the kind's
  default. **Never read a finisher's intensity from the session's heart
  rate** — it is the whole session's.
- **The body map's Work measure is a third count, not either of those.**
  `regionWork` / `muscleWork` / `byLens.work` in `src/lib/bodyLoad.ts`: each
  `isLoadedSet` working set (prep excluded) is ONE unit, split by the movement's
  region and muscle shares, so it sums to the loaded-set count. Time-only work
  (runs, rides, yoga) contributes nothing. It is the Body page's default;
  `BodyCurrency` is `'work' | 'minutes' | 'volume'` and the page-level toggle
  offers Work/Volume, with a lens that has no sets falling back to time and
  saying so. Work exists because `resistanceSets` is gated on
  `modality === 'resistance'`; do not reuse that field for it, and never mix
  the three units across a toggle.
- **Body and Stats share one training period.** `TRAINING_PERIODS` in
  `app.config.ts` (4W / 6W / 8W / 12W / 6M, default 8W), chosen once and saved
  per device by `src/lib/periodPrefs.ts`. The radar's window is that period
  (the old per-radar window list is gone), Stats reads `ASPECT_READ_DAYS * 2` = 364 days so
  switching never refetches, and the consistency grid caps at the last 8 weeks.
  Never hardcode a period's day count in a component.
- **Warm-up and cooldown are logged, not loaded.** `PREP_SECTIONS` in
  `app.config.ts`. Every volume, work (kg·m), set-count, tonnage, e1RM and RPE
  reader goes through `workingSections` / `flattenWorkingSets` in
  `src/lib/stats.ts`. Plan adherence, session summaries, export and the logger
  read the full document, and the body map keeps prep **minutes** (time spent is
  time spent). A session with nothing outside prep — a yoga class logged as one
  cooldown block — counts in full; real data has two. A new metric that walks
  `log.data.sections` directly is the bug this rule exists to stop.
- **What loaded work was FOR is read from block, reps and rest — in that
  order** (`src/lib/coach/intent.ts`, the owner's rules of 2026-11-17).
  A loaded set in a conditioning block is conditioning, with no rest asked — an
  EMOM, AMRAP or HIIT circuit is untagged by design. A set of 5 reps or fewer
  is strength whatever the rest; 8 or more is hypertrophy; 6–7 is strength when
  its **total** rest reached 120s. In a superset that total is the movement's
  own rest plus the partner's set and rest (`restGap`): the partner works other
  muscles, discounted only where it shares them. A superset's group rest is
  taken once, at the end of the round. All three numbers come from the pack
  (`strengthReps`, `hypertrophyReps`' floor, `strengthRest`'s floor), not new
  thresholds. A 6–7 rep set with too little rest logged to decide is read on
  reps alone and carries `restAssumed`. **Never use
  `TIMERS.defaultRestSeconds` for this** — it is 120, it belongs to a new
  movement's tag rather than to what was rested, and it would classify most of
  a real log as strength work.
- **Whether a finding may re-speak is a trajectory question, not a clock one.**
  `coach_observations` records one drift reading per rule per check-in day
  whether or not the rule spoke, and `src/lib/coach/recurrence.ts` scores
  relapse from the athlete's own best since deciding, persistence from the
  slope, and resolution from a run of readings under a floor. **Never re-anchor
  suppression to the drift frozen on a decided row** — that gate was
  unsatisfiable for anything decided near drift 1.0 and answered a successful
  fix with permanent silence. `drift: 0` means measured and clean; a rule that
  could not be measured writes NO reading at all. Recurrence is a **gate**;
  `impact.ts` remains the only **sort**. Do not let a fourth number order the
  page.
- **Mobile is the primary target.** 44px minimum tap targets
  (`TOUCH.minTargetPx`); no horizontal overflow at 375px; `pointer: coarse` and
  `pointer: fine` get different behaviour in several places (blur, the 3D
  backdrop, sheet focus, the scroll lock) — check both before assuming a fix
  applies. `npm run audit:mobile` guards the first two, and a third thing: that an
  open `[aria-haspopup="menu"]`'s items are not painted underneath other
  content (a floating layer inside a `PageStagger` item sits below every later
  item whatever its z-index — see LESSONS "A menu opens, its items are
  visible").
  **It is green, and it is the first time it has been.** Keep it that way: it
  spent months red on a known set of failures, which meant every change had to
  argue "same failures, same counts" instead of "passing", and a genuinely new
  regression would have hidden in the noise. A red baseline is worse than a
  failing one. The fix for a small target is a bigger *hit box*, not a bigger
  glyph — wrap it in a `min-h-11` / `h-11 w-11` box and pull the extra back with
  a negative margin so nothing moves on screen.
- **Every blur is `pointer-fine:` gated, with no exceptions left.**
  `backdrop-filter` on anything sticky or fixed over scrolling content makes
  touch Safari re-sample its backdrop every frame. Touch goes fully opaque.
  `grep -rn "backdrop-blur" src/ | grep -v "pointer-fine:"` must return nothing
  — three had slipped through (the Logger's rest-timer bar and Finish bar, and
  the Landing header), and no audit here can catch it: `audit:flicker` only
  exercises sheets, and the symptom is WebKit-only.
- **"Verified" means the symptom was observed to stop.** Naming a check that
  cannot see the bug is not evidence: unit-test counts and an overflow/tap-target
  audit say nothing about a flicker. Cite the check that observes the *symptom*,
  or say plainly that it was not observed and what you measured instead.
- **TypeScript strict.** Domain config in `app.config.ts`; types in `lib/types.ts`.
  No hardcoded constants in components.

---

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:

```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```


Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.
