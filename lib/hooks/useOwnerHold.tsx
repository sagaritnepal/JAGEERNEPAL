// lib/hooks/useOwnerHold.tsx
import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { HoldRequestModal } from '../components/HoldRequestModal';
import { ownerHoldJob, ownerResumeJob } from './useJobHold';
import { withdrawJobOffer } from './useJobOffers';
import { getErrorMessage, showAlert } from '../utils/alert';
import type { ServiceRequest } from '../../types/database.types';

/** The owner's own Hold / Resume for a job under way (migration 0132): used for work the owner started for an
 * employee, who may never open the app to ask. Hold asks for an optional reason; Resume is one tap. */
export function useOwnerHold(userId: string | undefined) {
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<ServiceRequest | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const mine = (r: Pick<ServiceRequest, 'reseller_id'>) => !!userId && r.reseller_id === userId;
  const canHold = (r: Pick<ServiceRequest, 'status' | 'hold_status' | 'reseller_id'>) =>
    mine(r) && (r.status === 'in_progress' || r.status === 'assigned') && r.hold_status === 'none';
  const canResume = (r: Pick<ServiceRequest, 'status' | 'hold_status' | 'reseller_id'>) =>
    mine(r) && (r.status === 'in_progress' || r.status === 'assigned') && r.hold_status === 'on_hold';

  /** A job offered to someone who has not answered: the owner can take it back, e.g. given by mistake. */
  const canTakeBack = (r: Pick<ServiceRequest, 'status' | 'technician_id' | 'reseller_id'>) =>
    mine(r) && r.status === 'assigned' && !!r.technician_id;

  function confirmTakeBack(request: Pick<ServiceRequest, 'id'>, who: string) {
    showAlert(
      'Take this job back?',
      `${who} has not accepted it yet. The job comes back to you, with nobody on it, so you can give it to someone else.`,
      [
        { text: 'Keep it with them', style: 'cancel' },
        {
          text: 'Take it back',
          style: 'destructive',
          onPress: async () => {
            setBusyId(request.id);
            try {
              await withdrawJobOffer(request.id);
              refresh();
            } catch (err) {
              showAlert('Could not take it back', getErrorMessage(err));
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  }

  const refresh = () => {
    for (const key of ['service_requests', 'job_cards']) queryClient.invalidateQueries({ queryKey: [key] });
  };

  async function hold(note: string) {
    if (!target) return;
    setBusyId(target.id);
    try {
      await ownerHoldJob(target.id, note);
      setTarget(null);
      refresh();
    } catch (err) {
      showAlert('Could not put the job on hold', getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function resume(request: Pick<ServiceRequest, 'id'>) {
    setBusyId(request.id);
    try {
      await ownerResumeJob(request.id);
      refresh();
    } catch (err) {
      showAlert('Could not resume the job', getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  const modal: ReactNode = (
    <HoldRequestModal
      visible={!!target}
      submitting={!!target && busyId === target.id}
      onSubmit={hold}
      onClose={() => setTarget(null)}
      title="Put this job on hold"
      description="The work stops here until you resume it. Add a reason if you like - the team can see it."
      submitLabel="Put on hold"
      noteRequired={false}
    />
  );

  return { canHold, canResume, canTakeBack, takeBack: confirmTakeBack, openHold: (r: ServiceRequest) => setTarget(r), resume, busyId, modal };
}
