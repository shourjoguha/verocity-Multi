// Flicker probe — the standing regression test for what happens when a sheet
// OPENS and CLOSES. `mobile-audit.mjs` only loads routes; it never opens a
// sheet, which is why four separate "flicker fix" commits verified clean while
// the bug was still there.
//
// Each scenario opens one sheet, closes it, and samples every animation frame
// throughout. It fails on the things that are actually visible as a flicker:
//
//   scroll-jump   the page behind moved across an open/close cycle
//   lock-writes   the document's scrollability was toggled on a touch device
//                 (that is a viewport-state change in WebKit: the toolbar
//                 moves, `dvh` moves, and every dvh-sized box repaints)
//   stacked       two full-viewport scrims on screen at once
//   scrim-static  the full-viewport scrim animated its opacity
//   slow-close    the sheet lingered after the close tap
//   focus-jump    focus moved again after the sheet settled (on iOS that is
//                 the keyboard opening and immediately closing)
//   layout-churn  the panel's own box changed size while it was animating
//
// Auth is seeded into localStorage and Supabase REST is stubbed, same as the
// mobile audit, so this needs no credentials and no live database.
//
// WHAT IT CANNOT SEE — read this before citing a green run as evidence:
//   - THE ENGINE. Only Chromium is available here. The bug this was built for
//     lived in WebKit compositing and iOS keyboard/viewport behaviour, and
//     Chromium rendered every broken version of it smoothly. A green run does
//     not mean an iPhone is happy; it means the structural traps below are
//     absent.
//   - Anything it does not assert: colour, contrast, layout correctness,
//     whether the sheet shows the right content.
//   - Sheets not listed in SCENARIOS, and any flow reached differently from
//     the scripted taps.
//
// Usage:  npm run build && npm run preview &   then   node scripts/flicker-probe.mjs
// Override the origin with BASE=http://localhost:4322
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://localhost:4321';
const LOG_ID = '11111111-1111-1111-1111-111111111111';

const session = {
  access_token: 'stub',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  refresh_token: 'stub',
  user: {
    id: '22222222-2222-2222-2222-222222222222',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'demo@example.com',
    app_metadata: {},
    user_metadata: {},
    created_at: new Date().toISOString(),
  },
};

const set = (planned, weight, reps, rpe, completed) => ({
  planned,
  actual: { weight, reps, rpe, completed, prefilled: false },
  notations: [],
});

const logDoc = {
  sections: [
    {
      key: 'primary',
      groups: [
        {
          id: 'g1',
          kind: 'single',
          items: [
            {
              id: 'i1',
              movement: 'back squat',
              primaryMetric: 'weight',
              sets: [set('5 @70%', 142.5, 5, 8, true), set('5 @80%', 100, 12, 9, false)],
            },
          ],
        },
      ],
    },
  ],
};

const workoutLog = {
  id: LOG_ID,
  owner_user_id: session.user.id,
  plan_id: null,
  day_key: null,
  session_id: null,
  week: null,
  log_date: new Date().toISOString().slice(0, 10),
  status: 'in_progress',
  total_seconds: 1830,
  tags: ['strength'],
  started_at: new Date().toISOString(),
  ended_at: null,
  data: logDoc,
  created_at: new Date().toISOString(),
};

// Enough movements that /app/library scrolls — a page that cannot scroll cannot
// show a scroll jump, which would make the scroll-jump assertion vacuous.
// m0 is owned, so its sheet renders the footer (trash / Map / Edit).
const movements = Array.from({ length: 40 }, (_, i) => ({
  id: `m${i}`,
  owner_user_id: i === 0 ? '00000000-0000-0000-0000-000000000001' : null,
  primary_metric: 'reps',
  default_rest_seconds: 120,
  name: `movement ${i}`,
  category: i % 2 ? 'squat' : 'press',
}));

