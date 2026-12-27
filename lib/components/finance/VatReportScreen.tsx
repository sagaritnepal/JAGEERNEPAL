// lib/components/finance/VatReportScreen.tsx
import { useMemo, useState } from 'react';
import { View, Text } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuthStore } from '../../hooks/useAuth';
import { useCameFrom } from '../../hooks/useCameFrom';
import { useCalendarMode } from '../../hooks/useCalendarMode';
import { useSupabaseQuery } from '../../hooks/useSupabase';
import { BackButton, BookPage, BookStat, BookStats, BookTable, FilterTabs, ToolbarSearch, money, useBookLayout, useBookToolbar, type BookColumn } from './BookKit';
import { DateStepFilter, monthLabelOf, monthRange } from './DateRangeFilter';
import { useReportActions } from './PrintButton';
import { highlightText } from './Highlight';
import { nameCaps } from '../../utils/nameCaps';
import { toBsHistoryLabel } from '../../utils/nepaliDate';
import { localTodayIso } from '../../utils/localDate';
import type { PrintReport } from '../../utils/printReport';
import type { BusinessTransaction } from '../../../types/database.types';

type Book = 'sale' | 'purchase';

const BOOKS: { key: Book; label: string }[] = [
  { key: 'sale', label: 'Sales VAT' },
  { key: 'purchase', label: 'Purchase VAT' },
];

interface VatRow {
  id: string;
  /** 'YYYY-MM-DD' */
  day: string;
  billNo: string;
  party: string;
  pan: string;
  items: string;
  /** The bill's total, VAT included. */
  total: number;
  /** What carries VAT: the total less the VAT. 0 on a bill with no VAT. */
  taxable: number;
  /** A bill with no VAT on it: its whole total. */
  nonTaxable: number;
  vat: number;
}

const dayOf = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : localTodayIso());

/** VAT Report: the Sales Book (what VAT was charged) and the Purchase Book (what VAT was paid), by month, laid out as
 * the Inland Revenue Department's registers - date, invoice no., the other party's name and PAN, what was bought or
 * sold, the bill total, the part with no VAT, the taxable amount and the VAT - for filing the monthly return.
 * A bill's total includes its VAT (see the bill form: total = items - discount + VAT). A bill with no VAT counts as
 * non-taxable. Expense bills that carry VAT belong in the Purchase Book too. */
