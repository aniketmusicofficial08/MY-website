-- Public admission limits run in the same transaction as the enquiry and audit insert.
-- No client IP/header is trusted. Existing enquiry rows are the durable quota ledger.
-- Operational ceilings: 3/contact/hour, 60 website/hour, 200 website/day; duplicates
-- within 24 hours do not insert or send email. Deploy the updated create-enquiry
-- function FIRST so duplicate:true is handled before any email is sent.
begin;

-- New admins must be provisioned explicitly by the owner using a verified auth UUID.
-- Existing admin_users rows remain unchanged; an email claim cannot enrol an admin.
drop trigger if exists on_auth_user_created_grant_admin on auth.users;
drop function if exists public.handle_new_auth_user();

alter table public.booking_enquiries
  drop constraint booking_enquiries_message_len_check;
alter table public.booking_enquiries
  add constraint booking_enquiries_message_len_check
  check (char_length(message) between 0 and 2000);

create index booking_enquiries_website_created_idx
  on public.booking_enquiries (created_at desc) where source = 'website';
create index booking_enquiries_website_email_created_idx
  on public.booking_enquiries (lower(btrim(email)), created_at desc) where source = 'website';
-- Treat Indian local, +91 and 0091 forms as the same phone contact.
create index booking_enquiries_website_phone_created_idx
  on public.booking_enquiries (
    regexp_replace(regexp_replace(phone, '[^0-9]', '', 'g'), '^(0091|91|0)([0-9]{10})$', '\2'),
    created_at desc
  ) where source = 'website';

create or replace function public.create_enquiry(
  p_name text,
  p_phone text,
  p_email text,
  p_event_type text,
  p_event_date date,
  p_location text,
  p_message text,
  p_source text default 'website'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_now timestamptz := now();
  v_today date := (v_now at time zone 'Asia/Kolkata')::date;
  v_email text := lower(btrim(p_email));
  v_phone text := regexp_replace(regexp_replace(p_phone, '[^0-9]', '', 'g'), '^(0091|91|0)([0-9]{10})$', '\2');
  v_hour bigint;
  v_day bigint;
begin
  if p_event_date is null or p_event_date < v_today then
    return jsonb_build_object('ok', false, 'error', 'event_date_in_past');
  end if;
  if p_event_date > v_today + 730 then
    return jsonb_build_object('ok', false, 'error', 'event_date_too_far');
  end if;

  if p_source = 'website' then
    -- ponytail: one short admission lock suits these low ceilings; use an atomic
    -- counter ledger if throughput grows. Try-lock rejects contention without queuing.
    if not pg_try_advisory_xact_lock(20261130, 1) then
      return jsonb_build_object('ok', false, 'error', 'rate_limited', 'retry_after_seconds', 1);
    end if;

    if exists (
      select 1 from public.booking_enquiries e
      where e.source = 'website'
        and e.created_at >= v_now - interval '24 hours'
        and lower(btrim(e.email)) = v_email
        and regexp_replace(regexp_replace(e.phone, '[^0-9]', '', 'g'), '^(0091|91|0)([0-9]{10})$', '\2') = v_phone
        and lower(btrim(e.name)) = lower(btrim(p_name))
        and e.event_type = p_event_type and e.event_date = p_event_date
        and lower(btrim(e.location)) = lower(btrim(p_location))
        and btrim(e.message) = btrim(p_message)
    ) then
      return jsonb_build_object('ok', true, 'enquiry_id', null, 'duplicate', true);
    end if;

    select count(*) filter (where e.created_at >= v_now - interval '1 hour'), count(*)
      into v_hour, v_day
      from public.booking_enquiries e
      where e.source = 'website' and e.created_at >= v_now - interval '24 hours';
    if v_hour >= 60 or v_day >= 200 then
      return jsonb_build_object('ok', false, 'error', 'rate_limited',
        'retry_after_seconds', case when v_day >= 200 then 86400 else 3600 end);
    end if;

    if (
      select count(*) from public.booking_enquiries e
      where e.source = 'website' and e.created_at >= v_now - interval '1 hour'
        and (lower(btrim(e.email)) = v_email or
          regexp_replace(regexp_replace(e.phone, '[^0-9]', '', 'g'), '^(0091|91|0)([0-9]{10})$', '\2') = v_phone)
    ) >= 3 then
      return jsonb_build_object('ok', false, 'error', 'rate_limited', 'retry_after_seconds', 3600);
    end if;
  end if;

  -- Preserve the authoritative availability re-check at write time.
  if exists (select 1 from public.booking_reservations r
             where r.reserved_date = p_event_date and r.active)
     or exists (select 1 from public.calendar_blocks b
                where b.blocked_date = p_event_date and b.active) then
    return jsonb_build_object('ok', false, 'error', 'date_unavailable');
  end if;

  begin
    insert into public.booking_enquiries
      (name, phone, email, event_type, event_date, location, message, source)
    values
      (p_name, p_phone, v_email, p_event_type, p_event_date, p_location, p_message, p_source)
    returning id into v_id;
  exception
    when check_violation or not_null_violation then
      return jsonb_build_object('ok', false, 'error', 'invalid_input');
  end;

  insert into public.booking_audit_log (enquiry_id, action, new_status, metadata)
  values (v_id, 'created', 'pending',
    jsonb_build_object('event_date', p_event_date, 'source', p_source));
  return jsonb_build_object('ok', true, 'enquiry_id', v_id);
end;
$$;

revoke all on function public.create_enquiry(text, text, text, text, date, text, text, text)
  from public, anon, authenticated;
grant execute on function public.create_enquiry(text, text, text, text, date, text, text, text)
  to service_role;

commit;