// Enough saved sessions that /app/sessions scrolls, for the same reason. Owned,
// so the sheet renders its full footer (trash / edit / start).
const savedSessions = Array.from({ length: 30 }, (_, i) => ({
  id: `s${i}`,
  owner_user_id: '00000000-0000-0000-0000-000000000001',
  name: `session ${i}`,
  tags: ['strength'],
  frame: { exercises: [{ movement: 'bench press', section: 'primary', primaryMetric: 'weight', planned: '4x5' }] },
  source_plan_id: null, source_day_key: null, is_mini: false, created_at: '2026-01-10T00:00:00Z',
  session_type: null, time_cap_seconds: null, duration_seconds: null, rounds: null, partner: false,
  instructions: null, source: null, source_text: null, source_ref: null,
}));

// A FINISHED log, reachable only by id, so the session page offers "Send to a
// friend" (SendToSheet takes `done` logs only) without changing what the list
// queries return to the other scenarios.
const DONE_ID = '55555555-5555-5555-5555-555555555555';
const doneLog = { ...workoutLog, id: DONE_ID, status: 'done', ended_at: new Date().toISOString() };
// Friends and accepted inbox history, for SendToSheet's toggles and the
// inbox's "Remove from my logs" confirm sheet.
const friends = [
  { friendship_id: 'fr1', user_id: 'u1', display_name: 'Alex', status: 'accepted', direction: 'incoming', created_at: '2026-01-01T00:00:00Z', responded_at: null },
];
const accepted = (id) => ({
  id, sender_id: 'u1', recipient_id: session.user.id, sender_name: 'Alex', kind: 'log', batch_id: 'b0',
  title: 'Lower body', item_date: '2026-01-05', payload: null, status: 'accepted',
  created_at: '2026-01-05T00:00:00Z', acted_at: '2026-01-06T00:00:00Z', sender_seen_at: null,
  accepted_log_id: `log-${id}`, accepted_digest: 'x',
});

// A plan, for the plan page's "Send to a friend" and a plan a friend sent
// (the inbox's Accept & review sheet). Minimal but valid: the sheet validates.
// Only the plan page's scenario gets an active plan: with one, Home swaps its
// "Start workout" button for the plan unit, and the Home scenario would skip.
let withPlan = false;
const PLAN_ID = '33333333-3333-3333-3333-333333333333';
const planDoc = {
  title: 'Strength block',
  startDate: '2026-01-06',
  endDate: '2026-03-01',
  blocks: [{ type: 'accumulation', startWeek: 1, endWeek: 8 }],
  weeklyTemplate: ['mon', 'wed'],
  days: ['mon', 'wed'].map((k) => ({
    dayKey: k,
    label: k === 'mon' ? 'Monday — Lower' : 'Wednesday — Upper',
    exercises: [{ movement: 'back squat', section: 'primary', primaryMetric: 'weight', plannedByWeek: { 1: '5x5' } }],
  })),
};
const activePlan = {
  id: PLAN_ID, owner_user_id: session.user.id, name: 'Strength block', start_date: '2026-01-06', end_date: '2026-03-01',
  source_markdown: null, parsed: planDoc, is_active: true, is_public: false, created_at: '2026-01-06T00:00:00Z',
};
const pendingPlanItem = {
  id: 'sp1', sender_id: 'u1', recipient_id: session.user.id, sender_name: 'Alex', kind: 'plan', batch_id: 'bp',
  title: 'Strength block', item_date: null, status: 'pending', created_at: '2026-01-05T00:00:00Z', acted_at: null,
  sender_seen_at: null, accepted_log_id: null, accepted_digest: null,
  payload: { name: 'Strength block', start_date: '2026-01-06', end_date: '2026-03-01', parsed: planDoc, source_markdown: null },
};

// Two pending LOGS in their own batch, newer than the plan's: only the leave-
// with-selection scenario sees them (`inboxLogs`), so the plan scenario still
// lands on the plan batch. Selecting one and pressing Older batch is what
// opens the prompt.
let inboxLogs = false;
const pendingLog = (id, date) => ({
  id, sender_id: 'u1', recipient_id: session.user.id, sender_name: 'Alex', kind: 'log', batch_id: 'bl',
  title: 'Lower body', item_date: date, status: 'pending', created_at: '2026-01-07T00:00:00Z', acted_at: null,
  sender_seen_at: null, accepted_log_id: null, accepted_digest: null,
  payload: { log_date: date, started_at: null, ended_at: null, total_seconds: 3600, activity_type: null, tags: [], data: { sections: [] }, movements: [] },
});
const pendingLogs = [pendingLog('pl1', '2026-01-05'), pendingLog('pl2', '2026-01-06')];
const pendingRows = () => (inboxLogs ? [...pendingLogs, pendingPlanItem] : [pendingPlanItem]);
const historyRows = () => [accepted('si1'), accepted('si2')];
function inboxBatches(rows) {
  const out = new Map();
  for (const r of rows) {
    const b = out.get(r.batch_id) ?? { batch_id: r.batch_id, sender_name: r.sender_name, kind: r.kind, item_count: 0, created_at: r.created_at };
    b.item_count += 1;
    out.set(r.batch_id, b);
  }
  return [...out.values()];
}

