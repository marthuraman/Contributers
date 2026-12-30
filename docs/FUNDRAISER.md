# Fundraiser Transparency System

Public ledger: `/` (alias: `/fundraiser`) · Leader dashboard: `/fundraiser/admin`

## How it works

1. The leader drags in a bank statement — **CSV, Excel, text-layer PDF, or a scanned photo** (OCR runs in the browser via tesseract.js).
2. The server parses it (Navi format first: `Date / Transaction details / Account / Amount`; generic banks with separate Credit/Debit columns too). Only **credits** become contribution candidates. Debits, self-transfers and recharges are shown as excluded. Names are taken only from the narration — never invented. Rows without a name, or with business-like senders, are flagged for review.
3. The leader previews every row, ticks “show name publicly” only with consent, and publishes. Publishing de-duplicates by transaction-ID hash (overlapping statements never double-count).
4. Public totals show **verified contributions only**, in integer paise. Names without consent are masked (`A•••• S••••`) or shown as “Anonymous Contributor”. Repeat contributors are matched by normalized sender name and shown as one donor with all gifts; similar-but-different names are listed as *possible matches* for the admin to merge manually.
5. Any contribution can also be added by hand from the dashboard — no statement import required. Open the **Ledger** tab, fill in name, amount, date (and optional time/method), tick **Verified** and **Show name publicly** when appropriate, and save. The entry joins the same ledger as imported rows: same verification rules, same consent masking, same totals and same public history. Each manual row gets a server-generated fingerprint (`manual-<id>`), so the same person can be recorded more than once without collision.
6. To show or hide every name at once, use **Show all names** / **Hide all names** in the Ledger tab. This flips consent on every contribution in one action — it never changes verification status or amounts, and the public page always masks names whose consent is off.

## Storage — Supabase (production) or local file

With `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` set, every write is pushed to Supabase. Run the schema once:

```sql
-- supabase/migrations/20261223000000_fundraiser.sql
```

Without those variables the same code uses `data/fundraiser-store.json` (git-ignored) — handy for local preview. The dashboard shows which mode is active. The raw statement is **never stored**: only parsed, sanitized rows (account last-4 only, transaction references stored as hashes, phone numbers stripped).

## Auth

Admin sign-in is handled exclusively by Supabase Authentication (email and password).
Create or select a confirmed user in Authentication → Users, and grant the trusted
`app_metadata.fundraiser_admin` flag using the SQL in the [README](../README.md).
All privileged requests validate the Supabase token and the current admin role;
ordinary Auth users cannot manage the ledger. No Vercel-held admin credentials,
email allowlist, or custom session signing secret are used.

The access token is held in an HttpOnly cookie and expires with the Supabase token.
Refresh tokens are not retained; sign in again upon expiration. Without a Supabase
connection, admin sign-in is disabled.

## Environment

See `.env.example`. Keep only the Supabase connection settings in the server
environment, never commit real keys, and authorize the Supabase admin before deployment.

## Limits to know

- Scanned PDFs without a text layer: use the photo/OCR path (upload a JPG/PNG of the page) — OCR quality depends on the photo.
- Banks that hide the sender name behind only a UPI handle will produce “Anonymous” rows flagged for review. That is deliberate: the system never guesses an identity.
