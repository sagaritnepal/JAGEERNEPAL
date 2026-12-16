// app/(technician)/job/[id].tsx
import { useEffect, useState } from 'react';
import { View, Text, Pressable, TextInput, ScrollView, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { respondToJobOffer, reopenCompletedJob } from '../../../lib/hooks/useJobOffers';
import { requestJobHold, resumeJobHold } from '../../../lib/hooks/useJobHold';
import { useAuthStore } from '../../../lib/hooks/useAuth';
import { useMyEmployment } from '../../../lib/hooks/useTechnicianEmployment';
import { useIsWideWeb } from '../../../lib/hooks/useWideGrid';
import { useSupabaseRow, useSupabaseUpdate, useSupabaseInsert, useSupabaseQuery } from '../../../lib/hooks/useSupabase';
import { RequestDetailsExtras } from '../../../lib/components/RequestDetailsExtras';
import { PersonAvatar } from '../../../lib/components/PersonAvatar';
import { CategoryBadge } from '../../../lib/components/CategoryBadge';
import { ChalanThumbnails, useChalanUpload } from '../../../lib/components/ChalanPhotos';
import { HoldRequestModal } from '../../../lib/components/HoldRequestModal';
import { showAlert, getErrorMessage } from '../../../lib/utils/alert';
import { PaymentStatusSheet, PaymentChip, jobTotal, money as npr } from '../../../lib/components/PaymentStatusSheet';
import { BillItemsTable, type BillItemRow } from '../../../lib/components/finance/BillItemsTable';
import { formatDuration, formatTimestamp } from '../../../lib/utils/duration';
import { formatScheduledWhen } from '../../../lib/utils/scheduledTime';
import { decimalInput } from '../../../lib/utils/number';
import type { RequestStatus } from '../../../types/database.types';
import { BillingTypeBadge } from '../../../lib/components/BillingType';

// Ticks once a minute - jobs run from minutes to days, so second-level
// precision would just cause unnecessary re-renders for no visible benefit.
function useNow(enabled: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [enabled]);
  return now;
}

// An offered job ('assigned') is answered with Accept / Reject instead -
// see handleRespond below.
const NEXT_STATUS: Partial<Record<RequestStatus, RequestStatus>> = {
  in_progress: 'resolved',
};

const STATUS_ACTION_LABEL: Partial<Record<RequestStatus, string>> = {
  in_progress: 'Mark job complete',
};

// The four stages of a job as the technician lives them: they accept an
// offer, work on it, mark it complete, and it closes once the reseller has
// collected the money. Shown as a strip so it's always obvious which one
// the job is in - accepting a job starts the work, it does not finish it.
const STAGES = ['Accepted', 'Work in progress', 'Completed', 'Paid'] as const;

function currentStageIndex(status: RequestStatus, paid: boolean): number {
  if (paid) return 3;
  if (status === 'resolved') return 2;
  if (status === 'in_progress') return 1;
  return 0;
}

function StageStrip({ status, paid, footer }: { status: RequestStatus; paid: boolean; footer?: React.ReactNode }) {
  const current = currentStageIndex(status, paid);
  return (
    <View className="mb-4 rounded-xl bg-white p-4">
      <Text className="mb-3 text-sm capitalize tracking-wide text-gray-400">Progress</Text>
      <View className="flex-row" style={{ gap: 6 }}>
        {STAGES.map((label, i) => {
          const done = i < current;
          const now = i === current;
          const color = done ? '#16A34A' : now ? '#2563EB' : '#D1D5DB';
          return (
            <View key={label} className="flex-1" style={{ gap: 6 }}>
              <View style={{ height: 4, borderRadius: 2, backgroundColor: color }} />
              <View className="flex-row items-center" style={{ gap: 3 }}>
                {done && <Ionicons name="checkmark-circle" size={12} color={color} />}
                <Text
                  className={`text-[11px] ${now ? 'font-bold' : 'font-medium'}`}
                  style={{ color: done ? '#15803D' : now ? '#1D4ED8' : '#9CA3AF' }}
                  numberOfLines={2}
                >
                  {label}
                </Text>
              </View>
            </View>
          );
        })}
      </View>
      {footer && <View className="mt-3 border-t border-gray-100 pt-3">{footer}</View>}
    </View>
  );
}

/** One row of the Progress card's date timeline (Created / Appointment / Accepted / Completed) - an
 * icon chip, its content, and an optional trailing value (the live elapsed badge). */
function TimelineRow({
  icon,
  children,
  trailing,
  alignTop,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  children: React.ReactNode;
  trailing?: React.ReactNode;
  alignTop?: boolean;
}) {
  return (
    <View className={`flex-row gap-2.5 ${alignTop ? 'items-start' : 'items-center'}`}>
      <View className="h-7 w-7 items-center justify-center rounded-full bg-gray-100">
        <Ionicons name={icon} size={14} color="#6B7280" />
      </View>
      <View className="flex-1">{children}</View>
      {trailing}
    </View>
  );
}

interface PartRow {
  name: string;
  quantity: string;
  cost: string;
}

export default function JobCardScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // Hidden tab screens stay mounted between visits, so opening another
  // record reused this one's component state (typed quote/remark/price, a
  // "thanks for rating" flag, an open edit form...). Keying on the id gives
  // every record its own fresh state.
  return <JobCard key={id} id={id} />;
}

