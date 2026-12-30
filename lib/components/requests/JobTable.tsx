// lib/components/requests/JobTable.tsx
import { createContext, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { StageStepState } from '../../utils/jobTimeline';
import { decimalInput, parseAmount } from '../../utils/number';
import { getErrorMessage, showAlert } from '../../utils/alert';

// The job table - the one on the Requests page and the My Jobs rows of the Work Hub - shares its
// columns, so the header row and every job row are measured from the same numbers.
//
// The table is only as wide as the window leaves it (the side panel takes 240px), so it comes in
// three sizes, picked from the width it actually has (see tierFor):
//   full     every column;
//   compact  the Description (the problem, with its photos) goes under the job;
//   tight    the technician goes under the customer as well.
// The Date is a column of its own at every size, and the address is always under the customer.
// Below that it keeps the tight size and scrolls sideways (JobTableScroll) instead of squeezing.
export type Tier = 'full' | 'compact' | 'tight';
export type ColKey = 'sn' | 'token' | 'when' | 'job' | 'customer' | 'problem' | 'amount' | 'tech' | 'status' | 'assign' | 'actions';

export const TIER_COLUMNS: Record<Tier, ColKey[]> = {
  full: ['sn', 'token', 'when', 'job', 'customer', 'problem', 'amount', 'tech', 'status', 'actions'],
  compact: ['sn', 'token', 'when', 'job', 'customer', 'amount', 'tech', 'status', 'actions'],
  tight: ['sn', 'token', 'when', 'job', 'customer', 'amount', 'status', 'actions'],
};
/** Every column has a fixed width. Room left over is not given to one column but shared out as
 * equal gaps between all of them (the rows are `space-between`), so the space from one column to
 * the next is the same all along the table. Job, Customer and Description are the only ones that give
 * a little width back when the table is narrower than the sum. */
export const TIER_WIDTH: Record<Tier, Partial<Record<ColKey, number>>> = {
  full: { sn: 40, token: 112, when: 84, job: 220, customer: 180, problem: 200, amount: 136, tech: 144, status: 228, actions: 244 },
  compact: { sn: 40, token: 106, when: 84, job: 200, customer: 230, amount: 132, tech: 128, status: 212, actions: 236 },
  tight: { sn: 40, token: 100, when: 78, job: 190, customer: 220, amount: 128, status: 190, actions: 228 },
};
/** The columns that may shrink a little to fit; every other one keeps its width. */
const SHRINKS: ColKey[] = ['job', 'customer', 'problem'];
export const TIER_GAP: Record<Tier, number> = { full: 12, compact: 10, tight: 8 };

/** The My Jobs table gives the Assign button a column of its own, in front of Actions. The room for
 * it (and the gap that comes with it) is taken from Actions, so the table is as wide as before. */
export const ASSIGN_WIDTH: Record<Tier, number> = { full: 120, compact: 118, tight: 114 };
export function columnsOf(tier: Tier, splitAssign?: boolean): ColKey[] {
  const keys = TIER_COLUMNS[tier];
  return splitAssign ? keys.flatMap((key): ColKey[] => (key === 'actions' ? ['assign', 'actions'] : [key])) : keys;
}
export function widthOf(tier: Tier, key: ColKey, splitAssign?: boolean): number | undefined {
  if (key === 'assign') return ASSIGN_WIDTH[tier];
  const width = TIER_WIDTH[tier][key];
  return splitAssign && key === 'actions' && width != null ? width - ASSIGN_WIDTH[tier] - TIER_GAP[tier] : width;
}
/** A column's width and whether it may give some back - for the header and every row alike. */
export function columnStyle(tier: Tier, key: ColKey, splitAssign?: boolean) {
  const width = widthOf(tier, key, splitAssign);
  return SHRINKS.includes(key) ? ({ width, flexShrink: 1, minWidth: 0 } as const) : ({ width, flexShrink: 0 } as const);
}
/** The amount is left-aligned, under its header; this much empty room on its right keeps it from
 * running into the technician beside it. It is part of the column's width, in the header and every
 * row alike. */
export const AMOUNT_PAD = 12;
export const HEAD_LABEL: Record<ColKey, string> = {
  sn: 'SN no.',
  /** Whatever number identifies this row - a job's token, a sale's bill no. - so it is one column
   * across every kind of row instead of "Token" sitting blank on rows that have no token. */
  token: 'Tracking no.',
  when: 'Date',
  job: 'Job Description',
  customer: 'Customer',
  problem: 'Description',
  amount: 'Amount',
  tech: 'Technician',
  status: 'Progress',
  assign: 'Next step',
  actions: 'Actions',
};

/** Row padding, and the height of the buttons in a row. The header uses the same side padding (and a
 * transparent border where a row has a real one) so its labels sit exactly over the cells. */
export const ROW_PAD_X = 12;
export const ROW_PAD_Y = 8;
export const ROW_BUTTON_HEIGHT = 30;

/** The table's width (px) from which each size reads well; below MIN_TABLE_WIDTH it scrolls sideways. */
export const FULL_TABLE_WIDTH = 1538;
export const COMPACT_TABLE_WIDTH = 1378;
export const MIN_TABLE_WIDTH = 1148;
export function tierFor(width: number): Tier {
  return width >= FULL_TABLE_WIDTH ? 'full' : width >= COMPACT_TABLE_WIDTH ? 'compact' : 'tight';
}

/** The size the table is drawn at, for the header row and every job row to agree on. */
export const TierContext = createContext<Tier>('full');

/** The column names above the rows, in the same widths and gaps as the cells under them.
 * `leading` leaves room for the tick box some rows start with; `splitAssign` adds the Assign column. */
export function JobTableHeader({ tier, leading, splitAssign }: { tier: Tier; leading?: boolean; splitAssign?: boolean }) {
  return (
    <View
      className="flex-row items-center rounded-md"
      style={{
        gap: TIER_GAP[tier],
        justifyContent: 'space-between',
        paddingHorizontal: ROW_PAD_X,
        paddingVertical: 6,
        borderWidth: 1,
        borderColor: 'transparent',
        backgroundColor: '#F3F4F6',
      }}
    >
      {leading && <View style={{ width: 20 }} />}
      {columnsOf(tier, splitAssign).map((key) => {
        const style = {
          ...columnStyle(tier, key, splitAssign),
          textAlign: key === 'actions' ? ('right' as const) : undefined,
          paddingRight: key === 'amount' ? AMOUNT_PAD : undefined,
        };
        return (
          <Text key={key} className="text-[10.5px] font-bold capitalize tracking-wide text-gray-500" style={style} numberOfLines={1}>
            {HEAD_LABEL[key]}
          </Text>
        );
      })}
    </View>
  );
}

/** Holds the header and rows at the width the window gives them, and - only when that is less than
 * MIN_TABLE_WIDTH - lets the table scroll sideways instead of squeezing the columns together. */
export function JobTableScroll({ available, gap = 6, children }: { available: number; gap?: number; children: ReactNode }) {
  const width = Math.max(Math.floor(available), MIN_TABLE_WIDTH);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator>
      <View style={{ width, gap }}>{children}</View>
    </ScrollView>
  );
}

