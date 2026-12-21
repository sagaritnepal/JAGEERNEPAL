// lib/hooks/useStartJobForEmployee.ts
import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { acceptJobForEmployee } from './useJobOffers';
import { getErrorMessage, showAlert } from '../utils/alert';
import type { Profile, ServiceRequest } from '../../types/database.types';

/** "Start it for them": a job the owner gave to one of their own employees sits on "Waiting for them to
 * accept" until the employee taps Accept on their phone. This lets the owner accept on their behalf, so the
 * work does not stay stuck. Only for the owner's own team - an outside technician must answer themselves
 * (the server checks the same: accept_job_for_employee, migration 0130).
 * `employees` is the owner's team, as useMyEmployees gives it. */
export function useStartJobForEmployee(employees: { profile: Pick<Profile, 'id'> }[] | undefined) {
  const queryClient = useQueryClient();
  const [startingId, setStartingId] = useState<string | null>(null);
  const employeeIds = useMemo(() => new Set((employees ?? []).map((e) => e.profile.id)), [employees]);

  const canStart = (request: Pick<ServiceRequest, 'status' | 'technician_id' | 'hold_status'>) =>
    request.status === 'assigned' && request.hold_status !== 'on_hold' && !!request.technician_id && employeeIds.has(request.technician_id);

  function confirmStart(request: Pick<ServiceRequest, 'id'>, employeeName: string) {
    showAlert(
      `Start this job for ${employeeName}?`,
      'Use this when they have not answered on their phone. The job starts now, as if they had tapped Accept, and shows on their phone as work in progress.',
      [
        { text: 'Not now', style: 'cancel' },
        {
          text: 'Start the job',
          onPress: async () => {
            setStartingId(request.id);
            try {
              await acceptJobForEmployee(request.id);
              for (const key of ['service_requests', 'job_cards']) queryClient.invalidateQueries({ queryKey: [key] });
            } catch (err) {
              showAlert('Could not start the job', getErrorMessage(err));
            } finally {
              setStartingId(null);
            }
          },
        },
      ]
    );
  }

  return { canStart, confirmStart, startingId };
}
