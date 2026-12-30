// app/(reseller)/requests.tsx
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View, Text, TextInput, Modal, FlatList, ScrollView, Pressable, Platform, Linking, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import { showAlert, getErrorMessage } from '../../lib/utils/alert';
import { useAuthStore } from '../../lib/hooks/useAuth';
import { useSupabaseQuery, useSupabaseRow, useSupabaseUpdate, subscribeToTable } from '../../lib/hooks/useSupabase';
import { canCancelWork, useCancelWork } from '../../lib/hooks/useCancelWork';
import { canDeleteJob, useDeleteJob } from '../../lib/hooks/useDeleteJob';
import { distanceKm } from '../../lib/utils/distance';
import { formatScheduledWhen } from '../../lib/utils/scheduledTime';
import { CategoryBadge } from '../../lib/components/CategoryBadge';
import { ChalanPhotos } from '../../lib/components/ChalanPhotos';
import { WorkHubPanel } from '../../lib/components/requests/WorkHubPanel';
import { newJobHref } from '../../lib/utils/newJobHref';
import { STATUS_ACTION_LABEL } from '../../lib/utils/orderStatus';
import { WEB_SIDEBAR_MIN_WIDTH } from '../../lib/components/web/WebSidebarShell';
import { ticketLabel } from '../../lib/utils/ticket';
import { billingStages, jobStages, type Billing, type StageStepState } from '../../lib/utils/jobTimeline';
import { numericDateLabel } from '../../lib/utils/nepaliDate';
import { entryDay } from '../../lib/utils/ledgerStatement';
import { useCalendarMode } from '../../lib/hooks/useCalendarMode';
import { canEditJobPrice } from '../../lib/utils/jobPrice';
import { formatDurationBetween } from '../../lib/utils/duration';
import {
  EditableAmount,
  JobProgressBars,
  JobTableHeader,
  JobTableScroll,
  ROW_BUTTON_HEIGHT,
  ROW_PAD_X,
  ROW_PAD_Y,
  TIER_COLUMNS,
  TIER_GAP,
  TIER_WIDTH,
  TierContext,
  tierFor,
  type ColKey,
} from '../../lib/components/requests/JobTable';
import { JobProblem } from '../../lib/components/requests/JobProblem';
import { useRequestsStageStore } from '../../lib/hooks/useRequestsStage';
import type { BillingType, BusinessTransaction, JobCard, Order, Product, ServiceRequest } from '../../types/database.types';
import { BillingTypeBadge, BillingTypePicker } from '../../lib/components/BillingType';
import { ServiceDropdown, type ServiceChoice } from '../../lib/components/ServiceDropdown';

// "My Jobs" mixed every status (and payment state) into one flat list, so it
// was hard to tell what actually needed attention. Group by pipeline stage
// instead - what the reseller should be doing right now for that job. There
// used to be a separate "Needs your action" stage covering both "claimed,
// still needs a quote" and "approved, needs a technician" - the former now
// folds into "Waiting on customer" (the next step there is just to call the
// customer and send a quote), and the latter is its own "My Jobs" stage,
// right before "Job in progress" since picking a technician is the last
// thing standing between an approved job and it actually starting.
type Stage =
  | 'requests'
  | 'waiting_customer'
  | 'my_jobs'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

/** The page behind the cards - plain white, with the job cards in warm cream on it. */
const PAGE_BG = '#FFFFFF';

const STAGE_ORDER: Stage[] = ['requests', 'my_jobs', 'completed', 'cancelled'];
// The numbered pipeline is the job itself, finishing at Completed. What
// happens to the money after that - billed, paid - is not a stage of its
// own: those jobs stay under Completed, where their progress bar reads
// Completed - Billed - Paid. Cancelled sits in the chip underneath.
const WORKING_STAGES: Stage[] = ['requests', 'my_jobs', 'completed'];
const SIDE_STAGES: Stage[] = ['cancelled'];

const STAGE_META: Record<
  Stage,
  { label: string; todo: string; icon: keyof typeof Ionicons.glyphMap; color: string; tint: string }
> = {
  requests: { label: 'App Jobs', todo: 'Accept, quote and wait for approval', icon: 'download-outline', color: '#EA580C', tint: '#FFF7ED' },
  waiting_customer: { label: 'Waiting on customer', todo: 'Quote & wait for approval', icon: 'time-outline', color: '#D97706', tint: '#FFFBEB' },
  my_jobs: { label: 'My Jobs', todo: 'Assign a technician and follow the work', icon: 'briefcase', color: '#2563EB', tint: '#EFF6FF' },
  in_progress: { label: 'Job in progress', todo: 'Technician is working', icon: 'build', color: '#2563EB', tint: '#EFF6FF' },
  completed: { label: 'Completed', todo: 'Work done - bill it and collect payment', icon: 'checkmark-circle', color: '#16A34A', tint: '#F0FDF4' },
  cancelled: { label: 'Cancelled', todo: 'Nothing left to do', icon: 'close-circle', color: '#9CA3AF', tint: '#F3F4F6' },
};

function stageOf(item: ServiceRequest): Stage {
  switch (item.status) {
    case 'cancelled':
      return 'cancelled';
    case 'pending':
      // A self-sourced (reseller-posted) job skips the quote/approval
      // conversation entirely - SelfSourcedAssign lets the reseller pick a
      // technician immediately, so it lands directly in "My Jobs".
      return item.origin === 'reseller' ? 'my_jobs' : 'requests';
    case 'quoted':
      return 'requests';
    case 'approved':
      return 'my_jobs';
    case 'assigned':
    case 'in_progress':
      // Jobs a technician has been given sit in the same tab as the ones still
      // waiting for one - "My Jobs" is every job being worked, start to finish.
      return 'my_jobs';
    case 'resolved':
      // Finished stays here whether it is billed or paid yet - see billingOf.
      return 'completed';
  }
}

/** How far a finished job's money has got: paid; billed (a bill has been created for it, or part of it
 * is paid) and waiting for the rest; or just done. */
function billingOf(item: ServiceRequest, billedJobs?: Set<string>): Billing {
  if (item.payment_status === 'paid') return 'paid';
  if (item.payment_status === 'partial' || billedJobs?.has(item.id)) return 'billed';
  return 'completed';
}

// A pending order hasn't been looked at yet (same as an unclaimed request);
// a confirmed one still needs delivering; shipped is under way; delivered
// is done, and sits with the other finished work.
function orderStageOf(order: Order): Stage {
  switch (order.status) {
    case 'pending':
      return 'requests';
    case 'confirmed':
      return 'my_jobs';
    case 'shipped':
      return 'my_jobs';
    case 'delivered':
      return 'completed';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'requests';
  }
}

type JobItem =
  /** `billing` is set on a finished job: how far its money has got (see billingOf). */
  | { kind: 'request'; id: string; request: ServiceRequest; billing?: Billing }
  | { kind: 'order'; id: string; order: Order }
  | { kind: 'sale'; id: string; sale: BusinessTransaction; billing: Billing };

type JobAction = {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  primary: boolean;
  onPress: () => void;
  /** A shorter name for the small button in a table row. */
  short?: string;
};

type Tag = { label: string; bg: string; fg: string };

const TAGS = {
  app: { label: 'App customer', bg: '#EFF6FF', fg: '#1D4ED8' },
  own: { label: 'Your customer', bg: '#F5F3FF', fg: '#6D28D9' },
  order: { label: 'Shop order', bg: '#ECFDF5', fg: '#047857' },
  unpaid: { label: 'Unpaid', bg: '#FEF2F2', fg: '#DC2626' },
  billed: { label: 'Billed', bg: '#FFFBEB', fg: '#92400E' },
  paid: { label: 'Paid', bg: '#F0FDF4', fg: '#15803D' },
  holdRequested: { label: 'Hold requested', bg: '#FFFBEB', fg: '#92400E' },
  onHold: { label: 'On hold', bg: '#FFFBEB', fg: '#92400E' },
} satisfies Record<string, Tag>;

