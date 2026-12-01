begin;

create or replace function private.current_user_is_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_admin(auth.uid());
$$;

revoke all on function private.current_user_is_admin() from public, anon;
grant execute on function private.current_user_is_admin() to authenticated, service_role;

alter policy "admins read enquiries" on public.booking_enquiries
  using ((select private.current_user_is_admin()));
alter policy "admins read reservations" on public.booking_reservations
  using ((select private.current_user_is_admin()));
alter policy "admins read calendar blocks" on public.calendar_blocks
  using ((select private.current_user_is_admin()));
alter policy "admins read audit log" on public.booking_audit_log
  using ((select private.current_user_is_admin()));
alter policy "admins read feedback" on public.feedback
  using ((select private.current_user_is_admin()));
alter policy "admins read admin users" on public.admin_users
  using (user_id = (select auth.uid()) and active);

revoke all on function private.is_admin(uuid) from public, anon, authenticated;
grant execute on function private.is_admin(uuid) to service_role;

commit;
