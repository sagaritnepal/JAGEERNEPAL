-- "Mark as done" now asks for the chalan and a comment, in one pop-up, and saves them together with the
-- completion (the owner's side of what a technician does on the job page).
--
-- mark_job_done() (0111) takes three more, all optional:
--   p_comment      - a note about the finished work, kept on the job card (job_cards.notes) and shown on the job;
--   p_chalan_no    - the number on the chalan slip, saved on the job (service_requests.chalan_no);
--   p_chalan_urls  - photos of the chalan already uploaded to the request-photos bucket, added to the job's
--                    chalan_urls.
-- Nothing else changes: who may use it, which jobs, the technician name, the job card finish time, the
-- ledger and reward triggers. Saving the chalan in the same transaction means a job is never left
-- "complete" with the chalan the owner typed lost.
--
-- Run once, in the Supabase SQL Editor. Safe to run more than once.

drop function if exists mark_job_done(uuid, text);

create or replace function mark_job_done(
  p_request_id uuid,
  p_technician_name text default null,
  p_comment text default null,
  p_chalan_no text default null,
  p_chalan_urls text[] default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  req service_requests%rowtype;
  card_id uuid;
  customer uuid;
  tech_name text := nullif(trim(p_technician_name), '');
  note text := nullif(trim(p_comment), '');
  chalan text := nullif(trim(p_chalan_no), '');
begin
  select * into req from service_requests where id = p_request_id for update;
  if not found then
    raise exception 'Job not found';
  end if;

  -- coalesce: a job with no reseller makes the comparison NULL, which must read as "no".
  if not (
    coalesce(req.reseller_id = auth.uid(), false)
    or (req.reseller_id is not null and is_supervisor_for(req.reseller_id))
    or is_admin()
  ) then
    raise exception 'Only the reseller who owns this job can mark it as done';
  end if;

  if req.status = 'resolved' then
    raise exception 'This job is already complete';
  end if;
  if req.status = 'cancelled' then
    raise exception 'This job was cancelled, so it cannot be marked as done';
  end if;
  if req.status not in ('pending', 'approved', 'assigned', 'in_progress')
     or (req.status = 'pending' and req.origin <> 'reseller') then
    raise exception 'This request is still waiting for the customer''s answer, so it cannot be marked as done yet';
  end if;

  if req.technician_id is null and tech_name is null then
    raise exception 'Enter who did this job before marking it as done';
  end if;

  -- The job card keeps when the work ended (and who it belonged to), and the owner's comment.
  select id into card_id from job_cards where service_request_id = p_request_id order by created_at limit 1;
  if card_id is not null then
    update job_cards
    set completed_at = coalesce(completed_at, now()),
        notes = coalesce(note, notes)
    where id = card_id;
  else
    insert into job_cards (service_request_id, technician_id, completed_at, notes)
    values (p_request_id, coalesce(req.technician_id, req.reseller_id), now(), note);
  end if;

  update service_requests
  set status = 'resolved',
      completed_by_name = coalesce(tech_name, completed_by_name),
      chalan_no = coalesce(chalan, chalan_no),
      chalan_urls = case
        when p_chalan_urls is not null and cardinality(p_chalan_urls) > 0
          then coalesce(chalan_urls, '{}') || p_chalan_urls
        else chalan_urls
      end
  where id = p_request_id;

  -- The customer is told by the notification trigger when the job was in progress; for a job that
  -- never reached that stage it is told here.
  customer := case when req.origin = 'app' and req.client_id is distinct from req.reseller_id then req.client_id end;
  if customer is not null and req.status <> 'in_progress' then
    perform add_notification(customer, 'job_completed', p_request_id, auth.uid(),
      'Your job is complete', coalesce(req.issue_type, 'a job'));
  end if;
end;
$$;

revoke all on function mark_job_done(uuid, text, text, text, text[]) from public, anon;
grant execute on function mark_job_done(uuid, text, text, text, text[]) to authenticated;

notify pgrst, 'reload schema';
