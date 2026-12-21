// lib/utils/duplicateEntry.ts
import { supabase } from '../supabase';
import { localTodayIso } from './localDate';
import { showAlert } from './alert';
import { formatMoney } from './money';

type Table = 'customer_ledger_entries' | 'vendor_ledger_entries';

export interface DuplicateHit {
  receipt_no: string | null;
  entry_date: string | null;
  created_at: string;
}

/** The day an entry belongs to, as the ledger shows it: its entry date, else the day it was saved (local). */
function dayOf(entryDate: string | null, createdAt: string): string {
  if (entryDate) return entryDate.slice(0, 10);
  const d = new Date(createdAt);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * An entry typed in by hand that looks the same as one already saved: same person, same direction,
 * same amount, same day. Real repeats happen (a daily fuel top-up), so this only finds it - the caller
 * asks before saving, it never blocks.
 */
export async function findDuplicateEntry(opts: {
  table: Table;
  ownerId: string;
  partyId: string;
  entryType: 'debit' | 'credit';
  amount: number;
  /** YYYY-MM-DD; today when empty. */
  date?: string | null;
}): Promise<DuplicateHit | null> {
  const partyColumn = opts.table === 'vendor_ledger_entries' ? 'vendor_id' : 'customer_id';
  const day = opts.date || localTodayIso();
  const { data, error } = await (supabase.from(opts.table) as any)
    .select('receipt_no, entry_date, created_at')
    .eq('owner_id', opts.ownerId)
    .eq(partyColumn, opts.partyId)
    .eq('entry_type', opts.entryType)
    .eq('source', 'manual')
    .eq('amount', opts.amount)
    .order('created_at', { ascending: false })
    .limit(30);
  if (error || !data) return null; // a failed check never stops a save
  return (data as DuplicateHit[]).find((r) => dayOf(r.entry_date, r.created_at) === day) ?? null;
}

/** Asks whether to save anyway. Resolves true to go ahead, false to stop. */
export function confirmSaveAnyway(title: string, message: string): Promise<boolean> {
  return new Promise((resolve) => {
    showAlert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Save anyway', onPress: () => resolve(true) },
    ]);
  });
}

/** The usual wording, for one person and amount. */
export function duplicateMessage(name: string, amount: number, hit: DuplicateHit): string {
  const ref = hit.receipt_no ? ` (No. ${hit.receipt_no})` : '';
  return `${name} already has an entry of NPR ${formatMoney(amount)} on this day${ref}. Is this a second, separate one?`;
}