/** Where the job is right now - Assigned, WIP, Hold or Completed (or, once finished, Completed,
 * Billed or Paid) - as one small badge instead of all four/three steps always laid out side by
 * side, which only ever needed the one that matters and was eating the row's width. The step the
 * job is actually on (`current`) is the green badge; if none is current (e.g. a cancelled job,
 * which has no "current" step), the furthest one already reached is shown instead, in grey.
 * `note` is the line under it: two lines at most, then an ellipsis. */
export function JobProgressBars({
  steps,
  note,
  details,
}: {
  steps: { label: string; state: StageStepState }[];
  note?: string;
  /** Small lines under the note - when the job started, how long it has run, and so on. */
  details?: string[];
}) {
  const shown = steps.find((s) => s.state === 'current') ?? [...steps].reverse().find((s) => s.state === 'done');
  const live = shown?.state === 'current';
  return (
    <View style={{ gap: 3 }}>
      {shown && (
        <View
          className="flex-row self-start items-center rounded-full px-2"
          style={{ height: 18, backgroundColor: live ? '#DCFCE7' : '#F3F4F6' }}
        >
          <Text className="text-[10.5px] font-bold" style={{ color: live ? '#15803D' : '#374151' }} numberOfLines={1}>
            {shown.label}
          </Text>
        </View>
      )}
      {!!note && (
        <Text className="text-[10.5px] text-gray-600" numberOfLines={2}>
          {note}
        </Text>
      )}
      {details?.map((line) => (
        <Text key={line} className="text-[10.5px] text-gray-500" numberOfLines={1}>
          {line}
        </Text>
      ))}
    </View>
  );
}

