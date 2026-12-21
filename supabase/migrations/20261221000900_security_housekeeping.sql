-- TD-00102: security advisor housekeeping (advisor run 2026-12-20). Backup of each function's settings and grants
-- is in backup_20261220.functions.
-- 1) bridge_* are trigger functions (new-Otto asset bridge, Dec 19). Triggers fire without EXECUTE, so nobody needs
--    to call them over /rpc.
revoke execute on function public.bridge_vehicle_ref()    from public, anon, authenticated;
revoke execute on function public.bridge_vehicles()       from public, anon, authenticated;
revoke execute on function public.bridge_wardrobe_items() from public, anon, authenticated;
revoke execute on function public.bridge_wardrobe_ref()   from public, anon, authenticated;
-- 2) ensure_budget_period is only called by the pg_cron job otto-weekly-budget (runs as postgres); the app and edge
--    functions never call it.
revoke execute on function public.ensure_budget_period(date) from public, anon, authenticated;
-- 3) eval_formula only does arithmetic on the numbers it is given and reads no tables, so it doesn't need owner
--    rights. Run it as the caller. Admin › Automations still calls it, and so do apply_field_calcs and run_automations
--    (as their own owner).
alter function public.eval_formula(text, jsonb) security invoker;
revoke execute on function public.eval_formula(text, jsonb) from public, anon;
-- Kept on purpose:
--  * run_automation_now: security definer, callable by signed-in users, because Admin › Automations "Run now" needs it.
--    It checks the owner policy itself before doing anything.
--  * pg_net stays in public: it can't be moved (not relocatable), only dropped and reinstalled, which would break the
--    cron jobs that call net.http_post.
--  * app_secrets / job_runs: RLS on with no policies = locked to the API (intended).
--  * Leaked password protection: a toggle in the Supabase dashboard (Authentication › Policies), Samuel's call.
