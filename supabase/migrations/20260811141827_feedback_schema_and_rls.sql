-- Aniket Patel & Band - visitor feedback
-- Project: ynhjbeuwfbdsrmzbpeiy
--
-- Security model is a copy of the booking tables:
--   * anon          -> no privileges on this table at all. Public submissions arrive
--                      through the `create-feedback` Edge Function (service_role).
--   * authenticated -> SELECT only, narrowed by RLS to active admins.
--   * moderation    -> SECURITY DEFINER RPC, callable only by service_role, after the
--                      Edge Function has verified the JWT and admin_users membership.
--
-- Nothing here grants any public read path. Feedback is NOT published anywhere until
-- an admin approves it, and email/phone are never exposed to anonymous visitors.

create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  phone text,
  event_type text,
  rating smallint not null,
  message text not null,
  status text not null default 'pending',
  source text not null default 'website',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete set null,
  constraint feedback_status_check check (status in ('pending', 'approved', 'rejected')),
  constraint feedback_rating_check check (rating between 1 and 5),
  constraint feedback_name_len_check check (char_length(name) between 2 and 120),
  constraint feedback_message_len_check check (char_length(message) between 1 and 1200),
  constraint feedback_email_len_check check (email is null or char_length(email) <= 254),
  constraint feedback_email_format_check
    check (email is null or email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[A-Za-z]{2,}$'),
  constraint feedback_phone_len_check check (phone is null or char_length(phone) between 6 and 32),
  constraint feedback_event_type_check check (event_type is null or event_type in (
    'Weddings', 'Corporate Events', 'Private Parties', 'Birthdays', 'Anniversaries',
    'Housewarming Ceremonies', 'Clubs', 'Cultural Events', 'Special Celebrations', 'Other')),
  constraint feedback_source_check check (source in ('website', 'admin'))
);

comment on table public.feedback is 'Visitor feedback submitted from the public website. Contains optional PII (email, phone) - never exposed to anonymous users. Requires moderation before it may be shown publicly.';

create index if not exists feedback_status_created_idx on public.feedback (status, created_at desc);
create index if not exists feedback_created_idx on public.feedback (created_at desc);
create index if not exists feedback_reviewed_by_idx on public.feedback (reviewed_by);

drop trigger if exists feedback_touch_updated_at on public.feedback;
create trigger feedback_touch_updated_at
  before update on public.feedback
  for each row execute function public.touch_updated_at();

alter table public.feedback enable row level security;
alter table public.feedback force row level security;

-- Hard revoke: anonymous visitors hold no privilege on this table whatsoever.
revoke all on public.feedback from anon;
revoke all on public.feedback from authenticated;
grant select on public.feedback to authenticated;
grant select, insert, update on public.feedback to service_role;

drop policy if exists "admins read feedback" on public.feedback;
create policy "admins read feedback" on public.feedback
  for select to authenticated using (private.is_admin());

-- Moderation. Status is the only mutable field, and only an active admin can move it.
create or replace function public.set_feedback_status(
  p_feedback_id uuid,
  p_status text,
  p_admin_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.feedback%rowtype;
begin
  if not private.is_admin(p_admin_id) then
    return jsonb_build_object('ok', false, 'error', 'not_authorized');
  end if;

  if p_status not in ('pending', 'approved', 'rejected') then
    return jsonb_build_object('ok', false, 'error', 'invalid_status');
  end if;

  select * into v_row from public.feedback where id = p_feedback_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'feedback_not_found');
  end if;

  update public.feedback
     set status = p_status,
         reviewed_at = case when p_status = 'pending' then null else now() end,
         reviewed_by = case when p_status = 'pending' then null else p_admin_id end
   where id = p_feedback_id;

  return jsonb_build_object('ok', true, 'feedback_id', p_feedback_id, 'status', p_status);
end;
$$;

comment on function public.set_feedback_status(uuid, text, uuid) is 'Moderate one feedback row. Callable only by service_role, from the admin-feedback Edge Function, after JWT + admin verification.';

revoke all on function public.set_feedback_status(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.set_feedback_status(uuid, text, uuid) to service_role;