/** The amount cell. With `onSave` the reseller can change the price right in the row: tap the amount,
 * type, then Enter or the tick to save (Escape or the cross to leave it). Without it the amount is
 * plain text. `display` is the formatted amount; `value` is the number the field starts from. */
export function EditableAmount({
  display,
  value,
  width,
  onSave,
}: {
  display: string;
  value: number | null;
  width?: number;
  onSave?: (amount: number) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const start = () => {
    setDraft(value != null ? String(Number(value)) : '');
    setEditing(true);
  };

  const save = async () => {
    if (!onSave || saving) return;
    const amount = parseAmount(draft);
    if (amount == null || amount <= 0) {
      showAlert('Invalid price', 'Enter a valid price in NPR.');
      return;
    }
    if (value != null && amount === Number(value)) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      await onSave(amount);
      setEditing(false);
    } catch (err) {
      showAlert('Could not change the price', getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (onSave && editing) {
    return (
      <View className="flex-row items-center" style={{ width, paddingRight: 4, gap: 3 }}>
        <TextInput
          value={draft}
          onChangeText={(text) => setDraft(decimalInput(text))}
          autoFocus
          selectTextOnFocus
          keyboardType="numeric"
          editable={!saving}
          onSubmitEditing={save}
          onKeyPress={(e) => {
            if (e.nativeEvent.key === 'Escape') setEditing(false);
          }}
          placeholder="0"
          accessibilityLabel="New price"
          className="rounded-md border border-blue-500 bg-white px-1.5 text-right text-[12.5px] font-bold text-gray-900"
          style={{ flex: 1, minWidth: 0, height: 26 }}
        />
        {saving ? (
          <ActivityIndicator size="small" color="#0F766E" />
        ) : (
          <>
            <Pressable
              onPress={save}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel="Save price"
              className="items-center justify-center rounded-md"
              style={{ width: 22, height: 26, backgroundColor: '#0F766E' }}
            >
              <Ionicons name="checkmark" size={15} color="#FFFFFF" />
            </Pressable>
            <Pressable
              onPress={() => setEditing(false)}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              className="items-center justify-center rounded-md"
              style={{ width: 22, height: 26, borderWidth: 1, borderColor: '#D1D5DB' }}
            >
              <Ionicons name="close" size={14} color="#6B7280" />
            </Pressable>
          </>
        )}
      </View>
    );
  }

  const text = (
    <Text className="text-left text-[13px] font-extrabold text-gray-900" style={{ flexShrink: 0 }} numberOfLines={1}>
      {display || '—'}
    </Text>
  );
  return (
    <View style={{ width, paddingRight: AMOUNT_PAD, alignItems: 'flex-start', justifyContent: 'center' }}>
      {onSave ? (
        <Pressable
          onPress={start}
          accessibilityRole="button"
          accessibilityLabel="Change the price"
          className="flex-row items-center"
          style={{ gap: 4 }}
        >
          <Ionicons name="create-outline" size={12} color="#9CA3AF" />
          {text}
        </Pressable>
      ) : (
        text
      )}
    </View>
  );
}
