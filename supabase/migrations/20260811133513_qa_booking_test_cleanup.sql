-- Historical targeted QA fixture cleanup. The predicates below identify the fixture.

delete from public.booking_audit_log
where enquiry_id = 'c598de52-faf7-4742-a173-4f34f7ba1c08'::uuid;

delete from public.booking_enquiries
where id = 'c598de52-faf7-4742-a173-4f34f7ba1c08'::uuid
  and name = 'Website QA Test'
  and status = 'pending';
