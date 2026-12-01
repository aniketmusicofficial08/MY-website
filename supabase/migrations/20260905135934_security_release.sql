-- Local security release. Apply only after disposable DB verification and release approval.
-- No existing admin, enquiry, reservation, block, or audit row is deleted.
drop trigger if exists on_auth_user_created_grant_admin on auth.users;
drop function if exists public.handle_new_auth_user();

alter table public.booking_enquiries
  drop constraint if exists booking_enquiries_phone_digits_check;
alter table public.booking_enquiries
  add constraint booking_enquiries_phone_digits_check
  check (char_length(regexp_replace(phone, '\D', '', 'g')) between 6 and 15);

alter table public.feedback
  drop constraint if exists feedback_event_type_check;
alter table public.feedback
  add constraint feedback_event_type_check
  check (event_type is null or event_type in (
    'Weddings', 'Corporate Events', 'Private Parties', 'Birthdays', 'Anniversaries',
    'Housewarming Ceremonies', 'Clubs', 'Cultural Events', 'Garba Night', 'Special Celebrations', 'Other'
  ));

alter table public.feedback
  drop constraint if exists feedback_phone_digits_check;
alter table public.feedback
  add constraint feedback_phone_digits_check
  check (phone is null or char_length(regexp_replace(phone, '\D', '', 'g')) between 6 and 15);

create index if not exists booking_enquiries_website_created_idx
  on public.booking_enquiries (created_at desc) where source = 'website';
create index if not exists booking_enquiries_website_phone_created_idx
  on public.booking_enquiries (
    regexp_replace(regexp_replace(phone, '[^0-9]', '', 'g'), '^(0091|91|0)([0-9]{10})$', '\2'),
    created_at desc
  ) where source = 'website';

-- Database-level cross-table exclusivity guarantee: an active reservation and an
-- active calendar block can never coexist on the same calendar date.
create or replace function private.enforce_date_exclusivity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not new.active then
    return new;
  end if;

  if tg_table_name = 'booking_reservations' then
    if exists (select 1 from public.calendar_blocks b
               where b.blocked_date = new.reserved_date and b.active) then
      raise exception 'date_blocked' using errcode = 'P0001';
    end if;
  elsif tg_table_name = 'calendar_blocks' then
    if exists (select 1 from public.booking_reservations r
               where r.reserved_date = new.blocked_date and r.active) then
      raise exception 'date_reserved' using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists booking_reservations_date_exclusivity on public.booking_reservations;
create trigger booking_reservations_date_exclusivity
  before insert or update on public.booking_reservations
  for each row execute function private.enforce_date_exclusivity();

drop trigger if exists calendar_blocks_date_exclusivity on public.calendar_blocks;
create trigger calendar_blocks_date_exclusivity
  before insert or update on public.calendar_blocks
  for each row execute function private.enforce_date_exclusivity();

-- Operational rows contain HMAC identities or digests, not raw IPs/contact details.
create table if not exists private.request_limits (
  scope text not null,
  identity text not null check (length(identity) = 64),
  window_start timestamptz not null,
  hits integer not null,
  primary key (scope, identity)
);
create table if not exists private.request_replays (
  scope text not null,
  request_id uuid not null,
  payload_hash bytea not null,
  response jsonb,
  expires_at timestamptz not null default now() + interval '7 days',
  primary key (scope, request_id)
);
create index if not exists request_replays_expiry on private.request_replays(expires_at);
create table if not exists private.booking_email_jobs (
  enquiry_id uuid not null references public.booking_enquiries(id),
  kind text not null check (kind in ('new_enquiry', 'approval')),
  payload jsonb,
  status text not null default 'pending',
  first_attempt timestamptz,
  lease_until timestamptz,
  claim uuid,
  primary key (enquiry_id, kind)
);
alter table private.request_limits enable row level security;
alter table private.request_replays enable row level security;
alter table private.booking_email_jobs enable row level security;
revoke all on private.request_limits, private.request_replays, private.booking_email_jobs from public, anon, authenticated;

