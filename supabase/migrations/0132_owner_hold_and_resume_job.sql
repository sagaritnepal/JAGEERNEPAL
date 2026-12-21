-- The owner puts a job on hold, and takes it off hold, themselves.
--
-- Until now only the technician could pause a job (request_job_hold -> the owner approves -> the technician
-- resumes). That does not fit the owner starting a job FOR an employee (0130): the employee may never open
-- the app, so nobody could pause the job. These two let the owner (or their supervisor, or an admin) do it.
--
--   owner_hold_job(request, note)  an in-progress job -> hold_status 'on_hold' straight away, with a note.
--   owner_resume_job(request)      an on-hold job -> back to normal work.
--
-- The columns are the ones 00760_job_hold_requests.sql added, so every screen that already shows a hold
-- (the technician's phone, the job page, the lists) shows this one too. Safe to run more than once.

create or replace function owner_hold_job(p_request_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  req service_requests%rowtype;
begin
  select * into req from service_requests where id = p_request_id for update;
  if not found then
    raise exception 'Job not found';
  end if;
  if not (
    coalesce(req.reseller_id = auth.uid(), false)
    or (req.reseller_id is not null and is_supervisor_for(req.reseller_id))
    or is_admin()
  ) then
    raise exception 'Only the owner of this job can put it on hold';
  end if;
  if req.status <> 'in_progress' then
    raise exception 'Only a job that is in progress can be put on hold';
  end if;
  if req.hold_status = 'on_hold' then
    raise exception 'This job is already on hold';
  end if;

  update service_requests
  set hold_status = 'on_hold',
      hold_note = nullif(btrim(coalesce(p_note, '')), ''),
      hold_requested_at = now(),
      hold_resolved_at = null
  where id = p_request_id;
end;
$$;

create or replace function owner_resume_job(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  req service_requests%rowtype;
begin
  select * into req from service_requests where id = p_request_id for update;
  if not found then
    raise exception 'Job not found';
  end if;
  if not (
    coalesce(req.reseller_id = auth.uid(), false)
    or (req.reseller_id is not null and is_supervisor_for(req.reseller_id))
    or is_admin()
  ) then
    raise exception 'Only the owner of this job can take it off hold';
  end if;
  if req.hold_status <> 'on_hold' then
    raise exception 'This job is not on hold';
  end if;

  update service_requests set hold_status = 'none', hold_resolved_at = now() where id = p_request_id;
end;
$$;

revoke all on function owner_hold_job(uuid, text) from public, anon;
revoke all on function owner_resume_job(uuid) from public, anon;
grant execute on function owner_hold_job(uuid, text) to authenticated;
grant execute on function owner_resume_job(uuid) to authenticated;