// A friend's log awaiting review, dated the same day as workoutLog — so the
// Logger's review mode opens the same-day duplicates sheet (§5.5) on load.
const REVIEW_ID = '77777777-7777-7777-7777-777777777777';
const reviewLog = { ...workoutLog, id: REVIEW_ID, status: 'needs_review', started_at: null, shared_item_id: 'si1' };

function fixtureFor(url, body) {
  const path = new URL(url).pathname;
  if (path.endsWith('/rpc/list_inbox_batches'))
    return inboxBatches(String(body ?? '').includes('pending') ? pendingRows() : historyRows());
  if (path.includes('/workout_logs') && url.includes(REVIEW_ID)) return reviewLog;
  if (path.endsWith('/rpc/list_friends')) return friends;
  if (path.endsWith('/rpc/remove_accepted_items')) return { total: 2, edited: 1 };
  if (path.includes('/rpc/')) return [];
  if (path.includes('/shared_items')) {
    if (url.includes('id=eq.si1')) return accepted('si1');
    const rows = url.includes('pending') ? pendingRows() : historyRows();
    const batch = /[?&]batch_id=eq\.([^&]+)/.exec(url)?.[1];
    return batch ? rows.filter((r) => r.batch_id === batch) : rows;
  }
  if (path.includes('/workout_logs') && url.includes(DONE_ID)) return doneLog;
  if (path.includes('/plans')) return !withPlan ? [] : url.includes('is_active=eq.true') ? activePlan : [activePlan];
  if (path.endsWith('/sessions')) return savedSessions;
  if (path.includes('/workout_logs')) return url.includes('id=eq.') ? workoutLog : [workoutLog];
  if (path.includes('/movements')) return movements;
  if (path.includes('/profiles')) return url.includes('id=eq.') ? null : [];
  return [];
}