export function VatReportScreen({ basePath }: { basePath: string }) {
  const layout = useBookLayout();
  const cameFrom = useCameFrom(basePath);
  const [mode] = useCalendarMode();
  const userId = useAuthStore((state) => state.session?.user.id);
  const profile = useAuthStore((state) => state.profile);
  const { data: transactions } = useSupabaseQuery('business_transactions', {
    filters: userId ? { owner_id: userId } : {},
    orderBy: { column: 'created_at', ascending: false },
    all: true,
    enabled: !!userId,
  });
  const { data: customers } = useSupabaseQuery('customers', { filters: userId ? { owner_id: userId } : {}, enabled: !!userId });
  const panById = useMemo(() => new Map((customers ?? []).map((c) => [c.id, (c.vat_pan_no ?? '').trim()])), [customers]);

  const [book, setBook] = useState<Book>('sale');
  const [search, setSearch] = useState('');
  // The return is filed a month at a time: the page opens on this month.
  const [range, setRange] = useState(() => {
    const m = monthRange(localTodayIso(), 0, mode);
    return { from: m.start, to: m.end };
  });
  const needle = search.trim().toLowerCase();

  const rowsOf = (kind: Book): VatRow[] =>
    (transactions ?? [])
      .filter((t: BusinessTransaction) => (kind === 'sale' ? t.type === 'sale' : t.type === 'purchase' || (t.type === 'expense' && Number(t.vat_amount) > 0)))
      .map((t): VatRow => {
        const day = dayOf(t.bill_date ?? t.created_at);
        const total = Number(t.amount) || 0;
        const vat = Number(t.vat_amount) || 0;
        return {
          id: t.id,
          day,
          billNo: t.bill_no ?? '',
          party: nameCaps(t.party_name ?? '') || 'No party',
          pan: (t.vat_pan_no ?? '').trim() || (t.customer_id ? panById.get(t.customer_id) ?? '' : ''),
          items: (t.items ?? []).map((i) => i.description).filter(Boolean).join(', '),
          total,
          taxable: vat > 0 ? total - vat : 0,
          nonTaxable: vat > 0 ? 0 : total,
          vat,
        };
      })
      .filter((r) => (!range.from || r.day >= range.from) && (!range.to || r.day <= range.to))
      .sort((a, b) => a.day.localeCompare(b.day) || a.billNo.localeCompare(b.billNo, undefined, { numeric: true }));

  const salesRows = useMemo(() => rowsOf('sale'), [transactions, range.from, range.to, panById]);
  const purchaseRows = useMemo(() => rowsOf('purchase'), [transactions, range.from, range.to, panById]);
  const rows = book === 'sale' ? salesRows : purchaseRows;
  const shown = useMemo(
    () => (needle ? rows.filter((r) => `${r.party} ${r.pan} ${r.billNo} ${r.items}`.toLowerCase().includes(needle)) : rows),
    [rows, needle]
  );
  const sum = (list: VatRow[], key: 'total' | 'taxable' | 'nonTaxable' | 'vat') => list.reduce((s, r) => s + r[key], 0);
  const outputVat = sum(salesRows, 'vat');
  const inputVat = sum(purchaseRows, 'vat');
  const net = outputVat - inputVat;
  const noPan = shown.filter((r) => r.vat > 0 && !r.pan).length;
  const bookName = book === 'sale' ? 'Sales Book (VAT)' : 'Purchase Book (VAT)';
  const otherWord = book === 'sale' ? "Buyer's" : "Seller's";
  const monthName = monthLabelOf(range.from, range.to, mode);
  const periodText = monthName ?? (range.from || range.to ? `${range.from ? toBsHistoryLabel(range.from) : 'Start'} - ${range.to ? toBsHistoryLabel(range.to) : 'Today'}` : 'All dates');

  function buildReport(): PrintReport {
    return {
      title: bookName,
      businessName: profile?.business_name ?? profile?.full_name ?? '',
      subtitle: [periodText, profile?.business_vat_no ? `PAN ${profile.business_vat_no}` : null].filter(Boolean).join(' · '),
      printedOn: toBsHistoryLabel(localTodayIso()),
      summary: [
        { label: 'Taxable amount', value: `NPR ${money(sum(shown, 'taxable'))}` },
        { label: book === 'sale' ? 'VAT charged' : 'VAT paid', value: `NPR ${money(sum(shown, 'vat'))}` },
        { label: 'Non-taxable', value: `NPR ${money(sum(shown, 'nonTaxable'))}` },
      ],
      sections: [
        {
          columns: [
            { label: 'SN' },
            { label: 'Date (Miti)' },
            { label: 'Invoice No.' },
            { label: `${otherWord} Name` },
            { label: `${otherWord} PAN` },
            { label: 'Goods / Services' },
            { label: 'Total (NPR)', align: 'right' },
            { label: 'Non-taxable', align: 'right' },
            { label: 'Taxable Amount', align: 'right' },
            { label: 'VAT', align: 'right' },
          ],
          rows: shown.map((r, n) => [String(n + 1), toBsHistoryLabel(r.day), r.billNo, r.party, r.pan, r.items, money(r.total), r.nonTaxable ? money(r.nonTaxable) : '', r.taxable ? money(r.taxable) : '', r.vat ? money(r.vat) : '']),
          footer: ['', '', '', '', '', 'Total', money(sum(shown, 'total')), money(sum(shown, 'nonTaxable')), money(sum(shown, 'taxable')), money(sum(shown, 'vat'))],
          emptyText: 'No bills in this period.',
        },
      ],
      note: `Output VAT ${money(outputVat)} less input VAT ${money(inputVat)} = ${net >= 0 ? 'VAT payable' : 'VAT credit'} NPR ${money(Math.abs(net))}. A bill with no VAT is shown as non-taxable.`,
    };
  }
  const reportButtons = useReportActions(() => buildReport());

  const toolbar = useBookToolbar(
    {
      wide: layout.wide,
      left: layout.wide && !cameFrom ? undefined : () => <BackButton onPress={cameFrom?.back ?? (() => router.back())} label={cameFrom?.label} />,
      inBarMinWidth: 1240,
      right: (inBar) => (
        <>
          <ToolbarSearch value={search} onChange={setSearch} placeholder="Search name, PAN, bill" wide={inBar} />
          <FilterTabs options={BOOKS} value={book} onChange={setBook} />
          <DateStepFilter
            from={range.from}
            to={range.to}
            onChange={(f, t) => setRange({ from: f, to: t })}
            idleLabel="All dates"
            shortcuts={[{ label: 'All dates', on: !range.from && !range.to, onSelect: () => setRange({ from: '', to: '' }) }]}
          />
          {reportButtons}
        </>
      ),
    },
    [search, book, range.from, range.to, cameFrom?.label, profile?.business_name]
  );

  const cell = (text: string, strong?: boolean) => (
    <Text className={`text-[12.5px] ${strong ? 'font-semibold text-gray-800' : 'text-gray-600'}`} numberOfLines={1}>
      {text || '—'}
    </Text>
  );
  const figure = (value: number, color = '#111827') => (
    <Text className="text-[12.5px] font-semibold" style={{ color: value ? color : '#D1D5DB' }} numberOfLines={1}>
      {value ? money(value) : '—'}
    </Text>
  );
  const columns: BookColumn<VatRow>[] = layout.full
    ? [
        { key: 'sn', label: 'SN', width: 48, render: (_r, i) => <Text className="text-[12.5px] text-gray-500">{i + 1}</Text> },
        { key: 'date', label: 'Date (Miti)', width: 130, render: (r) => cell(toBsHistoryLabel(r.day)) },
        { key: 'bill', label: 'Invoice No.', width: 100, render: (r) => cell(r.billNo, true) },
        { key: 'party', label: `${otherWord} Name`, render: (r) => <Text className="text-[13px] font-medium text-gray-900" numberOfLines={1}>{highlightText(r.party, search)}</Text> },
        {
          key: 'pan',
          label: `${otherWord} PAN`,
          width: 120,
          render: (r) => (r.pan ? cell(r.pan) : r.vat > 0 ? <Text className="text-[11.5px] font-bold" style={{ color: '#B45309' }} numberOfLines={1}>No PAN</Text> : cell('')),
        },
        { key: 'items', label: 'Goods / Services', width: 200, render: (r) => cell(r.items) },
        { key: 'total', label: 'Total', width: 110, align: 'right', render: (r) => figure(r.total) },
        { key: 'non', label: 'Non-taxable', width: 110, align: 'right', render: (r) => figure(r.nonTaxable, '#6B7280') },
        { key: 'taxable', label: 'Taxable', width: 110, align: 'right', render: (r) => figure(r.taxable) },
        { key: 'vat', label: 'VAT', width: 100, align: 'right', render: (r) => figure(r.vat, '#1D4ED8') },
      ]
    : [
        {
          key: 'party',
          label: `${otherWord} / Bill`,
          render: (r) => (
            <View style={{ minWidth: 0, gap: 2 }}>
              <Text className="text-[13px] font-medium text-gray-900" numberOfLines={1}>
                {highlightText(r.party, search)}
              </Text>
              <Text className="text-[11px] text-gray-400" numberOfLines={1}>
                {[toBsHistoryLabel(r.day), r.billNo ? `Bill ${r.billNo}` : null, r.pan ? `PAN ${r.pan}` : r.vat > 0 ? 'No PAN' : null].filter(Boolean).join(' · ')}
              </Text>
            </View>
          ),
        },
        { key: 'taxable', label: 'Taxable', width: 84, align: 'right', render: (r) => figure(r.taxable) },
        { key: 'vat', label: 'VAT', width: 70, align: 'right', render: (r) => figure(r.vat, '#1D4ED8') },
      ];

  return (
    <BookPage wide={layout.wide}>
      {toolbar}

      <BookStats>
        <BookStat label={`Output VAT (sales) · ${salesRows.length}`} value={`NPR ${money(outputVat)}`} color="#1D4ED8" onPress={() => setBook('sale')} />
        <BookStat label={`Input VAT (purchases) · ${purchaseRows.length}`} value={`NPR ${money(inputVat)}`} color="#B45309" onPress={() => setBook('purchase')} />
        <BookStat label={net >= 0 ? 'VAT payable' : 'VAT credit'} value={`NPR ${money(Math.abs(net))}`} color={net >= 0 ? '#DC2626' : '#059669'} />
        <BookStat label="Taxable amount" value={`NPR ${money(sum(shown, 'taxable'))}`} color="#374151" />
      </BookStats>

      {shown.length === 0 ? (
        <View className="items-center rounded-xl border border-gray-300 bg-white py-10">
          <Ionicons name="receipt-outline" size={28} color="#D1D5DB" />
          <Text className="mt-2 text-gray-500">{needle ? `Nothing matches "${search.trim()}".` : 'No bills in this period.'}</Text>
        </View>
      ) : (
        <BookTable
          columns={columns}
          rows={shown}
          rowKey={(r) => r.id}
          footer={{
            label: `${shown.length} ${shown.length === 1 ? 'bill' : 'bills'} · Total`,
            cells: {
              total: <Text className="text-[13px] font-extrabold text-gray-900">{money(sum(shown, 'total'))}</Text>,
              non: <Text className="text-[13px] font-extrabold text-gray-900">{money(sum(shown, 'nonTaxable'))}</Text>,
              taxable: <Text className="text-[13px] font-extrabold text-gray-900">{money(sum(shown, 'taxable'))}</Text>,
              vat: <Text className="text-[13px] font-extrabold" style={{ color: '#1D4ED8' }}>{money(sum(shown, 'vat'))}</Text>,
            },
          }}
        />
      )}

      <Text className="px-1 text-[11.5px] leading-[17px] text-gray-400">
        {bookName} for {periodText}. A bill's total includes its VAT; the taxable amount is the total less the VAT, and a bill with no VAT counts as non-taxable.
        {noPan > 0 ? ` ${noPan} ${noPan === 1 ? 'bill has' : 'bills have'} VAT but no ${otherWord.toLowerCase().replace("'s", '')} PAN - add it on the customer or the bill before filing.` : ''}
        {book === 'purchase' ? ' Expense bills that carry VAT are listed here too.' : ''}
      </Text>
    </BookPage>
  );
}
