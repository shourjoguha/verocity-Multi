-- Favourite movements and subroutines, and subroutines that hold movements.
--
-- 1. movement_favorites. A favourite cannot be a column on `movements`: most of
-- what an athlete stars is the shared library (owner_user_id IS NULL), which no
-- client may write (0005), and one flag there would be everybody's flag. So it
-- is a row per athlete per movement. Subroutines live in `movements` too
-- (kind = 'subroutine', 0016), so they are covered by the same table.
--
-- 2. movements.routine. A saved subroutine was text and a link. `routine` adds
-- an ordered list of movements, inserted into a workout as one superset or
-- circuit, i.e. a saved superset. Null for every movement and for every
-- text-only subroutine, so existing rows and readers are unchanged. Shape
-- (SubroutineRoutine in src/lib/types.ts):
--   { "kind": "superset" | "circuit", "rounds": 3,
--     "items": [ { "movement": "Pull-up", "primaryMetric": "reps", "planned": "5 @10kg" } ] }
-- Movements are named, not referenced, as everywhere else in this app.

create table public.movement_favorites (
  owner_user_id  uuid not null references public.profiles (id) on delete cascade,
  movement_id    uuid not null references public.movements (id) on delete cascade,
  created_at     timestamptz not null default now(),
  primary key (owner_user_id, movement_id)
);

-- The PK serves the owner's reads; this one serves the cascade from movements.
create index movement_favorites_movement_idx on public.movement_favorites (movement_id);

-- Owner-only, `(select auth.uid())` per 0004. No anon policy: the showcase has
-- no picker, and what an athlete stars is theirs. No update policy: a
-- favourite is inserted or deleted, never changed.
alter table public.movement_favorites enable row level security;

create policy mfav_select_own on public.movement_favorites
  for select to authenticated using (owner_user_id = (select auth.uid()));
-- The subquery runs under the caller's own RLS on movements, so only a movement
-- they can already see can be starred; another athlete's row id is refused.
create policy mfav_insert_own on public.movement_favorites
  for insert to authenticated
  with check (
    owner_user_id = (select auth.uid())
    and exists (select 1 from public.movements m where m.id = movement_id)
  );
create policy mfav_delete_own on public.movement_favorites
  for delete to authenticated using (owner_user_id = (select auth.uid()));

comment on table public.movement_favorites is
  'Movements and subroutines an athlete starred. Owner-only — never add an anon policy.';

-- CASE, because AND does not promise to test the type before the length.
alter table public.movements
  add column routine jsonb
    constraint movements_routine_shape check (
      routine is null
      or (
        kind = 'subroutine'
        and case when jsonb_typeof(routine -> 'items') = 'array'
              then jsonb_array_length(routine -> 'items') between 2 and 8
              else false end
      )
    );

comment on column public.movements.routine is
  'Subroutines only: movements inserted together as a superset or circuit. Null = text and link only.';
