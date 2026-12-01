alter table public.booking_enquiries
  drop constraint if exists booking_enquiries_event_type_check;

alter table public.booking_enquiries
  add constraint booking_enquiries_event_type_check
  check (event_type = any (array[
    'Weddings'::text, 'Corporate Events'::text, 'Private Parties'::text,
    'Birthdays'::text, 'Anniversaries'::text, 'Housewarming Ceremonies'::text,
    'Clubs'::text, 'Cultural Events'::text, 'Garba Night'::text,
    'Special Celebrations'::text
  ]));