function JobCard({ id }: { id: string }) {
  const userId = useAuthStore((state) => state.session?.user.id);
  const isStaff = useMyEmployment(userId).current?.status === 'accepted';
  const { data: request, isLoading, isError } = useSupabaseRow('service_requests', id);
  const { data: jobCards } = useSupabaseQuery('job_cards', {
    filters: id ? { service_request_id: id } : {},
    enabled: !!id,
  });
  const jobCard = jobCards?.[0] ?? null;
  // The reseller's own product catalog, so a part typed here can be picked from real stock (name and
  // price together) instead of typed blind and never matching what Finance later bills against.
  const { data: resellerProducts } = useSupabaseQuery('products', {
    filters: request?.reseller_id ? { seller_id: request.reseller_id, seller_role: 'reseller' } : {},
    enabled: !!request?.reseller_id,
  });
  const hasAccepted = !!request && request.status !== 'assigned';
  const { data: customer } = useSupabaseRow('profiles', hasAccepted ? request?.client_id : undefined);
  const { data: reseller } = useSupabaseRow('profiles', hasAccepted ? request?.reseller_id ?? undefined : undefined);

  const updateRequest = useSupabaseUpdate('service_requests');
  const insertJobCard = useSupabaseInsert('job_cards');
  const updateJobCard = useSupabaseUpdate('job_cards');

  // Empty (with a "0" placeholder) rather than a pre-filled "0", which
  // turned typing 500 into "0500".
  const [parts, setParts] = useState<PartRow[]>([{ name: '', quantity: '1', cost: '' }]);
  const [laborCost, setLaborCost] = useState('');
  // The number on the chalan slip: with its photo, it is needed before the job can be marked complete.
  const [chalanNo, setChalanNo] = useState('');
  const [answering, setAnswering] = useState<'accept' | 'reject' | 'reopen' | null>(null);
  const [showPayment, setShowPayment] = useState(false);
  const [showHoldModal, setShowHoldModal] = useState(false);
  const [holdSubmitting, setHoldSubmitting] = useState(false);
  const [resuming, setResuming] = useState(false);
  const wide = useIsWideWeb();
  const queryClient = useQueryClient();
  const now = useNow(request?.status === 'in_progress' && !!jobCard?.started_at);

  useEffect(() => {
    setChalanNo(request?.chalan_no ?? '');
  }, [request?.chalan_no]);

  // Lifted out of ChalanPhotos so the Chalan card can put its own button on the same line as the
  // number field - the upload flow (camera/gallery, resize, save) is unchanged either way.
  const chalanUpload = useChalanUpload({
    chalanUrls: request?.chalan_urls ?? [],
    requestId: request?.id ?? '',
    userId,
    onUploaded: (urls) => updateRequest.mutateAsync({ id: (request as { id: string }).id, values: { chalan_urls: urls } }),
  });

  // Start the form from what's already on the job card, so re-completing a
  // reopened job doesn't overwrite the recorded parts and labor with blanks.
  // Re-runs when the status changes (resolved -> in_progress on reopen).
  useEffect(() => {
    if (!jobCard || request?.status !== 'in_progress') return;
    // Nothing recorded on the job card yet: start from the product(s) and service charge the reseller
    // set on the job (migration 0115), so the technician confirms them instead of working them out.
    const savedParts = jobCard.parts_used ?? [];
    const startParts = savedParts.length > 0 ? savedParts : (request.job_products ?? []);
    setParts(
      startParts.length > 0
        ? startParts.map((p) => ({ name: p.name, quantity: String(p.quantity), cost: String(p.cost) }))
        : [{ name: '', quantity: '1', cost: '' }]
    );
    const plannedCharge = Number(request.service_charge ?? 0);
    setLaborCost(
      Number(jobCard.labor_cost) > 0 ? String(jobCard.labor_cost) : plannedCharge > 0 ? String(plannedCharge) : ''
    );
  }, [jobCard?.id, jobCard?.updated_at, request?.status]);

  if (!isLoading && (isError || !request)) {
    // A withdrawn offer (or a job handed to someone else) is no longer
    // readable by this technician.
    return (
      <View className="flex-1 items-center justify-center bg-gray-50 px-6">
        <Text className="text-center text-gray-500">This job is no longer available to you.</Text>
        <Pressable onPress={() => router.replace('/(technician)/dashboard')} className="mt-4">
          <Text className="font-semibold text-orange-600">Back to dashboard</Text>
        </Pressable>
      </View>
    );
  }

  if (isLoading || !request) {
    return (
      <View className="flex-1 items-center justify-center bg-gray-50">
        <Text className="text-gray-500">Loading…</Text>
      </View>
    );
  }

  const nextStatus = NEXT_STATUS[request.status];

  // BillItemsTable (the same table a Sale bill uses) works in its own row shape - description/qty/rate -
  // so parts/BillItemRow are translated at the boundary; what's saved on the job card stays
  // name/quantity/cost, unchanged for every job already recorded this way.
  function updateBillRow(index: number, row: BillItemRow) {
    setParts((prev) => prev.map((p, i) => (i === index ? { name: row.description, quantity: row.qty, cost: row.rate } : p)));
  }

  function addPart() {
    setParts((prev) => [...prev, { name: '', quantity: '1', cost: '' }]);
  }

  function removePart(index: number) {
    setParts((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleRespond(accept: boolean) {
    if (!request) return;
    setAnswering(accept ? 'accept' : 'reject');
    try {
      await respondToJobOffer(request.id, accept);
      await queryClient.invalidateQueries({ queryKey: ['service_requests'] });
      await queryClient.invalidateQueries({ queryKey: ['job_cards'] });
      if (!accept) router.replace('/(technician)/dashboard');
    } catch (err) {
      showAlert(accept ? 'Could not accept' : 'Could not reject', getErrorMessage(err));
    } finally {
      setAnswering(null);
    }
  }

  function confirmReject() {
    showAlert('Reject this job?', 'It goes back to the reseller so they can offer it to someone else.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Reject', style: 'destructive', onPress: () => handleRespond(false) },
    ]);
  }

  function confirmReopen() {
    if (!request) return;
    showAlert(
      'Mark as not complete?',
      'The job goes back to in progress so you can finish it properly. You can mark it resolved again later.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark not complete',
          onPress: async () => {
            setAnswering('reopen');
            try {
              await reopenCompletedJob(request.id);
              await queryClient.invalidateQueries({ queryKey: ['service_requests'] });
              await queryClient.invalidateQueries({ queryKey: ['job_cards'] });
            } catch (err) {
              showAlert('Could not change', getErrorMessage(err));
            } finally {
              setAnswering(null);
            }
          },
        },
      ]
    );
  }

  async function handleRequestHold(note: string) {
    if (!request || !note.trim()) return;
    setHoldSubmitting(true);
    try {
      await requestJobHold(request.id, note.trim());
      await queryClient.invalidateQueries({ queryKey: ['service_requests'] });
      setShowHoldModal(false);
    } catch (err) {
      showAlert('Could not request hold', getErrorMessage(err));
    } finally {
      setHoldSubmitting(false);
    }
  }

  async function handleResume() {
    if (!request) return;
    setResuming(true);
    try {
      await resumeJobHold(request.id);
      await queryClient.invalidateQueries({ queryKey: ['service_requests'] });
    } catch (err) {
      showAlert('Could not resume', getErrorMessage(err));
    } finally {
      setResuming(false);
    }
  }

  // Saved as soon as the field is left, not only when the job is completed, so the reseller sees the
  // number (and the photo) as soon as it is written.
  async function saveChalanNo() {
    if (!request || request.status !== 'in_progress') return;
    const value = chalanNo.trim();
    if (!value || value === (request.chalan_no ?? '').trim()) return;
    try {
      await updateRequest.mutateAsync({ id: request.id, values: { chalan_no: value } });
    } catch (err) {
      showAlert('Could not save the chalan number', getErrorMessage(err));
    }
  }

  async function handleAdvance() {
    if (!userId || !nextStatus || !request) return;
    // The chalan comes first: its number and a photo of the slip, before the job can be completed.
    if (request.status === 'in_progress') {
      const missing = [
        !chalanNo.trim() && 'the chalan number',
        (request.chalan_urls?.length ?? 0) === 0 && 'a photo of the chalan',
      ].filter(Boolean);
      if (missing.length > 0) {
        showAlert('Add the chalan first', `Before this job can be marked complete, add ${missing.join(' and ')}.`);
        return;
      }
    }
    try {
      if (request.status === 'in_progress') {
        const validParts = parts
          .filter((p) => p.name.trim())
          .map((p) => ({ name: p.name.trim(), quantity: Number(p.quantity) || 0, cost: Number(p.cost) || 0 }));
        const partsCost = validParts.reduce((sum, p) => sum + p.quantity * p.cost, 0);
        const values = {
          parts_used: validParts,
          labor_cost: Number(laborCost) || 0,
          parts_cost: partsCost,
          completed_at: new Date().toISOString(),
        };

        if (jobCard) {
          await updateJobCard.mutateAsync({ id: jobCard.id, values });
        } else {
          // No job card was opened (e.g. older data) - create one now.
          await insertJobCard.mutateAsync({ service_request_id: request.id, technician_id: userId, ...values });
        }
      }

      await updateRequest.mutateAsync({
        id: request.id,
        values: { status: nextStatus, ...(request.status === 'in_progress' ? { chalan_no: chalanNo.trim() } : null) },
      });
    } catch (err) {
      showAlert('Could not update job', getErrorMessage(err));
    }
  }

  const isSaving = updateRequest.isPending || insertJobCard.isPending || updateJobCard.isPending;

  const resellerName = reseller?.full_name;
  const resellerPhone = reseller?.phone;
  const hasResellerContact = hasAccepted && !!(resellerName || resellerPhone);
  const paymentTotal = jobTotal(
    request,
    jobCard ? Number(jobCard.labor_cost ?? 0) + Number(jobCard.parts_cost ?? 0) : null
  );

  // Each part of the page is built once, so the phone layout (one stack, in this
  // order) and the wide web layout (the job details beside the actions and the
  // money) show exactly the same things.
  const heading = (
    <>
      <Text className="mb-1 text-xs text-gray-400">Job #{request.id.slice(0, 8).toUpperCase()}</Text>
      <View className="mb-4 flex-row items-center gap-3">
        <CategoryBadge category={request.issue_type} />
        <Text className="flex-1 text-2xl font-bold text-gray-900">{request.issue_type}</Text>
      </View>
      {!!request.billing_type && request.billing_type !== 'paid' && (
        <View className="mb-3">
          <BillingTypeBadge type={request.billing_type} />
        </View>
      )}
      <Text className="mb-6 text-gray-600">{request.description}</Text>
    </>
  );

  // The Appointment card folded into Progress, as one timeline of dates: when the job was created,
  // when/where the visit is scheduled, when it was accepted, and (once it happens) when it was
  // completed - each a plain icon row, so this reads as one list instead of a schedule block plus a
  // separately-styled "Accepted" callout.
  const hasSchedule = !!(request.scheduled_date || request.scheduled_time);
  const hasLocation = !!(
    request.location_data?.address ||
    (request.location_data?.latitude != null && request.location_data?.longitude != null)
  );

  const progressFooter = hasAccepted ? (
    <View style={{ gap: 10 }}>
      <TimelineRow icon="add-circle-outline">
        <Text className="text-sm text-gray-700">
          <Text className="font-semibold text-gray-900">Created: </Text>
          {formatTimestamp(request.created_at)}
        </Text>
      </TimelineRow>

      {hasSchedule && (
        <TimelineRow icon="time-outline">
          <Text className="text-sm font-semibold text-gray-900">
            {formatScheduledWhen(request.scheduled_date, request.scheduled_time)}
          </Text>
        </TimelineRow>
      )}

      {hasLocation && (
        <TimelineRow icon="location-outline" alignTop>
          <>
            {!!request.location_data?.address && (
              <Text className="text-sm text-gray-700">{request.location_data.address}</Text>
            )}
            {request.location_data?.latitude != null && request.location_data?.longitude != null && (
              <Pressable
                onPress={() =>
                  Linking.openURL(`https://www.google.com/maps?q=${request.location_data!.latitude},${request.location_data!.longitude}`)
                }
                className="mt-1.5 flex-row items-center self-start"
                style={{ gap: 4 }}
              >
                <Text className="text-xs font-bold text-blue-600">View on Google Maps</Text>
                <Ionicons name="arrow-forward" size={11} color="#2563EB" />
              </Pressable>
            )}
          </>
        </TimelineRow>
      )}

      {!!jobCard?.started_at && (
        <TimelineRow
          icon="checkmark-circle-outline"
          trailing={
            request.status === 'in_progress' ? (
              <Text className="text-xs font-bold text-blue-700">
                {formatDuration(now - new Date(jobCard.started_at).getTime())} elapsed
              </Text>
            ) : undefined
          }
        >
          <Text className="text-sm text-gray-700">
            <Text className="font-semibold text-gray-900">Accepted: </Text>
            {formatTimestamp(jobCard.started_at)}
          </Text>
        </TimelineRow>
      )}

      {!!jobCard?.completed_at && (
        <TimelineRow icon="checkmark-done-circle-outline">
          <Text className="text-sm text-gray-700">
            <Text className="font-semibold text-gray-900">Completed: </Text>
            {formatTimestamp(jobCard.completed_at)}
          </Text>
        </TimelineRow>
      )}

      {request.status === 'in_progress' && request.quoted_price != null && (
        <Text className="text-xs text-gray-500">Quoted price: NPR {Number(request.quoted_price).toLocaleString()}</Text>
      )}
    </View>
  ) : undefined;

  const stageStrip = (
    <>
      <StageStrip status={request.status} paid={request.payment_status === 'paid'} footer={progressFooter} />
    </>
  );

  const paymentChip = (
    <>
      {request.status === 'resolved' && (
        <View className="mb-4 -mt-3 flex-row">
          <PaymentChip request={request} total={paymentTotal} />
        </View>
      )}
      {/* Finished: on to the next one, from the Worksheet. */}
      {request.status === 'resolved' && isStaff && (
        <Pressable
          onPress={() => router.push('/(technician)/worksheet' as never)}
          className="mb-4 h-11 flex-row items-center justify-center gap-2 rounded-xl bg-blue-600"
        >
          <Ionicons name="clipboard-outline" size={17} color="#FFFFFF" />
          <Text className="text-[14px] font-semibold text-white">Choose your next work</Text>
        </Pressable>
      )}
    </>
  );

  const statusCard = (
    <>
      {/* In progress has nothing left to say here - its one fact (accepted time, elapsed) now sits in
          the stage strip's own footer above instead of a second card. */}
      {request.status !== 'in_progress' && (
        <View className="mb-4 rounded-xl bg-white p-4">
          <Text className="text-lg font-semibold text-gray-900">
            {request.status === 'assigned'
              ? 'Offered to you - accept or reject'
              : request.status === 'resolved'
                ? request.payment_status === 'paid'
                  ? 'Completed and paid'
                  : 'Completed - waiting for payment'
                : request.status === 'cancelled'
                  ? 'Cancelled by the reseller - no more work needed'
                  : request.status.replace('_', ' ')}
          </Text>
          {request.status === 'cancelled' && !!request.cancel_reason?.trim() && (
            <View className="mt-3 rounded-lg bg-red-50 p-3">
              <Text className="text-xs text-red-900">
                <Text className="font-semibold">Reason: </Text>
                {request.cancel_reason.trim()}
              </Text>
            </View>
          )}
          {request.status === 'resolved' && jobCard?.completed_at && (
            <View className="mt-3 rounded-lg bg-gray-100 p-3">
              {jobCard.started_at && (
                <Text className="text-xs text-gray-700">
                  <Text className="font-semibold">Accepted at: </Text>
                  {formatTimestamp(jobCard.started_at)}
                </Text>
              )}
              <Text className="mt-1 text-xs text-gray-700">
                <Text className="font-semibold">Completed at: </Text>
                {formatTimestamp(jobCard.completed_at)}
              </Text>
              {jobCard.started_at && (
                <Text className="mt-1 text-xs font-bold text-gray-800">
                  Time elapsed: {formatDuration(new Date(jobCard.completed_at).getTime() - new Date(jobCard.started_at).getTime())}
                </Text>
              )}
            </View>
          )}
          {request.quoted_price != null && (
            <Text className="mt-2 text-sm text-gray-500">
              Quoted price: NPR {Number(request.quoted_price).toLocaleString()}
            </Text>
          )}
        </View>
      )}
    </>
  );

  const holdRequested = (
    <>
      {request.hold_status === 'requested' && (
        <View className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <View className="flex-row items-center gap-2">
            <Ionicons name="pause-circle" size={18} color="#92400E" />
            <Text className="text-sm font-semibold text-amber-900">Hold requested - waiting for the reseller</Text>
          </View>
          {!!request.hold_note && <Text className="mt-2 text-xs italic leading-[17px] text-amber-800">"{request.hold_note}"</Text>}
        </View>
      )}
    </>
  );

  const onHold = (
    <>
      {request.hold_status === 'on_hold' && (
        <View className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4">
          <View className="flex-row items-center gap-2">
            <Ionicons name="pause-circle" size={18} color="#92400E" />
            <Text className="text-sm font-semibold text-amber-900">Job on hold</Text>
          </View>
          {!!request.hold_note && <Text className="mt-2 text-xs italic leading-[17px] text-amber-800">"{request.hold_note}"</Text>}
          <Pressable
            onPress={handleResume}
            disabled={resuming}
            className="mt-3 flex-row items-center justify-center gap-2 rounded-lg bg-amber-600 py-2.5 disabled:opacity-50"
          >
            <Ionicons name="play" size={16} color="#fff" />
            <Text className="text-sm font-semibold text-white">{resuming ? 'Resuming…' : 'Resume work'}</Text>
          </Pressable>
        </View>
      )}
    </>
  );

  const resellerContact = (
    <>
      {hasResellerContact && (
        <View className="mb-4 rounded-xl bg-white p-4">
          <Text className="mb-2 text-sm capitalize tracking-wide text-gray-400">Reseller</Text>
          <View className="flex-row items-center gap-3">
            <PersonAvatar name={resellerName} photoUrl={reseller?.avatar_url} size={40} bg="bg-orange-500" />
            <View className="flex-1">
              {resellerName && <Text className="text-sm font-semibold text-gray-900">{resellerName}</Text>}
              {resellerPhone && <Text className="mt-0.5 text-sm text-gray-500">{resellerPhone}</Text>}
            </View>
          </View>
          {resellerPhone && (
            <View className="mt-3 flex-row gap-2">
              <Pressable
                onPress={() => Linking.openURL(`sms:${resellerPhone}`)}
                className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-teal-50 py-2.5"
              >
                <Ionicons name="chatbubble-outline" size={15} color="#0F766E" />
                <Text className="text-sm font-semibold text-teal-700">Message</Text>
              </Pressable>
              <Pressable
                onPress={() => Linking.openURL(`tel:${resellerPhone}`)}
                className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-orange-50 py-2.5"
              >
                <Ionicons name="call-outline" size={15} color="#1d4ed8" />
                <Text className="text-sm font-semibold text-orange-700">Call Reseller</Text>
              </Pressable>
            </View>
          )}
        </View>
      )}
    </>
  );

  const lockedNote = (
    <>
      {!hasAccepted && (
        <View className="mb-6 flex-row items-center gap-2 rounded-xl border border-dashed border-gray-200 bg-white p-4">
          <Ionicons name="lock-closed-outline" size={16} color="#9CA3AF" />
          <Text className="flex-1 text-xs text-gray-400">
            Reseller and customer contact details unlock once you start this job.
          </Text>
        </View>
      )}
    </>
  );

  const customerName = hasAccepted ? request.customer_name ?? customer?.full_name : undefined;
  const customerPhone = hasAccepted ? request.customer_phone ?? customer?.phone : undefined;
  const hasCustomerContact = hasAccepted && !!(customerName || customerPhone);

  const extras = (
    <>
      <RequestDetailsExtras
        scheduledDate={request.scheduled_date}
        scheduledTime={request.scheduled_time}
        location={request.location_data}
        photoUrls={request.photo_urls}
        customerName={customerName}
        customerPhone={customerPhone}
        contactPersonName={hasAccepted ? request.contact_person_name : undefined}
        contactPersonPhone={hasAccepted ? request.contact_person_phone : undefined}
        hideCustomer
        hideAppointment
      />
    </>
  );

  // Shown beside Reseller instead - the two contact cards sit together now.
  const customerContact = (
    <>
      {hasCustomerContact && (
        <View className="mb-4 rounded-xl bg-white p-4">
          <Text className="mb-2 text-sm capitalize tracking-wide text-gray-400">Customer</Text>
          <View className="flex-row items-center gap-3">
            <PersonAvatar name={customerName} photoUrl={customer?.avatar_url} size={40} bg="bg-blue-600" />
            <View className="flex-1">
              {customerName && <Text className="text-sm font-semibold text-gray-900">{customerName}</Text>}
              {customerPhone && <Text className="mt-0.5 text-sm text-gray-500">{customerPhone}</Text>}
            </View>
          </View>
          {customerPhone && (
            <View className="mt-3 flex-row gap-2">
              <Pressable
                onPress={() => Linking.openURL(`sms:${customerPhone}`)}
                className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-teal-50 py-2.5"
              >
                <Ionicons name="chatbubble-outline" size={15} color="#0F766E" />
                <Text className="text-sm font-semibold text-teal-700">Message</Text>
              </Pressable>
              <Pressable
                onPress={() => Linking.openURL(`tel:${customerPhone}`)}
                className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-orange-50 py-2.5"
              >
                <Ionicons name="call-outline" size={15} color="#1d4ed8" />
                <Text className="text-sm font-semibold text-orange-700">Call Customer</Text>
              </Pressable>
            </View>
          )}
        </View>
      )}
    </>
  );

  const remark = (
    <>
      {request.remark && (
        <View className="mb-4 rounded-xl bg-white p-4">
          <Text className="mb-2 text-sm capitalize tracking-wide text-gray-400">Remark</Text>
          <Text className="text-sm text-gray-700">{request.remark}</Text>
        </View>
      )}
    </>
  );

  const chalan = (
    <>
      {hasAccepted && (
        <View className="mb-4 rounded-2xl border border-gray-200 bg-white p-4">
          <View className="flex-row items-center" style={{ gap: 10 }}>
            <View className="h-8 w-8 items-center justify-center rounded-full bg-blue-50">
              <Ionicons name="document-attach-outline" size={16} color="#2563EB" />
            </View>
            <Text className="text-base font-bold text-gray-900">Chalan</Text>
            {request.status === 'in_progress' ? (
              <TextInput
                value={chalanNo}
                onChangeText={setChalanNo}
                onBlur={saveChalanNo}
                placeholder="Chalan no. *"
                placeholderTextColor="#9CA3AF"
                className="ml-1 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900"
              />
            ) : (
              <View className="flex-1" />
            )}
            <Pressable
              onPress={chalanUpload.handleAdd}
              disabled={chalanUpload.uploading}
              className="flex-row items-center gap-1.5 rounded-lg border border-blue-600 bg-blue-50 px-3 py-2 disabled:opacity-50"
            >
              <Ionicons name={chalanUpload.uploading ? 'hourglass-outline' : 'camera-outline'} size={15} color="#2563EB" />
              <Text className="text-xs font-semibold text-blue-700">
                {chalanUpload.uploading ? 'Uploading…' : request.chalan_urls.length > 0 ? 'Add another' : 'Add Chalan'}
              </Text>
            </Pressable>
          </View>
          {request.chalan_urls.length > 0 && (
            <View className="mt-3">
              <ChalanThumbnails chalanUrls={request.chalan_urls} />
            </View>
          )}
        </View>
      )}
    </>
  );

  const billItems: BillItemRow[] = parts.map((p) => ({ description: p.name, qty: p.quantity, rate: p.cost }));

  // What the reseller set on the job when they created it: the product(s) and the service charge. Shown
  // before and while the job is worked, so the technician knows the product without having to ask - and
  // the parts list below starts from it.
  const plannedProducts = request.job_products ?? [];
  const plannedCharge = Number(request.service_charge ?? 0);
  const plannedTotal = plannedProducts.reduce((sum, p) => sum + Number(p.quantity) * Number(p.cost), 0) + plannedCharge;
  const plannedWork =
    (plannedProducts.length > 0 || plannedCharge > 0) && (request.status === 'assigned' || request.status === 'in_progress') ? (
      <View className="mb-4 rounded-xl border border-blue-200 bg-blue-50 p-4">
        <View className="flex-row items-center gap-2">
          <Ionicons name="cube-outline" size={16} color="#1D4ED8" />
          <Text className="flex-1 text-sm font-bold text-blue-900">Product & service charge</Text>
          <Text className="text-xs font-semibold text-blue-700">Set by the reseller</Text>
        </View>
        <View className="mt-2.5" style={{ gap: 6 }}>
          {plannedProducts.map((p, i) => (
            <View key={`${p.name}-${i}`} className="flex-row items-start gap-2">
              <Text className="flex-1 text-sm text-gray-900">
                {p.name}
                <Text className="text-gray-500">{`  ×${p.quantity}`}</Text>
              </Text>
              {Number(p.cost) > 0 && (
                <Text className="text-sm font-semibold text-gray-900">{npr(Number(p.quantity) * Number(p.cost))}</Text>
              )}
            </View>
          ))}
          {plannedCharge > 0 && (
            <View className="flex-row items-start gap-2">
              <Text className="flex-1 text-sm text-gray-900">Service charge</Text>
              <Text className="text-sm font-semibold text-gray-900">{npr(plannedCharge)}</Text>
            </View>
          )}
          {plannedTotal > 0 && (
            <View className="mt-1 flex-row items-center gap-2 border-t border-blue-200 pt-2">
              <Text className="flex-1 text-sm font-bold text-gray-900">Total</Text>
              <Text className="text-sm font-bold text-gray-900">{npr(plannedTotal)}</Text>
            </View>
          )}
        </View>
        {request.status === 'in_progress' && (
          <Text className="mt-2.5 text-xs leading-[17px] text-blue-800">
            The parts list below starts from this - change it if the job turned out different.
          </Text>
        )}
      </View>
    ) : null;

  // Sits inside the Items table's own card, as its own section below the rows - the same shape the
  // Sale bill form uses for Services under Items, just the one fixed labor line instead of a named list.
  const laborFooter = (
    <View className="border-t border-gray-200">
      <View className="flex-row items-center border-y border-gray-200 bg-gray-50 px-2 py-2">
        <Text className="flex-1 px-2.5 text-[11px] font-bold capitalize tracking-wider text-gray-500">
          Labor cost (optional)
        </Text>
        <Text className="text-right text-[11px] font-bold capitalize tracking-wider text-gray-500" style={{ width: 130 }}>
          Amount
        </Text>
        <View style={{ width: 36 }} />
      </View>
      <View className="flex-row items-center px-2 py-1.5">
        <View style={{ flex: 1 }} />
        <View style={{ width: 130 }}>
          <TextInput
            value={laborCost}
            onChangeText={(v) => setLaborCost(decimalInput(v))}
            placeholder="0"
            placeholderTextColor="#B2B8C1"
            keyboardType="numeric"
            selectTextOnFocus
            accessibilityLabel="Labor cost"
            className="rounded-lg px-2.5 py-2.5 text-right text-sm font-semibold text-gray-900"
            style={{ borderWidth: 1.5, borderColor: '#F1F2F4', outlineStyle: 'none' } as object}
          />
        </View>
        <View style={{ width: 36 }} />
      </View>
    </View>
  );

  const partsAndLabor = (
    <>
      {request.status === 'in_progress' && (
        <View className="mb-4" style={{ gap: 12 }}>
          {request.quoted_price != null && Number(request.quoted_price) > 0 && (
            <Text className="text-xs leading-[17px] text-gray-500">
              The customer pays the agreed price of NPR {Number(request.quoted_price).toLocaleString()}. Record parts
              and labor here for the job record - if the job needs more, ask the reseller before going ahead.
            </Text>
          )}
          {/* The exact same table a Sale bill's Items section uses, reading from the reseller's own
              stock - picking a row fills its price too, instead of typed blind next to a guessed cost. */}
          <BillItemsTable
            items={billItems}
            products={resellerProducts ?? []}
            financeItems={[]}
            accent="#2563EB"
            onUpdate={(index, row) => updateBillRow(index, row)}
            onRemove={removePart}
            onRequestSave={() => {}}
            onExit={() => {}}
            footer={laborFooter}
          />
          <Pressable
            onPress={addPart}
            className="flex-row items-center justify-center gap-1.5 rounded-lg border border-dashed border-blue-300 bg-blue-50 py-2.5"
          >
            <Ionicons name="add-circle-outline" size={16} color="#2563EB" />
            <Text className="text-sm font-bold text-blue-700">Add part</Text>
          </Pressable>
        </View>
      )}
    </>
  );

  const acceptReject = (
    <>
      {request.status === 'assigned' && (
        <View className="mb-4 flex-row" style={{ gap: 12 }}>
          <Pressable
            onPress={confirmReject}
            disabled={!!answering}
            className="h-14 flex-1 flex-row items-center justify-center gap-2 rounded-2xl disabled:opacity-60"
            style={{ backgroundColor: '#DC2626' }}
          >
            <Ionicons name="close" size={22} color="#fff" />
            <Text className="text-base font-bold text-white">{answering === 'reject' ? 'Rejecting…' : 'Reject'}</Text>
          </Pressable>
          <Pressable
            onPress={() => handleRespond(true)}
            disabled={!!answering}
            className="h-14 flex-1 flex-row items-center justify-center gap-2 rounded-2xl disabled:opacity-60"
            style={{ backgroundColor: '#16A34A' }}
          >
            <Ionicons name="checkmark" size={22} color="#fff" />
            <Text className="text-base font-bold text-white">{answering === 'accept' ? 'Accepting…' : 'Accept'}</Text>
          </Pressable>
        </View>
      )}
    </>
  );

  const advance = (
    <>
      {nextStatus && request.hold_status !== 'on_hold' && (
        <Pressable
          onPress={handleAdvance}
          disabled={isSaving}
          className="mb-3 h-14 flex-row items-center justify-center gap-2 rounded-2xl disabled:opacity-50"
          style={{ backgroundColor: '#2563EB' }}
        >
          {!isSaving && <Ionicons name="checkmark-circle" size={20} color="#fff" />}
          <Text className="text-base font-bold text-white">
            {isSaving ? 'Updating…' : STATUS_ACTION_LABEL[request.status]}
          </Text>
        </Pressable>
      )}
    </>
  );

  const holdButton = (
    <>
      {request.status === 'in_progress' && request.hold_status === 'none' && (
        <Pressable
          onPress={() => setShowHoldModal(true)}
          className="mb-4 h-12 flex-row items-center justify-center gap-2 rounded-2xl border border-amber-300 bg-amber-50"
        >
          <Ionicons name="pause-circle-outline" size={18} color="#92400E" />
          <Text className="text-base font-semibold text-amber-900">Hold</Text>
        </Pressable>
      )}
    </>
  );

  const holdModal = (
    <>
      <HoldRequestModal
        visible={showHoldModal}
        submitting={holdSubmitting}
        onSubmit={handleRequestHold}
        onClose={() => setShowHoldModal(false)}
      />
    </>
  );

  const paymentBanner = (
    <>
      {request.status === 'resolved' && request.payment_status !== 'paid' && (
        <View className="mb-4 rounded-xl border border-blue-200 bg-blue-50 p-4">
          <View className="flex-row items-center gap-2.5">
            <Ionicons name="cash-outline" size={18} color="#1D4ED8" />
            <Text className="flex-1 text-xs leading-[17px] text-blue-900">
              {request.payment_status === 'partial'
                ? `Part paid - ${npr(Number(request.amount_paid ?? 0))} in, ${npr(Math.max(paymentTotal - Number(request.amount_paid ?? 0), 0))} still due.`
                : 'Job marked complete. It closes once the payment is collected.'}
            </Text>
          </View>
          {/* You did the work, so you can say what came in - the reseller
              and their supervisor can too (set_job_payment decides). */}
          <Pressable
            onPress={() => setShowPayment(true)}
            className="mt-3 flex-row items-center justify-center gap-2 rounded-lg border border-blue-300 bg-white py-2.5"
          >
            <Ionicons name="cash-outline" size={16} color="#1D4ED8" />
            <Text className="text-sm font-semibold text-blue-800">Record what the customer paid</Text>
          </Pressable>
        </View>
      )}
    </>
  );

  const paidBanner = (
    <>
      {request.status === 'resolved' && request.payment_status === 'paid' && (
        <View className="mb-4 flex-row items-center gap-2.5 rounded-xl border border-green-200 bg-green-50 p-4">
          <Ionicons name="checkmark-done-circle" size={18} color="#15803D" />
          <Text className="flex-1 text-xs leading-[17px] text-green-900">Paid in full - this job is closed.</Text>
        </View>
      )}
    </>
  );

  const paymentSheet = (
    <>
      <PaymentStatusSheet
        visible={showPayment}
        request={request}
        total={paymentTotal}
        onClose={() => setShowPayment(false)}
      />
    </>
  );

  const paidBannerAgain = (
    <>
      {request.status === 'resolved' && request.payment_status === 'paid' && (
        <View className="mb-4 flex-row items-center gap-2.5 rounded-xl border border-green-200 bg-green-50 p-4">
          <Ionicons name="checkmark-done-circle" size={18} color="#15803D" />
          <Text className="flex-1 text-xs leading-[17px] text-green-900">Paid - this job is closed.</Text>
        </View>
      )}
    </>
  );

  const undo = (
    <>
      {request.status === 'resolved' && request.payment_status !== 'paid' && (
        <View className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <Text className="text-sm font-semibold text-amber-900">Marked complete by mistake?</Text>
          <Text className="mt-0.5 text-xs text-amber-800">
            You can undo it while the job is still unpaid - it goes back to in progress.
          </Text>
          <Pressable
            onPress={confirmReopen}
            disabled={!!answering}
            className="mt-3 flex-row items-center justify-center gap-2 rounded-lg border border-amber-300 bg-white py-2.5 disabled:opacity-50"
          >
            <Ionicons name="arrow-undo" size={16} color="#92400E" />
            <Text className="text-sm font-semibold text-amber-900">
              {answering === 'reopen' ? 'Updating…' : 'Mark as not complete'}
            </Text>
          </Pressable>
        </View>
      )}
    </>
  );

  if (wide) {
    return (
      <ScrollView className="flex-1 bg-gray-50 px-8 pt-4" contentContainerStyle={{ paddingBottom: 24 }}>
        <View className="flex-row items-start" style={{ gap: 20 }}>
          <View style={{ flex: 3, minWidth: 0 }}>
            {heading}
            {paymentChip}
            {statusCard}
            {holdRequested}
            {onHold}
            {extras}
            {plannedWork}
            {chalan}
            {partsAndLabor}
            {remark}
          </View>
          <View style={{ flex: 2, minWidth: 0 }}>
            {stageStrip}
            {resellerContact}
            {customerContact}
            {lockedNote}
            {acceptReject}
            {advance}
            {holdButton}
            {paymentBanner}
            {paidBanner}
            {paidBannerAgain}
            {undo}
          </View>
        </View>
        {holdModal}
        {paymentSheet}
      </ScrollView>
    );
  }

  return (
    <ScrollView className="flex-1 bg-gray-50 px-6 pt-4" contentContainerStyle={{ paddingBottom: 40 }}>
      {heading}
      {stageStrip}
      {paymentChip}
      {statusCard}
      {holdRequested}
      {onHold}
      {resellerContact}
      {customerContact}
      {lockedNote}
      {extras}
      {plannedWork}
      {remark}
      {chalan}
      {partsAndLabor}
      {acceptReject}
      {advance}
      {holdButton}
      {holdModal}
      {paymentBanner}
      {paidBanner}
      {paymentSheet}
      {paidBannerAgain}
      {undo}
    </ScrollView>
  );
}
