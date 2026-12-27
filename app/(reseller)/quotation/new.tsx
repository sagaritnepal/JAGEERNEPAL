// app/(reseller)/quotation/new.tsx
import { createElement, useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, Image, Platform, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { useAuthStore } from '../../../lib/hooks/useAuth';
import { useSupabaseDelete, useSupabaseInsert, useSupabaseQuery, useSupabaseUpdate } from '../../../lib/hooks/useSupabase';
import { supabase } from '../../../lib/supabase';
import { DateField } from '../../../lib/components/DateTimeFields';
import { FormSection } from '../../../lib/components/finance/FormSection';
import { ContactPickerModal } from '../../../lib/components/ContactPickerModal';
import { usePhoneContacts } from '../../../lib/hooks/usePhoneContacts';
import { InventoryPickerModal, type InventoryPick } from '../../../lib/components/InventoryPickerModal';
import { WEB_SIDEBAR_MIN_WIDTH } from '../../../lib/components/web/WebSidebarShell';
import { toSafeImageUri } from '../../../lib/utils/image';
import { resizeImageForUpload } from '../../../lib/utils/resizeImage';
import { showAlert, getErrorMessage } from '../../../lib/utils/alert';
import { adStringToBsOrToday, nepaliFiscalYearSuffix, toBsLabel } from '../../../lib/utils/nepaliDate';
import { localTodayIso } from '../../../lib/utils/localDate';
import { parseAmount, decimalInput, digitsInput } from '../../../lib/utils/number';
import type { QuotationItem } from '../../../types/database.types';

const DEFAULT_TERMS = `Above price are Inclusive of VAT amount.
Order shall be confirmed only after the client company Purchase Order is received.
We will provide two-year parts replacement warranty from the date of purchase.
Warranty will be worthless, if one of the following is occurred:
Damage resulting from relocation, power fluctuation, and natural disasters.
Operating not with manufacturer specification or abuse or misuse.
Customer making himself any repair or modification.
50% in advance and remaining amount shall be paid within 15 days after the bill is received by the client after the completion of work.`;

// The terms printed on Mansa's own quotation (the NPPIL PABX quote): a line that starts with "- " is a sub-point of the line above.
const MANSA_TERMS = `Above price are inclusive of VAT amount.
Order shall be confirmed only after the client company Purchase Order is received.
We will provide one-year parts replacement warranty from the date of purchase.
Warranty will be worthless, if one of the following is occurred:
- Damage resulting from relocation, power fluctuation, natural disasters.
- Operating not with manufacturer specification or abuse or misuse.
- Customer making himself any repair or modification.
50 % in advance and remaining amount Must be paid within 15 days after the bill is received by the client after completion of the work.
Payment should be made within 15days after the bill is received by customer.`;

type QuoteTemplate = 'mansa' | 'standard';

// Every printed word of the Mansa quotation can be changed for one quote. A blank text falls back to what the company profile or
// the form already says (company name, address, phone, REG / VAT, the signature name and the "On Behalf of" line).
// The table designs the template editor offers.
const TABLE_DESIGNS: [string, string][] = [
  ['grid', 'Boxed'], ['rows', 'Lines only'], ['frame', 'Frame'],
  ['modern', 'Modern header'], ['minimal', 'Minimal'], ['double', 'Double border'], ['dotted', 'Dotted'],
];

const MANSA_DEFAULTS = {
  showLogo: true, showMrp: true, showDiscount: false, showTax: true,
  font: 'Calibri', accent: '#000000', headerFill: '', tableStyle: 'grid',
  companyName: '', address: '', contact: '', reg: '', vat: '',
  quoteLabel: 'Quote no.', dateLabel: 'Date:', heading: '',
  clientLabel: 'CLIENT:', addressLabel: 'Address:',
  colItem: 'Item', colSubject: 'Subject', colDescription: 'Description', colMrp: 'MRP', colDiscount: 'Discount', colRate: 'Rate', colQty: 'Qty', colAmount: 'Amount',
  unit: '(NRs.)', totalLabel: 'TOTAL (NRs.)', termsHeading: 'Terms & Conditions:',
  discountLabel: 'Discount', taxableLabel: 'Taxable Amount', vatLabel: '', vatRate: '13', grandLabel: 'G. Total', wordsLabel: 'Amount in words:',
  thanks: 'With Thanks & Regards,', behalf: '', signName: '', signTitle: 'Managing Director',
};
type MansaCustom = typeof MANSA_DEFAULTS;
// [key, label, hint] for the text boxes of the Customize section
const MANSA_TEXT_FIELDS: [keyof MansaCustom, string, string][] = [
  ['companyName', 'Company name', 'from the business profile'],
  ['address', 'Address line', 'from the business profile'],
  ['contact', 'Contact line', 'from the business profile'],
  ['reg', 'REG. NO', 'from the business profile'],
  ['vat', 'VAT NO', 'from the business profile'],
  ['quoteLabel', 'Quote no. label', ''],
  ['dateLabel', 'Date label', ''],
  ['heading', 'Heading', 'Quotation for <subject>'],
  ['clientLabel', 'Client label', ''],
  ['addressLabel', 'Client address label', ''],
  ['colItem', 'Column: Item', ''],
  ['colSubject', 'Column: Subject', ''],
  ['colDescription', 'Column: Description', ''],
  ['colMrp', 'Column: MRP', ''],
  ['colDiscount', 'Column: Discount', ''],
  ['colRate', 'Column: Rate', ''],
  ['colQty', 'Column: Qty', ''],
  ['colAmount', 'Column: Amount', ''],
  ['unit', 'Unit under the headings', ''],
  ['totalLabel', 'Total label', ''],
  ['discountLabel', 'Discount label', ''],
  ['taxableLabel', 'Taxable amount label', ''],
  ['vatLabel', 'VAT label', 'VAT <rate>%'],
  ['vatRate', 'VAT rate %', ''],
  ['grandLabel', 'Grand total label', ''],
  ['wordsLabel', 'Amount in words label', ''],
  ['termsHeading', 'Terms heading', ''],
  ['thanks', 'Closing line', ''],
  ['behalf', 'On Behalf of line', 'On Behalf of <company>,'],
  ['signName', 'Signed by', 'the Salesperson'],
  ['signTitle', 'Signer title', ''],
];

// A business's initials from its own name, e.g. "MANSA TECHNOLOGY PVT.
// LTD." -> "MTPL" - used as the last segment of a quote number, matching
// the real letterhead's "562/083/84/MTPL" convention for any business name,
// not just this one.
function businessInitials(name: string): string {
  return name
    .split(/\s+/)
    .map((word) => word.replace(/[^A-Za-z]/g, '')[0])
    .filter(Boolean)
    .join('')
    .toUpperCase();
}

interface ItemRow {
  photoUrl: string | null;
  subject: string;
  description: string;
  mrp: string;
  discount: string;
  rate: string;
  qty: string;
  /** From the Inventory: the item's model and its unit (pcs, kg ...). */
  model: string;
  unit: string;
}

function emptyRow(): ItemRow {
  return { photoUrl: null, subject: '', description: '', mrp: '', discount: '', rate: '', qty: '1', model: '', unit: '' };
}

// The letterhead's columns read MRP -> Discount -> Rate: Rate is the
// already-discounted unit price, so when it's filled in the discount is
// already inside it. Subtracting the discount again (as this used to) quoted
// every discounted line too low. Without a Rate, the unit price is MRP less
// the per-unit discount.
function rowUnitPrice(row: ItemRow): number {
  const rate = parseAmount(row.rate) ?? 0;
  if (rate > 0) return rate;
  const mrp = parseAmount(row.mrp) ?? 0;
  const discount = parseAmount(row.discount) ?? 0;
  return Math.max(0, mrp - discount);
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function below100(n: number): string {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
}
function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} Hundred` : '', r ? below100(r) : ''].filter(Boolean).join(' ');
}
/** A whole number in words the Nepali way (Thousand, Lakh, Crore). */
function intWords(n: number): string {
  if (n === 0) return '';
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const rest = n % 1000;
  return [
    crore ? `${intWords(crore)} Crore` : '',
    lakh ? `${below100(lakh)} Lakh` : '',
    thousand ? `${below100(thousand)} Thousand` : '',
    rest ? below1000(rest) : '',
  ].filter(Boolean).join(' ');
}
/** An amount written out, e.g. "Rupees Twelve Thousand Five Hundred Only". */
function amountInWords(amount: number): string {
  const rupees = Math.floor(Math.round(amount * 100) / 100);
  const paisa = Math.round((amount - rupees) * 100);
  if (rupees === 0 && paisa === 0) return 'Rupees Zero Only';
  const text = [intWords(rupees), paisa ? `${rupees ? 'and ' : ''}${below100(paisa)} Paisa` : ''].filter(Boolean).join(' ');
  return `Rupees ${text} Only`;
}

function rowAmount(row: ItemRow): number {
  return rowUnitPrice(row) * (Number(row.qty) || 0);
}

/** A line actually being quoted - blank rows left in the form are skipped
 * everywhere (total, PDF, saved copy) instead of printing as empty lines. */
function isFilledRow(row: ItemRow): boolean {
  return !!row.subject.trim();
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export default function NewQuotation() {
  const userId = useAuthStore((state) => state.session?.user.id);
  const profile = useAuthStore((state) => state.profile);
  const setProfile = useAuthStore((state) => state.setProfile);
  const updateProfile = useSupabaseUpdate('profiles');
  const insertQuotation = useSupabaseInsert('quotations');
  const insertTemplate = useSupabaseInsert('quotation_templates');
  const deleteTemplate = useSupabaseDelete('quotation_templates');
  const updateTemplate = useSupabaseUpdate('quotation_templates');
  const { data: savedTemplates } = useSupabaseQuery('quotation_templates', {
    filters: userId ? { owner_id: userId } : {},
    orderBy: { column: 'name' },
    enabled: !!userId,
  });

  const { data: myQuotations } = useSupabaseQuery('quotations', {
    filters: userId ? { owner_id: userId } : {},
    enabled: !!userId,
  });
  const { data: myFinanceItems } = useSupabaseQuery('finance_items', {
    filters: userId ? { owner_id: userId } : {},
    enabled: !!userId,
  });
  const { data: myProducts } = useSupabaseQuery('products', {
    filters: userId ? { seller_id: userId, seller_role: 'reseller' } : {},
    enabled: !!userId,
  });

  const nextSeq = useMemo(() => {
    const seqs = (myQuotations ?? []).map((q) => q.quote_seq).filter((n) => Number.isFinite(n));
    return (seqs.length ? Math.max(...seqs) : 0) + 1;
  }, [myQuotations]);

  // Business details: shown once until the reseller fills these in - every
  // future quote reuses what's saved on their profile.
  const hasBusinessInfo = !!profile?.business_name;
  const [editingBusiness, setEditingBusiness] = useState(false);
  const [bizName, setBizName] = useState(profile?.business_name ?? '');
  const [bizReg, setBizReg] = useState(profile?.business_reg_no ?? '');
  const [bizVat, setBizVat] = useState(profile?.business_vat_no ?? '');
  const [bizAddress, setBizAddress] = useState(profile?.business_address ?? '');
  const [bizPhone, setBizPhone] = useState(profile?.business_phone ?? '');
  const [bizLogoPath, setBizLogoPath] = useState(profile?.business_logo_path ?? null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [savingBusiness, setSavingBusiness] = useState(false);

  const [date, setDate] = useState(localTodayIso());
  const [quoteNo, setQuoteNo] = useState('');
  const [quoteNoTouched, setQuoteNoTouched] = useState(false);
  const [subject, setSubject] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientAddress, setClientAddress] = useState('');
  const [salespersonName, setSalespersonName] = useState(profile?.full_name ?? '');
  const [salespersonPhone, setSalespersonPhone] = useState(profile?.phone ?? '');
  const [template, setTemplate] = useState<QuoteTemplate>('mansa');
  const [cz, setCz] = useState<MansaCustom>(MANSA_DEFAULTS);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
  const [newTemplateName, setNewTemplateName] = useState('');
  const setC = <K extends keyof MansaCustom>(key: K, value: MansaCustom[K]) => setCz((prev) => ({ ...prev, [key]: value }));
  const [terms, setTerms] = useState(MANSA_TERMS);
  const [items, setItems] = useState<ItemRow[]>([emptyRow()]);
  const [pickerRowIndex, setPickerRowIndex] = useState<number | null>(null);
  const [designer, setDesigner] = useState(false);
  const [clientPickerOpen, setClientPickerOpen] = useState(false);
  const phoneContacts = usePhoneContacts();
  const { data: myCustomers } = useSupabaseQuery('customers', {
    filters: userId ? { owner_id: userId } : {},
    orderBy: { column: 'name' },
    enabled: !!userId,
  });
  const [generating, setGenerating] = useState(false);

  // A phone browser is still Platform.OS === 'web', so the two-column layout
  // also needs the width the sidebar shell itself switches on.
  const { width: windowWidth } = useWindowDimensions();
  const wide = Platform.OS === 'web' && windowWidth >= WEB_SIDEBAR_MIN_WIDTH;

  const businessName = profile?.business_name ?? '';
  const suggestedQuoteNo = useMemo(() => {
    if (!businessName) return String(nextSeq);
    const bs = adStringToBsOrToday(date);
    const suffix = nepaliFiscalYearSuffix(bs.year, bs.month);
    return `${nextSeq}/${suffix}/${businessInitials(businessName)}`;
  }, [nextSeq, date, businessName]);

  useEffect(() => {
    if (!quoteNoTouched) setQuoteNo(suggestedQuoteNo);
  }, [suggestedQuoteNo, quoteNoTouched]);

  // This screen stays mounted between visits (a hidden tab), so a finished
  // quotation's client, items and hand-edited quote number used to carry
  // straight into the next one - including a duplicate quote number.
  function resetQuoteForm() {
    setDate(localTodayIso());
    setQuoteNo('');
    setQuoteNoTouched(false);
    setSubject('');
    setClientName('');
    setClientAddress('');
    setSalespersonName(profile?.full_name ?? '');
    setSalespersonPhone(profile?.phone ?? '');
    setTerms(template === 'mansa' ? MANSA_TERMS : DEFAULT_TERMS);
    setItems([emptyRow()]);
  }

  const total = useMemo(() => items.filter(isFilledRow).reduce((sum, row) => sum + rowAmount(row), 0), [items]);
  // The whole-quotation discount, then the taxable amount, VAT and the grand total under the items' total.
  const [billDiscount, setBillDiscount] = useState('');
  const discountAmt = Math.min(total, parseAmount(billDiscount) ?? 0);
  const taxable = total - discountAmt;
  const vatAmt = cz.showTax ? Math.round(taxable * (parseAmount(cz.vatRate) ?? 0)) / 100 : 0;
  const grandTotal = taxable + vatAmt;
  const fmt = (n: number) => String(Math.round(n * 100) / 100);

  async function handleSaveBusiness() {
    if (!userId || !bizName.trim()) {
      showAlert('Add a business name', 'Enter your company name to continue.');
      return;
    }
    setSavingBusiness(true);
    try {
      const values = {
        business_name: bizName.trim(),
        business_reg_no: bizReg.trim() || null,
        business_vat_no: bizVat.trim() || null,
        business_address: bizAddress.trim() || null,
        business_phone: bizPhone.trim() || null,
        business_logo_path: bizLogoPath,
      };
      await updateProfile.mutateAsync({ id: userId, values });
      setProfile(profile ? { ...profile, ...values } : profile);
      setEditingBusiness(false);
    } catch (err) {
      showAlert('Could not save', getErrorMessage(err));
    } finally {
      setSavingBusiness(false);
    }
  }

  async function handlePickLogo() {
    if (!userId) return;
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      showAlert('Photo access needed', 'Allow photo library access to attach your logo.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (result.canceled || !result.assets[0]) return;
    setUploadingLogo(true);
    try {
      const asset = result.assets[0];
      const resizedUri = await resizeImageForUpload(asset.uri, asset.width, 600);
      const arraybuffer = await fetch(resizedUri).then((res) => res.arrayBuffer());
      const path = `${userId}/logo-${Date.now()}.jpg`;
      const { error } = await supabase.storage
        .from('business-assets')
        .upload(path, arraybuffer, { contentType: 'image/jpeg' });
      if (error) throw error;
      setBizLogoPath(path);
    } catch (err) {
      showAlert('Could not upload logo', getErrorMessage(err));
    } finally {
      setUploadingLogo(false);
    }
  }

  async function uploadItemPhoto(uri: string, width: number | undefined): Promise<string> {
    if (!userId) throw new Error('Not signed in');
    const resizedUri = await resizeImageForUpload(uri, width ?? 1024, 800);
    const arraybuffer = await fetch(resizedUri).then((res) => res.arrayBuffer());
    const path = `${userId}/item-${Date.now()}.jpg`;
    const { error } = await supabase.storage
      .from('business-assets')
      .upload(path, arraybuffer, { contentType: 'image/jpeg' });
    if (error) throw error;
    return supabase.storage.from('business-assets').getPublicUrl(path).data.publicUrl;
  }

  function updateRow(index: number, patch: Partial<ItemRow>) {
    setItems((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  function addRow() {
    setItems((prev) => [...prev, emptyRow()]);
  }

  function removeRow(index: number) {
    setItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev));
  }

  async function handleUploadPhotoForRow(index: number) {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      showAlert('Photo access needed', 'Allow photo library access to attach a photo.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (result.canceled || !result.assets[0]) return;
    try {
      const url = await uploadItemPhoto(result.assets[0].uri, result.assets[0].width);
      updateRow(index, { photoUrl: url });
    } catch (err) {
      showAlert('Could not upload photo', getErrorMessage(err));
    }
  }

  // The Inventory as the quotation sees it: the products (photo, price, stock) and the items typed into bills, each with the model,
  // unit and description kept on the Inventory page.
  const inventoryItems = useMemo((): InventoryPick[] => {
    const seen = new Set<string>();
    const out: InventoryPick[] = (myProducts ?? []).map((p) => {
      seen.add(p.name.trim().toLowerCase());
      return {
        key: `p-${p.id}`,
        name: p.name,
        model: p.model ?? '',
        description: p.description ?? '',
        price: Number(p.price),
        unit: p.unit ?? '',
        stock: Number(p.stock_level),
        imageUrl: p.image_url,
      };
    });
    for (const f of myFinanceItems ?? []) {
      if (seen.has(f.name.trim().toLowerCase())) continue;
      out.push({ key: `f-${f.id}`, name: f.name, model: f.model ?? '', description: f.description ?? '', price: f.rate, unit: f.unit ?? '', stock: null, imageUrl: f.image_url ?? null });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
  }, [myProducts, myFinanceItems]);

  function handleSelectInventoryItem(item: InventoryPick) {
    if (pickerRowIndex == null) return;
    updateRow(pickerRowIndex, {
      photoUrl: item.imageUrl ? toSafeImageUri(item.imageUrl) : null,
      subject: item.name,
      model: '',
      description: [item.model ? `Model: ${item.model}` : '', item.description].filter((t) => t && t.trim()).join(', '),
      unit: item.unit,
      rate: item.price != null ? String(item.price) : '',
    });
    setPickerRowIndex(null);
  }

  // Mansa's own quotation, laid out like the NPPIL PABX quote: logo top left with the REG / VAT numbers on the right, the company
  // name large and underlined, the quote no. and date on one line, a bordered table with the client and address as its first row
  // and the "(NRs.)" units under the headings, numbered terms with sub-points, and the managing director's name at the foot.
  // Every printed word comes from `cz` (the Customize section) and falls back to the profile / form.
  function buildMansaHtml(logoDataUri: string | null): string {
    const bs = adStringToBsOrToday(date);
    const bsDate = `${bs.year}-${String(bs.month + 1).padStart(2, '0')}-${String(bs.date).padStart(2, '0')}`;
    // The table design (see TABLE_DESIGNS): how the cells are ruled, how the heading row looks and whether rows are shaded.
    const A = cz.accent;
    const edge = `1px solid ${A}`;
    const grey = '1px solid #D1D5DB';
    const ts = cz.tableStyle;
    const borders =
      ts === 'rows' ? `border:0;border-top:${edge};border-bottom:${edge};`
      : ts === 'frame' ? 'border:0;'
      : ts === 'modern' ? `border:0;border-bottom:${grey};`
      : ts === 'minimal' ? 'border:0;border-bottom:1px solid #E5E7EB;'
      : ts === 'dotted' ? `border:1px dotted ${A};`
      : `border:${edge};`;
    const tableCss =
      ts === 'frame' ? `border:${edge};`
      : ts === 'double' ? `border:4px double ${A};`
      : ts === 'modern' ? `border:${grey};`
      : '';
    const fill = cz.headerFill && ts !== 'modern' ? `background:${cz.headerFill};` : '';
    const thCss = fill + (
      ts === 'frame' ? `border-bottom:${edge};`
      : ts === 'modern' ? `background:${A};color:#fff;`
      : ts === 'minimal' ? `border-bottom:2px solid ${A};`
      : ts === 'double' ? `border-bottom:4px double ${A};`
      : '');
    const cell = `${borders}padding:5px 6px;`;
    const money = (v: string) => (parseAmount(v) != null ? String(parseAmount(v)) : '');
    const companyName = (cz.companyName || businessName).trim();
    const address = (cz.address || profile?.business_address || '').trim();
    const contact = (cz.contact || (profile?.business_phone ? `Contact No.: ${profile.business_phone}` : '')).trim();
    const reg = (cz.reg || profile?.business_reg_no || '').trim();
    const vat = (cz.vat || profile?.business_vat_no || '').trim();
    const behalf = cz.behalf || `On Behalf of ${companyName.replace(/\s+(pvt\.?|private)\s*\.?\s*(ltd\.?|limited)\.?$/i, '').replace(/\b(\w)(\w*)/g, (_m, a: string, b: string) => a.toUpperCase() + b.toLowerCase())},`;

    // the columns, less the ones switched off; widths are shared out again so they still add up to 100
    const cols = [
      { key: 'item', w: 8, label: cz.colItem },
      { key: 'subject', w: 19, label: cz.colSubject },
      { key: 'desc', w: 29, label: cz.colDescription },
      ...(cz.showMrp ? [{ key: 'mrp', w: 9, label: cz.colMrp }] : []),
      ...(cz.showDiscount ? [{ key: 'disc', w: 10, label: cz.colDiscount }] : []),
      { key: 'rate', w: 9, label: cz.colRate },
      { key: 'qty', w: 8, label: cz.colQty },
      { key: 'amount', w: 8, label: cz.colAmount },
    ];
    const sum = cols.reduce((t, c) => t + c.w, 0);
    const n = cols.length;
    const has = (k: string) => cols.some((c) => c.key === k);

    const filled = items.filter(isFilledRow);
    const itemRows = filled
      .map((row, i) => {
        const description = [row.subject, row.model.trim() ? `Model: ${row.model.trim()}` : '', row.description].filter((t) => t && t.trim());
        const td = (k: string, html: string) =>
          !has(k) ? '' : `<td style="${cell}text-align:center;font-weight:bold;${k === 'item' ? "vertical-align:top;font-family:'Times New Roman',serif;" : ''}">${html}</td>`;
        return `<tr${ts === 'minimal' && i % 2 === 1 ? ' style="background:#F3F4F6;"' : ''}>
          ${td('item', `${i + 1}.`)}
          <td style="${cell}text-align:center;">${row.photoUrl ? `<img src="${row.photoUrl}" style="max-width:110px;max-height:90px;object-fit:contain;" />` : ''}</td>
          ${td('desc', description.map((t) => escapeHtml(t).replace(/\n/g, '<br/>')).join('<br/>'))}
          ${td('mrp', money(row.mrp))}${td('disc', money(row.discount))}${td('rate', money(row.rate))}${td('qty', escapeHtml([row.qty, row.unit.trim()].filter(Boolean).join(' ')))}${td('amount', String(rowAmount(row)))}
        </tr>`;
      })
      .join('');

    let num = 0;
    const termsHtml = terms
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        if (l.startsWith('-')) return `<div style="margin-left:60px;">- &nbsp;${escapeHtml(l.replace(/^-\s*/, ''))}</div>`;
        num += 1;
        return `<div style="display:flex;"><span style="flex:none;width:34px;text-align:right;padding-right:8px;">${num}.</span><span>${escapeHtml(l)}</span></div>`;
      })
      .join('');

    const heading = cz.heading.trim() || `Quotation${subject ? ` for ${subject}` : ''}`;

    return `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>
      @page { size: A4; margin: 14mm 14mm; }
      body { font-family: ${cz.font}, Carlito, Arial, sans-serif; color: #000; margin: 0; padding: 0; }
      table { width: 100%; border-collapse: collapse; table-layout: fixed; }
      td, th { font-size: 13px; }
      table { ${tableCss} }
      th { ${borders}${thCss} padding: 5px 6px; text-align: left; font-weight: bold; }
    </style></head><body>
      <div style="display:flex;align-items:flex-start;justify-content:space-between;">
        <div>${cz.showLogo && logoDataUri ? `<img src="${logoDataUri}" style="height:92px;" />` : ''}</div>
        <div style="text-align:right;font-size:15px;font-weight:bold;line-height:1.5;padding-top:34px;">
          ${reg ? `REG. NO: ${escapeHtml(reg)}<br/>` : ''}
          ${vat ? `VAT NO: &nbsp;${escapeHtml(vat)}` : ''}
        </div>
      </div>

      <div style="text-align:center;margin-top:10px;">
        <div style="font-size:42px;font-weight:bold;text-decoration:underline;line-height:1.1;color:${cz.accent};">${escapeHtml(companyName.toUpperCase())}</div>
        ${address ? `<div style="font-size:17px;font-weight:bold;text-decoration:underline;margin-top:6px;">${escapeHtml(address.toUpperCase())}</div>` : ''}
        ${contact ? `<div style="font-size:13px;font-weight:bold;margin-top:8px;">${escapeHtml(contact)}</div>` : ''}
      </div>

      <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:bold;margin-top:16px;">
        <div>${escapeHtml(cz.quoteLabel)} ${escapeHtml(quoteNo)}</div>
        <div>${escapeHtml(cz.dateLabel)} ${bsDate}</div>
      </div>
      <div style="text-align:center;font-size:22px;font-weight:bold;text-decoration:underline;margin:4px 0 8px;">${escapeHtml(heading)}</div>

      <table>
        <colgroup>${cols.map((c) => `<col style="width:${((c.w / sum) * 100).toFixed(1)}%"/>`).join('')}</colgroup>
        <tr>
          <td colspan="${n - 3}" style="${cell}font-weight:bold;">${escapeHtml(cz.clientLabel)} &nbsp;${escapeHtml(clientName)}</td>
          <td colspan="3" style="${cell}font-weight:bold;">${escapeHtml(cz.addressLabel)} ${escapeHtml(clientAddress)}</td>
        </tr>
        <tr>${cols.map((c) => `<th>${escapeHtml(c.label)}</th>`).join('')}</tr>
        <tr>${cols.map((c) => `<td style="${cell}font-weight:bold;">${['mrp', 'disc', 'rate', 'amount'].includes(c.key) ? escapeHtml(cz.unit) : ''}</td>`).join('')}</tr>
        ${itemRows}
        ${(() => {
          // TOTAL, then Discount / Taxable Amount / VAT / G. Total when switched on; the left cell is ONE merged cell holding the amount in words.
          const lines: [string, number][] = [[cz.totalLabel, total]];
          if (cz.showTax) {
            if (discountAmt > 0) lines.push([cz.discountLabel, discountAmt]);
            lines.push([cz.taxableLabel, taxable], [cz.vatLabel.trim() || `VAT ${cz.vatRate}%`, vatAmt], [cz.grandLabel, grandTotal]);
          }
          const words = `<td colspan="${n - 3}" rowspan="${lines.length}" style="${cell}vertical-align:top;font-weight:bold;"><span style="font-size:11px;font-weight:normal;">${escapeHtml(cz.wordsLabel)}</span><br/>${escapeHtml(amountInWords(cz.showTax ? grandTotal : total))}</td>`;
          return lines
            .map(([label, value], i) => `<tr>${i === 0 ? words : ''}<td colspan="2" style="${cell}font-weight:bold;font-size:12px;">${escapeHtml(label)}</td><td style="${cell}font-weight:bold;text-align:center;">${fmt(value)}</td></tr>`)
            .join('');
        })()}
      </table>

      <div style="margin-top:18px;font-size:13px;font-weight:bold;line-height:1.45;">
        <div style="font-size:15px;font-style:italic;text-decoration:underline;margin-bottom:2px;">${escapeHtml(cz.termsHeading)}</div>
        ${termsHtml}
      </div>

      <div style="margin-top:22px;font-size:13px;font-weight:bold;line-height:1.4;">
        ${escapeHtml(cz.thanks)}<br/>
        ${escapeHtml(behalf)}<br/>
        <br/>
        ${escapeHtml(cz.signName || salespersonName)}<br/>
        ${escapeHtml(cz.signTitle)}
      </div>
    </body></html>`;
  }

  function buildQuotationHtml(logoDataUri: string | null): string {
    if (template === 'mansa') return buildMansaHtml(logoDataUri);
    const itemRows = items
      .filter(isFilledRow)
      .map((row) => {
        const amount = rowAmount(row);
        return `<tr>
          <td style="border:1px solid #999;padding:6px;text-align:center;">${row.photoUrl ? `<img src="${row.photoUrl}" style="width:70px;height:70px;object-fit:cover;" />` : ''}</td>
          <td style="border:1px solid #999;padding:6px;">${escapeHtml(row.subject)}${row.model.trim() ? `<br/><span style="font-size:11px;color:#555;">Model: ${escapeHtml(row.model.trim())}</span>` : ''}</td>
          <td style="border:1px solid #999;padding:6px;font-size:11px;">${escapeHtml(row.description)}</td>
          <td style="border:1px solid #999;padding:6px;text-align:right;">${parseAmount(row.mrp) != null ? parseAmount(row.mrp)!.toLocaleString() : ''}</td>
          <td style="border:1px solid #999;padding:6px;text-align:right;">${parseAmount(row.discount) != null ? parseAmount(row.discount)!.toLocaleString() : ''}</td>
          <td style="border:1px solid #999;padding:6px;text-align:right;">${parseAmount(row.rate) != null ? parseAmount(row.rate)!.toLocaleString() : ''}</td>
          <td style="border:1px solid #999;padding:6px;text-align:center;">${escapeHtml([row.qty, row.unit.trim()].filter(Boolean).join(' '))}</td>
          <td style="border:1px solid #999;padding:6px;text-align:right;">${amount.toLocaleString()}</td>
        </tr>`;
      })
      .join('');

    return `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>
      @page { size: A4; margin: 14mm 14mm; }
      body { font-family: Arial, sans-serif; color: #111; padding: 0; }
      table { width: 100%; border-collapse: collapse; margin-top: 12px; }
      th { border: 1px solid #999; padding: 6px; background: #f2f2f2; font-size: 12px; }
    </style></head><body>
      <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid #2563EB;padding-bottom:12px;">
        <div>
          ${logoDataUri ? `<img src="${logoDataUri}" style="height:60px;" />` : `<div style="font-size:22px;font-weight:bold;color:#2563EB;">${escapeHtml(businessName)}</div>`}
        </div>
        <div style="text-align:right;font-size:12px;">
          ${profile?.business_reg_no ? `REG. NO: ${escapeHtml(profile.business_reg_no)}<br/>` : ''}
          ${profile?.business_vat_no ? `VAT NO: ${escapeHtml(profile.business_vat_no)}<br/>` : ''}
          <b>${escapeHtml(businessName)}</b><br/>
          ${profile?.business_address ? `${escapeHtml(profile.business_address)}<br/>` : ''}
          ${profile?.business_phone ? `Contact No.: ${escapeHtml(profile.business_phone)}` : ''}
        </div>
      </div>

      <div style="margin-top:14px;font-size:13px;">
        <b>Quote no. ${escapeHtml(quoteNo)}</b>&nbsp;&nbsp;&nbsp;&nbsp;Date: ${toBsLabel(date)}
      </div>
      ${subject ? `<div style="margin-top:4px;font-size:13px;font-weight:bold;">Quotation for ${escapeHtml(subject)}</div>` : ''}

      <table>
        <tr>
          <td style="border:1px solid #999;padding:6px;"><b>CLIENT:</b> ${escapeHtml(clientName)}</td>
          <td colspan="7" style="border:1px solid #999;padding:6px;"><b>Address:</b> ${escapeHtml(clientAddress)}</td>
        </tr>
        <tr>
          <th>Item</th><th>Subject</th><th>Description</th><th>MRP<br/>(NRs.)</th>
          <th>Discount<br/>(NRs.)</th><th>Rate<br/>(NRs.)</th><th>Qty</th><th>Amount<br/>(NRs.)</th>
        </tr>
        ${itemRows}
        <tr>
          <td colspan="7" style="border:1px solid #999;padding:6px;text-align:right;"><b>TOTAL (NRs.)</b></td>
          <td style="border:1px solid #999;padding:6px;text-align:right;"><b>${total.toLocaleString()}</b></td>
        </tr>
      </table>

      <div style="margin-top:18px;font-size:12px;">
        <b>Terms &amp; Conditions:</b><br/>
        ${terms
          .split('\n')
          .map((line) => escapeHtml(line))
          .join('<br/>')}
      </div>

      <div style="margin-top:24px;font-size:13px;">
        With Thanks &amp; Regards,<br/>
        On Behalf of ${escapeHtml(businessName)},<br/>
        <br/>
        Marketing Manager<br/>
        <b>${escapeHtml(salespersonName)}</b><br/>
        ${escapeHtml(salespersonPhone)}
      </div>
    </body></html>`;
  }

  // A saved design: the base layout, every customised word and colour, and the terms.
  function applySavedTemplate(t: { id: string; base: string; settings: Record<string, unknown>; terms: string | null }) {
    setTemplate(t.base === 'standard' ? 'standard' : 'mansa');
    setCz({ ...MANSA_DEFAULTS, ...(t.settings as Partial<MansaCustom>) });
    if (t.terms) setTerms(t.terms);
    setActiveTemplateId(t.id);
  }

  // Saves the current design under the typed name; a name that already exists is overwritten (after the person typed it on purpose).
  async function handleSaveTemplate() {
    const name = newTemplateName.trim();
    if (!userId || !name) {
      showAlert('Name the template', 'Type a name for this design first, like "Mansa - installation".');
      return;
    }
    const values = { base: template, settings: cz as unknown as Record<string, unknown>, terms };
    try {
      const same = (savedTemplates ?? []).find((t) => t.name.trim().toLowerCase() === name.toLowerCase());
      if (same) {
        await updateTemplate.mutateAsync({ id: same.id, values });
        setActiveTemplateId(same.id);
      } else {
        const created = await insertTemplate.mutateAsync({ owner_id: userId, name, ...values });
        if (created && (created as { id?: string }).id) setActiveTemplateId((created as { id: string }).id);
      }
      setNewTemplateName('');
      showAlert('Template saved', `"${name}" is in the template list now.`);
    } catch (err) {
      showAlert('Could not save the template', getErrorMessage(err));
    }
  }

  // Writes the current design back into the saved template that is selected.
  async function handleUpdateActiveTemplate() {
    const active = (savedTemplates ?? []).find((t) => t.id === activeTemplateId);
    if (!active) return;
    try {
      await updateTemplate.mutateAsync({ id: active.id, values: { base: template, settings: cz as unknown as Record<string, unknown>, terms } });
      showAlert('Template updated', `"${active.name}" now has the changes.`);
    } catch (err) {
      showAlert('Could not update the template', getErrorMessage(err));
    }
  }

  // The preview is drawn as the A4 sheet it prints on (210 x 297 mm, with the page margin), on a grey desk, shrunk to fit the panel.
  function asPaper(html: string): string {
    const paper = `<style>
      html { background: #E5E7EB; overflow: hidden; }
      body { box-sizing: border-box; width: 210mm; min-height: 297mm; margin: 12px auto !important; padding: 14mm !important; background: #fff; box-shadow: 0 2px 14px rgba(0,0,0,.18); transform-origin: top left; }
    </style>`;
    const fit = `<script>(function(){function f(){var w=document.documentElement.clientWidth-24,h=document.documentElement.clientHeight-24,z=Math.min(1,w/794,h/1123);document.body.style.zoom=z;}window.addEventListener('resize',f);f();})();</script>`;
    return html.replace('</head>', `${paper}</head>`).replace('</body>', `${fit}</body>`);
  }

  // The page's own live preview (web): the quotation as it will print, redrawn a moment after each change.
  const [liveHtml, setLiveHtml] = useState('');
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const t = setTimeout(() => {
      const logo = profile?.business_logo_path ? supabase.storage.from('business-assets').getPublicUrl(profile.business_logo_path).data.publicUrl : null;
      setLiveHtml(asPaper(buildQuotationHtml(logo)));
    }, 350);
    return () => clearTimeout(t);
    // buildQuotationHtml reads these; it is not itself a stable value
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientName, clientAddress, subject, quoteNo, date, terms, items, template, cz, salespersonName, salespersonPhone, profile, total, billDiscount]);

  // Shows the quotation exactly as it will print, without saving anything: a window over the form on the web, the system's own
  // print preview on a phone.
  async function handlePreview() {
    let logo: string | null = null;
    if (profile?.business_logo_path) {
      logo = supabase.storage.from('business-assets').getPublicUrl(profile.business_logo_path).data.publicUrl;
    }
    const html = buildQuotationHtml(logo);
    await Print.printAsync({ html });
  }

  async function handleGenerate() {
    if (!userId) return;
    if (!clientName.trim()) {
      showAlert('Add a client', "Enter the client's name for this quotation.");
      return;
    }
    if (items.every((row) => !row.subject.trim())) {
      showAlert('Add an item', 'Add at least one line item to quote.');
      return;
    }
    let logoDataUri: string | null = null;
    if (profile?.business_logo_path) {
      logoDataUri = supabase.storage.from('business-assets').getPublicUrl(profile.business_logo_path).data.publicUrl;
    }
    const html = buildQuotationHtml(logoDataUri);

    // On web, expo-print's printToFileAsync just calls window.print() on the
    // app page itself and returns nothing, so generating always failed there.
    // Open the quotation in its own window instead - the browser's print
    // dialog has "Save as PDF". Opened before any await so pop-up blockers
    // treat it as part of the button press.
    const webPrintWindow = Platform.OS === 'web' ? window.open('', '_blank') : null;
    if (Platform.OS === 'web' && !webPrintWindow) {
      showAlert('Allow pop-ups', 'Your browser blocked the quotation window - allow pop-ups for this site and try again.');
      return;
    }

    setGenerating(true);
    try {
      let uri: string | null = null;
      if (webPrintWindow) {
        // The page prints itself once its images (logo, item photos) have
        // loaded - set from inside the document, since a handler attached
        // from here can miss a load that fires during document.close().
        const printOnLoad = '<script>window.onload = function () { window.focus(); window.print(); };</script>';
        webPrintWindow.document.open();
        webPrintWindow.document.write(html.replace('</body></html>', `${printOnLoad}</body></html>`));
        webPrintWindow.document.close();
      } else {
        uri = (await Print.printToFileAsync({ html })).uri;
      }

      const quotationItems: QuotationItem[] = items.filter(isFilledRow).map((row) => ({
        photo_url: row.photoUrl,
        subject: row.subject.trim(),
        description: row.description.trim(),
        mrp: parseAmount(row.mrp),
        discount: parseAmount(row.discount),
        rate: parseAmount(row.rate),
        qty: Number(row.qty) || 0,
        amount: rowAmount(row),
      }));

      let pdfPath: string | null = null;
      if (uri) try {
        const arraybuffer = await fetch(uri).then((res) => res.arrayBuffer());
        pdfPath = `${userId}/${quoteNo.replace(/[^A-Za-z0-9]/g, '-')}-${Date.now()}.pdf`;
        const { error } = await supabase.storage
          .from('quotations')
          .upload(pdfPath, arraybuffer, { contentType: 'application/pdf' });
        if (error) throw error;
      } catch {
        // Saving a copy is a nice-to-have - never block handing the PDF to
        // the reseller just because the upload step failed.
        pdfPath = null;
      }

      await insertQuotation.mutateAsync({
        owner_id: userId,
        quote_seq: nextSeq,
        quote_no: quoteNo,
        quote_date: date,
        subject: subject.trim() || null,
        client_name: clientName.trim(),
        client_address: clientAddress.trim() || null,
        salesperson_name: salespersonName.trim() || null,
        salesperson_phone: salespersonPhone.trim() || null,
        items: quotationItems,
        terms,
        total: grandTotal,
        pdf_path: pdfPath,
      } as any);

      if (uri && (await Sharing.isAvailableAsync())) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
      } else {
        showAlert('Quotation generated', `Saved as quote ${quoteNo}.`);
      }
      resetQuoteForm();
      router.back();
    } catch (err) {
      showAlert('Could not generate quotation', getErrorMessage(err));
    } finally {
      setGenerating(false);
    }
  }

  // Built once so the phone layout (one stacked card) and the wide web layout
  // (two columns) show exactly the same fields.
  const businessSection = (
    <>
      {(!hasBusinessInfo || editingBusiness) && (
        <View className="mb-4 rounded-2xl border border-blue-200 bg-blue-50 p-4">
          <Text className="mb-3 text-sm font-bold text-blue-900">Business details</Text>
          <Text className="mb-1 text-xs font-medium text-gray-600">Business name</Text>
          <TextInput
            value={bizName}
            onChangeText={setBizName}
            placeholder="Your company name"
            className="mb-2.5 rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
          />
          <Text className="mb-1 text-xs font-medium text-gray-600">Registration no. (optional)</Text>
          <TextInput
            value={bizReg}
            onChangeText={setBizReg}
            className="mb-2.5 rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
          />
          <Text className="mb-1 text-xs font-medium text-gray-600">VAT no. (optional)</Text>
          <TextInput
            value={bizVat}
            onChangeText={setBizVat}
            className="mb-2.5 rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
          />
          <Text className="mb-1 text-xs font-medium text-gray-600">Address (optional)</Text>
          <TextInput
            value={bizAddress}
            onChangeText={setBizAddress}
            className="mb-2.5 rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
          />
          <Text className="mb-1 text-xs font-medium text-gray-600">Contact number (optional)</Text>
          <TextInput
            value={bizPhone}
            onChangeText={setBizPhone}
            className="mb-3 rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
          />
          <Pressable
            onPress={handlePickLogo}
            disabled={uploadingLogo}
            className="mb-3 flex-row items-center justify-center gap-1.5 rounded-lg border border-blue-600 bg-white py-2.5 disabled:opacity-50"
          >
            <Ionicons name={uploadingLogo ? 'hourglass-outline' : 'image-outline'} size={15} color="#2563EB" />
            <Text className="text-sm font-semibold text-blue-700">
              {uploadingLogo ? 'Uploading…' : bizLogoPath ? 'Logo added — tap to replace' : 'Add your logo (optional)'}
            </Text>
          </Pressable>
          <View className="flex-row gap-2">
            {/* Only when editing details already saved - there was no way to
                back out of an edit without saving it. */}
            {hasBusinessInfo && (
              <Pressable
                onPress={() => {
                  setBizName(profile?.business_name ?? '');
                  setBizReg(profile?.business_reg_no ?? '');
                  setBizVat(profile?.business_vat_no ?? '');
                  setBizAddress(profile?.business_address ?? '');
                  setBizPhone(profile?.business_phone ?? '');
                  setBizLogoPath(profile?.business_logo_path ?? null);
                  setEditingBusiness(false);
                }}
                disabled={savingBusiness}
                className="flex-1 items-center rounded-lg border border-gray-300 bg-white py-2.5 disabled:opacity-50"
              >
                <Text className="text-sm font-semibold text-gray-600">Cancel</Text>
              </Pressable>
            )}
            <Pressable
              onPress={handleSaveBusiness}
              disabled={savingBusiness}
              className="flex-1 items-center rounded-lg bg-blue-600 py-2.5 disabled:opacity-50"
            >
              <Text className="text-sm font-semibold text-white">{savingBusiness ? 'Saving…' : 'Save business details'}</Text>
            </Pressable>
          </View>
        </View>
      )}
      {hasBusinessInfo && !editingBusiness && (
        <Pressable onPress={() => setEditingBusiness(true)} className="mb-4 flex-row items-center justify-between rounded-xl border border-gray-200 bg-white p-3">
          <Text className="text-sm font-semibold text-gray-900">{profile?.business_name}</Text>
          <Text className="text-xs font-semibold text-blue-600">Edit</Text>
        </Pressable>
      )}
    </>
  );

  const clientSection = (
    <FormSection icon="business-outline" title="Client" first>
      <Text className="mb-1 text-xs font-medium text-gray-500">Client name</Text>
      <Pressable onPress={() => setClientPickerOpen(true)} accessibilityRole="button" accessibilityLabel="Pick a client">
        <View pointerEvents="none" className="mb-2.5 flex-row items-center rounded-lg border border-gray-300 bg-white px-3 py-2.5">
          <TextInput
            value={clientName}
            editable={false}
            placeholder="Tap to pick a saved customer or type a new one"
            className="flex-1 text-sm"
          />
          <Ionicons name="search" size={16} color="#9CA3AF" />
        </View>
      </Pressable>
      <Text className="mb-1 text-xs font-medium text-gray-500">Address</Text>
      <TextInput
        value={clientAddress}
        onChangeText={setClientAddress}
        placeholder="Client address"
        className="rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
      />
    </FormSection>
  );

  const quoteSection = (
    <FormSection icon="document-text-outline" title="Quote details">
      <Text className="mb-1 text-xs font-medium text-gray-500">Subject</Text>
      <TextInput
        value={subject}
        onChangeText={setSubject}
        placeholder="e.g. 4MP CCTV System Installation"
        className="mb-2.5 rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
      />
      <View className="mb-2.5 flex-row gap-2.5">
        <View className="flex-1">
          <Text className="mb-1 text-xs font-medium text-gray-500">Date</Text>
          <DateField value={date} onChange={setDate} />
        </View>
        <View className="flex-1">
          <Text className="mb-1 text-xs font-medium text-gray-500">Quote No.</Text>
          <TextInput
            value={quoteNo}
            onChangeText={(v) => {
              setQuoteNo(v);
              setQuoteNoTouched(true);
            }}
            className="rounded-lg border border-gray-300 bg-white px-3 py-3 text-sm"
          />
        </View>
      </View>
      <View className="flex-row gap-2.5">
        <View className="flex-1">
          <Text className="mb-1 text-xs font-medium text-gray-500">Salesperson</Text>
          <TextInput
            value={salespersonName}
            onChangeText={setSalespersonName}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
          />
        </View>
        <View className="flex-1">
          <Text className="mb-1 text-xs font-medium text-gray-500">Phone</Text>
          <TextInput
            value={salespersonPhone}
            onChangeText={setSalespersonPhone}
            keyboardType="phone-pad"
            className="rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
          />
        </View>
      </View>
    </FormSection>
  );

  // `first` drops the top divider when Items opens its own column.
  const itemsSection = (
    <FormSection icon="cube-outline" title="Items" first={wide}>
      {items.map((row, index) => (
        <View key={index} className="mb-3 rounded-xl border border-gray-200 p-3">
          <View className="mb-2 flex-row items-center gap-2.5">
            <Pressable
              onPress={() => setPickerRowIndex(index)}
              className="h-14 w-14 items-center justify-center overflow-hidden rounded-lg bg-gray-100"
            >
              {row.photoUrl ? (
                <Image source={{ uri: row.photoUrl }} className="h-full w-full" resizeMode="cover" />
              ) : (
                <Ionicons name="images-outline" size={20} color="#9CA3AF" />
              )}
            </Pressable>
            <View className="flex-1 gap-1.5">
              <Pressable onPress={() => setPickerRowIndex(index)} className="self-start">
                <Text className="text-xs font-semibold text-blue-600">Pick from inventory</Text>
              </Pressable>
              <Pressable onPress={() => handleUploadPhotoForRow(index)} className="self-start">
                <Text className="text-xs font-semibold text-gray-500">Or upload a photo</Text>
              </Pressable>
            </View>
            <Pressable onPress={() => removeRow(index)} hitSlop={8}>
              <Ionicons name="trash-outline" size={18} color="#DC2626" />
            </Pressable>
          </View>
          <TextInput
            value={row.subject}
            onChangeText={(v) => updateRow(index, { subject: v })}
            onFocus={() => { if (!row.subject.trim()) setPickerRowIndex(index); }}
            placeholder="Subject (tap to pick from inventory)"
            className="mb-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          />
          <View className="mb-2 flex-row gap-2">
            <TextInput
              value={row.model}
              onChangeText={(v) => updateRow(index, { model: v })}
              placeholder="Model"
              className="flex-[2] rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
              style={{ textTransform: 'none' }}
            />
            <TextInput
              value={row.unit}
              onChangeText={(v) => updateRow(index, { unit: v })}
              placeholder="Unit (pcs, kg, m)"
              className="flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
              style={{ textTransform: 'none' }}
            />
          </View>
          <TextInput
            value={row.description}
            onChangeText={(v) => updateRow(index, { description: v })}
            placeholder="Description / specs"
            multiline
            className="mb-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
            style={{ minHeight: 50, textAlignVertical: 'top' }}
          />
          <View className="flex-row gap-2">
            <TextInput
              value={row.mrp}
              onChangeText={(v) => updateRow(index, { mrp: decimalInput(v) })}
              placeholder="MRP"
              keyboardType="numeric"
              className="flex-1 rounded-lg border border-gray-300 px-2.5 py-2 text-sm"
            />
            <TextInput
              value={row.discount}
              onChangeText={(v) => updateRow(index, { discount: decimalInput(v) })}
              placeholder="Disc./unit"
              keyboardType="numeric"
              className="flex-1 rounded-lg border border-gray-300 px-2.5 py-2 text-sm"
            />
            <TextInput
              value={row.rate}
              onChangeText={(v) => updateRow(index, { rate: decimalInput(v) })}
              placeholder="Rate"
              keyboardType="numeric"
              className="flex-1 rounded-lg border border-gray-300 px-2.5 py-2 text-sm"
            />
            <TextInput
              value={row.qty}
              onChangeText={(v) => updateRow(index, { qty: digitsInput(v) })}
              placeholder="Qty"
              keyboardType="numeric"
              className="w-16 rounded-lg border border-gray-300 px-2.5 py-2 text-sm"
            />
          </View>
          <Text className="mt-2 text-right text-sm font-bold text-gray-900">
            NPR {rowAmount(row).toLocaleString()}
          </Text>
        </View>
      ))}
      <Pressable onPress={addRow} className="mb-2 self-start">
        <Text className="text-sm font-semibold text-blue-600">+ Add item</Text>
      </Pressable>
      <View className="mt-1 flex-row justify-end">
        <Text className="text-lg font-extrabold text-gray-900">Total NPR {total.toLocaleString()}</Text>
      </View>
    </FormSection>
  );

  const templateChips = (
    <>
      <Text className="mb-1 text-xs font-medium text-gray-600">Quotation template</Text>
      <View className="mb-3 flex-row flex-wrap" style={{ gap: 8 }}>
        {(['mansa', 'standard'] as QuoteTemplate[]).map((t) => {
          const on = template === t && !activeTemplateId;
          return (
            <Pressable
              key={t}
              onPress={() => {
                if (on) return;
                // The terms follow the template unless they were written by hand.
                if (terms === MANSA_TERMS || terms === DEFAULT_TERMS) setTerms(t === 'mansa' ? MANSA_TERMS : DEFAULT_TERMS);
                setTemplate(t);
                setCz(MANSA_DEFAULTS);
                setActiveTemplateId(null);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              className="rounded-lg border px-3.5 py-2"
              style={{ borderColor: on ? '#2563EB' : '#D1D5DB', backgroundColor: on ? '#EFF6FF' : '#FFFFFF' }}
            >
              <Text className="text-[13px] font-semibold" style={{ color: on ? '#1D4ED8' : '#374151' }}>
                {t === 'mansa' ? 'Mansa' : 'Standard'}
              </Text>
            </Pressable>
          );
        })}
        {(savedTemplates ?? []).map((t) => {
          const on = activeTemplateId === t.id;
          return (
            <View
              key={t.id}
              className="flex-row items-center rounded-lg border"
              style={{ borderColor: on ? '#2563EB' : '#D1D5DB', backgroundColor: on ? '#EFF6FF' : '#FFFFFF' }}
            >
              <Pressable onPress={() => applySavedTemplate(t)} accessibilityRole="button" accessibilityState={{ selected: on }} className="py-2 pl-3.5 pr-2">
                <Text className="text-[13px] font-semibold" style={{ color: on ? '#1D4ED8' : '#374151', textTransform: 'none' }}>{t.name}</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  if (on) setActiveTemplateId(null);
                  deleteTemplate.mutate(t.id);
                }}
                hitSlop={6}
                accessibilityLabel={`Delete the template ${t.name}`}
                className="pr-2.5"
              >
                <Ionicons name="close-circle" size={16} color="#9CA3AF" />
              </Pressable>
            </View>
          );
        })}
        <Pressable
          onPress={() => { setTemplate('mansa'); setCz(MANSA_DEFAULTS); setActiveTemplateId(null); setNewTemplateName(''); setCustomizeOpen(true); setDesigner(true); }}
          accessibilityRole="button"
          className="flex-row items-center rounded-lg border border-dashed border-blue-400 px-3.5 py-2"
        >
          <Ionicons name="add" size={14} color="#2563EB" />
          <Text className="ml-1 text-[13px] font-semibold text-blue-600">New template</Text>
        </Pressable>
      </View>
    </>
  );

  const termsSection = (
    <FormSection icon="reader-outline" title="Terms & Conditions">
      {wide ? null : templateChips}
      <TextInput
        value={terms}
        onChangeText={setTerms}
        multiline
        numberOfLines={8}
        className="rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-xs"
        style={{ minHeight: 140, textAlignVertical: 'top' }}
      />
    </FormSection>
  );

  const customizeSection =
    template === 'mansa' ? (
      <FormSection icon="options-outline" title="Customize the template">
        <Pressable onPress={() => setCustomizeOpen((o) => !o)} className="mb-2 flex-row items-center" style={{ gap: 6 }}>
          <Ionicons name={customizeOpen ? 'chevron-down' : 'chevron-forward'} size={16} color="#2563EB" />
          <Text className="text-sm font-semibold text-blue-600">{customizeOpen ? 'Hide' : 'Change every word, column and the header and signature'}</Text>
        </Pressable>
        {customizeOpen && (
          <>
            <View className="mb-3 flex-row flex-wrap" style={{ gap: 8 }}>
              {([['showLogo', 'Logo'], ['showMrp', 'MRP column'], ['showDiscount', 'Discount column'], ['showTax', 'Discount / VAT / G. total rows']] as [keyof MansaCustom, string][]).map(([k, label]) => {
                const on = !!cz[k];
                return (
                  <Pressable
                    key={k}
                    onPress={() => setC(k, !on as never)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    className="flex-row items-center rounded-lg border px-3 py-2"
                    style={{ gap: 6, borderColor: on ? '#2563EB' : '#D1D5DB', backgroundColor: on ? '#EFF6FF' : '#FFFFFF' }}
                  >
                    <Ionicons name={on ? 'checkbox' : 'square-outline'} size={16} color={on ? '#2563EB' : '#9CA3AF'} />
                    <Text className="text-[13px] font-semibold" style={{ color: on ? '#1D4ED8' : '#374151' }}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Text className="mb-1 mt-1 text-xs font-semibold text-gray-500">Design</Text>
            <View className="mb-3" style={{ gap: 8 }}>
              <View className="flex-row flex-wrap items-center" style={{ gap: 6 }}>
                <Text className="w-24 text-xs font-medium text-gray-600">Font</Text>
                {['Calibri', 'Arial', 'Times New Roman', 'Verdana'].map((f) => (
                  <Pressable key={f} onPress={() => setC('font', f)} className="rounded-lg border px-3 py-1.5" style={{ borderColor: cz.font === f ? '#2563EB' : '#D1D5DB', backgroundColor: cz.font === f ? '#EFF6FF' : '#FFFFFF' }}>
                    <Text className="text-[12.5px] font-semibold" style={{ color: cz.font === f ? '#1D4ED8' : '#374151', fontFamily: f, textTransform: 'none' }}>{f}</Text>
                  </Pressable>
                ))}
              </View>
              <View className="flex-row flex-wrap items-center" style={{ gap: 6 }}>
                <Text className="w-24 text-xs font-medium text-gray-600">Table design</Text>
                {TABLE_DESIGNS.map(([k, label]) => (
                  <Pressable key={k} onPress={() => setC('tableStyle', k)} className="rounded-lg border px-3 py-1.5" style={{ borderColor: cz.tableStyle === k ? '#2563EB' : '#D1D5DB', backgroundColor: cz.tableStyle === k ? '#EFF6FF' : '#FFFFFF' }}>
                    <Text className="text-[12.5px] font-semibold" style={{ color: cz.tableStyle === k ? '#1D4ED8' : '#374151' }}>{label}</Text>
                  </Pressable>
                ))}
              </View>
              <View className="flex-row flex-wrap items-center" style={{ gap: 8 }}>
                <Text className="w-24 text-xs font-medium text-gray-600">Lines and name</Text>
                {['#000000', '#1E3A8A', '#B3132F', '#047857', '#374151'].map((c) => (
                  <Pressable key={c} onPress={() => setC('accent', c)} accessibilityLabel={`Colour ${c}`} className="h-7 w-7 items-center justify-center rounded-full" style={{ backgroundColor: c, borderWidth: cz.accent === c ? 3 : 1, borderColor: cz.accent === c ? '#93C5FD' : '#D1D5DB' }} />
                ))}
              </View>
              <View className="flex-row flex-wrap items-center" style={{ gap: 8 }}>
                <Text className="w-24 text-xs font-medium text-gray-600">Heading row</Text>
                {['', '#F2F2F2', '#DBEAFE', '#FEE2E2', '#D1FAE5'].map((c) => (
                  <Pressable key={c || 'none'} onPress={() => setC('headerFill', c)} accessibilityLabel={c ? `Fill ${c}` : 'No fill'} className="h-7 w-7 items-center justify-center rounded-full" style={{ backgroundColor: c || '#FFFFFF', borderWidth: cz.headerFill === c ? 3 : 1, borderColor: cz.headerFill === c ? '#93C5FD' : '#D1D5DB' }}>
                    {!c ? <Ionicons name="ban-outline" size={14} color="#9CA3AF" /> : null}
                  </Pressable>
                ))}
              </View>
            </View>
            {([
              ['Header', ['companyName', 'address', 'contact', 'reg', 'vat']],
              ['Quote lines', ['quoteLabel', 'dateLabel', 'heading', 'clientLabel', 'addressLabel']],
              ['Table headings', ['colItem', 'colSubject', 'colDescription', 'colMrp', 'colDiscount', 'colRate', 'colQty', 'colAmount', 'unit', 'totalLabel', 'discountLabel', 'taxableLabel', 'vatLabel', 'vatRate', 'grandLabel', 'wordsLabel']],
              ['Footer and signature', ['termsHeading', 'thanks', 'behalf', 'signName', 'signTitle']],
            ] as [string, string[]][]).map(([group, keys]) => (
              <View key={group} className="mb-2">
                <Text className="mb-1 text-[10px] font-semibold uppercase text-gray-500">{group}</Text>
                <View className="flex-row flex-wrap" style={{ gap: 6 }}>
                  {MANSA_TEXT_FIELDS.filter(([k]) => keys.includes(k)).map(([k, label, hint]) => (
                    <View key={k} style={{ flexBasis: '31%', flexGrow: 1, minWidth: 140 }}>
                      <Text className="mb-0.5 text-[10px] font-medium text-gray-500" numberOfLines={1}>{label}</Text>
                      <TextInput
                        value={String(cz[k])}
                        onChangeText={(v) => setC(k, v as never)}
                        placeholder={hint || undefined}
                        placeholderTextColor="#9CA3AF"
                        className="rounded-md border border-gray-300 bg-white px-2 py-1.5 text-[12px]"
                        style={{ textTransform: 'none' }}
                      />
                    </View>
                  ))}
                </View>
              </View>
            ))}
            <Pressable onPress={() => setCz(MANSA_DEFAULTS)} className="mt-1 self-start rounded-lg border border-gray-300 px-3 py-2">
              <Text className="text-[13px] font-semibold text-gray-700">Reset to the Mansa wording</Text>
            </Pressable>
          </>
        )}
      </FormSection>
    ) : null;

  const saveTemplateSection = (
    <FormSection icon="bookmark-outline" title="Save as a template">
      <Text className="mb-2 text-xs text-gray-500">
        Change the words, colours and terms above, type a name and save. It joins the list at the top. Using an existing name overwrites that template.
      </Text>
      {activeTemplateId ? (
        <Pressable onPress={handleUpdateActiveTemplate} className="mb-2 self-start rounded-lg border border-blue-600 px-3 py-2">
          <Text className="text-[13px] font-semibold text-blue-600" style={{ textTransform: 'none' }}>
            Update "{(savedTemplates ?? []).find((t) => t.id === activeTemplateId)?.name ?? ''}" with these changes
          </Text>
        </Pressable>
      ) : null}
      <View className="flex-row items-center" style={{ gap: 8 }}>
        <TextInput
          value={newTemplateName}
          onChangeText={setNewTemplateName}
          placeholder="Template name"
          placeholderTextColor="#9CA3AF"
          className="flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          style={{ textTransform: 'none' }}
        />
        <Pressable onPress={handleSaveTemplate} disabled={!newTemplateName.trim()} className="rounded-lg bg-blue-600 px-4 py-2.5" style={{ opacity: newTemplateName.trim() ? 1 : 0.5 }}>
          <Text className="text-[13px] font-semibold text-white">Save as new</Text>
        </Pressable>
      </View>
    </FormSection>
  );

  const generateButton = (
    <View style={{ gap: 8 }}>
      {Platform.OS !== 'web' && (
        <Pressable onPress={handlePreview} className="items-center rounded-lg border border-blue-600 bg-white py-3">
          <Text className="text-base font-semibold text-blue-600">Preview</Text>
        </Pressable>
      )}
      <Pressable
        onPress={handleGenerate}
        disabled={generating}
        className="items-center rounded-lg bg-blue-600 py-3 disabled:opacity-50"
      >
        <Text className="text-base font-semibold text-white">{generating ? 'Generating…' : 'Generate PDF'}</Text>
      </Pressable>
    </View>
  );

  // The template designer: replaces the entry form while the design is edited, with the A4 preview staying beside it.
  const activeSaved = (savedTemplates ?? []).find((t) => t.id === activeTemplateId);
  const designerView = (
    <View>
      <View className="mb-2 flex-row items-center justify-between">
        <Pressable onPress={() => setDesigner(false)} className="flex-row items-center rounded-md border border-gray-300 bg-white px-2.5 py-1.5">
          <Ionicons name="arrow-back" size={14} color="#374151" />
          <Text className="ml-1 text-[12px] font-semibold text-gray-700">Back to the quotation</Text>
        </Pressable>
        <Text className="text-[13px] font-bold text-gray-900" style={{ textTransform: 'none' }}>
          {activeSaved ? `Editing: ${activeSaved.name}` : 'New template'}
        </Text>
      </View>
      <Text className="mb-1 text-[10px] font-semibold uppercase text-gray-500">Start from the layout</Text>
      <View className="mb-3 flex-row" style={{ gap: 8 }}>
        {(['mansa', 'standard'] as QuoteTemplate[]).map((t) => (
          <Pressable key={t} onPress={() => setTemplate(t)} className="rounded-lg border px-3.5 py-2" style={{ borderColor: template === t ? '#2563EB' : '#D1D5DB', backgroundColor: template === t ? '#EFF6FF' : '#FFFFFF' }}>
            <Text className="text-[13px] font-semibold" style={{ color: template === t ? '#1D4ED8' : '#374151' }}>{t === 'mansa' ? 'Mansa layout' : 'Standard layout'}</Text>
          </Pressable>
        ))}
      </View>
      {template === 'mansa' ? customizeSection : <Text className="mb-3 text-xs text-gray-500">The Standard layout has no words or colours to change. Switch to the Mansa layout to design it, or only save it with its terms.</Text>}
      {termsSection}
      {saveTemplateSection}
    </View>
  );

  // Wide web: the whole entry form on one screen - small boxes, items as table rows, Terms and Design folded away until opened.
  const sm = 'rounded-md border border-gray-300 bg-white px-2 py-1.5 text-[12px]';
  const lbl = 'mb-0.5 text-[10px] font-semibold uppercase text-gray-500';
  const pin = 'text-[12px]';
  const pinStyle = { borderBottomWidth: 1, borderBottomColor: '#CBD5E1', borderStyle: 'dashed', paddingVertical: 2, paddingHorizontal: 2, outlineStyle: 'none' } as unknown as import('react-native').TextStyle;
  const logoUrl = profile?.business_logo_path ? supabase.storage.from('business-assets').getPublicUrl(profile.business_logo_path).data.publicUrl : null;
  // The sheet's columns, as the printed table has them: key, share of the width, heading.
  const paperCols: [string, number, string][] = [
    ['item', 0.6, cz.colItem],
    ['subject', 1.3, cz.colSubject],
    ['desc', 3, cz.colDescription],
    ...(cz.showMrp ? ([['mrp', 1, cz.colMrp]] as [string, number, string][]) : []),
    ...(cz.showDiscount ? ([['disc', 1, cz.colDiscount]] as [string, number, string][]) : []),
    ['rate', 1, cz.colRate],
    ['qty', 1, cz.colQty],
    ['amount', 1.1, cz.colAmount],
  ];
  const compactForm = (
    <View>
      {!hasBusinessInfo || editingBusiness ? businessSection : null}
      <View className="mb-3 rounded-xl border border-gray-200 bg-gray-50 p-2.5">
        <View className="mb-1.5 flex-row items-center justify-between">
          <Text className="text-[10px] font-semibold uppercase text-gray-500">Templates - pick the quotation format</Text>
          <Pressable onPress={() => { setDesigner(true); setCustomizeOpen(true); }} className="flex-row items-center rounded-md border border-gray-300 bg-white px-2.5 py-1">
            <Ionicons name="create-outline" size={13} color="#374151" />
            <Text className="ml-1 text-[12px] font-semibold text-gray-700">Edit design</Text>
          </Pressable>
        </View>
        {templateChips}
      </View>
      {/* The form is drawn like the quotation itself: heading, quote no. and date, the table with the client row, the items and
          the totals block, then the signature - fill it in on the sheet. */}
      <View style={{ borderWidth: 1, borderColor: '#D1D5DB', backgroundColor: '#FFFFFF', padding: 14, borderRadius: 4 }}>
        <View className="mb-2 flex-row items-start justify-between">
          <View style={{ width: 56, height: 40, justifyContent: 'center' }}>
            {cz.showLogo && logoUrl ? <Image source={{ uri: logoUrl }} style={{ width: 56, height: 40 }} resizeMode="contain" /> : null}
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text className="text-[11px] font-bold" style={{ textTransform: 'none' }}>REG. NO: {(cz.reg || profile?.business_reg_no || '').trim()}</Text>
            <Text className="text-[11px] font-bold" style={{ textTransform: 'none' }}>VAT NO: {(cz.vat || profile?.business_vat_no || '').trim()}</Text>
          </View>
        </View>
        <Text className="text-center text-[22px] font-extrabold" style={{ color: cz.accent, textDecorationLine: 'underline', fontFamily: cz.font }} numberOfLines={1}>
          {(cz.companyName || businessName || 'Your company').toUpperCase()}
        </Text>
        <Text className="mb-2 text-center text-[11px] font-bold" style={{ textTransform: 'none' }}>
          {[cz.address || profile?.business_address, cz.contact || (profile?.business_phone ? `Contact No.: ${profile.business_phone}` : '')].filter(Boolean).join('  |  ')}
        </Text>
        <View className="mb-1 flex-row items-end justify-between" style={{ gap: 12 }}>
          <View className="flex-row items-end" style={{ flex: 1 }}>
            <Text className="text-[11px] font-bold" style={{ textTransform: 'none' }}>{cz.quoteLabel} </Text>
            <TextInput value={quoteNo} onChangeText={(v) => { setQuoteNo(v); setQuoteNoTouched(true); }} className={pin} style={{ flex: 1, ...pinStyle }} />
          </View>
          <View className="flex-row items-end" style={{ width: 210 }}>
            <Text className="mr-1 text-[11px] font-bold" style={{ textTransform: 'none' }}>{cz.dateLabel}</Text>
            <View style={{ flex: 1 }}><DateField value={date} onChange={setDate} /></View>
          </View>
        </View>
        <View className="mb-2 flex-row items-end justify-center">
          <Text className="text-[15px] font-extrabold" style={{ textDecorationLine: 'underline', textTransform: 'none' }}>{cz.heading.trim() ? '' : 'Quotation for '}</Text>
          <TextInput value={cz.heading.trim() ? cz.heading : subject} onChangeText={cz.heading.trim() ? (v) => setC('heading', v) : setSubject} placeholder="subject, e.g. 4MP CCTV System" className={pin} style={{ minWidth: 200, textAlign: 'center', fontWeight: '800', ...pinStyle }} />
        </View>

        <View style={{ borderWidth: 1, borderColor: cz.accent }}>
          <View className="flex-row" style={{ borderBottomWidth: 1, borderColor: cz.accent }}>
            <Pressable onPress={() => setClientPickerOpen(true)} style={{ flex: 1.3, padding: 5, borderRightWidth: 1, borderColor: cz.accent }} accessibilityRole="button" accessibilityLabel="Pick a client">
              <View pointerEvents="none" className="flex-row items-center">
                <Text className="text-[11px] font-bold" style={{ textTransform: 'none' }}>{cz.clientLabel} </Text>
                <TextInput value={clientName} editable={false} placeholder="tap to pick a customer" className="flex-1 text-[12px]" />
                <Ionicons name="search" size={12} color="#9CA3AF" />
              </View>
            </Pressable>
            <View className="flex-row items-center" style={{ flex: 1, padding: 5 }}>
              <Text className="text-[11px] font-bold" style={{ textTransform: 'none' }}>{cz.addressLabel} </Text>
              <TextInput value={clientAddress} onChangeText={setClientAddress} placeholder="client address" className="flex-1 text-[12px]" />
            </View>
          </View>
          <View className="flex-row" style={{ borderBottomWidth: 1, borderColor: cz.accent, backgroundColor: cz.headerFill || undefined }}>
            {paperCols.map(([k, w, label], i) => (
              <Text key={k} className="text-[11px] font-bold" style={{ flex: w, padding: 4, borderLeftWidth: i ? 1 : 0, borderColor: cz.accent, textTransform: 'none' }}>{label}</Text>
            ))}
          </View>
          {items.map((row, index) => {
            const cellStyle = (i: number, w: number) => ({ flex: w, minWidth: 0, borderLeftWidth: i ? 1 : 0, borderColor: cz.accent, padding: 3 } as const);
            return (
              <View key={index} className="flex-row" style={{ borderBottomWidth: 1, borderColor: cz.accent }}>
                {paperCols.map(([k, w], i) => {
                  if (k === 'item') {
                    return (
                      <View key={k} style={{ ...cellStyle(i, w), alignItems: 'center' }}>
                        <Text className="text-[11px] font-bold">{index + 1}.</Text>
                        <Pressable onPress={() => removeRow(index)} hitSlop={6}><Ionicons name="trash-outline" size={12} color="#DC2626" /></Pressable>
                      </View>
                    );
                  }
                  if (k === 'subject') {
                    return (
                      <View key={k} style={{ ...cellStyle(i, w), alignItems: 'center' }}>
                        <Pressable onPress={() => setPickerRowIndex(index)} className="h-[44px] w-[56px] items-center justify-center overflow-hidden bg-gray-50">
                          {row.photoUrl ? <Image source={{ uri: row.photoUrl }} className="h-full w-full" resizeMode="contain" /> : <Ionicons name="images-outline" size={16} color="#9CA3AF" />}
                        </Pressable>
                      </View>
                    );
                  }
                  if (k === 'desc') {
                    return (
                      <View key={k} style={cellStyle(i, w)}>
                        <TextInput value={row.subject} onChangeText={(v) => updateRow(index, { subject: v })} onFocus={() => { if (!row.subject.trim()) setPickerRowIndex(index); }} placeholder="Pick from inventory" className="text-[12px] font-bold" style={pinStyle} />
                        <TextInput value={row.description} onChangeText={(v) => updateRow(index, { description: v })} placeholder="Model / spec" multiline className="mt-0.5 text-[11px]" style={{ ...pinStyle, textTransform: 'none', minHeight: 30 }} />
                      </View>
                    );
                  }
                  if (k === 'amount') {
                    return <Text key={k} className="text-center text-[12px] font-bold" style={{ ...cellStyle(i, w), paddingTop: 6 }} numberOfLines={1}>{fmt(rowAmount(row))}</Text>;
                  }
                  const field = k === 'mrp' ? 'mrp' : k === 'disc' ? 'discount' : k === 'rate' ? 'rate' : k === 'qty' ? 'qty' : 'unit';
                  return (
                    <View key={k} style={cellStyle(i, w)}>
                      <TextInput
                        value={row[field as 'mrp']}
                        onChangeText={(v) => updateRow(index, { [field]: field === 'qty' ? digitsInput(v) : field === 'unit' ? v : decimalInput(v) })}
                        keyboardType={field === 'unit' ? 'default' : 'numeric'}
                        placeholder={field === 'qty' ? '1' : field === 'unit' ? 'unit' : '0'}
                        className="text-center text-[12px]"
                        style={{ ...pinStyle, textTransform: 'none' }}
                      />
                      {field === 'qty' ? (
                        <TextInput value={row.unit} onChangeText={(v) => updateRow(index, { unit: v })} placeholder="pcs" className="text-center text-[10px] text-gray-500" style={{ ...pinStyle, textTransform: 'none' }} />
                      ) : null}
                    </View>
                  );
                })}
              </View>
            );
          })}
          <Pressable onPress={addRow} className="flex-row items-center justify-center py-1.5" style={{ borderBottomWidth: 1, borderColor: cz.accent, backgroundColor: '#EFF6FF' }}>
            <Ionicons name="add" size={14} color="#2563EB" />
            <Text className="ml-1 text-[12px] font-semibold text-blue-600">Add item</Text>
          </Pressable>
          <View className="flex-row">
            <View style={{ flex: 1, padding: 6, borderRightWidth: 1, borderColor: cz.accent }}>
              <Text className="text-[10px]" style={{ textTransform: 'none' }}>{cz.wordsLabel}</Text>
              <Text className="text-[12px] font-bold" style={{ textTransform: 'none' }}>{amountInWords(cz.showTax ? grandTotal : total)}</Text>
            </View>
            <View style={{ width: 250 }}>
              {([
                [cz.totalLabel, fmt(total), false],
                ...(cz.showTax
                  ? ([
                      [cz.discountLabel, '', true],
                      [cz.taxableLabel, fmt(taxable), false],
                      [cz.vatLabel.trim() || `VAT ${cz.vatRate}%`, fmt(vatAmt), false],
                      [cz.grandLabel, fmt(grandTotal), false],
                    ] as [string, string, boolean][])
                  : []),
              ] as [string, string, boolean][]).map(([label, value, input], i) => (
                <View key={label + i} className="flex-row items-center" style={{ borderTopWidth: i ? 1 : 0, borderColor: cz.accent }}>
                  <Text className="text-[11px] font-bold" style={{ flex: 1.3, padding: 4, textTransform: 'none' }}>{label}</Text>
                  {input ? (
                    <TextInput value={billDiscount} onChangeText={(v) => setBillDiscount(decimalInput(v))} placeholder="0" keyboardType="numeric" className="text-center text-[12px] font-bold" style={{ flex: 1, borderLeftWidth: 1, borderColor: cz.accent, padding: 4 }} />
                  ) : (
                    <Text className="text-center text-[12px] font-bold" style={{ flex: 1, borderLeftWidth: 1, borderColor: cz.accent, padding: 4 }}>{value}</Text>
                  )}
                </View>
              ))}
            </View>
          </View>
        </View>

        <Text className="mt-3 text-[11px] italic text-gray-400" style={{ textTransform: 'none' }}>Terms & Conditions: change them under Edit design.</Text>
        <View className="mt-3" style={{ gap: 2 }}>
          <Text className="text-[11px] font-bold" style={{ textTransform: 'none' }}>{cz.thanks}</Text>
          <Text className="text-[11px] font-bold" style={{ textTransform: 'none' }}>{cz.behalf || 'On Behalf of ' + businessName + ','}</Text>
          <View className="mt-2 flex-row items-end" style={{ gap: 8 }}>
            <TextInput value={salespersonName} onChangeText={setSalespersonName} placeholder="Signed by" className="text-[12px] font-bold" style={{ width: 180, ...pinStyle }} />
            <TextInput value={salespersonPhone} onChangeText={setSalespersonPhone} placeholder="Phone" keyboardType="phone-pad" className="text-[12px]" style={{ width: 130, ...pinStyle }} />
          </View>
          <Text className="text-[11px] font-bold" style={{ textTransform: 'none' }}>{cz.signTitle}</Text>
        </View>
      </View>
    </View>
  );

  // The preview sits in the page itself, under the items, and follows what is typed.
  const previewPanel =
    Platform.OS === 'web' ? (
      <View className={wide ? 'overflow-hidden rounded-2xl border border-gray-200 bg-white' : 'mt-4 overflow-hidden rounded-2xl border border-gray-200 bg-white'}>
        <View className="border-b border-gray-100 px-4 py-2.5">
          <Text className="text-[13px] font-bold text-gray-900">Preview</Text>
        </View>
        {createElement('iframe', { srcDoc: liveHtml, title: 'Quotation preview', style: { border: 0, width: '100%', height: wide ? 'calc(100vh - 152px)' : 1150, backgroundColor: '#FFFFFF' } })}
      </View>
    ) : null;

  return (
    <>
    <ScrollView className={wide ? 'flex-1 bg-gray-50 px-8 pt-4' : 'flex-1 bg-gray-50 px-6 pt-4'} scrollEnabled={!wide} contentContainerStyle={{ paddingBottom: wide ? 0 : 100 }}>
      {wide ? null : <Text className="mb-3 text-xl font-bold text-gray-900">Generate Quotation</Text>}

      {wide ? (
        // Wide web: two screens side by side - the entry form on the left, the quotation as it will print on the right (it stays in view
        // while the form scrolls).
        <View className="flex-row items-start" style={{ gap: 20, height: 'calc(100vh - 100px)' as never }}>
          <View style={{ flex: 1, minWidth: 0, height: '100%' as never }}>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 8 }}>
              <View className="rounded-2xl border border-gray-200 bg-white p-3">{designer ? designerView : compactForm}</View>
            </ScrollView>
            <View className="pt-2">{generateButton}</View>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>{previewPanel}</View>
        </View>
      ) : (
        <>
          {businessSection}
          <View className="rounded-2xl border border-gray-200 bg-white p-4">
            {clientSection}
            {quoteSection}
            {itemsSection}
            {termsSection}
              {customizeSection}
              {saveTemplateSection}
            {generateButton}
          </View>
          {previewPanel}
        </>
      )}

      <ContactPickerModal
        visible={clientPickerOpen}
        initialQuery={clientName}
        customers={myCustomers ?? []}
        phoneContacts={phoneContacts.contacts}
        onSelectCustomer={(c) => {
          setClientName(c.name);
          if (c.address) setClientAddress(c.address);
          setClientPickerOpen(false);
        }}
        onSelectNew={(name) => {
          setClientName(name);
          setClientPickerOpen(false);
        }}
        onClose={() => setClientPickerOpen(false)}
        title="Pick a client"
      />

      <InventoryPickerModal
        visible={pickerRowIndex != null}
        items={inventoryItems}
        onSelect={handleSelectInventoryItem}
        onClose={() => setPickerRowIndex(null)}
      />
    </ScrollView>
    </>
  );
}