type JobRowData = {
  icon: ReactNode;
  title: string;
  who: string;
  place: string | null;
  when: string | null;
  /** The day the job is for, 'YYYY-MM-DD' - the table's Date column shows it as 00/00/0000. */
  date?: string | null;
  /** Extra short lines under the name - a finished job's token, chalan, products and installation. */
  lines?: string[];
  /** What the customer says is wrong, and the photos sent with it - the table's Description column. */
  problem?: { text: string | null; photos: string[] };
  /** Customer's phone, under their name in the table. */
  customerPhone?: string | null;
  /** The technician's name; the table shows a dash when there is none. */
  technician?: string | null;
  /** A finished job's chalan: its number, how many photos the technician attached, and the way to
   * open it (to see it, or to type the number in when there is none yet). */
  chalan?: { no: string | null; photos: number; onOpen: () => void };
  /** A tick box on the row, to bill several completed jobs of one customer together. */
  select?: { checked: boolean; onToggle: () => void };
  /** This row's position in the list, 1-based - the SN no. column. */
  sn?: number;
  /** The job's token number, shown in its own column. */
  token?: string | null;
  /** Assigned / WIP / Hold / Completed - or, for finished work, Completed / Billed / Paid - drawn as
   * labelled segments. */
  progress?: { label: string; state: StageStepState }[];
  /** A short line under the progress, e.g. "Part paid". */
  progressNote?: string;
  /** When the job started and ended and how long it took - shown under the progress. */
  timeDetails?: string[];
  tag: Tag;
  /** Marks a warranty or AMC job. */
  billingType?: ServiceRequest['billing_type'];
  amount: number | null;
  /** Set when the reseller can change this job's price from the table; saves the new amount. */
  onEditAmount?: (amount: number) => Promise<void>;
  /** Set when the reseller can change which service the job is for; opens the picker. */
  onEditService?: () => void;
  action: JobAction;
  open: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  deleting?: boolean;
  /** Delete a job for good, at any stage (with no payment or bill on it). */
  onRemove?: () => void;
  removing?: boolean;
};

// The web table's columns, sizes and header row are shared with My Jobs - see JobTable.tsx.

function formatAmount(amount: number | null): string {
  return amount != null ? `NPR ${Number(amount).toLocaleString()}` : '';
}

function ActionButton({ action, color, height }: { action: JobAction; color: string; height: number }) {
  // In a table row the button is small and never wider than its cell - a long name is cut short.
  const small = height < 40;
  return (
    <Pressable
      onPress={action.onPress}
      className="flex-row items-center justify-center rounded-lg"
      style={{
        height,
        paddingHorizontal: small ? 9 : 12,
        gap: small ? 5 : 6,
        backgroundColor: action.primary ? color : '#FFFFFF',
        borderWidth: action.primary ? 0 : 1,
        borderColor: '#D1D5DB',
        ...(small ? { flexShrink: 1, minWidth: 0 } : null),
      }}
    >
      <Ionicons name={action.icon} size={small ? 14 : 15} color={action.primary ? '#FFFFFF' : '#374151'} />
      <Text
        className={`font-semibold ${action.primary ? 'text-white' : 'text-gray-700'}`}
        style={{ fontSize: small ? 12 : height >= 44 ? 14.5 : 13, ...(small ? { flexShrink: 1 } : null) }}
        numberOfLines={small ? 1 : undefined}
      >
        {small ? (action.short ?? action.label) : action.label}
      </Text>
    </Pressable>
  );
}

function TagPill({ tag }: { tag: Tag }) {
  return (
    <View className="self-start rounded-full px-2 py-0.5" style={{ backgroundColor: tag.bg }}>
      <Text className="text-[11px] font-semibold" style={{ color: tag.fg }}>
        {tag.label}
      </Text>
    </View>
  );
}

function ManageButtons({ data, small }: { data: JobRowData; small?: boolean }) {
  if (!data.onEdit && !data.onDelete && !data.onRemove) return null;
  const box = small ? 'h-7 w-7' : 'h-8 w-8';
  return (
    <View className="flex-row" style={{ gap: small ? 0 : 4 }}>
      {data.onRemove && (
        <Pressable
          onPress={data.onRemove}
          disabled={data.removing}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Delete job"
          className={`${box} items-center justify-center rounded-lg disabled:opacity-40`}
        >
          <Ionicons name="trash-outline" size={small ? 17 : 18} color="#DC2626" />
        </Pressable>
      )}
      {data.onEdit && (
        <Pressable onPress={data.onEdit} hitSlop={6} className={`${box} items-center justify-center rounded-lg`}>
          <Ionicons name="create-outline" size={small ? 16 : 17} color="#6B7280" />
        </Pressable>
      )}
      {data.onDelete && (
        <Pressable
          onPress={data.onDelete}
          disabled={data.deleting}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Cancel work"
          className={`${box} items-center justify-center rounded-lg disabled:opacity-40`}
        >
          <Ionicons name="close-circle-outline" size={small ? 18 : 19} color="#DC2626" />
        </Pressable>
      )}
    </View>
  );
}

/** The chalan line under a finished job. Once the technician has added the chalan - its number, a
 * photo, or both - it reads "Chalan no. 123 · photo" and opens the chalan to look at; only a job with
 * neither still offers "Add chalan no.". */
function ChalanLink({ chalan, size }: { chalan: NonNullable<JobRowData['chalan']>; size: number }) {
  const added = !!chalan.no || chalan.photos > 0;
  const text = chalan.no
    ? `Chalan no. ${chalan.no}${chalan.photos > 0 ? ' · photo' : ''}`
    : chalan.photos > 0
      ? 'View chalan · photo'
      : 'Add chalan no.';
  return (
    <Pressable
      onPress={chalan.onOpen}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={added ? 'Edit the chalan' : 'Add the chalan number'}
      className="flex-row items-center self-start"
      style={{ gap: 4, maxWidth: '100%' }}
    >
      <Text className="font-semibold" style={{ fontSize: size, color: added ? '#374151' : '#0F766E', flexShrink: 1 }} numberOfLines={1}>
        {text}
      </Text>
      <Ionicons name="create-outline" size={size + 1} color={added ? '#0F766E' : '#6B7280'} />
    </Pressable>
  );
}

/** A finished job's chalan, as the job page shows it: the number, the photos, who did the job and
 * what they recorded (products and installation). It reads the job again as it opens, so what the
 * technician saved a moment ago is here even when the table's copy is older - and the table is told
 * to refresh too, so its line agrees with this. */
