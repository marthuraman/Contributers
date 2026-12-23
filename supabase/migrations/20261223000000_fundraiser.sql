-- Fundraiser transparency ledger. Run in the Supabase SQL editor or `supabase db push`.
-- The Next.js API is the only public surface: it reads with the service-role key
-- and masks names without consent. Anon clients get no access to raw rows.

create table if not exists public.fundraiser_settings (
  id text primary key default 'default',
  title text not null default 'Every rupee, accounted for.',
  subtitle text not null default '',
  goal_paise bigint not null default 2500000,
  last_verified_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.contributions (
  fingerprint text primary key,
  date_iso date not null,
  time text,
  amount_paise bigint not null check (amount_paise > 0),
  direction text not null check (direction in ('credit','debit','self_transfer','unknown')),
  method text not null default 'Unknown',
  sender_name text,
  sender_key text,
  narration_summary text,
  is_refund boolean not null default false,
  review_reasons jsonb not null default '[]'::jsonb,
  suggestion text not null default 'excluded',
  status text not null default 'pending' check (status in ('verified','pending','excluded','refund')),
  consent boolean not null default false,
  source_file text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists contributions_date_idx on public.contributions (date_iso desc);

create table if not exists public.import_batches (
  id text primary key,
  filename text not null,
  imported_at timestamptz not null default now(),
  rows jsonb not null default '[]'::jsonb,
  published_fingerprints jsonb not null default '[]'::jsonb
);

create table if not exists public.fundraiser_audit (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  actor text not null,
  action text not null,
  detail text not null,
  fingerprint text
);

-- No anon policies on purpose: the server (service_role) is the only reader/writer.
alter table public.fundraiser_settings enable row level security;
alter table public.contributions enable row level security;
alter table public.import_batches enable row level security;
alter table public.fundraiser_audit enable row level security;

insert into public.fundraiser_settings (id) values ('default') on conflict (id) do nothing;