// Each scenario is: land here, scroll down a bit (so a scroll jump has room to
// show), click `open`, then click `close`.
const SCENARIOS = [
  {
    name: 'Home · workout preview (LogQuickView)',
    route: '/app',
    open: 'main li button',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    name: 'Home · start workout (AddSessionMenu)',
    route: '/app',
    open: 'button:has-text("Start workout")',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    // Stats' scoring explainer. Worth a scenario because it is the one sheet
    // that opens from a header sitting above a chart that animates on mount —
    // if the scroll lock or the scrim disturbed the page, the radar's bloom is
    // exactly the kind of thing that would replay under it.
    name: 'Stats · scoring explainer (AspectExplainer)',
    route: '/app/stats',
    open: '[aria-label="How this chart is scored"]',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    // The ribbon's Log button is the one island in an otherwise static bar, and
    // it opens its sheet from inside the nav's own backdrop-blur/sticky context
    // — so it gets held to the same open/close contract as the rest. Run from
    // /app/you because the bar is hidden on /app/log and Calendar no longer
    // has its own route.
    name: 'Ribbon · Log tab (AddSessionMenu)',
    route: '/app/you',
    open: 'nav[aria-label="Primary"] button[aria-label="Log"]',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    name: 'Library · + → Subroutine (add menu → SubroutineEditor handoff)',
    route: '/app/library',
    open: 'button[aria-label="Add to library"]',
    then: '[role="dialog"] button:has-text("Subroutine")',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    name: 'Library · movement → Map (movement sheet → TaxonomyEditor handoff)',
    route: '/app/library',
    open: 'button[aria-label="Open movement 0"]',
    then: '[role="dialog"] button[aria-label^="Muscle map"]',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    name: 'Sessions · open a session (SessionSheet)',
    route: '/app/sessions',
    open: 'button[aria-label="Open session 3"]',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    name: 'Sessions · filters',
    route: '/app/sessions',
    open: 'button[aria-label="Filters"]',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    name: 'Logger · movement options',
    route: `/app/log?logId=${LOG_ID}`,
    open: '[aria-label="Movement options"]',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    // The demo's canvas and still must not resize the sheet as the clip loads.
    name: 'Logger · movement demo (3D player)',
    route: `/app/log?logId=${LOG_ID}`,
    open: '[aria-label$=" demo"]',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    name: 'Logger · edit a set (SetEntrySheet)',
    route: `/app/log?logId=${LOG_ID}`,
    open: '[aria-label^="Edit set"]',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    name: 'Logger · options → swap movement (handoff)',
    route: `/app/log?logId=${LOG_ID}`,
    open: '[aria-label="Movement options"]',
    // The handoff is the interesting part: this closes the options sheet and
    // opens the picker. Both scrims used to be on screen together.
    then: '[role="dialog"] button:has-text("Swap movement")',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    // The one sheet that hangs from the TOP (sheet-drop): same contract, other
    // edge. The add menu hands off to it.
    name: 'Logger · + → Movement (MovementPicker, top sheet)',
    route: `/app/log?logId=${LOG_ID}`,
    open: '[aria-label^="Add to"][aria-haspopup="menu"]',
    then: '[role="menuitem"]:has-text("Movement")',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    // Send to a friend lives inside the Share sheet now: Share hands off to it.
    name: 'Session · send to a friend (SendToSheet)',
    route: `/app/session?id=${DONE_ID}`,
    open: '[aria-label="Share"]',
    then: '[role="dialog"] button:has-text("Send to a friend")',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    name: 'Session · share (link sheet)',
    route: `/app/session?id=${DONE_ID}`,
    open: '[aria-label="Share"]',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    name: 'Session · details (SessionDetailsSheet)',
    route: `/app/session?id=${DONE_ID}`,
    open: '[aria-label="Edit session details"]',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    name: 'You · section drawer (Appearance)',
    route: '/app/you',
    open: 'button:has-text("Appearance")',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    // The plan page's actions menu opens a floating layer first; picking its
    // entry hands off to the sheet, like the movement options above.
    name: 'Plan · send to a friend (SendToSheet, plan mode)',
    route: '/app/plan/view',
    withPlan: true,
    open: '[aria-label="Plan actions"]',
    then: '[role="menuitem"]:has-text("Send to a friend")',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    name: "Plan · send this plan's logs (SendToSheet, plan-logs mode)",
    route: '/app/plan/view',
    withPlan: true,
    open: '[aria-label="Plan actions"]',
    then: '[role="menuitem"]:has-text("Send this plan\'s logs")',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    name: 'Inbox · accept a friend\'s plan (AcceptPlanSheet)',
    route: '/app/inbox',
    open: 'button:has-text("Accept & review")',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    // One batch per page: changing page with logs selected asks first
    // (Accept selected / Discard selection / Stay). The select toggle is
    // in-flow; the sheet is what Older batch opens.
    name: 'Inbox · leave with a selection (Accept / Discard / Stay)',
    route: '/app/inbox',
    inboxLogs: true,
    open: 'button[aria-pressed][aria-label^="Select"]',
    then: 'button:has-text("Older batch")',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    // The Disclosure is in-flow (no sheet); the sheet is the confirm that
    // follows the dry run.
    name: 'Inbox · remove from my logs (confirm sheet)',
    route: '/app/inbox',
    open: '#inbox-history summary',
    then: 'button:has-text("from my logs")',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    // The sheet opens itself on load; `dismiss` closes that one first, then
    // the banner's Resolve reopens it under the recorder.
    name: 'Logger review · same-day duplicates sheet',
    route: `/app/log?logId=${REVIEW_ID}&edit=1`,
    dismiss: '[role="dialog"] button:has-text("Close")',
    open: 'button:has-text("Resolve")',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    name: 'Logger review · discard confirm',
    route: `/app/log?logId=${REVIEW_ID}&edit=1`,
    dismiss: '[role="dialog"] button:has-text("Close")',
    open: 'button:has-text("Discard")',
    close: '[role="dialog"] button:has-text("Close")',
  },
  {
    name: 'Logger · finish → session details (FinishDetailsSheet)',
    route: `/app/log?logId=${LOG_ID}`,
    open: 'button:has-text("Finish")',
    close: '[role="dialog"] button:has-text("Close")',
  },
];