function ChalanView({
  job,
  onEditNumber,
  onClose,
}: {
  job: ServiceRequest;
  onEditNumber: (currentNo: string | null) => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  useEffect(() => {
    queryClient.invalidateQueries({ queryKey: ['service_requests'] });
  }, [job.id, queryClient]);

  const { data: fresh } = useSupabaseRow('service_requests', job.id);
  const row = fresh ?? job;
  const { data: technician } = useSupabaseRow('profiles', row.technician_id ?? undefined);
  const { data: jobCards } = useSupabaseQuery('job_cards', { filters: { service_request_id: job.id } });
  const card = jobCards?.[0];

  const number = row.chalan_no?.trim() || null;
  const photos = row.chalan_urls ?? [];
  const parts = (card?.parts_used ?? []).filter((p) => p.name?.trim());
  const labor = Number(card?.labor_cost) || 0;

  const fact = (label: string, value: string) => (
    <View className="flex-row items-start justify-between" style={{ gap: 12 }}>
      <Text className="text-sm text-gray-500">{label}</Text>
      <Text className="flex-1 text-right text-sm font-semibold text-gray-900">{value}</Text>
    </View>
  );

  return (
    <>
      <View className="mt-3 rounded-lg bg-gray-50 px-3 py-2.5" style={{ gap: 8 }}>
        <View className="flex-row items-center justify-between" style={{ gap: 12 }}>
          <Text className="text-sm text-gray-500">Chalan number</Text>
          <Text className="text-[15px] font-bold text-gray-900">{number ?? 'Not written'}</Text>
        </View>
        {technician?.full_name ? fact('Done by', technician.full_name) : !!row.completed_by_name?.trim() && fact('Done by', row.completed_by_name.trim())}
        {parts.length > 0
          ? fact('Products', parts.map((p) => `${p.name} × ${p.quantity}`).join(', '))
          : !!card && fact('Products', 'None recorded')}
        {labor > 0 && fact('Installation', `NPR ${labor.toLocaleString()}`)}
        {fact('Chalan photos saved', String(photos.length))}
      </View>

      <ChalanPhotos chalanUrls={photos} requestId={job.id} editable={false} onUploaded={() => {}} />
      {photos.length === 0 && <Text className="mt-3 text-[12.5px] text-gray-500">No photo of the chalan was added.</Text>}

      <View className="mt-4 flex-row items-center justify-between" style={{ gap: 10 }}>
        <Pressable onPress={() => onEditNumber(number)} hitSlop={6}>
          <Text className="text-[12.5px] font-semibold text-gray-500">{number ? 'Change the number' : 'Add the number'}</Text>
        </Pressable>
        <Pressable onPress={onClose} className="h-10 items-center justify-center rounded-lg px-5" style={{ backgroundColor: '#0F766E' }}>
          <Text className="text-sm font-semibold text-white">Close</Text>
        </Pressable>
      </View>
    </>
  );
}

/** One job, rendered either as a table row (wide web) or a card (phone). */
function JobRowView({ data, stage, wide }: { data: JobRowData; stage: Stage; wide: boolean }) {
  const tier = useContext(TierContext);
  useCalendarMode(); // draws the date again when the AD / BS toggle changes
  const dateText = numericDateLabel(data.date);
  // One brand blue for every job's button, whatever stage it is in.
  const color = '#2563EB';

  if (wide) {
    const cell = { minWidth: 0 } as const;
    const has = (key: ColKey) => TIER_COLUMNS[tier].includes(key);
    const w = TIER_WIDTH[tier];
    // Short cells - a long name, address or description is cut with an ellipsis.
    return (
      <View
        className="flex-row items-center rounded-lg bg-white"
        style={{
          gap: TIER_GAP[tier],
          justifyContent: 'space-between',
          paddingHorizontal: ROW_PAD_X,
          paddingVertical: ROW_PAD_Y,
          borderWidth: 1,
          borderColor: '#E5E7EB',
        }}
      >
        {data.select && (
          <Pressable
            onPress={data.select.onToggle}
            hitSlop={6}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: data.select.checked }}
            accessibilityLabel="Select for one bill"
            style={{ width: 20 }}
          >
            <Ionicons name={data.select.checked ? 'checkbox' : 'square-outline'} size={19} color={data.select.checked ? '#0F766E' : '#9CA3AF'} />
          </Pressable>
        )}
        {/* Completed has room for a tick box at the start of every row; a billed or paid one has none. */}
        {stage === 'completed' && !data.select && <View style={{ width: 20 }} />}
        {has('sn') && (
          <Text className="text-[12px] text-gray-500" style={{ width: w.sn, flexShrink: 0 }} numberOfLines={1}>
            {data.sn ?? ''}
          </Text>
        )}
        <View style={{ width: w.token, flexShrink: 0, gap: 2 }}>
          <Text className="text-[12px] font-bold text-gray-800" numberOfLines={1}>
            {data.token ? `Token no: ${data.token.replace(/^#/, '')}` : '—'}
          </Text>
          {data.chalan && <ChalanLink chalan={data.chalan} size={10.5} />}
        </View>

        {has('when') && (
          <Text className="text-[12px] text-gray-800" style={{ width: w.when, flexShrink: 0 }} numberOfLines={1}>
            {dateText || '—'}
          </Text>
        )}

        <Pressable onPress={data.open} className="flex-row items-center" style={{ gap: 8, width: w.job, flexShrink: 1, ...cell }}>
          {data.icon}
          <View style={{ flex: 1, gap: 1, ...cell }}>
            <View className="flex-row items-center" style={{ gap: 4 }}>
              <Text className="text-[13px] font-bold text-gray-900" style={{ flexShrink: 1 }}>
                {data.title}
              </Text>
              {data.onEditService && (
                <Pressable
                  onPress={data.onEditService}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Change the service"
                  className="items-center justify-center rounded"
                  style={{ width: 22, height: 22 }}
                >
                  <Ionicons name="create-outline" size={14} color="#2563EB" />
                </Pressable>
              )}
            </View>
            <BillingTypeBadge type={data.billingType} />
            {data.lines?.map((line) => (
              <Text key={line} className="text-[11px] text-gray-600">
                {line}
              </Text>
            ))}
            {/* A narrower table has no Description column: the problem is under the job. */}
            {!has('problem') && <JobProblem description={data.problem?.text} photoUrls={data.problem?.photos} lines={2} thumbs={2} />}
          </View>
        </Pressable>

        <View style={{ width: w.customer, flexShrink: 1, ...cell }}>
          <Text className="text-[12.5px] font-semibold text-gray-900" numberOfLines={1}>
            {data.who}
          </Text>
          {!!data.customerPhone && (
            <Text className="text-[11px] font-medium" style={{ color: '#0F766E' }} numberOfLines={1}>
              {data.customerPhone}
            </Text>
          )}
          {!!data.place && (
            <Text className="text-[11px] text-gray-600" numberOfLines={2}>
              {data.place}
            </Text>
          )}
          {/* A narrower table has no Technician column: the name is under the customer. */}
          {!has('tech') && !!data.technician && (
            <Text className="text-[11px] text-gray-500" numberOfLines={1}>
              {`Technician: ${data.technician}`}
            </Text>
          )}
        </View>

        {has('problem') && (
          <View style={{ width: w.problem, flexShrink: 1, ...cell }}>
            <JobProblem description={data.problem?.text} photoUrls={data.problem?.photos} emptyText="—" />
          </View>
        )}

        <EditableAmount
          display={formatAmount(data.amount)}
          value={data.amount}
          width={w.amount}
          onSave={data.onEditAmount}
        />

        {has('tech') && (
          <View style={{ width: w.tech, flexShrink: 0, ...cell }}>
            <Text className="text-[12px] font-semibold text-gray-900" numberOfLines={1}>
              {data.technician ?? '—'}
            </Text>
          </View>
        )}

        <View style={{ width: w.status, flexShrink: 0 }}>
          {data.progress ? (
            <JobProgressBars steps={data.progress} note={data.progressNote} details={data.timeDetails} />
          ) : (
            <Text className="text-[11.5px] font-semibold text-gray-700" numberOfLines={1}>
              {data.tag.label}
            </Text>
          )}
        </View>

        <View className="flex-row items-center justify-end" style={{ width: w.actions, flexShrink: 0, gap: 4 }}>
          <ActionButton action={data.action} color="#0F766E" height={ROW_BUTTON_HEIGHT} />
          <ManageButtons data={data} small />
        </View>
      </View>
    );
  }

  const meta = [data.place, data.when].filter(Boolean).join(' · ');
  return (
    <View className="mb-3 rounded-2xl border border-gray-200 bg-white p-3.5" style={{ gap: 12 }}>
      <Pressable onPress={data.open} className="flex-row items-start gap-3">
        {data.icon}
        <View className="flex-1" style={{ gap: 3 }}>
          <View className="flex-row items-start justify-between gap-2">
            <Text className="flex-1 text-[14.5px] font-bold leading-5 text-gray-900">{data.title}</Text>
            <ManageButtons data={data} />
          </View>
          <BillingTypeBadge type={data.billingType} />
          <Text className="text-[13px] text-gray-600" numberOfLines={1}>
            {data.who}
          </Text>
          {!!data.token && <Text className="text-xs font-bold text-gray-700">{`Token ${data.token}`}</Text>}
          {data.chalan && <ChalanLink chalan={data.chalan} size={12} />}
          {data.lines?.map((line) => (
            <Text key={line} className="text-xs text-gray-600">
              {line}
            </Text>
          ))}
          {data.timeDetails?.map((line) => (
            <Text key={line} className="text-xs text-gray-500">
              {line}
            </Text>
          ))}
          {!!meta && (
            <Text className="text-xs text-gray-400" numberOfLines={1}>
              {meta}
            </Text>
          )}
          <View className="mt-1 flex-row items-center gap-2">
            <TagPill tag={data.tag} />
            <Text className="ml-auto text-[15px] font-extrabold text-gray-900">{formatAmount(data.amount)}</Text>
          </View>
        </View>
      </Pressable>
      <ActionButton action={data.action} color={color} height={44} />
    </View>
  );
}

