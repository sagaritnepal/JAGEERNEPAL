// lib/components/finance/DateRangeFilter.tsx
import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DateField } from '../DateTimeFields';
import { useCalendarMode, type CalendarMode } from '../../hooks/useCalendarMode';
import { BS_MONTHS, adStringToBs, bsDaysInMonth, bsToAdString } from '../../utils/nepaliDate';
import { localTodayIso } from '../../utils/localDate';

// Dates throughout are 'YYYY-MM-DD'; '' means "no limit on this side".

function shiftDay(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const s = new Date(y, m - 1, d + delta);
  return `${s.getFullYear()}-${String(s.getMonth() + 1).padStart(2, '0')}-${String(s.getDate()).padStart(2, '0')}`;
}

/** "Aswin 14" (Bikram Sambat) or "Oct 1" - short enough for a button. */
function shortLabel(ymd: string, mode: CalendarMode): string {
  if (mode === 'ad') {
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  const bs = adStringToBs(ymd);
  return bs ? `${BS_MONTHS[bs.month]} ${bs.date}` : ymd;
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const ymdOf = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** The first and last day ('YYYY-MM-DD') of the calendar month `delta` months from the one `ymd` is
 * in - a Bikram Sambat month when the app is read in BS (the calendar Nepal runs on), a Gregorian
 * one otherwise. A date outside the BS range the library supports is read as Gregorian. */
export function monthRange(ymd: string, delta: number, mode: CalendarMode): { start: string; end: string } {
  if (mode === 'bs') {
    const bs = adStringToBs(ymd);
    if (bs) {
      const index = bs.year * 12 + bs.month + delta;
      const year = Math.floor(index / 12);
      const month = index - year * 12;
      try {
        return { start: bsToAdString(year, month, 1), end: bsToAdString(year, month, bsDaysInMonth(year, month)) };
      } catch {
        // outside the supported years - fall through to the Gregorian month
      }
    }
  }
  const [y, m] = ymd.split('-').map(Number);
  return { start: ymdOf(new Date(y, m - 1 + delta, 1)), end: ymdOf(new Date(y, m + delta, 0)) };
}

/** "Aswin 2083" (BS) or "Oct 2026" when `from`..`to` is exactly one whole calendar month, else null. */
export function monthLabelOf(from: string, to: string, mode: CalendarMode): string | null {
  if (!from || !to) return null;
  const bounds = monthRange(from, 0, mode);
  if (bounds.start !== from || bounds.end !== to) return null;
  if (mode === 'bs') {
    const bs = adStringToBs(from);
    return bs ? `${BS_MONTHS[bs.month]} ${bs.year}` : null;
  }
  const [y, m] = from.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

function rangeLabel(from: string, to: string, mode: CalendarMode): string {
  if (from === ALL_TIME_FROM && !to) return 'All Time';
  // A whole month reads as the month - "Aswin 2083" - not as its first and last day.
  const month = monthLabelOf(from, to, mode);
  if (month) return month;
  if (from && to && from === to) {
    // Today and yesterday by name - they are the days stepped to most, and the arrows beside the
    // button would otherwise leave it saying a date.
    const today = localTodayIso();
    if (from === today) return 'Today';
    if (from === shiftDay(today, -1)) return 'Yesterday';
    return shortLabel(from, mode);
  }
  if (from && to) {
    // Two days of one month read "Aswin 14 – 28", not "Aswin 14 – Aswin 28": it is shorter, so a
    // button of one fixed size can hold it.
    const a = shortLabel(from, mode);
    const b = shortLabel(to, mode);
    const month = (label: string) => label.slice(0, label.lastIndexOf(' '));
    return month(a) === month(b) ? `${a} – ${b.slice(b.lastIndexOf(' ') + 1)}` : `${a} – ${b}`;
  }
  return from ? `From ${shortLabel(from, mode)}` : `Until ${shortLabel(to, mode)}`;
}

const ALL_TIME_FROM = '2000-01-01';

/** Whether `from`..`to` is exactly one whole year of the calendar the app is read in. */
function isWhole(from: string, to: string, _unit: 'year', mode: CalendarMode): boolean {
  if (mode === 'bs') {
    const bs = adStringToBs(from);
    if (!bs) return false;
    try {
      return from === bsToAdString(bs.year, 0, 1) && to === bsToAdString(bs.year, 11, bsDaysInMonth(bs.year, 11));
    } catch {
      return false;
    }
  }
  return /^\d{4}-01-01$/.test(from) && to === `${from.slice(0, 4)}-12-31`;
}

type ReadyRange = { key: string; label: string; sub?: string; from: string; to: string };

/** The ready-made ranges every date filter offers - the same "Select Date" list AIBIZTECH has: Today, Yesterday, This Week,
 * This Month, Last Month, This Year, This Fiscal Year (Shrawan to Asar), All Time. "This Year" is the BS year when the app is read
 * in BS, else the Gregorian one; the fiscal year is always Shrawan to Asar. All Time has no end, so a bill dated ahead still shows. */
export function readyRanges(today: string, mode: CalendarMode): ReadyRange[] {
  const [y, m, d] = today.split('-').map(Number);
  const weekStart = ymdOf(new Date(y, m - 1, d - new Date(y, m - 1, d).getDay()));
  const month = monthRange(today, 0, mode);
  const last = monthRange(today, -1, mode);
  let year = { start: `${y}-01-01`, end: `${y}-12-31` };
  let fiscal: { start: string; end: string; name: string } | null = null;
  const bs = adStringToBs(today);
  if (bs) {
    try {
      if (mode === 'bs') year = { start: bsToAdString(bs.year, 0, 1), end: bsToAdString(bs.year, 11, bsDaysInMonth(bs.year, 11)) };
      const fy = bs.month >= 3 ? bs.year : bs.year - 1;
      fiscal = {
        start: bsToAdString(fy, 3, 1),
        end: bsToAdString(fy + 1, 2, bsDaysInMonth(fy + 1, 2)),
        name: `FY ${fy}/${String(fy + 1).slice(-2)}`,
      };
    } catch {
      // outside the BS years the library knows - the Gregorian year stays, and there is no fiscal year
    }
  }
  return [
    { key: 'today', label: 'Today', from: today, to: today },
    { key: 'yesterday', label: 'Yesterday', from: shiftDay(today, -1), to: shiftDay(today, -1) },
    { key: 'week', label: 'This Week', from: weekStart, to: shiftDay(weekStart, 6) },
    { key: 'month', label: 'This Month', from: month.start, to: month.end },
    { key: 'lastMonth', label: 'Last Month', from: last.start, to: last.end },
    { key: 'year', label: 'This Year', from: year.start, to: year.end },
    ...(fiscal ? [{ key: 'fiscal', label: 'This Fiscal Year', sub: fiscal.name, from: fiscal.start, to: fiscal.end }] : []),
    { key: 'all', label: 'All Time', from: ALL_TIME_FROM, to: '' },
  ];
}

const POPUP_PRESETS = [
  { label: '7 days', days: 7 },
  { label: '14 days', days: 14 },
  { label: '30 days', days: 30 },
] as const;

/** The date button is always this wide - about what a date used to be ("Aswin 25"), with room for "Yesterday" and a month's range
 * ("Aswin 14 – 28"). A longer label is cut short rather than making the button, and the arrows beside it, move. */
const BUTTON_WIDTH = 150;

const shortMonthOf = (name: string) => name.slice(0, 3);
/** "2083 Mag 01" (BS) or "2026 Jan 01" (AD): the line under each choice, as AIBIZTECH writes it. */
function dayText(ymd: string, mode: CalendarMode): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (mode === 'bs') {
    const bs = adStringToBs(ymd);
    if (bs) return `${bs.year} ${shortMonthOf(BS_MONTHS[bs.month])} ${pad2(bs.date)}`;
  }
  return `${y} ${new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short' })} ${pad2(d)}`;
}
const spanText = (from: string, to: string, mode: CalendarMode) =>
  !to ? `From ${dayText(from, mode)}` : from === to ? dayText(from, mode) : `${dayText(from, mode)} - ${dayText(to, mode)}`;

/** A day the way a Custom Date box shows it: in the calendar the app is read in, the other one under it. */
const otherMode = (mode: CalendarMode): CalendarMode => (mode === 'bs' ? 'ad' : 'bs');
function longDay(ymd: string, mode: CalendarMode): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (mode === 'bs') {
    const bs = adStringToBs(ymd);
    if (bs) return `${bs.date} ${BS_MONTHS[bs.month]} ${bs.year} BS`;
  }
  return `${d} ${new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short' })} ${y} AD`;
}

/** The date Filter button and its "Select Date" sheet - the one AIBIZTECH has: a card in the middle of the screen listing Today,
 * Yesterday, This Week, This Month, Last Month, This Year, This Fiscal Year, All Time and Custom Date, each with the dates it covers under
 * its name and a round tick on the right for the one in use. Custom Date opens From and To boxes (a day in the calendar the app is read
 * in, the other calendar under it) and an Apply button. A page can add its own `shortcuts` (its resting view ...) at the top of the list. */
function DateFilterDropdown({ from, to, onApply, idleLabel = 'Filter', shortcuts = [], presets = true }: {
  from: string;
  to: string;
  onApply: (from: string, to: string) => void;
  /** What the button says while no range is on - a page with a default range can name it ("Today"). */
  idleLabel?: string;
  /** Ranges only the page knows how to set (its resting day, "all time"), listed first. */
  shortcuts?: { label: string; on: boolean; onSelect: () => void }[];
  /** The ready-made ranges (Today ... All Time), between the shortcuts and Custom Date. */
  presets?: boolean;
}) {
  const [mode] = useCalendarMode();
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);
  const active = !!from || !!to;
  const today = localTodayIso();

  const taken = new Set(shortcuts.map((x) => x.label.toLowerCase()));
  const ready = presets ? readyRanges(today, mode).filter((r) => !taken.has(r.label.toLowerCase())) : [];
  const matchesReady = ready.some((r) => from === r.from && to === r.to);
  const matchesShortcut = shortcuts.some((x) => x.on);
  const customOn = active && !matchesReady && !matchesShortcut;

  const openSheet = () => {
    setDraftFrom(from);
    setDraftTo(to);
    setCustom(false);
    setOpen(true);
  };
  const close = () => setOpen(false);
  const applyRange = (f: string, t: string) => {
    close();
    onApply(f, t);
  };
  const applyCustom = () => {
    if (!draftFrom || !draftTo) return;
    // A From after the To is just the two the wrong way round.
    if (draftFrom > draftTo) applyRange(draftTo, draftFrom);
    else applyRange(draftFrom, draftTo);
  };

  const row = (key: string, label: string, sub: string | undefined, on: boolean, onPress: () => void) => (
    <Pressable
      key={key}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      className="flex-row items-center px-6 py-3"
      style={{ gap: 12 }}
    >
      <View className="flex-1">
        <Text className="text-sm font-semibold text-gray-900" numberOfLines={1}>{label}</Text>
        {sub ? <Text className="mt-0.5 text-xs text-gray-500" numberOfLines={1} style={{ textTransform: 'none' }}>{sub}</Text> : null}
      </View>
      <View className="h-5 w-5 items-center justify-center rounded-full border-2" style={{ borderColor: on ? '#10B981' : '#CBD5E1' }}>
        {on ? <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: '#10B981' }} /> : null}
      </View>
    </Pressable>
  );

  const box = (label: string, value: string, set: (v: string) => void) => (
    <View className="rounded-xl border border-gray-200 bg-white px-4 py-3">
      <Text className="mb-1 text-xs font-semibold text-gray-500">{label}</Text>
      <DateField value={value} onChange={(v) => v && set(v)} />
      {value ? <Text className="mt-1 text-xs text-gray-500" style={{ textTransform: 'none' }}>{longDay(value, otherMode(mode))}</Text> : null}
    </View>
  );

  return (
    <>
      <View className="flex-row items-center" style={{ gap: 6 }}>
        <Pressable
          onPress={openSheet}
          accessibilityRole="button"
          accessibilityLabel="Select date"
          className="h-9 flex-row items-center rounded-lg border border-gray-200 bg-white px-3"
          // One size whatever it says ("Today", "Aswin 25", a range): the arrows beside it would
          // otherwise shift about every time the day changes.
          style={{ gap: 8, width: BUTTON_WIDTH }}
        >
          <Ionicons name="calendar-outline" size={14} color="#2563EB" />
          <Text className="flex-1 text-xs font-bold text-gray-800" numberOfLines={1}>
            {active ? rangeLabel(from, to, mode) : idleLabel}
          </Text>
        </Pressable>
      </View>

      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <Pressable className="flex-1 items-center justify-center bg-black/50 p-4" onPress={close}>
          <Pressable className="w-full overflow-hidden rounded-3xl bg-white" style={{ maxWidth: 384, maxHeight: '90%', boxShadow: '0 20px 50px rgba(16,24,40,0.25)' }} onPress={() => {}}>
            <View className="flex-row items-center justify-between border-b border-gray-100 px-6 py-4">
              <Text className="text-lg font-bold text-gray-900">Select Date</Text>
              <Pressable onPress={close} hitSlop={8} accessibilityLabel="Close">
                <Ionicons name="close" size={20} color="#94A3B8" />
              </Pressable>
            </View>

            {custom ? (
              <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
                <Pressable onPress={() => setCustom(false)} className="flex-row items-center" style={{ gap: 4 }}>
                  <Ionicons name="chevron-back" size={16} color="#2563EB" />
                  <Text className="text-sm font-semibold text-blue-600">All options</Text>
                </Pressable>
                {box('From', draftFrom, (v) => {
                  setDraftFrom(v);
                  if (draftTo && draftTo < v) setDraftTo('');
                })}
                {box('To', draftTo, setDraftTo)}
                <Pressable
                  onPress={applyCustom}
                  disabled={!draftFrom || !draftTo}
                  accessibilityLabel="Apply dates"
                  className="h-11 flex-row items-center justify-center rounded-lg"
                  style={{ gap: 8, backgroundColor: '#2563EB', opacity: !draftFrom || !draftTo ? 0.5 : 1 }}
                >
                  <Ionicons name="checkmark" size={16} color="#FFFFFF" />
                  <Text className="text-sm font-semibold text-white">Apply</Text>
                </Pressable>
              </ScrollView>
            ) : (
              <ScrollView style={{ paddingVertical: 4 }}>
                {shortcuts.map((x) =>
                  row(x.label, x.label, undefined, x.on, () => {
                    close();
                    x.onSelect();
                  })
                )}
                {ready.map((r) =>
                  row(
                    r.key,
                    r.label,
                    r.key === 'all' ? 'See Transactions of all time' : r.key === 'fiscal' ? `${r.sub} · Shrawan to Asar` : spanText(r.from, r.to, mode),
                    from === r.from && to === r.to,
                    () => applyRange(r.from, r.to)
                  )
                )}
                {row('custom', 'Custom Date', customOn ? spanText(from, to, mode) : 'Select date from calendar', customOn, () => {
                  setCustom(true);
                })}
              </ScrollView>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

/** The date Filter button: the ready-made ranges (Today ... All Time) and a Custom Date hang from it as a menu; a page can add its
 * own `shortcuts` (its resting view ...) at the top of it. */
export function DateFilterButton(props: {
  from: string;
  to: string;
  onApply: (from: string, to: string) => void;
  /** What the button says while no range is on - a page with a default range can name it ("Today"). */
  idleLabel?: string;
  /** Kept so older callers still compile; the menu is always how it opens now. */
  dropdown?: boolean;
  /** Ranges only the page knows how to set (its resting day ...), listed first in the menu. */
  shortcuts?: { label: string; on: boolean; onSelect: () => void }[];
  /** Whether the ready-made ranges are listed (they are by default). */
  presets?: boolean;
}) {
  const { dropdown: _dropdown, ...rest } = props;
  return <DateFilterDropdown {...rest} />;
}

/** The arrow beside the date button: one day back, or one day forward. */
export function DayStepButton({
  direction,
  disabled,
  onPress,
  unit = 'day',
}: {
  direction: 'back' | 'forward';
  disabled?: boolean;
  onPress: () => void;
  /** What one press moves by (for the screen reader). */
  unit?: 'day' | 'month';
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={direction === 'back' ? `Previous ${unit}` : `Next ${unit}`}
      className="h-9 w-9 items-center justify-center rounded-lg border border-gray-300 bg-white"
      style={{ opacity: disabled ? 0.4 : 1 }}
    >
      <Ionicons name={direction === 'back' ? 'chevron-back' : 'chevron-forward'} size={17} color="#374151" />
    </Pressable>
  );
}

/** The date control for a report page: an arrow back, the date button with its menu (the page's own
 * shortcuts, This month and a custom range), and an arrow forward.
 *
 * `from` / `to` are 'YYYY-MM-DD'; both '' is the page's resting view (named by `idleLabel` - "This
 * year", "All dates"). The arrows page by calendar month - a Bikram Sambat month when the app is read
 * in BS: the first press from anywhere lands on the month the period ends in (this month, from the
 * resting view), then each press is one month earlier, or later as far as the current month. */
export function DateStepFilter({
  from,
  to,
  onChange,
  idleLabel,
  shortcuts = [],
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  /** What the button says while neither date is set. */
  idleLabel: string;
  /** The page's own ready-made ranges, listed first in the menu. */
  shortcuts?: { label: string; on: boolean; onSelect: () => void }[];
}) {
  const [mode] = useCalendarMode();
  const today = localTodayIso();
  const resting = !from && !to;
  const thisMonth = monthRange(today, 0, mode);

  /** The range a press lands on, or null when there is nowhere to go (nothing past today). Like AIBIZTECH: a whole month steps a
   * month, a year a year, a fiscal year a fiscal year, any other stretch (a day, a week, a custom range) by its own length.
   * From "All Time" or no range, back goes to this month. */
  function target(delta: -1 | 1): { start: string; end: string } | null {
    if (resting || (from === ALL_TIME_FROM && !to)) return delta < 0 ? thisMonth : null;
    const anchor = to || today;
    const kind = readyRanges(today, mode).find((r) => r.from === from && r.to === to)?.key;
    const current = monthRange(anchor, 0, mode);
    let next: { start: string; end: string } | null = null;
    if (from === current.start && anchor === current.end) {
      next = monthRange(current.start, delta, mode);
    } else if (kind === 'year' || kind === 'fiscal' || isWhole(from, anchor, 'year', mode)) {
      const [fy, fm, fd] = from.split('-').map(Number);
      const bs = adStringToBs(from);
      try {
        if (kind === 'fiscal' && bs) {
          const y = bs.year + delta;
          next = { start: bsToAdString(y, 3, 1), end: bsToAdString(y + 1, 2, bsDaysInMonth(y + 1, 2)) };
        } else if (mode === 'bs' && bs) {
          const y = bs.year + delta;
          next = { start: bsToAdString(y, 0, 1), end: bsToAdString(y, 11, bsDaysInMonth(y, 11)) };
        } else {
          next = { start: `${fy + delta}-${pad2(fm)}-${pad2(fd)}`, end: `${fy + delta}-12-31` };
        }
      } catch {
        next = null;
      }
    } else {
      const len = Math.round((new Date(`${anchor}T00:00:00`).getTime() - new Date(`${from}T00:00:00`).getTime()) / 864e5) + 1;
      next = { start: shiftDay(from, delta * len), end: shiftDay(anchor, delta * len) };
    }
    return next && !(delta > 0 && next.start > today) ? next : null;
  }
  const back = target(-1);
  const forward = target(1);

  return (
    <View className="flex-row items-center" style={{ gap: 6 }}>
      <DayStepButton direction="back" unit="month" disabled={!back} onPress={() => back && onChange(back.start, back.end)} />
      <DateFilterButton
        dropdown
        from={from}
        to={to}
        idleLabel={idleLabel}
        onApply={onChange}
        shortcuts={shortcuts}
      />
      <DayStepButton direction="forward" unit="month" disabled={!forward} onPress={() => forward && onChange(forward.start, forward.end)} />
    </View>
  );
}