// Installed before each interaction. Records one sample per animation frame,
// plus every write to <html>/<body>'s style attribute.
function recorder() {
  const w = window;
  w.__probe = { frames: [], lockWrites: 0, stopped: false, clickT: 0 };
  const p = w.__probe;
  // When the last click actually landed. Playwright's click() waits for frames
  // before it dispatches, ~450ms under software WebGL (the 3D demo), so a clock
  // started before the call measures the harness and not the sheet.
  document.addEventListener('click', () => (p.clickT = performance.now()), true);

  const obs = new MutationObserver((records) => {
    for (const r of records) {
      if (r.attributeName === 'style') p.lockWrites += 1;
    }
  });
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
  obs.observe(document.body, { attributes: true, attributeFilter: ['style'] });

  const tick = () => {
    if (p.stopped) return obs.disconnect();
    const dialogs = document.querySelectorAll('[role="dialog"]');
    // Fall back to the first element child so this still finds the panel in a
    // build that predates the attribute — an assertion that can only pass
    // because it found nothing is not an assertion.
    const panel =
      dialogs[0]?.querySelector('[data-sheet-panel]') ?? dialogs[0]?.firstElementChild ?? null;
    // Is the panel rendered inside something that is mid-opacity-fade? That
    // puts it in an offscreen buffer for every frame of the fade — border and
    // shadow re-rasterised each time — and churns the layer the fixed backdrop
    // sits behind. The scrim must be the panel's SIBLING, not its ancestor.
    let nestedInFade = false;
    for (let el = panel?.parentElement; el && el !== document.body; el = el.parentElement) {
      const o = getComputedStyle(el).opacity;
      if (o !== '' && Number(o) < 1) nestedInFade = true;
    }
    p.frames.push({
      nestedInFade,
      t: Math.round(performance.now()),
      scrollY: Math.round(w.scrollY),
      dialogs: dialogs.length,
      overflow: document.body.style.overflow || '',
      // Which sheet this is. A handoff now swaps sheets within a single frame,
      // so "a sheet is on screen" is not enough to delimit one sheet's life.
      label: dialogs[0]?.getAttribute('aria-label') ?? '',
      scrimOpacity: dialogs[0]
        ? getComputedStyle(dialogs[0].querySelector('[data-sheet-scrim]') ?? dialogs[0]).opacity
        : '1',
      // The panel's own box. Motion drives `transform`; anything else changing
      // here mid-animation is layout churn on a composited element.
      panelH: panel ? Math.round(panel.getBoundingClientRect().height) : 0,
      panelMB: panel ? getComputedStyle(panel).marginBottom : '0px',
      active: document.activeElement
        ? `${document.activeElement.tagName}:${(document.activeElement.getAttribute('aria-label') || document.activeElement.textContent || '').trim().slice(0, 24)}`
        : 'none',
      // Focus legitimately moves from the trigger into the panel once. What it
      // must not do is move again once it is inside.
      inPanel: !!(document.activeElement && dialogs[0]?.contains(document.activeElement)),
      // A focused text field on a touch device means the software keyboard is
      // coming up — which resizes the visual viewport and relayouts every
      // dvh-sized box and the fixed backdrop, mid-animation.
      typing:
        dialogs.length > 0 &&
        ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName ?? '') &&
        !['button', 'checkbox', 'radio', 'submit'].includes(document.activeElement?.type ?? ''),
    });
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
);

// Touch context on purpose: this is where the user sees the bug, and it is the
// configuration in which the document lock must not fire at all.
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});

