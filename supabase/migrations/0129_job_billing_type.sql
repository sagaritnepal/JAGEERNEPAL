-- How a job is charged: the customer pays it, it is a warranty repair, or an
-- annual maintenance contract (AMC) covers it. Existing jobs are all 'paid'.
alter table public.service_requests
  add column if not exists billing_type text not null default 'paid'
  check (billing_type in ('paid', 'warranty', 'amc'));

notify pgrst, 'reload schema';
