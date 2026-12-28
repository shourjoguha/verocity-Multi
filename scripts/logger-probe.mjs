// Logger probe: when you go back to a movement, is it on screen? Does a swipe
// reveal Delete and never do more than that?
// Nothing else asks. audit:mobile clicks nothing, audit:flicker watches sheets,
// and the unit tests have no layout. Run against a preview build:
//   npm run build && npm run preview &   npm run audit:logger
// Supabase is stubbed; no real data is read or written.
//
// Scroll anchoring is switched OFF on purpose. Chromium quietly corrects the
// scroll position when something above the viewport changes height; iOS Safari
// does not, so with it on this probe passes on builds that are broken on a phone.
//
// Cannot see: WebKit's own rendering of a sheet, the software keyboard, how a
// swipe FEELS (the rubber band is iOS's own and does not exist here), or whether
// a smooth scroll looks smooth (it runs with reduced motion).
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://localhost:4321';
const UID = '22222222-2222-2222-2222-222222222222';
const LOG_ID = '11111111-1111-1111-1111-111111111111';
const started = new Date(Date.now() - 600e3).toISOString();
const session = {
  access_token: 'stub', token_type: 'bearer', expires_in: 3600, refresh_token: 'stub',
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user: { id: UID, aud: 'authenticated', role: 'authenticated', email: 'demo@example.com', app_metadata: {}, user_metadata: {}, created_at: started },
};

const item = (movement, done, total) => ({
  id: `i-${movement}`, movement, primaryMetric: 'reps',
  sets: Array.from({ length: total }, (_, i) => ({ planned: '8', actual: { weight: 20, reps: 8, rpe: 7, completed: i < done, prefilled: true }, notations: [] })),
});
const group = (id, items) => ({
  id, kind: items.length > 1 ? 'superset' : 'single', items,
  ...(items.every((it) => it.sets.every((s) => s.actual.completed)) ? { completedAt: started } : {}),
});
const mixed = { sections: [
  { key: 'primary', groups: [group('p1', [item('squat', 4, 4)]), group('p2', [item('press', 0, 4), item('row', 0, 4), item('curl', 0, 4)])] },
  { key: 'accessory', groups: [group('a1', [item('leg curl', 0, 3)]), group('a2', [item('calf raise', 0, 3)])] },
  { key: 'conditioning', groups: [group('c1', [item('sled push', 0, 4)]), group('c2', [item('ski', 0, 4)])] },
] };
const finished = { sections: [{ key: 'primary', groups: 'abcdefgh'.split('').map((x) => group(x, [item(`lift ${x}`, 3, 3)])) }] };

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? '[ ok ]' : '[FAIL]'} ${name}${ok ? '' : `  ${detail}`}`);
};

async function open(data) {
  const context = await browser.newContext({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  context.setDefaultTimeout(5000);
  const row = { id: LOG_ID, owner_user_id: UID, plan_id: null, session_id: null, log_date: started.slice(0, 10), day_key: null, week_number: null, status: 'in_progress', started_at: started, ended_at: null, total_seconds: 600, notes: null, activity_type: null, tags: [], source: 'manual', created_at: started, data };
  await context.route((u) => u.origin !== new URL(BASE).origin, (route) => {
    const url = route.request().url();
    const path = new URL(url).pathname;
    const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: JSON.stringify(body) });
    if (!/\/(rest|auth|storage)\/v1/.test(path)) return route.abort();
    if (path.includes('/auth/')) return json(path.endsWith('/user') ? session.user : session);
    if (path.includes('/workout_logs')) return json(url.includes('id=eq.') ? row : []);
    return json(url.includes('id=eq.') || path.endsWith('/user_stats') ? null : []);
  });
  await context.addInitScript((s) => {
    localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s));
    addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '* { overflow-anchor: none !important; }';
      document.head.append(style);
    });
  }, session);
  const page = await context.newPage();
  await page.goto(`${BASE}/app/log?logId=${LOG_ID}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-scroll-root] [aria-label="Discard session"]');
  return page;
}

// Tap `sel` with it `y` px down the screen, as a thumb would find it.
async function tap(page, sel, y = 300) {
  const el = page.locator(sel).first();
  await el.evaluate((node, at) => { node.closest('[data-scroll-root]').scrollTop += node.getBoundingClientRect().top - at; }, y);
  await el.tap();
  await page.waitForTimeout(200);
}

