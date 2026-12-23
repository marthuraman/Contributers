-- Admin-only, atomic deletion. Run after the fundraiser and review migrations.
-- No existing statement, contribution or goal is changed by applying this migration.
begin;
create or replace function public.fundraiser_delete_records(
  p_kind text, p_id text, p_remove_linked boolean, p_actor text
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target public.import_batches%rowtype;
  fingerprints text[] := array[]::text[];
  removed_count integer := 0;
  verified_count integer := 0;
  statement_count integer := 0;
begin
  if p_kind not in ('transaction', 'statement') or p_id is null or p_actor is null then
    raise exception 'Invalid deletion request';
  end if;
  -- Serialize deletions and prevent overlapping writes during the atomic operation.
  lock table public.import_batches, public.contributions in share row exclusive mode;
  if p_kind = 'statement' then
    select * into target from public.import_batches where id = p_id;
    if not found then
      return jsonb_build_object('found', false, 'transactionsDeleted', 0, 'verifiedDeleted', 0, 'statementsDeleted', 0);
    end if;
    if p_remove_linked then
      select coalesce(array_agg(value), array[]::text[]) into fingerprints
      from jsonb_array_elements_text(target.published_fingerprints);
    end if;
    delete from public.import_batches where id = p_id;
    statement_count := 1;
  else
    if not exists (select 1 from public.contributions where fingerprint = p_id)
      and not exists (select 1 from public.import_batches b where b.rows @> jsonb_build_array(jsonb_build_object('fingerprint', p_id))) then
      return jsonb_build_object('found', false, 'transactionsDeleted', 0, 'verifiedDeleted', 0, 'statementsDeleted', 0);
    end if;
    fingerprints := array[p_id];
  end if;

  if cardinality(fingerprints) > 0 then
    with removed as (
      delete from public.contributions where fingerprint = any(fingerprints)
      returning status, direction, is_refund
    )
    select count(*)::integer,
      count(*) filter (where status = 'verified' and direction = 'credit' and not is_refund)::integer
      into removed_count, verified_count from removed;

    -- Remove all copies from overlapping previews so old drafts cannot re-publish them.
    update public.import_batches b set
      rows = coalesce((
        select jsonb_agg(r.value order by r.ord)
        from jsonb_array_elements(b.rows) with ordinality as r(value, ord)
        where not ((r.value->>'fingerprint') = any(fingerprints))
      ), '[]'::jsonb),
      published_fingerprints = b.published_fingerprints - fingerprints,
      discarded_fingerprints = b.discarded_fingerprints - fingerprints,
      review_decisions = b.review_decisions - fingerprints
    where exists (select 1 from jsonb_array_elements(b.rows) r where (r->>'fingerprint') = any(fingerprints))
       or b.published_fingerprints ?| fingerprints
       or b.discarded_fingerprints ?| fingerprints
       or b.review_decisions ?| fingerprints;

    -- Existing transaction-specific audit details may contain personal names.
    delete from public.fundraiser_audit where fingerprint = any(fingerprints);
  end if;
  if verified_count > 0 then
    update public.fundraiser_settings set last_verified_at = now() where id = 'default';
  end if;
  insert into public.fundraiser_audit(actor, action, detail)
  values (p_actor, p_kind || '.deleted', removed_count || ' ledger transactions removed; ' || verified_count || ' verified gifts removed.');
  return jsonb_build_object('found', true, 'transactionsDeleted', removed_count,
    'verifiedDeleted', verified_count, 'statementsDeleted', statement_count);
end;
$$;
revoke all on function public.fundraiser_delete_records(text,text,boolean,text) from public, anon, authenticated;
grant execute on function public.fundraiser_delete_records(text,text,boolean,text) to service_role;
-- Serialize review writes and publication with deletion. This prevents another open
-- admin tab from recreating deleted records after a stale preview was loaded.
create or replace function public.fundraiser_write_review(
  p_batch_id text, p_decisions jsonb, p_discarded jsonb, p_candidates jsonb,
  p_publish boolean, p_actor text, p_at timestamptz, p_duplicates integer
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target public.import_batches%rowtype;
  inserted_ids jsonb := '[]'::jsonb;
  added_count integer := 0;
  verified_count integer := 0;
  duplicates_count integer := greatest(0, p_duplicates);
begin
  lock table public.import_batches, public.contributions in share row exclusive mode;
  select * into target from public.import_batches where id = p_batch_id;
  if not found or target.finalized_at is not null then
    return jsonb_build_object('ok', false);
  end if;
  if exists (
    select 1 from (
      select jsonb_object_keys(p_decisions) as fingerprint
      union select jsonb_array_elements_text(p_discarded)
      union select value->>'fingerprint' from jsonb_array_elements(p_candidates)
    ) requested
    where not exists (select 1 from jsonb_array_elements(target.rows) r where r->>'fingerprint' = requested.fingerprint)
  ) then
    return jsonb_build_object('ok', false);
  end if;
  if p_publish then
    with inserted as (
      insert into public.contributions (
        fingerprint, date_iso, time, amount_paise, direction, method, sender_name, sender_key,
        narration_summary, is_refund, review_reasons, suggestion, status, consent, source_file, created_at, updated_at
      )
      select c.fingerprint, c.date_iso, c.time, c.amount_paise, c.direction, c.method, c.sender_name, c.sender_key,
        c.narration_summary, c.is_refund, c.review_reasons, c.suggestion, c.status, c.consent, target.filename, p_at, p_at
      from jsonb_populate_recordset(null::public.contributions, p_candidates) c
      where not (target.published_fingerprints ? c.fingerprint) and not (p_discarded ? c.fingerprint)
      on conflict (fingerprint) do nothing
      returning fingerprint, status
    )
    select coalesce(jsonb_agg(fingerprint), '[]'::jsonb), count(*)::integer,
      count(*) filter (where status = 'verified')::integer
      into inserted_ids, added_count, verified_count from inserted;
    duplicates_count := duplicates_count + jsonb_array_length(p_candidates) - added_count;
    if verified_count > 0 then
      update public.fundraiser_settings set last_verified_at = p_at where id = 'default';
    end if;
  end if;
  update public.import_batches set
    review_decisions = p_decisions,
    discarded_fingerprints = p_discarded,
    published_fingerprints = target.published_fingerprints || inserted_ids,
    finalized_at = case when p_publish then p_at else null end
  where id = p_batch_id;
  insert into public.fundraiser_audit(actor, action, detail)
  values (p_actor, case when p_publish then 'batch.published' else 'draft.saved' end,
    case when p_publish then verified_count || ' verified public contributions; ' || (added_count - verified_count) || ' private ledger rows; ' || duplicates_count || ' duplicates skipped.'
      else jsonb_array_length(p_discarded) || ' transactions removed from the draft; nothing published.' end);
  return jsonb_build_object('ok', true, 'added', added_count, 'verifiedAdded', verified_count, 'duplicates', duplicates_count, 'removed', jsonb_array_length(p_discarded), 'updated', 0);
end;
$$;
revoke all on function public.fundraiser_write_review(text,jsonb,jsonb,jsonb,boolean,text,timestamptz,integer) from public, anon, authenticated;
grant execute on function public.fundraiser_write_review(text,jsonb,jsonb,jsonb,boolean,text,timestamptz,integer) to service_role;
commit;