await context.route('**/auth/v1/**', (route) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(session) }),
);
await context.route('**/rest/v1/**', (route) =>
  route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'content-range': '0-0/1' },
    body: JSON.stringify(fixtureFor(route.request().url(), route.request().postData())),
  }),
);
await context.addInitScript(
  ([key, value]) => window.localStorage.setItem(key, value),
  ['sb-localhost-auth-token', JSON.stringify(session)],
);

const page = await context.newPage();
const results = [];

for (const s of SCENARIOS) {
  const result = { name: s.name, skipped: null, failures: [] };
  withPlan = !!s.withPlan;
  inboxLogs = !!s.inboxLogs;

  await page.goto(BASE + s.route, { waitUntil: 'networkidle' });
  await page.waitForTimeout(900); // let the CSS entrance stagger finish
  if (s.dismiss) {
    // A sheet that opens itself on load: close it before measuring, so the
    // cycle below starts from a resting page. Missing = the scenario is stale.
    const pre = page.locator(s.dismiss).first();
    if ((await pre.count()) === 0) {
      result.skipped = `no element matching ${s.dismiss} (expected a sheet open on load)`;
      results.push(result);
      continue;
    }
    await pre.click();
    await page.waitForTimeout(400);
  }

  const trigger = page.locator(s.open).first();
  if ((await trigger.count()) === 0 || !(await trigger.isVisible().catch(() => false))) {
    result.skipped = `no element matching ${s.open}`;
    results.push(result);
    continue;
  }

  // Scroll down so a scroll jump has somewhere to jump from — then let
  // Playwright do its own scroll-into-view BEFORE the baseline is taken.
  // `click()` scrolls the target into view first, and a trigger near the top of
  // a long page moves the document to 0 on its own. Measuring across that reads
  // as a 300px app "jump" that is entirely the harness.
  await page.evaluate(() => window.scrollTo(0, Math.min(300, document.body.scrollHeight)));
  await trigger.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400); // past the header's hide-on-scroll transition
  const scrollBefore = await page.evaluate(() => Math.round(window.scrollY));

  await page.evaluate(recorder);
  await trigger.click();
  await page.waitForTimeout(500); // enter animation + settle

  const afterOpen = await page.evaluate(() => window.__probe.frames.length);

  if (s.then) {
    await page.locator(s.then).first().click();
    await page.waitForTimeout(700); // exit of the first sheet + enter of the second
  }

  const closer = page.locator(s.close).first();
  if ((await closer.count()) === 0) {
    result.skipped = `no element matching ${s.close}`;
    await page.evaluate(() => (window.__probe.stopped = true));
    results.push(result);
    continue;
  }

  const closeAt = await page.evaluate(() => window.__probe.frames.length);
  await closer.click();
  await page.waitForTimeout(700); // exit animation + settle

  const probe = await page.evaluate(() => {
    window.__probe.stopped = true;
    return window.__probe;
  });
  const scrollAfter = await page.evaluate(() => Math.round(window.scrollY));

  const frames = probe.frames;
  const closeFrames = frames.slice(closeAt);
  const closeT0 = probe.clickT;

  // --- assertions -----------------------------------------------------------

  // scroll-jump: the page behind must be exactly where it was.
  if (scrollAfter !== scrollBefore) {
    result.failures.push(`scroll-jump: ${scrollBefore} -> ${scrollAfter}`);
  }
  const scrollSpread = Math.max(...frames.map((f) => f.scrollY)) - Math.min(...frames.map((f) => f.scrollY));
  if (scrollSpread > 1) {
    result.failures.push(`scroll-jump: page moved ${scrollSpread}px mid-cycle`);
  }

  // lock-writes: nothing may touch document scrollability on a touch device.
  if (probe.lockWrites > 0) {
    result.failures.push(`lock-writes: ${probe.lockWrites} style write(s) to html/body`);
  }
  if (frames.some((f) => f.overflow === 'hidden')) {
    result.failures.push('lock-writes: body overflow went hidden on a touch device');
  }

  // keyboard: nothing may focus a text field as the sheet opens. This context
  // is touch-emulated, so a focused input here is the iOS keyboard rising
  // mid-animation on a real phone.
  if (frames.slice(0, afterOpen).some((f) => f.typing)) {
    result.failures.push('keyboard: a text field was focused on open (raises the software keyboard)');
  }

  // nested-fade: the panel must never be a descendant of a fading element.
  if (frames.some((f) => f.nestedInFade)) {
    const n = frames.filter((f) => f.nestedInFade).length;
    result.failures.push(`nested-fade: panel inside an opacity-animated ancestor for ${n} frame(s)`);
  }

  // scrim-static: the full-viewport scrim must not animate its opacity at all.
  // That is the one thing an in-flow form never does, and in-flow forms are the
  // only overlay-shaped thing in this app that never flickered on a phone.
  const scrimOpacities = new Set(frames.filter((f) => f.dialogs > 0).map((f) => f.scrimOpacity));
  if (scrimOpacities.size > 1) {
    result.failures.push(`scrim-static: scrim opacity animated (${[...scrimOpacities].join(' -> ')})`);
  }

  // stacked: never two scrims at once.
  const maxDialogs = Math.max(...frames.map((f) => f.dialogs));
  if (maxDialogs > 1) result.failures.push(`stacked: ${maxDialogs} scrims on screen at once`);

  // slow-close: the sheet must be gone promptly. Sheets unmount on close now,
  // so anything still on screen a few frames later is a deferred unmount.
  const stillUp = closeFrames.filter((f) => f.t - closeT0 > 100 && f.dialogs > 0).length;
  if (stillUp > 0) {
    result.failures.push(`slow-close: sheet still on screen ${stillUp} frame(s) past 100ms after close`);
  }
  if ((closeFrames[closeFrames.length - 1]?.dialogs ?? 0) !== 0) {
    result.failures.push('slow-close: sheet never left');
  }

  // The remaining checks are per contiguous run of "a sheet is on screen". A
  // handoff scenario shows two different sheets in one cycle: they are allowed
  // to be different sizes and to hold focus in different places. What is not
  // allowed is either of those changing *within* one sheet's lifetime.
  const runs = [];
  let runLabel = null;
  for (const f of frames) {
    if (f.dialogs === 0) {
      if (runs.length && runs[runs.length - 1].length) runs.push([]);
      runLabel = null;
      continue;
    }
    if (!runs.length || f.label !== runLabel) {
      if (runs.length && runs[runs.length - 1].length) runs.push([]);
      else if (!runs.length) runs.push([]);
      runLabel = f.label;
    }
    runs[runs.length - 1].push(f);
  }

  // focus-jump: once focus is inside the panel it must stay on that control.
  // Moving it again is, on iOS, the keyboard opening and immediately closing —
  // a visualViewport resize, i.e. every dvh box repainting. Bounded to the
  // window between opening and the next click, because clicking a control
  // inside the sheet is *supposed* to move focus to it.
  const settled = [
    ...new Set(frames.slice(0, afterOpen).filter((f) => f.inPanel).map((f) => f.active)),
  ];
  if (settled.length > 1) result.failures.push(`focus-jump: ${settled.join(' -> ')}`);

  for (const run of runs) {
    if (run.length < 2) continue;

    // layout-churn: the panel's own box must not resize while it animates.
    const heights = new Set(run.map((f) => f.panelH));
    const margins = new Set(run.map((f) => f.panelMB));
    if (heights.size > 1) {
      result.failures.push(`layout-churn: panel height ${[...heights].join('/')} while animating`);
    }
    if (margins.size > 1) {
      result.failures.push(`layout-churn: panel margin-bottom ${[...margins].join('/')}`);
    }
  }

  results.push(result);
}

await context.close();
await browser.close();

let fail = 0;
let skipped = 0;
for (const r of results) {
  if (r.skipped) {
    skipped++;
    console.log(`[skip] ${r.name} — ${r.skipped}`);
    continue;
  }
  if (r.failures.length > 0) {
    fail++;
    console.log(`[FAIL] ${r.name}`);
    for (const f of r.failures) console.log(`         ${f}`);
  } else {
    console.log(`[ ok ] ${r.name}`);
  }
}

console.log(
  fail === 0
    ? `\nAll sheets open and close cleanly.${skipped ? ` (${skipped} skipped)` : ''}`
    : `\n${fail} scenario(s) flicker.`,
);
process.exit(fail === 0 ? 0 : 1);