// Is `movement` in the focus card, with its name clear of the app header and
// its Log button clear of the Finish bar?
const shown = (page, movement) => page.evaluate((want) => {
  const name = document.querySelector('[data-focus-anchor] .font-display.uppercase');
  const log = [...document.querySelectorAll('[data-focus-anchor] button')].find((b) => /^log set/i.test(b.textContent.trim()));
  if (!name || !log) return { ok: false, detail: 'no focus card' };
  const top = Math.round(name.getBoundingClientRect().top);
  const bottom = Math.round(log.getBoundingClientRect().bottom);
  const finish = document.querySelector('[aria-label="Discard session"]').closest('.sticky').getBoundingClientRect().top;
  return { ok: name.textContent === want && top >= 48 && bottom <= finish, detail: `${name.textContent}: name at ${top}, Log ends ${bottom}, Finish bar ${Math.round(finish)}` };
}, movement);
const expectShown = async (label, page, movement) => {
  const { ok, detail } = await shown(page, movement);
  check(label, ok, detail);
};
const card = '[data-focus-anchor]';

const superset = async () => {
  const page = await open(mixed);
  await tap(page, `${card} button:has-text("curl")`);
  await expectShown('superset: open its last movement', page, 'curl');
  await tap(page, `${card} button:has-text("press")`, 120);
  await expectShown('superset: go back to its first', page, 'press');
};
const list = async () => {
  const page = await open(mixed);
  await tap(page, 'button:has-text("ski")');
  await expectShown('list: open a movement far down', page, 'ski');
  await tap(page, 'button:has-text("leg curl")');
  await expectShown('list: go back up to an earlier one', page, 'leg curl');
};
const done = async () => {
  const page = await open(mixed);
  // Logging pins the card to a movement, which is what used to strand the other.
  await tap(page, `${card} button:has-text("Log set")`);
  await tap(page, '[aria-label="Expand squat"]');
  await tap(page, '[aria-label="Toggle completed"] >> nth=-1');
  await expectShown('Done: un-log a set while another movement is open', page, 'squat');
};
const allDone = async () => {
  const page = await open(finished);
  await tap(page, '[aria-label="Expand lift g"]');
  await tap(page, '[aria-label="Add set"]');
  await expectShown('Done: add a set when everything was finished', page, 'lift g');
};
const deletes = async () => {
  const page = await open(mixed);
  const text = () => page.evaluate(() => document.querySelector('main').innerText.toLowerCase());
  await tap(page, `${card} [aria-label="Movement options"]`);
  await page.tap('button:has-text("Delete whole superset")');
  await page.waitForTimeout(200);
  check('delete: the whole superset goes in one tap', !(await text()).includes('press'));
  await expectShown('delete: the next movement is shown', page, 'leg curl');
  await page.tap('button:has-text("Undo")');
  await page.waitForTimeout(200);
  await expectShown('undo: the superset is back and shown', page, 'press');
  await tap(page, `${card} [aria-label^="Edit set"]`);
  await page.tap('button:has-text("Delete set")');
  await page.waitForTimeout(200);
  // The toast must not take a tap meant for what is under it.
  check('toast: only its button takes a tap', await page.evaluate(() => {
    const toast = [...document.querySelectorAll('[role="status"]')].find((n) => n.textContent.includes('Undo'));
    const r = toast.getBoundingClientRect();
    return !toast.contains(document.elementFromPoint(r.left + 20, r.top + r.height / 2));
  }));
  await page.tap('button:has-text("Undo")');
  await page.waitForTimeout(200);
  check('undo: the set is back', (await page.locator(card).innerText()).includes('0/4'));
};