/** "11/06/2083, 10:30": the day in the calendar the app is read in (BS or AD) and the time of day. */
function whenLabel(iso: string): string {
  const d = new Date(iso);
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${numericDateLabel(entryDay(null, iso))}, ${time}`;
}

/** When the technician accepted the job, when they finished it, and how long it took - from the job
 * card, one fact to a line (the same style as "Started / Running" on a job in progress), so none of
 * it is cut off in the narrow Job column. A job with no recorded start says so instead of guessing;
 * a job reopened has no end until it is completed again. */
function timeLines(card: JobCard | undefined): string[] {
  const started = card?.started_at;
  const ended = card?.completed_at;
  if (!started && !ended) return [];
  const lines: string[] = [];
  lines.push(started ? `Started: ${whenLabel(started)}` : 'Started: not recorded');
  if (ended) lines.push(`Ended: ${whenLabel(ended)}`);
  if (started && ended) lines.push(`Took: ${formatDurationBetween(started, ended)}`);
  return lines;
}

/** What a finished job shows under its name: token and chalan numbers, the products used and the
 * installation. (When it started and ended is under its progress: see timeLines.) */
function finishedLines(item: ServiceRequest, card: JobCard | undefined): string[] {
  const ids: (string | null | undefined)[] = [];
  const parts = (card?.parts_used ?? []).filter((p) => p.name?.trim());
  const products = parts.length > 0 ? `Products: ${parts.map((p) => `${p.name} × ${p.quantity}`).join(', ')}` : 'Products: none recorded';
  const installation = Number(card?.labor_cost) > 0 ? `Installation: NPR ${Number(card!.labor_cost).toLocaleString()}` : null;
  return [ids.filter(Boolean).join(' · '), [products, installation].filter(Boolean).join(' · ')].filter(Boolean);
}

function RequestJobRow({
  item,
  stage,
  billing,
  wide,
  sn,
  onEditChalan,
  onEditService,
  selected,
  onToggleSelect,
}: {
  item: ServiceRequest;
  stage: Stage;
  /** A finished job: how far its money has got - not billed yet, billed, or paid. */
  billing?: Billing;
  wide: boolean;
  /** This row's position in the list, 1-based - the SN no. column. */
  sn?: number;
  /** Finished jobs: open the chalan - to see it, or to type the number in when there is none. */
  onEditChalan?: (item: ServiceRequest) => void;
  /** Open the picker that changes which service the job is for. */
  onEditService?: (item: ServiceRequest) => void;
  /** Completed jobs: whether this one is ticked for a combined bill. */
  selected?: boolean;
  onToggleSelect?: (item: ServiceRequest) => void;
}) {
  // A "reseller" origin request's client_id is just the reseller's own id
  // (there's no real customer profile behind it), so only look up real app
  // customers.
  const isIncoming = !item.reseller_id;
  // An unclaimed request only loads what the row shows - the customer's
  // number stays out of the app until this reseller accepts it.
  const { data: customerProfile } = useSupabaseRow(
    'profiles',
    item.origin === 'app' ? item.client_id : undefined,
    isIncoming ? 'id, full_name, avatar_url' : '*'
  );
  const { data: technicianProfile } = useSupabaseRow('profiles', item.technician_id ?? undefined);
  // A finished job lists what was used on it, from the technician's job card.
  const finishedStage = stage === 'completed';
  const { data: jobCards } = useSupabaseQuery('job_cards', {
    filters: { service_request_id: item.id },
    enabled: finishedStage || wide,
  });
  const { confirmCancelWork, busyId } = useCancelWork();
  const deleting = busyId === item.id;
  useCalendarMode(); // the start / end dates under the job are drawn again when AD / BS is switched

  // Delete a job for good, once it is cancelled: one with no payment and no bill on it (the server
  // refuses otherwise, with its reason - see delete_finished_job, migrations 0098 and 0102).
  const { confirmDeleteJob, deletingId } = useDeleteJob();
  const removing = deletingId === item.id;
  const canRemove = !isIncoming && canDeleteJob(item);

  const customerName = item.customer_name ?? customerProfile?.full_name ?? 'Customer';
  // An unclaimed request keeps the customer's number hidden until accepted.
  const customerPhone = isIncoming ? null : (item.customer_phone ?? customerProfile?.phone ?? null);
  const open = () => router.push(`/(reseller)/request/${item.id}`);
  const userId = useAuthStore((state) => state.session?.user.id);
  const updateRequest = useSupabaseUpdate('service_requests');

  const distance =
    item.location_data?.latitude != null &&
    item.location_data?.longitude != null &&
    technicianProfile?.latitude != null &&
    technicianProfile?.longitude != null
      ? distanceKm(
          { latitude: item.location_data.latitude, longitude: item.location_data.longitude },
          { latitude: technicianProfile.latitude, longitude: technicianProfile.longitude }
        )
      : null;

  let action: JobAction;
  if (isIncoming) {
    action = { label: 'View & accept', icon: 'checkmark-circle', primary: true, onPress: open };
  } else if (item.status === 'pending' && item.origin === 'app') {
    action = { label: 'Send quote', icon: 'pricetag-outline', primary: true, onPress: open };
  } else if (item.status === 'quoted') {
    action = customerPhone
      ? { label: 'Call customer', icon: 'call-outline', primary: false, onPress: () => Linking.openURL(`tel:${customerPhone}`) }
      : { label: 'View request', icon: 'eye-outline', primary: false, onPress: open };
  } else if (stage === 'my_jobs') {
    action = { label: 'Assign technician', short: 'Assign', icon: 'person-add-outline', primary: true, onPress: open };
  } else if (stage === 'in_progress' && item.hold_status === 'requested') {
    action = { label: 'Review hold request', short: 'Review hold', icon: 'pause-circle-outline', primary: true, onPress: open };
  } else if (stage === 'in_progress') {
    action = { label: 'View job', icon: 'eye-outline', primary: false, onPress: open };
  } else if (stage === 'completed' && billing === 'completed') {
    // The finished job becomes a bill: its products and installation pre-filled.
    action = {
      label: 'Create bill',
      icon: 'document-text-outline',
      primary: true,
      onPress: () => router.push(`/(reseller)/transactions?type=sale&add=1&fromJob=${item.id}` as any),
    };
  } else {
    action = { label: 'View', icon: 'eye-outline', primary: false, onPress: open };
  }

  const tag =
    stage === 'in_progress' && item.hold_status === 'requested'
      ? TAGS.holdRequested
      : stage === 'in_progress' && item.hold_status === 'on_hold'
        ? TAGS.onHold
        : stage === 'completed'
          ? billing === 'paid'
            ? TAGS.paid
            : billing === 'billed'
              ? TAGS.billed
              : TAGS.unpaid
          : item.origin === 'app'
            ? TAGS.app
            : TAGS.own;

  const place =
    stage === 'in_progress' && technicianProfile
      ? `${technicianProfile.full_name ?? 'Technician'}${distance != null ? ` · ${distance.toFixed(1)} km away` : ''}`
      : (item.location_data?.address ?? null);
  // Where the job has got to: Assigned, WIP, Hold, Completed - and once it is done, Completed, Billed, Paid.
  const progress = stage === 'completed' && billing ? billingStages(billing) : jobStages(item, jobCards?.[0]);

  // Any job this reseller owns can be cancelled while it's still open (a
  // no-show app customer included); only their own walk-in jobs can be
  // edited - an app customer's details and approved price are theirs.
  const canCancel = !isIncoming && canCancelWork(item);
  const canEdit = canCancel && item.origin === 'reseller';

  return (
    <JobRowView
      stage={stage}
      wide={wide}
      data={{
        sn,
        icon: <CategoryBadge category={item.issue_type} size={wide ? 30 : 44} />,
        title: item.issue_type,
        billingType: item.billing_type,
        who: customerName,
        problem: { text: item.description, photos: item.photo_urls },
        customerPhone,
        technician: technicianProfile?.full_name ?? null,
        token: ticketLabel(item.ticket_no),
        progress,
        progressNote:
          stage === 'completed' && item.payment_status === 'partial' ? `Part paid: ${formatAmount(item.amount_paid)}` : undefined,
        place: wide ? (item.location_data?.address ?? null) : place,
        when: formatScheduledWhen(item.scheduled_date, item.scheduled_time),
        date: item.scheduled_date ?? entryDay(null, item.created_at),
        lines: finishedStage
          ? finishedLines(item, jobCards?.[0])
          : item.status === 'cancelled' && item.cancel_reason?.trim()
            ? [`Cancelled: ${item.cancel_reason.trim()}`]
            : undefined,
        timeDetails: finishedStage ? timeLines(jobCards?.[0]) : undefined,
        chalan:
          finishedStage && onEditChalan
            ? {
                no: item.chalan_no?.trim() || null,
                photos: item.chalan_urls?.length ?? 0,
                onOpen: () => onEditChalan(item),
              }
            : undefined,
        select:
          wide && stage === 'completed' && billing === 'completed' && onToggleSelect
            ? { checked: !!selected, onToggle: () => onToggleSelect(item) }
            : undefined,
        tag,
        amount: item.quoted_price,
        onEditAmount:
          wide && canEditJobPrice(item, userId)
            ? async (amount) => {
                await updateRequest.mutateAsync({ id: item.id, values: { quoted_price: amount } as any });
              }
            : undefined,
        onEditService:
          wide && onEditService && item.origin === 'reseller' && item.reseller_id === userId && item.status !== 'cancelled'
            ? () => onEditService(item)
            : undefined,
        action,
        open,
        onEdit: canEdit ? () => router.push(`/(reseller)/edit-request?id=${item.id}`) : undefined,
        onDelete: canCancel ? () => confirmCancelWork(item) : undefined,
        deleting,
        onRemove: canRemove ? () => confirmDeleteJob(item) : undefined,
        removing,
      }}
    />
  );
}

function OrderJobRow({
  order,
  stage,
  wide,
  sn,
  productMap,
}: {
  order: Order;
  stage: Stage;
  wide: boolean;
  /** This row's position in the list, 1-based - the SN no. column. */
  sn?: number;
  productMap: Map<string, Product>;
}) {
  const { data: buyer } = useSupabaseRow('profiles', order.buyer_id);
  const { data: orderItems } = useSupabaseQuery('order_items', { filters: { order_id: order.id } });
  const open = () => router.push(`/(reseller)/order/${order.id}`);

  const first = orderItems?.[0];
  const orderToken = ticketLabel(order.ticket_no);
  const firstName = first
    ? `${productMap.get(first.product_id)?.name ?? 'Product'} × ${first.quantity}`
    : orderToken
      ? `Token ${orderToken}`
      : `Order #${order.id.slice(0, 8)}`;
  const title = orderItems && orderItems.length > 1 ? `${firstName} + ${orderItems.length - 1} more` : firstName;

  const shipping = order.shipping_address as { address?: string; city?: string } | null;
  const place = shipping ? [shipping.address, shipping.city].filter(Boolean).join(', ') || null : null;

  // Confirming / delivering still happens on the order page itself - the
  // button just names what's waiting there.
  const nextLabel = STATUS_ACTION_LABEL[order.status];
  const action: JobAction = nextLabel
    ? { label: nextLabel, icon: 'checkmark-circle', primary: true, onPress: open }
    : { label: 'View order', icon: 'eye-outline', primary: false, onPress: open };

  return (
    <JobRowView
      stage={stage}
      wide={wide}
      data={{
        sn,
        icon: (
          <View
            className="items-center justify-center bg-emerald-500"
            style={{ width: wide ? 30 : 44, height: wide ? 30 : 44, borderRadius: wide ? 9 : 12 }}
          >
            <Ionicons name="gift" size={wide ? 15 : 20} color="white" />
          </View>
        ),
        title,
        who: buyer?.full_name ?? '…',
        place,
        when: null,
        date: entryDay(null, order.created_at),
        token: orderToken,
        tag: TAGS.order,
        amount: order.total_amount,
        action,
        open,
      }}
    />
  );
}

