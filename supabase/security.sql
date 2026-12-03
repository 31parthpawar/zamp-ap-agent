-- Lock down RPC functions: only the server (service_role) may call them.
-- Supabase grants EXECUTE to PUBLIC/anon/authenticated by default; revoke from all three
-- (anon/authenticated would otherwise inherit it through PUBLIC).
revoke execute on function public.reset_demo()         from public, anon, authenticated;
revoke execute on function public.claim_next_invoice() from public, anon, authenticated;
grant  execute on function public.reset_demo()         to service_role;
grant  execute on function public.claim_next_invoice() to service_role;

-- Future functions in public: no execute for anon/authenticated by default.
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- Check (should list only postgres / service_role):
-- select routine_name, grantee from information_schema.routine_privileges
--  where routine_schema = 'public' and routine_name in ('reset_demo', 'claim_next_invoice');
