-- Non-destructive upgrade for existing Contributers installations.
-- Run this AFTER 20261223000000_fundraiser.sql. Existing goals and gifts are preserved.
begin;

alter table public.fundraiser_settings
  add column if not exists show_top_contributors boolean not null default true,
  add column if not exists recognition_theme text not null default 'gold';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'fundraiser_recognition_theme_check'
      and conrelid = 'public.fundraiser_settings'::regclass
  ) then
    alter table public.fundraiser_settings
      add constraint fundraiser_recognition_theme_check
      check (recognition_theme in ('gold', 'emerald', 'violet'));
  end if;
end $$;

alter table public.import_batches
  add column if not exists discarded_fingerprints jsonb not null default '[]'::jsonb,
  add column if not exists review_decisions jsonb not null default '{}'::jsonb,
  add column if not exists finalized_at timestamptz;

-- Explicit privileges keep these four server-managed tables usable on new Supabase
-- projects that do not automatically grant Data API access.
revoke all on table public.fundraiser_settings, public.contributions,
  public.import_batches, public.fundraiser_audit from anon, authenticated;
grant select, insert, update, delete on table public.fundraiser_settings,
  public.contributions, public.import_batches, public.fundraiser_audit to service_role;

insert into public.fundraiser_settings (id) values ('default') on conflict (id) do nothing;

commit;
