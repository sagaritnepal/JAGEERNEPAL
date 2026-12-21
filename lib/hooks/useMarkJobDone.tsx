// lib/hooks/useMarkJobDone.tsx
import { useCallback, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '../supabase';
import { useAuthStore } from './useAuth';
import { ChalanThumbnails, useChalanUpload } from '../components/ChalanPhotos';
import { getErrorMessage, showAlert } from '../utils/alert';
import { ticketLabel } from '../utils/ticket';
import type { ServiceRequest } from '../../types/database.types';

export type DoneableRequest = Pick<ServiceRequest, 'id' | 'issue_type' | 'status' | 'technician_id' | 'reseller_id' | 'origin'> & {
  ticket_no?: number | string | null;
};

/** Enough of an employee to list and fill the name from - the same people Assign picks from. */
export type StaffOption = { id: string; name: string | null };

/** True for a job the reseller can mark as done: one that is under way (approved, assigned or in
 * progress), or a walk-in job of their own that was never started. An app request still waiting for
 * the customer's answer is not finished work; a finished or cancelled job has nothing left to mark.
 * The server checks the same - see mark_job_done (migration 0103). */
export function canMarkJobDone(request: Pick<ServiceRequest, 'status' | 'reseller_id' | 'origin'>): boolean {
  if (!request.reseller_id) return false;
  if (request.status === 'pending') return request.origin === 'reseller';
  return request.status === 'approved' || request.status === 'assigned' || request.status === 'in_progress';
}

/** "Mark as done" for a reseller, on any screen: for work that was finished but never completed in the
 * app because the technician does not use it. A job with nobody assigned in the app has nothing on
 * record for who did it, so it first asks for that name (mark_job_done refuses without one - migration
 * 0111) - picked from the reseller's own team if they have one, or typed in for someone without an
 * account; a job already assigned to an app technician skips that. Either way
 * the pop-up also takes the chalan number, photos of the chalan and a comment (all optional), saved with
 * the completion. It completes the job on the server - it moves to Completed, ready to bill. `doingId` is the job being marked, to disable its button.
 * Render `{dialog}` once on the screen, next to wherever `confirmMarkDone` is called from. */
export function useMarkJobDone(): {
  confirmMarkDone: (request: DoneableRequest, team?: StaffOption[]) => void;
  doingId: string | null;
  dialog: ReactNode;
} {
  const queryClient = useQueryClient();
  const [doingId, setDoingId] = useState<string | null>(null);
  const [pending, setPending] = useState<{ request: DoneableRequest; team: StaffOption[] } | null>(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  // What the pop-up collects besides the name: the chalan number, photos of the chalan (uploaded as soon
  // as they are picked) and a comment. All optional; they are saved together with the completion.
  const userId = useAuthStore((state) => state.session?.user.id);
  const [chalanNo, setChalanNo] = useState('');
  const [chalanPhotos, setChalanPhotos] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const chalanUpload = useChalanUpload({
    chalanUrls: chalanPhotos,
    requestId: pending?.request.id ?? 'job',
    userId,
    onUploaded: (urls) => setChalanPhotos(urls),
  });

  const finish = useCallback(
    async (request: DoneableRequest, technicianName: string | null, extras: { comment: string; chalanNo: string; chalanUrls: string[] }) => {
      setDoingId(request.id);
      try {
        const { error } = await (supabase as any).rpc('mark_job_done', {
          p_request_id: request.id,
          p_technician_name: technicianName,
          p_comment: extras.comment.trim() || null,
          p_chalan_no: extras.chalanNo.trim() || null,
          p_chalan_urls: extras.chalanUrls.length > 0 ? extras.chalanUrls : null,
        });
        if (error) throw error;
        for (const key of ['service_requests', 'job_cards', 'customer_ledger_entries', 'reward_point_events', 'profiles']) {
          queryClient.invalidateQueries({ queryKey: [key] });
        }
        setPending(null);
      } catch (err) {
        showAlert('Could not mark the job as done', getErrorMessage(err));
      } finally {
        setDoingId(null);
        setSaving(false);
      }
    },
    [queryClient]
  );

  const confirmMarkDone = useCallback((request: DoneableRequest, team: StaffOption[] = []) => {
    // Always a pop-up: the chalan number, a photo of the chalan and a comment can be added now, and a job
    // with nobody assigned in the app also needs the name of whoever did it.
    setName('');
    setChalanNo('');
    setChalanPhotos([]);
    setComment('');
    setPending({ request, team });
  }, []);

  const needsName = !!pending && !pending.request.technician_id;
  const canSubmit = !!pending && !saving && !chalanUpload.uploading && (!needsName || !!name.trim());
  const submit = () => {
    if (!pending || !canSubmit) return;
    setSaving(true);
    void finish(pending.request, needsName ? name.trim() : null, { comment, chalanNo, chalanUrls: chalanPhotos });
  };

  const dialog = pending ? (
    <Modal visible transparent animationType="fade" onRequestClose={() => setPending(null)}>
      <Pressable className="flex-1 items-center justify-center bg-black/40 px-4" onPress={() => setPending(null)}>
        <Pressable onPress={() => {}} className="w-full max-w-md rounded-xl bg-white p-4" style={{ maxHeight: '92%' }}>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Text className="text-base font-bold text-gray-900">Mark this job as done</Text>
            <Text className="mt-1 text-xs text-gray-500">
              {`${ticketLabel(pending.request.ticket_no) ?? ''} ${pending.request.issue_type}`.trim()} moves to Completed, ready to
              bill.{needsName ? '' : ' The technician will not be asked to complete it.'}
            </Text>

            {needsName && (
              <>
                <Text className="mb-1 mt-4 text-[13px] font-semibold text-gray-800">Who did this job? *</Text>
                {pending.team.length > 0 && (
                  <ScrollView style={{ maxHeight: 130 }} nestedScrollEnabled>
                    {pending.team.map((person) => {
                      const picked = !!name.trim() && name.trim() === (person.name ?? '').trim();
                      return (
                        <Pressable
                          key={person.id}
                          onPress={() => setName(person.name ?? '')}
                          className={`flex-row items-center gap-2.5 rounded-lg px-2 py-2 ${picked ? 'bg-emerald-50' : ''}`}
                        >
                          <View className="items-center justify-center rounded-full bg-blue-600" style={{ width: 28, height: 28 }}>
                            <Text className="text-[11px] font-bold text-white">{(person.name ?? '?').trim().charAt(0).toUpperCase()}</Text>
                          </View>
                          <Text className="flex-1 text-sm font-medium text-gray-800" numberOfLines={1}>
                            {person.name ?? 'Unnamed'}
                          </Text>
                          {picked && <Ionicons name="checkmark-circle" size={18} color="#059669" />}
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                )}
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder={pending.team.length > 0 ? 'Or type a name not on your team' : "Technician's name"}
                  placeholderTextColor="#9CA3AF"
                  editable={!saving}
                  className="mt-2 rounded-lg border border-gray-300 px-3 py-2.5 text-sm text-gray-900"
                />
              </>
            )}

            <Text className="mb-1 mt-4 text-[13px] font-semibold text-gray-800">Chalan</Text>
            <TextInput
              value={chalanNo}
              onChangeText={setChalanNo}
              placeholder="Chalan number (optional)"
              placeholderTextColor="#9CA3AF"
              editable={!saving}
              className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm text-gray-900"
            />
            {chalanPhotos.length > 0 && (
              <View className="mt-2">
                <ChalanThumbnails chalanUrls={chalanPhotos} />
              </View>
            )}
            <Pressable
              onPress={chalanUpload.handleAdd}
              disabled={chalanUpload.uploading || saving}
              accessibilityRole="button"
              className="mt-2 min-h-[44px] flex-row items-center justify-center gap-1.5 self-start rounded-lg border border-blue-600 bg-blue-50 px-3 disabled:opacity-50"
            >
              <Ionicons name={chalanUpload.uploading ? 'hourglass-outline' : 'camera-outline'} size={16} color="#2563EB" />
              <Text className="text-[13px] font-semibold text-blue-700">
                {chalanUpload.uploading ? 'Uploading…' : chalanPhotos.length > 0 ? 'Add another photo' : 'Add chalan photo'}
              </Text>
            </Pressable>

            <Text className="mb-1 mt-4 text-[13px] font-semibold text-gray-800">Comment</Text>
            <TextInput
              value={comment}
              onChangeText={setComment}
              placeholder="Anything to note about the work (optional)"
              placeholderTextColor="#9CA3AF"
              editable={!saving}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm text-gray-900"
              style={{ minHeight: 76 }}
            />

            <View className="mt-4 flex-row justify-end" style={{ gap: 10 }}>
              <Pressable
                onPress={() => setPending(null)}
                disabled={saving}
                className="h-11 items-center justify-center rounded-lg border border-gray-300 px-4 disabled:opacity-50"
              >
                <Text className="text-sm font-semibold text-gray-700">Cancel</Text>
              </Pressable>
              <Pressable
                onPress={submit}
                disabled={!canSubmit}
                className="h-11 items-center justify-center rounded-lg px-5 disabled:opacity-50"
                style={{ backgroundColor: '#0F766E' }}
              >
                <Text className="text-sm font-semibold text-white">{saving ? 'Marking done…' : 'Mark as done'}</Text>
              </Pressable>
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  ) : null;

  return { confirmMarkDone, doingId, dialog };
}
