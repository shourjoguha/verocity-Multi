-- What analyze.ts reads. Run each statement on its own through the Supabase MCP
-- (`execute_sql`) and save the JSON value as the file named above it. Replace
-- :owner with the signed-in athlete's profile id:
--   select id, display_name from public.profiles;
-- Always filter by owner: the MCP role bypasses RLS, so an unfiltered query
-- reads every user.

-- logs.json
select json_agg(row_to_json(l) order by l.log_date, l.started_at)
from public.workout_logs l where l.owner_user_id = :owner;

-- plans.json
select json_agg(row_to_json(p) order by p.created_at)
from public.plans p where p.owner_user_id = :owner;

-- stats.json  (goals, injuries, equipment, preferred length, days per week)
select row_to_json(s) from public.user_stats s where s.owner_user_id = :owner;

-- movements.json  (own rows and the shared library; taxonomy overrides matter)
select json_agg(json_build_object('name', name, 'kind', kind, 'taxonomy', taxonomy, 'own', owner_user_id is not null))
from public.movements where owner_user_id = :owner or owner_user_id is null;

-- holidays.json
select coalesce(json_agg(row_to_json(h) order by h.starts_on), '[]')
from public.holidays h where h.owner_user_id = :owner;

-- subs.json  (what the athlete swaps, and for what)
select coalesce(json_agg(row_to_json(m) order by m.count desc), '[]')
from public.movement_subs m where m.owner_user_id = :owner;

-- favorites.json
select coalesce(json_agg(m.name), '[]')
from public.movement_favorites f join public.movements m on m.id = f.movement_id
where f.owner_user_id = :owner;

-- Read in the conversation rather than saved: what the athlete has said, and
-- the only trace of EARLIER goals (user_stats keeps today's goals only; a
-- `goal.*` recommendation recorded the weights it fired on).
select r.created_at::date, r.rule_id, r.tldr, r.disposition, r.disposition_note, r.evidence -> 'observed' as observed
from public.recommendations r where r.owner_user_id = :owner order by r.created_at desc limit 80;

select n.created_at::date, n.rule_id, n.body
from public.coach_athlete_notes n where n.owner_user_id = :owner order by n.created_at desc;
