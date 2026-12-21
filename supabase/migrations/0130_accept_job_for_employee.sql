-- The owner starts a job for one of their own employees who has not answered the offer.
--
-- When an owner gives a job to an employee it goes out as an offer that rings on the employee's phone
-- (assignTechnician -> status 'assigned'), and the work waits until the employee taps Accept. An employee
-- who is not looking at their phone leaves the job stuck on "Waiting for them to accept" - and the owner
-- had no way to move it: only Reassign, Take back or Cancel.
--
-- accept_job_for_employee() is the owner's "Start it for them". It does exactly what the employee's own
-- Accept does (technician_respond_to_job): the job goes to 'in_progress' and the job card is opened in the
-- employee's name, so they carry on from their phone as normal.
--
--   * only the job's owner (or their supervisor, or an admin);
--   * only a job that is waiting for an answer (status 'assigned');
--   * only for an employee on the owner's team (an accepted technician_employment) - an outside technician
--     must answer for themselves;
--   * the one-job-at-a-time rule still applies: an employee already working on another job (not on hold)
--     cannot be started on a second one.
--
-- Run once, in the Supabase SQL Editor. Safe to run more than once.

create or replace function accept_job_for_employee(p_request_id uuid)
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
    raise exception 'Only the owner of this job can start it for an employee';
  end if;

  if req.status <> 'assigned' or req.technician_id is null then
    raise exception 'This job is not waiting for an employee to accept it';
  end if;

  if not exists (
    select 1 from technician_employment te
    where te.technician_id = req.technician_id
      and te.reseller_id = req.reseller_id
      and te.status = 'accepted'
  ) then
    raise exception 'Only your own employees can be started this way - an outside technician has to accept it themselves';
  end if;

  if technician_busy_with_other_job(req.technician_id, p_request_id) then
    raise exception 'That employee is already working on another job - finish it or put it on hold first';
  end if;

  update service_requests set status = 'in_progress' where id = p_request_id;

  if not exists (select 1 from job_cards where service_request_id = p_request_id) then
    insert into job_cards (service_request_id, technician_id, started_at)
    values (p_request_id, req.technician_id, now());
  else
    update job_cards
    set technician_id = req.technician_id
    where service_request_id = p_request_id
      and technician_id is distinct from req.technician_id;
  end if;
end;
$$;

revoke all on function accept_job_for_employee(uuid) from public, anon;
grant execute on function accept_job_for_employee(uuid) to authenticated;

notify pgrst, 'reload schema';
