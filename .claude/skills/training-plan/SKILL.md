---
name: training-plan
description: Create a new training plan or edit the current one for a Verocity athlete, from their own history. Reads every log (recent and all time), measures trends with the app's own code, asks about goals, confirms inferences before using them, checks claims against published research, drafts a plan with progression notes, and uploads it to the app only on an explicit yes. Use when the athlete asks for a new plan, a next block, a change to the active plan (swap a movement, change days, add progression, extend it), a review of how training is going, or "what should I do next". Do NOT use for the plan importer, the plan data model or the plan editor UI — those are db-change and ui-change.
---

# Training plan

A conversation with one athlete, grounded in their logs. The output is a plan
they agreed to, live in the app. It is not a report.

Two ways this goes wrong, both of which happened the first time:

- **A gap was read as avoidance.** Six quiet weeks after a trip became "you skip
  legs". The athlete was moving house with no gym. Logs show *that* training
  stopped, never *why*. Ask before a gap becomes a finding.
- **A plan that imports cleanly can still be wrong.** Fixed weights every week
  contradicted the "build reps, then add weight" that was agreed, and the coach's
  load-step rule could not read any of the lifts.

## 1. Read the history

Everything through the Supabase MCP, always filtered by owner (the MCP role
bypasses RLS and sees every user). Queries: `scripts/training-plan/export.sql`.
Save each result as JSON in the session's scratchpad, **never in the repo**, then:

```
npm ci                      # once per container
node scripts/training-plan/run.mjs analyze <dataDir>
```

It prints all time, the last 13 weeks, the last 6 and each plan, from the
functions the app itself uses. Do not recompute any of it by hand: the app's
counting rules (whole sets per muscle, conditioning blocks, prep sections, make-up
credit) are not the obvious ones, and two different numbers for one thing ends
the athlete's trust in both.

Then read the logs themselves, newest first, for what a table cannot show:

- **What they add unprompted, swap in, or repeat on unplanned days.** That is
  what they enjoy. Favourites say it outright.
- **What is prescribed and never logged**, and what they swap it for.
- **What gets cut when a session runs long.** Usually the finisher.
- **Which pairings they build themselves.**
- **Notes, soreness, coach dispositions.** Earlier goals survive only inside
  `goal.*` recommendations; `user_stats` holds today's.

## 2. Ask, then confirm

One round of questions, before drafting. Ask only what the logs cannot answer:

- Goals in their words, with the nuance the app's goal list cannot hold: which
  body part, bigger or stronger or fitter, what must not get worse.
- **Every gap `analyze` flags.** Then agree which stretch is the fair baseline.
- Pain now, where, and what sets it off.
- Days they really get, longest session they will finish, sport that comes and
  goes, trips ahead, what the gym has and what is far apart in it.

Then state each inference with its evidence and let them correct it: *"You love
carries: added on three unplanned days. Right?"* An inference is a guess until
confirmed. Where their answer beats the log, their answer wins; say what changed.

**Say where the ask conflicts with itself** before drafting, with a default for
each: size against leanness, five days against the days they get, a movement they
love against a joint they want to spare. Goals the app cannot measure
(definition, athleticism) need an outside measure named now, such as a tape or a
weekly weight.

If the athlete wants to browse, react or swap, an artifact in Verocity's own
tokens works well: days by cycle, ratings, and answers saved with the `db`
capability so they can be read back.

## 3. Check the science

- Start from the coach's pack, `src/lib/coach/knowledge.ts`. Its claims are
  cited and versioned; do not contradict it silently.
- Search for anything the plan leans on that the pack does not cover. Cite the
  study, and say who was studied: "14 untrained adults" is part of the claim.
- If the search does not support the point, drop the point.
- **Not medical advice.** Adjust load, range and selection; never name a
  diagnosis. Say when to get something looked at: pain that lasts past the next
  morning twice running, or pain down a limb, numbness or weakness, at once.

## 4. Draft

Author the importer's CSV. The format, sections, metrics, blocks and limits are
in `src/lib/planTemplate.ts` (`buildPlanCsvTemplate()` is a complete example)
and the programming rules in `docs/PLAN_RUBRIC.md`. On top of those:

- **Dose per week, not per cycle.** A plan week is a *cycle* here: it closes when
  a day repeats, so five days can take nine. The same sets over nine days are 22%
  fewer a week. Check the dose at the cycle length the athlete will really run.
- **Lifts are rep ranges** (`4x6-8 RPE8`), with a written weight only in the first
  cycle and the one where the working weight starts. After that the logger
  carries the last weight forward, and a fixed number would fight it.
- **Every ranged lift gets a cycle `NOTE` stating its step in this wording**:
  *"Hold the weight; add reps until all 4 sets hit 8 at RPE 8 or less, then
  +2.5 kg and restart at 6."* `src/lib/coach/loadStep.ts` parses
  `then … and restart`; other wording means no reminder.
- Notes also say how to start on something new, what to do when stuck, and to go
  back to the last hard weight after an easy cycle, not the easy one.
- **One press, one squat, one row for the whole block.** Alternating variants
  hides progress. Name one swap per movement, a different kind of swap for a sore
  joint than for a busy machine.
- Finishers short enough to survive a long day. Set rounds, not just minutes.
- After a layoff the baseline sets the *targets*, not week one's leg weights.
- Notes are short and practical. The athlete reads them mid-set.

```
node scripts/training-plan/run.mjs check <plan.csv> <outDir> <cycleDays>
```

Read all of it. It must import clean, score 100% adherence when followed exactly,
and read every ranged lift. Compare its sets per muscle with the baseline and its
minutes with their real session length. "The body map does not know X" means X
logs but counts for no muscle: rename it, or offer the movement-taxonomy skill.

## 5. Recommend, and be willing to disagree

Lead with the verdict. Bring the numbers for the few decisions that matter, name
the trade-off, and give your pick. If a request undoes a goal they set earlier,
say so and offer the version that keeps both. If something is overkill, say it is
overkill. When you add something they did not ask for, say so and say why.

Send the CSV each time it changes and say it replaces the last one.

## 6. Upload, only on an explicit yes

Approving the plan is not approving the upload. When they say to upload:

1. Read `plans` again. Someone may have edited it in the app since.
2. New plan: `run.mjs to-sql <parsed.json> <ownerId>`. It becomes the active
   plan; the old one is deactivated and keeps its logs.
3. Editing a plan: `run.mjs to-sql <parsed.json> <ownerId> <planId> <md5>`, with
   `md5(parsed::text)` from the read you edited. It aborts if the plan moved.
4. Run the printed statement with `execute_sql`, whole and unedited. It checks
   the document's fingerprint before writing, and writes all or nothing.
5. Read the row back: active, right dates, same fingerprint. Then tell them.

**Editing a plan that already has logs:** keep every `dayKey` and the order of
the days, and change only cycles they have not reached. Adherence is measured
against the plan as it stands now, so rewriting a finished cycle rewrites their
history. Many new days or a new split is a new plan, not an edit.

Mention what shifts elsewhere: a deactivated plan counts its last cycle in full,
so its adherence can drop a few points.

## Boundaries

- No writes to logs, goals, `recommendations` or thresholds. Offer changes to
  goals; the athlete makes them.
- No personal data in the repo: no exports, names, ids or emails in commits.
- Changing how a plan is stored or parsed is **db-change**; how a movement is
  classified is **movement-taxonomy**.
