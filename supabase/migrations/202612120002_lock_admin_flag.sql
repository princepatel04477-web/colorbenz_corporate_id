-- Two database rules the app relies on. Safe to run more than once.

-- 1. Nobody can change their own profile row directly. The old policy let any
--    signed-in user set is_platform_admin on their own row, which would make
--    them a Colorbenz admin. The app changes profiles only through the server,
--    with the service role, so nothing else needs this access.
drop policy if exists "profiles_update_self" on public.profiles;
revoke insert, update, delete on public.profiles from anon, authenticated;

-- 2. An employee has at most one submission waiting for a card template, so
--    publishing a template never makes two cards for one person.
create unique index if not exists uq_submissions_waiting_for_template
  on public.submissions (organization_id, employee_id)
  where status = 'submitted' and template_version_id is null;