create or replace function public.consume_request_limit(p_scope text, p_identity text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := clock_timestamp();
  v_window integer;
  v_limit integer;
  v private.request_limits;
begin
  case p_scope
    when 'enquiry' then v_window := 3600; v_limit := 5;
    when 'feedback' then v_window := 3600; v_limit := 3;
    when 'admin' then v_window := 60; v_limit := 30;
    when 'email_retry' then v_window := 3600; v_limit := 5;
    else raise exception 'invalid_scope';
  end case;
  if p_identity !~ '^[0-9a-f]{64}$' then raise exception 'invalid_identity'; end if;
  -- Serialize only short counter updates, never the request or provider call.
  -- Evict the oldest rows if the table reaches capacity so rotating identities cannot DoS users.
  perform pg_advisory_xact_lock(7802, 1);
  delete from private.request_limits where window_start < v_now - interval '2 hours';
  if not exists(select 1 from private.request_limits where scope=p_scope and identity=p_identity)
     and (select count(*) from private.request_limits) >= 100000 then
    delete from private.request_limits
    where (scope, identity) in (
      select scope, identity from private.request_limits order by window_start asc limit 100
    );
  end if;
  insert into private.request_limits as r values(p_scope, p_identity, v_now, 1)
  on conflict (scope, identity) do update set
    window_start = case when r.window_start + make_interval(secs => v_window) <= v_now then v_now else r.window_start end,
    hits = case when r.window_start + make_interval(secs => v_window) <= v_now then 1 else least(r.hits + 1, v_limit + 1) end
  returning * into v;
  return jsonb_build_object('allowed', v.hits <= v_limit,
    'retry_after', greatest(1, ceil(extract(epoch from v.window_start + make_interval(secs => v_window) - v_now))));
end;
$$;

create or replace function private.begin_request(p_scope text, p_request_id uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v private.request_replays;
begin
  perform pg_advisory_xact_lock(7803, 1);
  delete from private.request_replays where expires_at < now();
  if (select count(*) from private.request_replays) >= 100000
     and not exists(select 1 from private.request_replays where scope=p_scope and request_id=p_request_id) then
    delete from private.request_replays
    where (scope, request_id) in (
      select scope, request_id from private.request_replays order by expires_at asc limit 100
    );
  end if;
  insert into private.request_replays(scope,request_id,payload_hash)
  values(p_scope,p_request_id,sha256(convert_to(p_payload::text,'UTF8')))
  on conflict do nothing;
  select * into v from private.request_replays where scope=p_scope and request_id=p_request_id for update;
  if v.payload_hash <> sha256(convert_to(p_payload::text,'UTF8')) then
    return jsonb_build_object('ok',false,'error','idempotency_conflict');
  end if;
  return v.response;
end;
$$;

create or replace function public.create_enquiry_once(p_request_id uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  v := private.begin_request('enquiry',p_request_id,p_payload);
  if v is not null then return v; end if;
  v := public.create_enquiry(p_payload->>'name',p_payload->>'phone',p_payload->>'email',
    p_payload->>'eventType',(p_payload->>'eventDate')::date,p_payload->>'location',p_payload->>'message','website');
  if (v->>'ok')::boolean then
    insert into private.booking_email_jobs(enquiry_id,kind) values((v->>'enquiry_id')::uuid,'new_enquiry') on conflict do nothing;
  end if;
  update private.request_replays set response=v where scope='enquiry' and request_id=p_request_id;
  return v;
end;
$$;

create or replace function public.create_feedback_once(p_request_id uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_id uuid;
begin
  v := private.begin_request('feedback',p_request_id,p_payload);
  if v is not null then return v; end if;
  begin
    insert into public.feedback(name,email,phone,event_type,rating,message,status,source)
    values(p_payload->>'name',nullif(p_payload->>'email',''),nullif(p_payload->>'phone',''),
      nullif(p_payload->>'eventType',''),(p_payload->>'rating')::integer,p_payload->>'message','pending','website')
    returning id into v_id;
    v := jsonb_build_object('ok',true,'feedback_id',v_id);
  exception
    when check_violation or not_null_violation then
      v := jsonb_build_object('ok',false,'error','invalid_input');
  end;
  update private.request_replays set response=v where scope='feedback' and request_id=p_request_id;
  return v;
end;
$$;

create or replace function public.admin_mutation_once(p_request_id uuid,p_admin_id uuid,p_operation text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_scope text := 'admin:' || p_admin_id::text;
begin
  if not private.is_admin(p_admin_id) then return jsonb_build_object('ok',false,'error','not_authorized'); end if;
  v := private.begin_request(v_scope,p_request_id,jsonb_build_object('operation',p_operation,'payload',p_payload));
  if v is not null then return v; end if;
  case p_operation
    when 'approve' then
      v := public.approve_booking((p_payload->>'enquiryId')::uuid,p_admin_id);
      if (v->>'ok')::boolean then
        insert into private.booking_email_jobs(enquiry_id,kind) values((p_payload->>'enquiryId')::uuid,'approval') on conflict do nothing;
      end if;
    when 'deny' then v := public.deny_booking((p_payload->>'enquiryId')::uuid,p_admin_id);
    when 'cancel' then v := public.cancel_booking((p_payload->>'enquiryId')::uuid,p_admin_id);
    when 'block' then v := public.block_date((p_payload->>'date')::date,p_payload->>'reason',p_admin_id);
    when 'unblock' then v := public.unblock_date((p_payload->>'date')::date,p_admin_id);
    when 'feedback' then v := public.set_feedback_status((p_payload->>'feedbackId')::uuid,p_payload->>'status',p_admin_id);
    else v := jsonb_build_object('ok',false,'error','invalid_action');
  end case;
  update private.request_replays set response=v where scope=v_scope and request_id=p_request_id;
  return v;
end;
$$;

create or replace function public.claim_booking_email(p_enquiry_id uuid,p_kind text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v private.booking_email_jobs; v_claim uuid := gen_random_uuid();
begin
  select * into v from private.booking_email_jobs where enquiry_id=p_enquiry_id and kind=p_kind for update;
  if not found then
    -- Support retries on bookings approved before booking_email_jobs existed.
    if p_kind = 'approval'
       and exists(select 1 from public.booking_enquiries
                  where id=p_enquiry_id and status='approved' and approval_email_status is distinct from 'sent')
       and exists(select 1 from public.booking_reservations
                  where enquiry_id=p_enquiry_id and active) then
      insert into private.booking_email_jobs(enquiry_id, kind) values(p_enquiry_id, 'approval') on conflict do nothing;
      select * into v from private.booking_email_jobs where enquiry_id=p_enquiry_id and kind=p_kind for update;
    else
      return jsonb_build_object('claimed',false,'status','reconciliation_required');
    end if;
  end if;
  if v.status='sent' then return jsonb_build_object('claimed',false,'status','sent'); end if;
  if p_kind='approval' and not exists(select 1 from public.booking_enquiries where id=p_enquiry_id and status='approved') then
    return jsonb_build_object('claimed',false,'status','reconciliation_required');
  end if;
  -- Resend keys expire after 24h. Stop automatic retries before that boundary.
  if v.first_attempt < now() - interval '23 hours' then return jsonb_build_object('claimed',false,'status','reconciliation_required'); end if;
  if v.lease_until > now() then return jsonb_build_object('claimed',false,'status','in_progress'); end if;
  update private.booking_email_jobs set payload=coalesce(payload,p_payload),
    first_attempt=coalesce(first_attempt,now()),lease_until=now()+interval '60 seconds',claim=v_claim
  where enquiry_id=p_enquiry_id and kind=p_kind returning * into v;
  return jsonb_build_object('claimed',true,'claim',v_claim,'payload',v.payload);
end;
$$;

create or replace function public.finish_booking_email(p_enquiry_id uuid,p_kind text,p_claim uuid,p_status text,p_detail jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('sent','failed') then raise exception 'invalid_status'; end if;
  update private.booking_email_jobs set status=p_status,lease_until=null
  where enquiry_id=p_enquiry_id and kind=p_kind and claim=p_claim;
  if not found then raise exception 'stale_email_claim'; end if;
  perform public.record_email_attempt(p_enquiry_id,p_kind,p_status,p_detail);
  if p_status='sent' then
    update private.booking_email_jobs set payload=null where enquiry_id=p_enquiry_id and kind=p_kind;
  end if;
end;
$$;

revoke all on function private.enforce_date_exclusivity() from public,anon,authenticated;
revoke all on function private.begin_request(text,uuid,jsonb) from public,anon,authenticated;
revoke all on function public.consume_request_limit(text,text), public.create_enquiry_once(uuid,jsonb),
  public.create_feedback_once(uuid,jsonb), public.admin_mutation_once(uuid,uuid,text,jsonb),
  public.claim_booking_email(uuid,text,jsonb),public.finish_booking_email(uuid,text,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.consume_request_limit(text,text), public.create_enquiry_once(uuid,jsonb),
  public.create_feedback_once(uuid,jsonb), public.admin_mutation_once(uuid,uuid,text,jsonb),
  public.claim_booking_email(uuid,text,jsonb),public.finish_booking_email(uuid,text,uuid,text,jsonb) to service_role;

-- A shared date lock closes the cross-table approve-versus-block race.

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

  perform pg_advisory_xact_lock(7801, p_event_date - date '2000-01-01');

  if p_source = 'website' then
    -- Defense-in-depth admission ceilings that resist email-rotation floods.
    select count(*) filter (where e.created_at >= v_now - interval '1 hour'), count(*)
      into v_hour, v_day
      from public.booking_enquiries e
      where e.source = 'website' and e.created_at >= v_now - interval '24 hours';
    if v_hour >= 60 or v_day >= 200 then
      return jsonb_build_object('ok', false, 'error', 'rate_limited',
        'retry_after_seconds', case when v_day >= 200 then 86400 else 3600 end);
    end if;

    if v_phone <> '' and (
      select count(*) from public.booking_enquiries e
      where e.source = 'website' and e.created_at >= v_now - interval '1 hour'
        and regexp_replace(regexp_replace(e.phone, '[^0-9]', '', 'g'), '^(0091|91|0)([0-9]{10})$', '\2') = v_phone
    ) >= 10 then
      return jsonb_build_object('ok', false, 'error', 'rate_limited', 'retry_after_seconds', 3600);
    end if;
  end if;

  -- Re-check availability at write time: the visitor's calendar may be stale.
  if exists (select 1 from public.booking_reservations r
             where r.reserved_date = p_event_date and r.active) then
    return jsonb_build_object('ok', false, 'error', 'date_unavailable');
  end if;

  if exists (select 1 from public.calendar_blocks b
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
  if not private.is_admin(p_admin_id) then
    return jsonb_build_object('ok', false, 'error', 'not_authorized');
  end if;

  select * into v from public.booking_enquiries where id = p_enquiry_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'enquiry_not_found');
  end if;
  perform pg_advisory_xact_lock(7801, v.event_date - date '2000-01-01');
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

  if exists (select 1 from public.calendar_blocks b
             where b.blocked_date = v.event_date and b.active) then
    return jsonb_build_object('ok', false, 'error', 'date_blocked');
  end if;

  if exists (select 1 from public.booking_reservations r
             where r.reserved_date = v.event_date and r.active) then
    return jsonb_build_object('ok', false, 'error', 'date_already_reserved');
  end if;

  -- The unique partial index on (reserved_date) where active and the exclusivity trigger
  -- enforce single occupancy: a concurrent approval or block loses here and rolls back.
  begin
    insert into public.booking_reservations (enquiry_id, reserved_date, created_by)
    values (v.id, v.event_date, p_admin_id)
    returning id into v_res_id;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'date_already_reserved');
    when raise_exception then
      return jsonb_build_object('ok', false, 'error', 'date_blocked');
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

create or replace function public.deny_booking(p_enquiry_id uuid, p_admin_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.booking_enquiries;
begin
  if not private.is_admin(p_admin_id) then
    return jsonb_build_object('ok', false, 'error', 'not_authorized');
  end if;

  select * into v from public.booking_enquiries where id = p_enquiry_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'enquiry_not_found');
  end if;

  if v.status <> 'pending' then
    return jsonb_build_object('ok', false, 'error', 'enquiry_not_pending', 'status', v.status);
  end if;

  update public.booking_enquiries
     set status = 'denied', denied_at = now(), denied_by = p_admin_id
   where id = v.id;

  insert into public.booking_audit_log
    (enquiry_id, admin_user_id, action, old_status, new_status, metadata)
  values (v.id, p_admin_id, 'denied', v.status, 'denied',
          jsonb_build_object('event_date', v.event_date));

  return jsonb_build_object('ok', true, 'enquiry_id', v.id);
end;
$$;

create or replace function public.cancel_booking(p_enquiry_id uuid, p_admin_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.booking_enquiries;
  v_released int := 0;
begin
  if not private.is_admin(p_admin_id) then
    return jsonb_build_object('ok', false, 'error', 'not_authorized');
  end if;

  select * into v from public.booking_enquiries where id = p_enquiry_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'enquiry_not_found');
  end if;
  perform pg_advisory_xact_lock(7801, v.event_date - date '2000-01-01');
  select * into v from public.booking_enquiries where id = p_enquiry_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'enquiry_not_found');
  end if;

  if v.status <> 'approved' then
    return jsonb_build_object('ok', false, 'error', 'enquiry_not_approved', 'status', v.status);
  end if;

  update public.booking_reservations
     set active = false, released_at = now(), released_by = p_admin_id
   where enquiry_id = v.id and active;
  get diagnostics v_released = row_count;

  update public.booking_enquiries
     set status = 'cancelled', cancelled_at = now(), cancelled_by = p_admin_id
   where id = v.id;

  insert into public.booking_audit_log
    (enquiry_id, admin_user_id, action, old_status, new_status, metadata)
  values (v.id, p_admin_id, 'cancelled', v.status, 'cancelled',
          jsonb_build_object('event_date', v.event_date, 'reservations_released', v_released));

  return jsonb_build_object('ok', true, 'enquiry_id', v.id, 'released', v_released);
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
  if not private.is_admin(p_admin_id) then
    return jsonb_build_object('ok', false, 'error', 'not_authorized');
  end if;

  if p_date is null or p_date < v_today then
    return jsonb_build_object('ok', false, 'error', 'date_in_past');
  end if;

  perform pg_advisory_xact_lock(7801, p_date - date '2000-01-01');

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
    when raise_exception then
      return jsonb_build_object('ok', false, 'error', 'date_reserved');
  end;

  insert into public.booking_audit_log (admin_user_id, action, metadata)
  values (p_admin_id, 'date_blocked',
          jsonb_build_object('blocked_date', p_date, 'block_id', v_id, 'reason', p_reason));

  return jsonb_build_object('ok', true, 'block_id', v_id, 'blocked_date', p_date);
end;
$$;

create or replace function public.unblock_date(p_date date, p_admin_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int := 0;
begin
  if not private.is_admin(p_admin_id) then
    return jsonb_build_object('ok', false, 'error', 'not_authorized');
  end if;

  perform pg_advisory_xact_lock(7801, p_date - date '2000-01-01');

  update public.calendar_blocks
     set active = false, removed_at = now(), removed_by = p_admin_id
   where blocked_date = p_date and active;
  get diagnostics v_count = row_count;

  if v_count = 0 then
    return jsonb_build_object('ok', false, 'error', 'not_blocked');
  end if;

  insert into public.booking_audit_log (admin_user_id, action, metadata)
  values (p_admin_id, 'date_unblocked', jsonb_build_object('blocked_date', p_date));

  -- A date that also carries an active reservation stays booked, not available.
  return jsonb_build_object(
    'ok', true,
    'blocked_date', p_date,
    'still_reserved', exists (select 1 from public.booking_reservations r
                              where r.reserved_date = p_date and r.active)
  );
end;
$$;
