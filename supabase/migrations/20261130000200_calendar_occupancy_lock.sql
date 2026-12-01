-- Serialize competing approvals and manual blocks for the same calendar date.
-- Per-table unique indexes cannot prevent a reservation and block in separate tables.
-- Under the API's READ COMMITTED isolation, the waiting operation re-checks committed
-- occupancy after taking this shared date lock. Different dates do not block each other.
-- Cancellation and unblocking only release occupancy and retain their existing behavior.
begin;

create or replace function public.approve_booking(p_enquiry_id uuid, p_admin_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.booking_enquiries;
  v_res_id uuid;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not public.is_admin(p_admin_id) then
    return jsonb_build_object('ok', false, 'error', 'not_authorized');
  end if;

  select * into v from public.booking_enquiries where id = p_enquiry_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'enquiry_not_found');
  end if;

  if v.status <> 'pending' then
    return jsonb_build_object('ok', false, 'error', 'enquiry_not_pending', 'status', v.status);
  end if;

  if v.event_date < v_today then
    return jsonb_build_object('ok', false, 'error', 'event_date_in_past');
  end if;

  -- Shared calendar-occupancy namespace; held until transaction commit/rollback.
  perform pg_advisory_xact_lock(48127, v.event_date - date '2000-01-01');

  if exists (select 1 from public.calendar_blocks b
             where b.blocked_date = v.event_date and b.active) then
    return jsonb_build_object('ok', false, 'error', 'date_blocked');
  end if;

  if exists (select 1 from public.booking_reservations r
             where r.reserved_date = v.event_date and r.active) then
    return jsonb_build_object('ok', false, 'error', 'date_already_reserved');
  end if;

  -- The unique partial index on (reserved_date) where active is the real guarantee:
  -- a concurrent approval for the same date loses here and rolls back.
  begin
    insert into public.booking_reservations (enquiry_id, reserved_date, created_by)
    values (v.id, v.event_date, p_admin_id)
    returning id into v_res_id;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'date_already_reserved');
  end;

  update public.booking_enquiries
     set status = 'approved',
         approved_at = now(),
         approved_by = p_admin_id,
         denied_at = null,
         denied_by = null,
         cancelled_at = null,
         cancelled_by = null
   where id = v.id;

  insert into public.booking_audit_log
    (enquiry_id, admin_user_id, action, old_status, new_status, metadata)
  values (v.id, p_admin_id, 'approved', v.status, 'approved',
          jsonb_build_object('reservation_id', v_res_id, 'event_date', v.event_date));

  return jsonb_build_object(
    'ok', true,
    'enquiry_id', v.id,
    'reservation_id', v_res_id,
    'name', v.name,
    'email', v.email,
    'event_type', v.event_type,
    'event_date', v.event_date,
    'location', v.location
  );
end;
$$;

create or replace function public.block_date(p_date date, p_reason text, p_admin_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not public.is_admin(p_admin_id) then
    return jsonb_build_object('ok', false, 'error', 'not_authorized');
  end if;

  if p_date is null or p_date < v_today then
    return jsonb_build_object('ok', false, 'error', 'date_in_past');
  end if;

  -- Shared calendar-occupancy namespace; held until transaction commit/rollback.
  perform pg_advisory_xact_lock(48127, p_date - date '2000-01-01');

  if exists (select 1 from public.booking_reservations r
             where r.reserved_date = p_date and r.active) then
    return jsonb_build_object('ok', false, 'error', 'date_reserved');
  end if;

  begin
    insert into public.calendar_blocks (blocked_date, reason, created_by)
    values (p_date, nullif(btrim(coalesce(p_reason, '')), ''), p_admin_id)
    returning id into v_id;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'already_blocked');
  end;

  insert into public.booking_audit_log (admin_user_id, action, metadata)
  values (p_admin_id, 'date_blocked',
          jsonb_build_object('blocked_date', p_date, 'block_id', v_id, 'reason', p_reason));

  return jsonb_build_object('ok', true, 'block_id', v_id, 'blocked_date', p_date);
end;
$$;

revoke all on function public.approve_booking(uuid, uuid) from public, anon, authenticated;
revoke all on function public.block_date(date, text, uuid) from public, anon, authenticated;
grant execute on function public.approve_booking(uuid, uuid) to service_role;
grant execute on function public.block_date(date, text, uuid) to service_role;

commit;