/** A sale bill added straight to a customer (not through a job). It starts under Completed with
 * no bill number; once the number is added it is Billed, and Paid when the customer's ledger is
 * settled - all of it still under Completed. */
function SaleBillRow({
  sale,
  billing,
  wide,
  sn,
}: {
  sale: BusinessTransaction;
  billing: Billing;
  wide: boolean;
  /** This row's position in the list, 1-based - the SN no. column. */
  sn?: number;
}) {
  const hasBillNo = !!sale.bill_no?.trim();
  const editPath = `/(reseller)/transactions?type=sale&add=1&edit=${sale.id}`;
  const open = () => router.push(editPath as any);
  const action: JobAction = !hasBillNo
    ? { label: 'Add bill number', short: 'Add bill no.', icon: 'document-text-outline', primary: true, onPress: open }
    : billing === 'paid'
      ? { label: 'View bill', icon: 'eye-outline', primary: false, onPress: open }
      : { label: 'Record payment', icon: 'cash-outline', primary: true, onPress: () => router.push('/(reseller)/quick-payment?type=in' as any) };
  const tag: Tag = !hasBillNo
    ? { label: 'Needs bill no.', bg: '#F3F4F6', fg: '#4B5563' }
    : billing === 'paid'
      ? TAGS.paid
      : TAGS.unpaid;
  return (
    <JobRowView
      stage="completed"
      wide={wide}
      data={{
        sn,
        icon: (
          <View
            className="items-center justify-center bg-emerald-500"
            style={{ width: wide ? 30 : 44, height: wide ? 30 : 44, borderRadius: wide ? 9 : 12 }}
          >
            <Ionicons name="receipt" size={wide ? 15 : 20} color="white" />
          </View>
        ),
        title: hasBillNo ? 'Sale' : 'Sale · no bill number yet',
        who: sale.party_name ?? 'Customer',
        token: hasBillNo ? `#${sale.bill_no!.trim()}` : null,
        progress: billingStages(billing),
        place: null,
        when: sale.bill_date ?? sale.created_at.slice(0, 10),
        date: entryDay(sale.bill_date, sale.created_at),
        tag,
        amount: sale.amount,
        action,
        open,
      }}
    />
  );
}

