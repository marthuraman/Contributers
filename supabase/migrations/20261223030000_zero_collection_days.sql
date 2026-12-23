-- Explicit no-collection dates, separate from real bank transactions.
-- Apply after the previous fundraiser migrations. No existing records change.
begin;
create table if not exists public.fundraiser_zero_days (
  date_iso date primary key,
  recorded_at timestamptz not null default now()
);
alter table public.fundraiser_zero_days enable row level security;
revoke all on table public.fundraiser_zero_days from public, anon, authenticated;
grant select, insert, delete on table public.fundraiser_zero_days to service_role;

create or replace function public.fundraiser_change_zero_days(
  p_dates date[], p_remove boolean, p_actor text
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  day date;
  added_count integer := 0;
  removed_count integer := 0;
  existing_count integer := 0;
  funded_count integer := 0;
  affected integer;
begin
  if p_dates is null or cardinality(p_dates) < 1 or cardinality(p_dates) > 366
     or p_remove is null or p_actor is null
     or exists(select 1 from unnest(p_dates) d where d is null or d < date '1900-01-01' or d > (now() at time zone 'Asia/Kolkata')::date) then
    raise exception 'Invalid collection dates';
  end if;
  -- Serialize with contribution writes. Once a verified gift arrives, its date is
  -- not eligible for a zero-collection record.
  lock table public.contributions in share row exclusive mode;
  lock table public.fundraiser_zero_days in share row exclusive mode;
  for day in select distinct d from unnest(p_dates) d loop
    if p_remove then
      delete from public.fundraiser_zero_days where date_iso = day;
      get diagnostics affected = row_count;
      removed_count := removed_count + affected;
    elsif exists (select 1 from public.contributions where date_iso = day and status = 'verified' and direction = 'credit' and not is_refund) then
      funded_count := funded_count + 1;
    else
      insert into public.fundraiser_zero_days(date_iso) values(day) on conflict do nothing;
      get diagnostics affected = row_count;
      added_count := added_count + affected;
      existing_count := existing_count + (1 - affected);
    end if;
  end loop;
  if added_count + removed_count > 0 then
    insert into public.fundraiser_audit(actor, action, detail)
    values (p_actor, 'collection_days.updated', added_count || ' zero-collection dates added; ' || removed_count || ' removed.');
  end if;
  return jsonb_build_object('added',added_count,'removed',removed_count,'alreadyRecorded',existing_count,'skippedWithContributions',funded_count);
end;
$$;
revoke all on function public.fundraiser_change_zero_days(date[],boolean,text) from public, anon, authenticated;
grant execute on function public.fundraiser_change_zero_days(date[],boolean,text) to service_role;

-- A real verified contribution replaces the zero marker automatically.
create or replace function public.fundraiser_clear_zero_day() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if new.status = 'verified' and new.direction = 'credit' and not new.is_refund then
    delete from public.fundraiser_zero_days where date_iso = new.date_iso;
  end if;
  return new;
end;
$$;
revoke all on function public.fundraiser_clear_zero_day() from public, anon, authenticated;
grant execute on function public.fundraiser_clear_zero_day() to service_role;
drop trigger if exists fundraiser_clear_zero_day_trigger on public.contributions;
create trigger fundraiser_clear_zero_day_trigger after insert or update of status, direction, is_refund, date_iso
on public.contributions for each row execute function public.fundraiser_clear_zero_day();
commit;
