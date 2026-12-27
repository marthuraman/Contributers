# Contributers — Fundraiser Transparency System

A Next.js app that runs a **transparent fundraiser ledger**: a leader imports bank
statements, reviews every parsed transaction, and publishes verified contributions to a
public, day-by-day ledger. The public page shows verified contributions only, in integer
paise, with contributor names masked unless they consented. Raw bank statements are never
stored — only parsed, sanitized rows.

- **Public ledger:** `/` (also reachable at `/fundraiser`)
- **Leader dashboard:** `/fundraiser/admin` (open this URL directly; not linked from the public landing page)
- **Full system documentation:** [docs/FUNDRAISER.md](docs/FUNDRAISER.md)

## How it works

1. The leader drags in a bank statement — CSV, Excel, text-layer PDF, or a scanned photo
   (OCR runs in the browser via tesseract.js).
2. The server parses it (Navi export format first; generic banks with separate
   Credit/Debit columns too). Only credits become contribution candidates; debits,
   self-transfers and recharges are excluded. Sender names are taken only from the
   narration — never invented — and rows without a name are flagged for review.
3. The leader previews every row, ticks "show name publicly" only with consent, and
   publishes. Publishing de-duplicates by transaction-ID hash, so overlapping statements
   are never double-counted.
4. The public API serves **verified contributions only**, with names masked
   (`A•••• S••••`) or shown as "Anonymous Contributor" when there is no consent.

## Requirements

- Node.js `^22.18.0 || ^24.0.0`
- npm
- A Supabase project for production persistence and admin authentication.
  Without Supabase, the public ledger can run in local fallback mode against a
  git-ignored `data/fundraiser-store.json` file, but admin sign-in is disabled.

## Local setup

Install dependencies:

```bash
npm install
```

Copy the example environment file:

```bash
cp .env.example .env.local
```