export default function ResellerRequestQueue() {
  const userId = useAuthStore((state) => state.session?.user.id);
  // Once the reseller taps a pill, it stays picked - including across a
  // trip into a job's detail page and back, or switching tabs and
  // returning. jobStage only ever falls back to the smart "most needs
  // attention" default (below) while it's still null, i.e. before the
  // reseller has chosen anything themselves this session.
  const jobStage = useRequestsStageStore((state) => state.stage) as Stage | null;
  const setJobStage = useRequestsStageStore((state) => state.setStage);

  // A phone browser hitting the website is still "web" (Platform.OS ===
  // 'web'), but the pipeline + table layout only makes sense once the
  // viewport is wide enough - same breakpoint as the sidebar shell.
  const { width: screenWidth } = useWindowDimensions();
  const isWideWeb = Platform.OS === 'web' && screenWidth >= WEB_SIDEBAR_MIN_WIDTH;
  // The table is measured, not guessed from the window: what is left beside the side panel decides
  // which columns it can hold (see tierFor) - and when even the smallest size does not fit, the
  // table keeps that size and scrolls sideways (JobTableScroll).
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  const tableWidth = measuredWidth ?? screenWidth - 280;
  const tableMode = isWideWeb;
  const tier = tierFor(tableWidth);

  const { data: incomingRaw, isLoading: loadingIncoming } = useSupabaseQuery('service_requests', {
    filters: { status: 'pending', origin: 'app' },
    orderBy: { column: 'created_at', ascending: true },
  });
  // Any reseller can see a pending app request until someone claims it -
  // once reseller_id is stamped, it drops out of everyone else's pool.
  const incoming = useMemo(() => (incomingRaw ?? []).filter((r) => !r.reseller_id), [incomingRaw]);

  const { data: mine, isLoading: loadingMine } = useSupabaseQuery('service_requests', {
    filters: userId ? { reseller_id: userId } : {},
    orderBy: { column: 'created_at', ascending: false },
    enabled: !!userId,
  });

  // Product orders from customers follow the same stage pipeline as a
  // service job (Shop has no separate Orders tab).
  const { data: sellingOrders } = useSupabaseQuery('orders', {
    filters: userId ? { seller_id: userId } : {},
    orderBy: { column: 'created_at', ascending: true },
    enabled: !!userId,
  });
  // Only read here to tell which jobs a bill already covers (billedJobs below) - the bills
  // themselves, typed straight to a customer in Finance, stay out of this work pipeline.
  const { data: directSales } = useSupabaseQuery('business_transactions', {
    filters: userId ? { owner_id: userId, type: 'sale' } : {},
    orderBy: { column: 'created_at', ascending: false },
    enabled: !!userId,
  });
  const { data: allProducts } = useSupabaseQuery('products', {});
  const productMap = useMemo(() => new Map((allProducts ?? []).map((p) => [p.id, p])), [allProducts]);

  // This is the front door of the whole customer -> reseller handoff: a new
  // app request (or one the customer just approved a quote on) needs to
  // show up here without the reseller having to background/foreground the
  // app or bounce off the tab first. Three separate subscriptions, one per
  // slice this screen actually reads, rather than one unfiltered listener
  // on the whole (large, multi-tenant) table.
  const queryClient = useQueryClient();
  useEffect(() => {
    const unsubIncoming = subscribeToTable(
      'service_requests',
      () => queryClient.invalidateQueries({ queryKey: ['service_requests'] }),
      'status=eq.pending'
    );
    const unsubMine = userId
      ? subscribeToTable(
          'service_requests',
          () => queryClient.invalidateQueries({ queryKey: ['service_requests'] }),
          `reseller_id=eq.${userId}`
        )
      : undefined;
    const unsubOrders = userId
      ? subscribeToTable(
          'orders',
          () => queryClient.invalidateQueries({ queryKey: ['orders'] }),
          `seller_id=eq.${userId}`
        )
      : undefined;
    return () => {
      unsubIncoming();
      unsubMine?.();
      unsubOrders?.();
    };
  }, [userId]);

  const isLoading = loadingIncoming || loadingMine;

  // Every job in one pipeline, whoever raised it: unclaimed requests from
  // customers, this reseller's own jobs, and the product orders that
  // follow the same stages.
  const myByStage = useMemo(() => {
    const groups = new Map<Stage, JobItem[]>();
    STAGE_ORDER.forEach((stage) => groups.set(stage, []));
    incoming.forEach((item) => groups.get('requests')!.push({ kind: 'request', id: item.id, request: item }));
    const billedJobs = new Set(
      (directSales ?? [])
        .filter((t) => t.source_type === 'service_request_bill')
        .flatMap((t) => [...(t.source_id ? [t.source_id] : []), ...(t.source_job_ids ?? [])])
    );
    (mine ?? []).forEach((item) =>
      groups.get(stageOf(item))!.push({
        kind: 'request',
        id: item.id,
        request: item,
        billing: item.status === 'resolved' ? billingOf(item, billedJobs) : undefined,
      })
    );
    (sellingOrders ?? []).forEach((order) =>
      groups.get(orderStageOf(order))!.push({ kind: 'order', id: order.id, order })
    );
    // A bill typed straight into Finance (not raised from a job or order here) stays in Finance -
    // My Requests is for the work pipeline, not a second copy of the ledger.
    return groups;
  }, [incoming, mine, sellingOrders, directSales]);

  const countOf = (stage: Stage) => myByStage.get(stage)?.length ?? 0;
  const activeStage = jobStage ?? STAGE_ORDER.find((stage) => countOf(stage) > 0) ?? 'requests';
  const stageJobs = myByStage.get(activeStage) ?? [];
  const activeMeta = STAGE_META[activeStage];

  // Keep the phone's pill strip and the list below it in sync: whichever
  // stage becomes active, scroll its pill into view at the same time.
  const chipScrollRef = useRef<ScrollView>(null);
  const chipLayouts = useRef<Partial<Record<Stage, { x: number; width: number }>>>({});

  useEffect(() => {
    const layout = chipLayouts.current[activeStage];
    if (layout) {
      chipScrollRef.current?.scrollTo({ x: Math.max(0, layout.x - 24), animated: true });
    }
  }, [activeStage]);

  // Completed jobs ticked to go on one bill together (same customer / company, one bill number).
  const [pickedJobs, setPickedJobs] = useState<Set<string>>(new Set());
  const togglePicked = (job: ServiceRequest) =>
    setPickedJobs((prev) => {
      const next = new Set(prev);
      if (next.has(job.id)) next.delete(job.id);
      else next.add(job.id);
      return next;
    });
  useEffect(() => setPickedJobs(new Set()), [activeStage]);

  // A finished job's chalan: opened to look at what the technician added (number and photos). The
  // number can still be typed or fixed by hand from there - and is typed straight away when the
  // job has no chalan at all.
  const [chalanTarget, setChalanTarget] = useState<ServiceRequest | null>(null);
  const [chalanInput, setChalanInput] = useState('');
  const [chalanEditing, setChalanEditing] = useState(false);
  const [chalanSaving, setChalanSaving] = useState(false);
  const openChalan = (job: ServiceRequest) => {
    setChalanTarget(job);
    setChalanInput(job.chalan_no ?? '');
    setChalanEditing(!job.chalan_no?.trim() && (job.chalan_urls?.length ?? 0) === 0);
  };
  // Which service a job is for, changed from the table: a pencil on the job's name opens the same
  // service picker the job form uses. Any of the reseller's own jobs, finished or not.
  const [serviceTarget, setServiceTarget] = useState<ServiceRequest | null>(null);
  const [serviceChoice, setServiceChoice] = useState<ServiceChoice | null>(null);
  const [billingChoice, setBillingChoice] = useState<BillingType>('paid');
  const [serviceSaving, setServiceSaving] = useState(false);
  const openService = (job: ServiceRequest) => {
    setBillingChoice(job.billing_type ?? 'paid');
    const cut = job.issue_type.lastIndexOf(' - ');
    const current = cut > 0 ? { category: job.issue_type.slice(0, cut), action: job.issue_type.slice(cut + 3) } : null;
    // A job saved with no service ("General") starts with nothing chosen, so one has to be picked.
    setServiceChoice(current && current.category !== 'General' ? current : null);
    setServiceTarget(job);
  };
  async function saveService() {
    if (!serviceTarget || serviceSaving) return;
    if (!serviceChoice) {
      showAlert('Choose a service', 'Pick what the job is for, for example CCTV & Surveillance.');
      return;
    }
    setServiceSaving(true);
    try {
      // Billing is only sent when it changed, so a job whose type is left alone saves as before.
      const billingChanged = billingChoice !== (serviceTarget.billing_type ?? 'paid');
      const { error } = await (supabase.from('service_requests') as any)
        .update({
          issue_type: `${serviceChoice.category} - ${serviceChoice.action}`,
          ...(billingChanged ? { billing_type: billingChoice } : null),
        })
        .eq('id', serviceTarget.id);
      if (error) throw error;
      await queryClient.invalidateQueries({ queryKey: ['service_requests'] });
      setServiceTarget(null);
    } catch (err) {
      showAlert('Could not change the service', getErrorMessage(err));
    } finally {
      setServiceSaving(false);
    }
  }

  async function saveChalan() {
    if (!chalanTarget || chalanSaving) return;
    setChalanSaving(true);
    try {
      const { error } = await (supabase.from('service_requests') as any)
        .update({ chalan_no: chalanInput.trim() || null })
        .eq('id', chalanTarget.id);
      if (error) throw error;
      await queryClient.invalidateQueries({ queryKey: ['service_requests'] });
      setChalanTarget(null);
    } catch (err) {
      showAlert('Could not save the chalan number', getErrorMessage(err));
    } finally {
      setChalanSaving(false);
    }
  }

  function billPickedJobs() {
    const jobs = stageJobs.flatMap((j) => (j.kind === 'request' && pickedJobs.has(j.id) ? [j.request] : []));
    if (jobs.length === 0) return;
    const customers = new Set(jobs.map((j) => j.customer_id ?? `name:${(j.customer_name ?? '').trim().toLowerCase()}`));
    if (customers.size > 1) {
      showAlert('One customer per bill', 'The ticked jobs belong to different customers. Tick jobs of the same customer or company.');
      return;
    }
    router.push(`/(reseller)/transactions?type=sale&add=1&fromJobs=${jobs.map((j) => j.id).join(',')}` as any);
  }

  // `index` is this row's position in whichever list called it - the SN no. column. Left out when a
  // list doesn't track one (e.g. a filtered sub-list), so the column just reads blank for those rows.
  const jobRow = (item: JobItem, index?: number) => {
    const sn = index != null ? index + 1 : undefined;
    return item.kind === 'request' ? (
      <RequestJobRow
        key={`r-${item.id}`}
        item={item.request}
        stage={activeStage}
        billing={item.billing}
        wide={tableMode}
        sn={sn}
        onEditChalan={openChalan}
        onEditService={openService}
        selected={pickedJobs.has(item.id)}
        onToggleSelect={togglePicked}
      />
    ) : item.kind === 'sale' ? (
      <SaleBillRow key={`s-${item.id}`} sale={item.sale} billing={item.billing} wide={tableMode} sn={sn} />
    ) : (
      <OrderJobRow key={`o-${item.id}`} order={item.order} stage={activeStage} wide={tableMode} sn={sn} productMap={productMap} />
    );
  };

  const emptyText = isLoading ? 'Loading…' : 'Nothing here right now.';

  // "My Jobs" and "Job in progress" are the Work Hub: its job cards, board and
  // tools replace the plain rows. Product orders follow the same stages, so
  // they sit under the cards in the ordinary rows.
  const hubStage = activeStage === 'my_jobs' || activeStage === 'in_progress' ? activeStage : null;
  const hubView = hubStage ? (
    <>
      <WorkHubPanel
        wide={isWideWeb}
        stage={hubStage}
        jobs={stageJobs.flatMap((item) => (item.kind === 'request' ? [item.request] : []))}
      />
      {stageJobs.some((item) => item.kind === 'order') && (
        <View style={{ gap: 8 }}>
          <Text className="text-[11px] font-bold capitalize tracking-wide text-gray-500">
            Shop orders to deliver and on the way
          </Text>
          {isWideWeb ? (
            <View style={{ gap: 8 }}>
              {stageJobs.filter((item) => item.kind === 'order').map(jobRow)}
            </View>
          ) : (
            stageJobs.filter((item) => item.kind === 'order').map(jobRow)
          )}
        </View>
      )}
    </>
  ) : null;

  const serviceModal = (
    <Modal visible={!!serviceTarget} transparent animationType="fade" onRequestClose={() => setServiceTarget(null)}>
      <Pressable className="flex-1 items-center justify-center bg-black/40 px-6" onPress={() => setServiceTarget(null)}>
        <Pressable onPress={() => {}} className="w-full max-w-xl rounded-xl bg-white p-4" style={{ overflow: 'visible' }}>
          <Text className="text-base font-bold text-gray-900">Change the job</Text>
          <Text className="mb-3 mt-0.5 text-xs text-gray-500" numberOfLines={1}>
            {serviceTarget ? `${ticketLabel(serviceTarget.ticket_no) ?? ''} ${serviceTarget.issue_type}` : ''}
          </Text>
          <ServiceDropdown value={serviceChoice} onChange={setServiceChoice} />
          <Text className="mb-1.5 mt-1 text-sm font-medium text-gray-700">Paid, warranty or AMC</Text>
          <BillingTypePicker value={billingChoice} onChange={setBillingChoice} wide={false} />
          <View className="mt-3 flex-row justify-end" style={{ gap: 8 }}>
            <Pressable onPress={() => setServiceTarget(null)} className="h-10 items-center justify-center rounded-lg border border-gray-300 px-4">
              <Text className="text-sm font-semibold text-gray-700">Cancel</Text>
            </Pressable>
            <Pressable
              onPress={saveService}
              disabled={serviceSaving || !serviceChoice}
              className="h-10 items-center justify-center rounded-lg px-5 disabled:opacity-50"
              style={{ backgroundColor: '#2563EB' }}
            >
              <Text className="text-sm font-semibold text-white">{serviceSaving ? 'Saving…' : 'Save'}</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );

  const chalanModal = (
    <Modal visible={!!chalanTarget} transparent animationType="fade" onRequestClose={() => setChalanTarget(null)}>
          <Pressable className="flex-1 items-center justify-center bg-black/40 px-6" onPress={() => setChalanTarget(null)}>
            <Pressable onPress={() => {}} className="w-full max-w-sm rounded-xl bg-white p-4">
              <Text className="text-base font-bold text-gray-900">Chalan</Text>
              <Text className="mt-0.5 text-xs text-gray-500" numberOfLines={1}>
                {chalanTarget ? `${ticketLabel(chalanTarget.ticket_no) ?? ''} ${chalanTarget.issue_type}` : ''}
              </Text>
              {chalanEditing ? (
                <>
                  <TextInput
                    value={chalanInput}
                    onChangeText={setChalanInput}
                    onSubmitEditing={saveChalan}
                    autoFocus
                    placeholder="Number written on the chalan"
                    placeholderTextColor="#9CA3AF"
                    className="mt-3 rounded-lg border border-gray-300 px-3 py-2.5 text-sm text-gray-900"
                  />
                  <View className="mt-4 flex-row justify-end" style={{ gap: 10 }}>
                    <Pressable onPress={() => setChalanTarget(null)} className="h-10 items-center justify-center rounded-lg border border-gray-300 px-4">
                      <Text className="text-sm font-semibold text-gray-700">Cancel</Text>
                    </Pressable>
                    <Pressable
                      onPress={saveChalan}
                      disabled={chalanSaving}
                      className="h-10 items-center justify-center rounded-lg px-5 disabled:opacity-50"
                      style={{ backgroundColor: '#0F766E' }}
                    >
                      <Text className="text-sm font-semibold text-white">{chalanSaving ? 'Saving…' : 'Save'}</Text>
                    </Pressable>
                  </View>
                </>
              ) : (
                chalanTarget && (
                  <ChalanView
                    job={chalanTarget}
                    onEditNumber={(currentNo) => {
                      setChalanInput(currentNo ?? '');
                      setChalanEditing(true);
                    }}
                    onClose={() => setChalanTarget(null)}
                  />
                )
              )}
            </Pressable>
          </Pressable>
    </Modal>
  );

  if (isWideWeb) {
    const sidePill = (stage: Stage) => {
      const meta = STAGE_META[stage];
      const active = activeStage === stage;
      return (
        <Pressable
          key={stage}
          onPress={() => setJobStage(stage)}
          className="flex-row items-center gap-1.5 rounded-full bg-white px-3"
          style={{ height: 34, borderWidth: active ? 2 : 1, borderColor: active ? meta.color : '#E5E7EB' }}
        >
          <Ionicons name={meta.icon} size={14} color={meta.color} />
          <Text className="text-[12.5px] font-semibold" style={{ color: stage === 'cancelled' ? '#6B7280' : meta.color }}>
            {meta.label} ({countOf(stage)})
          </Text>
        </Pressable>
      );
    };

    return (
      <TierContext.Provider value={tier}>
      <ScrollView className="flex-1" style={{ backgroundColor: PAGE_BG }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 24, gap: 12 }}>
        <View className="flex-row items-center" style={{ gap: 6 }}>
          {WORKING_STAGES.map((stage, index) => {
            const meta = STAGE_META[stage];
            const active = activeStage === stage;
            return (
              <View key={stage} className="flex-1 flex-row items-stretch" style={{ gap: 6 }}>
                <Pressable
                  onPress={() => setJobStage(stage)}
                  className="flex-1 flex-row items-center gap-2 rounded-xl bg-white px-3 py-3"
                  style={{ borderWidth: active ? 2 : 1, borderColor: active ? meta.color : '#E5E7EB' }}
                >
                  <View className="h-7 w-7 items-center justify-center rounded-full" style={{ backgroundColor: meta.color }}>
                    <Ionicons name={meta.icon} size={15} color="#FFFFFF" />
                  </View>
                  <View className="flex-1">
                    <Text className="text-[13px] font-bold leading-4 text-gray-900" numberOfLines={2}>
                      {meta.label} ({countOf(stage)})
                    </Text>
                    <Text className="mt-0.5 text-[11.5px] leading-4 text-gray-500" numberOfLines={2}>
                      {meta.todo}
                    </Text>
                  </View>
                </Pressable>
                {index < WORKING_STAGES.length - 1 && (
                  <View className="justify-center">
                    <Ionicons name="chevron-forward" size={16} color="#D1D5DB" />
                  </View>
                )}
              </View>
            );
          })}
          {SIDE_STAGES.map(sidePill)}
        </View>

        {hubView ?? (
        <View style={{ gap: 8 }} onLayout={(e) => setMeasuredWidth(e.nativeEvent.layout.width)}>
          <View className="flex-row items-center gap-2 rounded-lg px-3 py-2" style={{ backgroundColor: activeMeta.tint }}>
            <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: activeMeta.color }} />
            <Text className="text-[15px] font-bold text-gray-900">{activeMeta.label}</Text>
            <Text className="text-[13px] text-gray-500">— {activeMeta.todo}</Text>
          </View>
          {activeStage === 'completed' && pickedJobs.size > 0 && (
            <View className="flex-row flex-wrap items-center rounded-lg px-4 py-2.5" style={{ gap: 10, backgroundColor: '#ECFDF5', borderWidth: 1, borderColor: '#A7F3D0' }}>
              <Text className="flex-1 text-[13px] font-semibold text-gray-800">
                {pickedJobs.size} {pickedJobs.size === 1 ? 'job' : 'jobs'} ticked - bill them together under one bill number
              </Text>
              <Pressable onPress={() => setPickedJobs(new Set())} hitSlop={6} accessibilityRole="button" accessibilityLabel="Unselect all jobs">
                <Text className="text-[12.5px] font-semibold text-gray-600">Unselect</Text>
              </Pressable>
              <Pressable onPress={billPickedJobs} className="h-9 flex-row items-center gap-1.5 rounded-lg px-3.5" style={{ backgroundColor: '#0F766E' }}>
                <Ionicons name="document-text-outline" size={15} color="#FFFFFF" />
                <Text className="text-[13px] font-semibold text-white">Create one bill</Text>
              </Pressable>
            </View>
          )}
          {tableMode ? (
            <JobTableScroll available={tableWidth}>
              <JobTableHeader tier={tier} leading={activeStage === 'completed'} />
              {stageJobs.length === 0 ? (
                <Text className="px-3 py-5 text-sm text-gray-500">{emptyText}</Text>
              ) : (
                stageJobs.map(jobRow)
              )}
            </JobTableScroll>
          ) : stageJobs.length === 0 ? (
            <Text className="px-4 py-6 text-sm text-gray-500">{emptyText}</Text>
          ) : (
            stageJobs.map(jobRow)
          )}
        </View>
        )}
        {chalanModal}
        {serviceModal}
      </ScrollView>
      </TierContext.Provider>
    );
  }

  return (
    <View className="flex-1 pt-3.5" style={{ backgroundColor: PAGE_BG }}>
      <ScrollView
        ref={chipScrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, flexShrink: 0 }}
        contentContainerStyle={{ alignItems: 'center', gap: 8, paddingHorizontal: 16 }}
      >
        {STAGE_ORDER.map((stage) => {
          const meta = STAGE_META[stage];
          const active = activeStage === stage;
          return (
            <Pressable
              key={stage}
              onPress={() => setJobStage(stage)}
              onLayout={(e) => {
                chipLayouts.current[stage] = { x: e.nativeEvent.layout.x, width: e.nativeEvent.layout.width };
              }}
              className="flex-row items-center gap-2 rounded-full py-2 pl-2 pr-3"
              style={{
                backgroundColor: active ? meta.color : '#FFFFFF',
                borderWidth: active ? 0 : 1,
                borderColor: '#E5E7EB',
              }}
            >
              <View
                className="h-6 items-center justify-center rounded-full px-1.5"
                style={{ minWidth: 24, backgroundColor: active ? 'rgba(255,255,255,0.25)' : meta.color }}
              >
                <Text className="text-xs font-extrabold text-white">{countOf(stage)}</Text>
              </View>
              <Text className={`text-[13px] font-bold ${active ? 'text-white' : 'text-gray-700'}`}>{meta.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View className="mx-4 mb-3 mt-2.5 flex-row items-center gap-2.5 rounded-xl px-3 py-2.5" style={{ backgroundColor: activeMeta.tint }}>
        <View className="h-2 w-2 rounded-full" style={{ backgroundColor: activeMeta.color }} />
        <Text className="text-[13px] text-gray-700">
          <Text className="font-bold text-gray-900">Next step: </Text>
          {activeMeta.todo.toLowerCase()}
        </Text>
      </View>

      {hubView ? (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 90, gap: 14 }}>
          {hubView}
        </ScrollView>
      ) : (
        <FlatList
          data={stageJobs}
          keyExtractor={(item) => `${item.kind}-${item.id}`}
          renderItem={({ item, index }) => jobRow(item, index)}
          ListEmptyComponent={<Text className="text-gray-500">{emptyText}</Text>}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 90 }}
        />
      )}

      <Pressable
        onPress={() => router.push(newJobHref() as any)}
        className="absolute bottom-6 right-6 h-14 w-14 items-center justify-center rounded-full bg-orange-500 shadow-lg"
        style={{ elevation: 4, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } }}
      >
        <Ionicons name="add" size={28} color="white" />
      </Pressable>
      {chalanModal}
      {serviceModal}
    </View>
  );
}
