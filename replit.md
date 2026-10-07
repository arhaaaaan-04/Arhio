# Arhio

## Run on Replit

- Install dependencies with `npm install`.
- Start the Vite preview with `npm run dev`. The dev server listens on `0.0.0.0:5000`.
- Check the app with `npm run typecheck`, `npm run lint`, and `npm run build`.

## Supabase setup

The app uses Supabase Auth, Postgres, and Storage. Keep `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY` configured in the Replit environment. Never put a
Supabase service-role key or SMS-provider credential in frontend environment
variables.

For this feature set, apply the SQL migrations in `supabase/migrations/` to the
same Supabase project used by the app. In Supabase Auth settings, enable phone
sign-in, connect an SMS provider, and configure OTP expiry and request/verification
rate limits. Phone sign-in and SMS delivery cannot work until that provider is
configured. The app adds a resend cooldown as an additional UI safeguard.

The new migration creates private-chat and story tables with row-level security,
the private Stories Storage bucket and policies, and message realtime publication
when the project permits it. Expired messages and Stories become inaccessible
immediately through RLS; periodic row cleanup is scheduled when `pg_cron` is
available.