Configure `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `.env.local`,
using the same project as the ledger. Then set up the admin account below.

### Set up the admin in Supabase (required before deploying)

1. Open the Supabase project → Authentication → Users. Create or select an
   email/password user, and confirm the email. Do not enable public registration
   unless you separately need it.
2. Copy that user's ID. In the Supabase SQL Editor, run the following, replacing
   the placeholder UUID with the **specific admin user's ID**:

   ```sql
   update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
       || '{"fundraiser_admin": true}'::jsonb
   where id = '<ADMIN_USER_UUID>'::uuid;
   ```

3. Sign in at `/fundraiser/admin` with the Supabase user's email and password.
   Password changes and recovery are managed through Supabase Authentication.
   No Vercel-held admin password, email allowlist or custom signing secret is used.

To revoke admin access, run:

```sql
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) - 'fundraiser_admin'
where id = '<ADMIN_USER_UUID>'::uuid;
```

This permission is checked against the current Supabase user on every admin API
request; users cannot grant themselves access via user metadata. Existing
password-only sessions stop working after the authentication upgrade, so create
and authorize the admin before deploying. No database migration is necessary for
the Auth role.

Start development:

```bash
npm run dev
```

Open the local URL printed by Next.js. The public ledger loads immediately; the
dashboard at `/fundraiser/admin` shows the sign-in form.

## Supabase migration (production storage)

With `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` set, every change is pushed to
Supabase. Run the schema once — either in the Supabase SQL editor or with the CLI:

```bash
supabase db push
# or paste supabase/migrations/20261223000000_fundraiser.sql
```

For existing installations, also run the non-destructive upgrade
[`20261223010000_review_and_recognition.sql`](supabase/migrations/20261223010000_review_and_recognition.sql).
It adds saved review/removal controls and contributor-recognition settings without overwriting current goals or transactions.

Also run [20261223020000_admin_deletion.sql](supabase/migrations/20261223020000_admin_deletion.sql).
It grants the server-only service role atomic statement/transaction deletion and review
publication functions. It does not delete any data when installed. Deleting a statement
can retain ledger entries or delete only the ledger entries inserted by that statement.
Deleting an individual transaction (even a draft-only row via Removed → Delete permanently) removes its stored preview copies and transaction-specific
audit entries. Freshly re-uploaded statements must be reviewed again.
After applying it, set the goal from Leader dashboard → Settings and save; the public landing page reads the persisted goal.
Goals are stored as integer paise (₹30,000 = 3,000,000 paise).

### Troubleshooting statement imports

Navi Excel exports with Date, Transaction details, Account and Amount columns can be
uploaded directly; multiline date/time and narration cells, title rows and separate
summary worksheets are supported. The import error distinguishes an unreadable file
from a failed database read/write. If it reports an incomplete schema, run all three
migrations above in order, including the review and recognition upgrade. If database
access is denied, verify the production server-side environment variables and the
migration's service-role grants. No statement is published automatically.

The original migration creates `fundraiser_settings`, `contributions`, `import_batches` and
`fundraiser_audit` with row-level security enabled and **no anon policies**: the server
(service-role key) is the only reader/writer, and the public API masks names without
consent. Without those variables the same code uses `data/fundraiser-store.json`
(git-ignored) — the dashboard shows which mode is active.

## Environment variables

| Variable                    | Required for admin/production | Purpose |
| --------------------------- | ----------------------------: | ------- |
| `SUPABASE_URL`              | Yes | Supabase project URL for storage and authentication. |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Backend-only service-role/secret key; never expose it to the browser. |

Legacy `FUNDRAISER_ADMIN_PASSWORD`, `FUNDRAISER_ADMIN_EMAILS`,
`FUNDRAISER_SESSION_SECRET` and the old public Auth variables are no longer read
by admin authentication. Remove obsolete settings after the new login works.

Never commit real values. `.env.local` is ignored by Git; `.env.example` contains
placeholders only.

## Security model

- The public API returns **verified, incoming, non-refund contributions only**; names are
  masked unless the contributor consented. Raw statements, account numbers, UPI IDs and
  transaction references are never stored or published — only parsed, sanitized rows
  (phone numbers stripped, transaction IDs stored as hashes).
- Admin routes (`/api/fundraiser/admin/*`) verify a Supabase-issued access token
  and require `app_metadata.fundraiser_admin === true` on the current user. The
  token is kept in an HttpOnly, SameSite=Strict cookie (Secure in production);
  it is never sent in JSON or stored in browser JavaScript. Users sign in again
  when the access token expires; refresh tokens are not retained. Requests
  without an authenticated admin get `401 admin_sign_in_required`.
- Sign-in uses a fresh Supabase client per request, separate from the server's
  privileged ledger client. No user-controlled metadata is used for permission checks.
- API routes enforce same-origin browser requests and return uniform JSON errors.
- Pages ship a per-request nonce Content-Security-Policy with `frame-ancestors 'none'`,
  plus HSTS, nosniff and Referrer-Policy headers (see `next.config.ts` and `src/proxy.ts`).

## Scripts

| Command               | Purpose                                          |
| --------------------- | ------------------------------------------------ |
| `npm run dev`         | Start Next.js development server.                |
| `npm run build`       | Production build.                                |
| `npm run start`       | Start the production server from `.next`.        |
| `npm run lint`        | Run ESLint.                                      |
| `npm run typecheck`   | Generate Next route types and run TypeScript.    |
| `npm test`            | Run the unit tests (vitest).                     |
| `npm run format`      | Format the repository with Prettier.             |

## Testing

`tests/unit/fundraiser-parse.test.ts` covers Navi CSV parsing, integer-paise money
arithmetic, sender extraction, de-duplication by transaction ID, repeat-contributor
detection, masking, and goal progress — 11 tests against `tests/fixtures/navi-sample.csv`.

```bash
npm test
```

## Project structure

```text
src/app/                    Root layout, public ledger (/), 404/error pages
src/app/fundraiser/admin/   Leader dashboard (import, review, publish, audit)
src/app/api/fundraiser/     Public ledger API + admin login/upload/publish/data/settings/export
src/lib/fundraiser/         Money, statement parsing, aggregation, PDF report, client OCR
src/server/fundraiser/      Admin auth, statement extraction, Supabase/local store
supabase/migrations/        Fundraiser schema (RLS on, no anon policies)
docs/FUNDRAISER.md          Deep-dive documentation for the system
tests/unit/                 Fundraiser parsing and ledger tests
```

## Deployment

1. Import this repository in Vercel (the included `vercel.json` selects the Next.js
   framework and `iad1` region).
2. Configure the existing `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in
   **Production**. No admin credential or custom session-secret variables are required.
3. Run all four Supabase migrations in order for production storage, and create
   and authorize the Supabase administrator as described above.
4. Deploy and verify the email/password login before removing obsolete settings.

### Review and recognition
- Remove individual unrelated transactions or all excluded rows from a preview; use the Removed tab to restore them.
- Save and resume drafts before publishing. Finalized imports retain removed fingerprints privately for audit; those rows are never inserted in the contribution ledger.
- Settings controls public contributor recognition and three recognition styles. Overall and daily rankings sum verified gifts; full names are shown only if each verified gift from that identity consents, otherwise masked or anonymous.
- Supabase is required in a Vercel deployment: failed reads report an error rather than displaying an empty ledger or default goal.

### Zero-collection dates

Run [20261223030000_zero_collection_days.sql](supabase/migrations/20261223030000_zero_collection_days.sql)
after the earlier migrations. In Admin → Ledger → Add zero day, select an individual date
or inclusive date range. This publishes calendar-day entries, not fake bank transactions.
Dates with verified contributions are skipped; future dates are rejected; recording the same
date twice is harmless. You can remove a zero day at any time. A subsequently verified gift
clears its zero marker. Public day numbers count calendar days from the earliest published
date; missing/unrecorded dates are not claimed as zero. Transaction exports contain actual
transaction rows only, so zero days do not inflate contributor or gift counts.
