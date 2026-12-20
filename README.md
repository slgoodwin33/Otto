# Otto

Samuel's personal life app, built around a map: money, plan, body, kitchen, assets, people, documents and more.
Used daily as an iPhone home-screen web app at https://slgoodwin33.github.io/Otto/ (the root forwards to `next/`).

- **App:** `next/` (plain ES modules + MapLibre, no build step), served by GitHub Pages from `main`. See `next/README.md`.
- **Backend:** Supabase project "Personal Database" (Postgres + RLS, Storage, Edge Functions, pg_cron).
  Migrations in `supabase/migrations/`, Edge Function source in `supabase/functions/` (their tests in `supabase/functions/_tests/`).
- **Tests:** `next/tests/` (browser tests with fake data; `node next/tests/run.mjs`), nightly in GitHub Actions.
- **Docs:** `docs/ROADMAP.md`, `docs/AGENTS.md` (several sessions at once), `CLAUDE.md` (rules for Claude in this repo).

Every change is a commit, so any build can be reverted. The old one-file app (`old/index.html`) was retired on Dec 20;
it is in git history, and `old/` now just forwards to Otto.