// A finger dragged across `row`, event by event, through the browser's own
// gesture recogniser. Negative dx is a swipe left. Not CDP's
// synthesizeScrollGesture: it reports success and leaves these rows unmoved.
async function drag(page, row, dx, { dy = 0, rest = false } = {}) {
  const box = await row.boundingBox();
  const from = { x: box.x + box.width * (dx > 0 ? 0.3 : 0.7), y: box.y + 22 };
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await touch('touchStart', [from]);
  for (let i = 1; i <= 14; i++) {
    await touch('touchMove', [{ x: from.x + (dx * i) / 14, y: from.y + (dy * i) / 14 }]);
    await page.waitForTimeout(12);
  }
  // Stop before lifting, so what follows is the settle and not a flick.
  for (let i = 0; rest && i < 5; i++) {
    await touch('touchMove', [{ x: from.x + dx, y: from.y + dy }]);
    await page.waitForTimeout(30);
  }
  await touch('touchEnd', []);
  await page.waitForTimeout(500);
}
const swipes = async () => {
  const page = await open(mixed);
  const rowOf = (text) => page.locator('[data-swipe-row]', { hasText: text }).last();
  const at = (row) => row.evaluate((el) => Math.round(el.scrollLeft));
  const leg = rowOf('leg curl');
  const calf = rowOf('calf raise');
  await leg.evaluate((n) => { n.closest('[data-scroll-root]').scrollTop += n.getBoundingClientRect().top - 300; });

  await page.evaluate(() => {
    window.__writes = 0;
    new MutationObserver((m) => { window.__writes += m.length; }).observe(document.querySelector('main'), { subtree: true, childList: true, attributes: true, characterData: true });
  });
  await drag(page, leg, -30, { rest: true });
  check('swipe: a small one settles back', (await at(leg)) === 0, `at ${await at(leg)}`);
  await drag(page, leg, -240);
  check('swipe: a hard one stops at Delete and deletes nothing', (await at(leg)) === 80 && (await leg.count()) === 1, `at ${await at(leg)}`);
  await drag(page, leg, 120);
  check('swipe: back again closes it', (await at(leg)) === 0, `at ${await at(leg)}`);
  // The clock ticks once a second; a row re-rendering per frame would be dozens.
  const writes = await page.evaluate(() => window.__writes);
  check('swipe: the page is not re-rendered while dragging', writes < 15, `${writes} DOM writes`);

  await drag(page, leg, -120);
  // By position: a locator tap scrolls the half-hidden button into view first,
  // which closes the row before the tap this is about.
  const box = await leg.boundingBox();
  await page.touchscreen.tap(box.x + 120, box.y + 22);
  await page.waitForTimeout(200);
  check('swipe: tapping an open row closes it, and does not open the movement', (await at(leg)) === 0 && (await page.locator(card).innerText()).toLowerCase().includes('press'));
  await drag(page, leg, -120);
  await drag(page, calf, -120);
  check('swipe: opening one row closes the other', (await at(leg)) === 0 && (await at(calf)) === 80);
  await page.locator('header').first().tap({ position: { x: 180, y: 10 } });
  await page.waitForTimeout(200);
  check('swipe: touching elsewhere closes it', (await at(calf)) === 0);

  const top = () => page.evaluate(() => document.querySelector('[data-scroll-root]').scrollTop);
  const before = await top();
  await drag(page, leg, 0, { dy: -120 });
  check('swipe: a page scroll that starts on a row still scrolls the page', Math.abs((await top()) - before) > 80 && (await at(leg)) === 0);

  await drag(page, leg, -120);
  await leg.locator('[aria-label="Delete leg curl"]').tap();
  await page.waitForTimeout(200);
  check('swipe: Delete deletes', (await page.locator('[data-swipe-row]', { hasText: 'leg curl' }).count()) === 0);
  await page.tap('button:has-text("Undo")');
  await page.waitForTimeout(200);
  check('swipe: Undo brings it back', (await page.locator('main').innerText()).toLowerCase().includes('leg curl'));
};
const setTrash = async () => {
  const page = await open(mixed);
  await tap(page, `${card} [aria-label="Delete set 1"]`);
  check('set trash: deletes the set on the card', (await page.locator(card).innerText()).includes('0/3'));
  const group = page.locator(`${card} [data-swipe-row]`).first();
  await group.evaluate((n) => { n.closest('[data-scroll-root]').scrollTop += n.getBoundingClientRect().top - 200; });
  await drag(page, group, -120);
  await page.tap('[aria-label="Delete whole superset"]');
  await page.waitForTimeout(200);
  await expectShown('swipe: the superset header deletes the whole superset', page, 'leg curl');
};

const results = await Promise.allSettled([superset(), list(), done(), allDone(), deletes(), swipes(), setTrash()]);
for (const r of results) if (r.status === 'rejected') check('scenario ran to the end', false, r.reason.message.split('\n')[0]);
await browser.close();
console.log(failed ? `\n${failed} check(s) failed.` : '\nEvery movement you go back to is on screen, and swiping only reveals Delete.');
process.exit(failed ? 1 : 0);
