-- Lets the owner put a job on hold while it is still waiting for the employee to accept it (status 'assigned'),
-- not only once it is under way - a job that has been given out but must not be started yet (the customer asked to
-- wait, the part has not come). Same function as 0132, one wider rule. Safe to run more than once.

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
  if req.status not in ('assigned', 'in_progress') then
    raise exception 'Only a job that is given to someone, or under way, can be put on hold';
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

revoke all on function owner_hold_job(uuid, text) from public, anon;
grant execute on function owner_hold_job(uuid, text) to authenticated;
