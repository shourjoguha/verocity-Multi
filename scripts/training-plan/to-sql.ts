// Turn a checked parsed.json into ONE statement for `execute_sql`.
//
// Create: deactivates the current plan and inserts this one as active, like
// createPlan() in src/lib/queries.ts (one active plan per owner is a unique
// index, so the two must land together).
// Edit (planId + expectedMd5): replaces that plan's `parsed`, and only if it
// is still the document that was read — an edit made in the app meanwhile
// aborts it instead of being overwritten.
//
// Both rebuild the document in the database and compare its fingerprint with
// the file's before writing, so a character lost on the way changes nothing.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { validateParsedPlan } from '@/lib/planTemplate';
import type { ParsedPlan } from '@/lib/types';

const [file, owner, planId, expected] = process.argv.slice(2);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
if (!UUID.test(owner ?? '') || (planId && (!UUID.test(planId) || !/^[0-9a-f]{32}$/.test(expected ?? '')))) {
  throw new Error('usage: to-sql <parsed.json> <ownerId> [planId expectedMd5]');
}
const plan = JSON.parse(readFileSync(file, 'utf8')) as ParsedPlan;
const issues = validateParsedPlan(plan);
if (issues.length) throw new Error(`not a valid plan:\n- ${issues.join('\n- ')}`);

/** jsonb's own text form: keys by length then bytes, ", " and ": ". */
function pg(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(pg).join(', ')}]`;
  if (v && typeof v === 'object') {
    const keys = Object.keys(v).sort((a, b) => {
      const [x, y] = [Buffer.from(a), Buffer.from(b)];
      return x.length - y.length || Buffer.compare(x, y);
    });
    return `{${keys.map((k) => `${JSON.stringify(k)}: ${pg((v as Record<string, unknown>)[k])}`).join(', ')}}`;
  }
  return JSON.stringify(v);
}

// Per-week maps repeat one string for most weeks, so they travel as
// [["1,2,3", "3x5"], …] and are unpacked in the database: about half the size
// of the plain document, and it is the size that has to be sent by hand.
const packWeeks = (m: Record<number, string> | undefined) => {
  if (!m) return null;
  const by = new Map<string, string[]>();
  for (const w of Object.keys(m).sort((a, b) => Number(a) - Number(b))) by.set(m[Number(w)], [...(by.get(m[Number(w)]) ?? []), w]);
  return [...by].map(([v, ws]) => [ws.join(','), v]);
};
const packed = plan.days.map(({ exercises, ...day }) => [
  day,
  exercises.map(({ plannedByWeek, notesByWeek, ...rest }) => [rest, packWeeks(plannedByWeek), packWeeks(notesByWeek)]),
]);
const { days: _days, ...head } = plan;
const md5 = createHash('md5').update(pg(plan)).digest('hex');
const tag = '$plan_doc$';
const headDoc = JSON.stringify(head);
const dayDoc = JSON.stringify(packed).replaceAll(']]],[{', ']]],\n[{');
if ((headDoc + dayDoc).includes(tag)) throw new Error('plan text contains the quoting tag');
const q = (s: string | null) => (s == null ? 'null' : `'${s.replace(/'/g, "''")}'`);

const write = planId
  ? `  update public.plans set parsed = doc, name = ${q(plan.title)}, start_date = ${q(plan.startDate)}, end_date = ${q(plan.endDate)}
    where id = '${planId}' and owner_user_id = own and md5(parsed::text) = '${expected}';
  if not found then raise exception 'plan changed since it was read, or is not this owner''s'; end if;`
  : `  update public.plans set is_active = false where owner_user_id = own and is_active;
  insert into public.plans (owner_user_id, name, start_date, end_date, parsed, is_active)
    values (own, ${q(plan.title)}, ${q(plan.startDate)}, ${q(plan.endDate)}, doc, true);`;

console.log(`do $do$
declare
  own uuid := '${owner}';
  head jsonb := ${tag}${headDoc}${tag};
  packed jsonb := ${tag}${dayDoc}${tag};
  doc jsonb;
begin
  create function pg_temp.weeks(m jsonb) returns jsonb language sql as $f$
    select coalesce(jsonb_object_agg(w, p -> 1), '{}') from jsonb_array_elements(m) p, unnest(string_to_array(p ->> 0, ',')) w $f$;
  select head || jsonb_build_object('days', jsonb_agg((d -> 0) || jsonb_build_object('exercises', coalesce(
    (select jsonb_agg((e -> 0) || jsonb_build_object('plannedByWeek', pg_temp.weeks(e -> 1))
        || case when jsonb_typeof(e -> 2) = 'array' then jsonb_build_object('notesByWeek', pg_temp.weeks(e -> 2)) else '{}' end order by i)
     from jsonb_array_elements(d -> 1) with ordinality x(e, i)), '[]')) order by n))
    into doc from jsonb_array_elements(packed) with ordinality y(d, n);
  if md5(doc::text) <> '${md5}' then raise exception 'fingerprint mismatch: %', md5(doc::text); end if;
${write}
end $do$;`);
console.error(`fingerprint ${md5}`);
