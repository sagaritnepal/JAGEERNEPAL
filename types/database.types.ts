// types/database.types.ts
// Hand-written types matching the Supabase schema. Once your project is
// running, regenerate these with:
//   npx supabase gen types typescript --project-id <your-project-id> > types/database.types.ts

export type UserRole = 'client' | 'technician' | 'reseller' | 'wholesaler' | 'admin';
export type RequestStatus = 'pending' | 'quoted' | 'approved' | 'assigned' | 'in_progress' | 'resolved' | 'cancelled';
export type RequestOrigin = 'app' | 'reseller';
export type OrderStatus = 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';
export type VerificationStatus = 'unverified' | 'pending' | 'verified' | 'rejected';

export interface Profile {
  id: string;
  role: UserRole;
  full_name: string | null;
  phone: string | null;
  avatar_url: string | null;
  city: string | null;
  is_active: boolean;
  is_available: boolean;
  skill_ids: string[];
  latitude: number | null;
  longitude: number | null;
  verification_status: VerificationStatus;
  verification_notes: string | null;
  reward_points: number;
  // A reseller's own business letterhead, used on generated quotations
  // (see QuotationScreen) - all null until they fill in "Business details"
  // once. business_logo_path is a public storage path in the
  // business-assets bucket, not a full URL.
  business_name: string | null;
  business_reg_no: string | null;
  business_vat_no: string | null;
  business_address: string | null;
  business_phone: string | null;
  business_logo_path: string | null;
  /** Label and details of the Cash account (0101): { name, bank_name, account_number, account_holder_name, address }. */
  cash_account?: Record<string, string | null> | null;
  created_at: string;
  updated_at: string;
}

export interface QuotationItem {
  photo_url: string | null;
  subject: string;
  description: string;
  mrp: number | null;
  discount: number | null;
  rate: number | null;
  qty: number;
  amount: number;
}

export interface Quotation {
  id: string;
  owner_id: string;
  quote_seq: number;
  quote_no: string;
  quote_date: string;
  subject: string | null;
  client_name: string;
  client_address: string | null;
  salesperson_name: string | null;
  salesperson_phone: string | null;
  items: QuotationItem[];
  terms: string | null;
  total: number;
  pdf_path: string | null;
  created_at: string;
  updated_at: string;
}

// A client's bookmarked reseller/technician contact ("Saved Contacts"), so
// they can find and call/message them again later without hunting through
// old requests. contact_id points at a profiles row (role 'reseller' or
// 'technician') - the actual name/phone/role is read from that profile.
export interface SavedContact {
  id: string;
  client_id: string;
  contact_id: string;
  note: string | null;
  created_at: string;
}

export interface RewardPointEvent {
  id: string;
  user_id: string;
  points: number;
  reason: string;
  source_type: string | null;
  source_id: string | null;
  created_at: string;
}

export type TechnicianEmploymentStatus = 'pending' | 'accepted' | 'rejected' | 'ended';

export interface TechnicianEmployment {
  id: string;
  technician_id: string;
  reseller_id: string;
  status: TechnicianEmploymentStatus;
  /** Who started it - decides who may accept (see migration 0070). */
  initiated_by: 'technician' | 'reseller';
  work_start_time: string | null;
  work_end_time: string | null;
  requested_at: string;
  responded_at: string | null;
  ended_at: string | null;
  /** The employer's own label and private note for this employee. */
  job_title: string | null;
  employer_note: string | null;
  /** The employer's own number for this employee, e.g. "MTPL-05" (migration 0106). Not there until that
   * migration has been run on the database. */
  employee_code?: string | null;
  /** 'supervisor' can hand this reseller's work to the rest of the team;
   * 'technician' just carries their own jobs (migration 0077). */
  staff_role: 'technician' | 'supervisor';
  /** Set when the technician has asked to leave - the employment only ends
   * once the employer approves (migration 0081). */
  leave_requested_at: string | null;
  leave_reason: string | null;
  /** Stamped when the employer turned the last request down; cleared by the
   * next one. */
  leave_rejected_at: string | null;
}

/** A technician's live position - readable only by them, their employer and admins (migration 0080). */
export interface TechnicianLocation {
  technician_id: string;
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  updated_at: string;
}

export interface RequestLocation {
  latitude?: number;
  longitude?: number;
  address: string;
}

export type PaymentStatus = 'unpaid' | 'partial' | 'paid';
export type PaymentMethod = 'cash' | 'online';
export type HoldStatus = 'none' | 'requested' | 'on_hold';

export type BillingType = 'paid' | 'warranty' | 'amc';

export interface ServiceRequest {
  id: string;
  client_id: string;
  technician_id: string | null;
  reseller_id: string | null;
  customer_id: string | null;
  issue_type: string;
  description: string | null;
  status: RequestStatus;
  location_data: RequestLocation | null;
  quoted_price: number | null;
  scheduled_date: string | null;
  scheduled_time: string | null;
  photo_urls: string[];
  // A photographed paper chalan (delivery/completion slip) the assigned
  // technician attaches once work is done - never the reseller or client,
  // see ChalanPhotos. Stored the same way as photo_urls (private paths in
  // the request-photos bucket).
  chalan_urls: string[];
  /** The number on that chalan - asked for, with its photo, before the job can be completed. */
  chalan_no?: string | null;
  payment_status: PaymentStatus;
  payment_method: PaymentMethod | null;
  fonepay_prn: string | null;
  /** Every Fonepay PRN ever issued for this job (migration 0079). */
  fonepay_prns: string[];
  paid_at: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  contact_person_name: string | null;
  contact_person_phone: string | null;
  company_name: string | null;
  origin: RequestOrigin;
  remark: string | null;
  /** Why the reseller cancelled the job - written in the cancel dialog (migration 0100). */
  cancel_reason?: string | null;
  /** Who did a job with no app technician on it - typed in when the reseller marks it as done
   * (migration 0111); null for a job that has (or always had) a technician_id. */
  completed_by_name?: string | null;
  hold_status: HoldStatus;
  hold_note: string | null;
  hold_requested_at: string | null;
  hold_resolved_at: string | null;
  /** When the job was last offered to its technician (migration 0080). */
  assigned_at: string | null;
  /** The job's permanent ticket number (migration 0086): a plain serial the
   * database gives at creation and never changes. Null until that migration
   * has been run. Show it with ticketLabel(). */
  ticket_no: number | null;
  /** Set by hand when the job is created if it's really a return trip for an earlier completed job
   * (migration 0113) - never inferred from timing. Null for an ordinary job. */
  repeat_of_request_id?: string | null;
  /** The product(s) the reseller set on the job when creating it (migration 0115) - same shape as
   * job_cards.parts_used, and what the technician's parts list starts from. */
  job_products?: Array<{ name: string; quantity: number; cost: number }> | null;
  /** The service charge the reseller set on the job (migration 0115) - what the technician's labor
   * line starts from. */
  service_charge?: number | null;
  /** Paid by the customer, a warranty repair, or covered by an AMC (migration 0129). Missing until
   * that migration has been run. */
  billing_type?: BillingType;
  created_at: string;
  updated_at: string;
  /** Offered to the whole team: any of this reseller's employees can take
   * it, first come (see migration 0076). */
  open_to_team: boolean;
  /** How much of the job has actually been received (migration 0078).
   * Only meaningful while payment_status is 'partial'. */
  amount_paid: number;
}

export interface Product {
  id: string;
  seller_id: string;
  name: string;
  description: string | null;
  price: number;
  wholesale_price: number | null;
  stock_level: number;
  min_order_qty: number;
  category: string | null;
  image_url: string | null;
  /** The item's model and unit (pcs, kg ...), set in the Inventory (0135). */
  model?: string | null;
  unit?: string | null;
  last_sold_at: string | null;
  is_dead_stock: boolean;
  catalog_id: string | null;
  seller_role: UserRole;
  purchased_stock: number;
  purchase_price: number | null;
  is_listed: boolean;
  created_at: string;
  updated_at: string;
}

// A name (and its last-used rate) typed into Sale/Purchase's item picker
// that isn't a real product in the reseller's marketplace catalog - kept so
// the picker can offer it again next time, without needing (or being
// allowed - see 0063_finance_items.sql) to create a real `products` row.
export interface FinanceItem {
  id: string;
  owner_id: string;
  name: string;
  rate: number | null;
  /** Its picture in the Inventory (0121_inventory_item_pictures.sql); null when it has none. */
  image_url?: string | null;
  /** Set in the Inventory (0135.sql). */
  model?: string | null;
  unit?: string | null;
  description?: string | null;
  created_at: string;
  updated_at: string;
}

/** A saved quotation design (0136): the base layout, the customised words and colours, and the terms, under a name. */
export interface QuotationTemplateRow {
  id: string;
  owner_id: string;
  name: string;
  base: string;
  settings: Record<string, unknown>;
  terms: string | null;
  created_at: string;
}

// Moving money between the business's own accounts (Cash and/or a
// bank_accounts row) - null on either side means Cash, same convention as
// bank_account_id everywhere else. Doesn't represent income or expense, so
// it's kept out of Sales/Purchase/Expense/Total Received/Total Paid.
export interface AccountTransfer {
  id: string;
  owner_id: string;
  from_account_id: string | null;
  to_account_id: string | null;
  amount: number;
  note: string | null;
  transfer_date: string;
  created_at: string;
}

export interface CatalogProduct {
  id: string;
  name: string;
  description: string | null;
  category: string | null;
  image_url: string | null;
  is_active: boolean;
  submitted_by: string | null;
  pending_price: number | null;
  pending_stock: number | null;
  created_at: string;
  updated_at: string;
}

export interface Customer {
  id: string;
  owner_id: string;
  name: string;
  phone: string | null;
  address: string | null;
  contact_person_name: string | null;
  contact_person_phone: string | null;
  latitude: number | null;
  longitude: number | null;
  phone_contact_id: string | null;
  /** What kind of party this is (see party_types); null = not set. */
  party_type_id: string | null;
  /** Their profile (0124_customer_profile.sql). */
  vat_pan_no?: string | null;
  landline?: string | null;
  email?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

/** A reseller's own website that reports its visits and leads to Jageer (0127_website_visits_and_leads.sql). */
export interface Website {
  id: string;
  owner_id: string;
  domain: string;
  site_key: string;
  /** Google links (0128): the Analytics tag, the GA4 property and the Search Console property. */
  ga_measurement_id: string | null;
  ga_property_id: string | null;
  gsc_site_url: string | null;
  created_at: string;
}

/** A form sent from the reseller's website (contact, enquiry...). */
export interface WebsiteLead {
  id: string;
  website_id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  message: string | null;
  page: string | null;
  fields: Record<string, string>;
  status: 'new' | 'contacted';
  created_at: string;
}

/** One staff member of a shop and what they may open in its portal (0122_staff_access.sql). */
export interface StaffAccess {
  id: string;
  owner_id: string;
  /** Their Jageer account; null for a manual employee with none (0123). */
  member_id: string | null;
  /** The manual employee record behind this row, when it is one (0123). */
  manual_employee_id: string | null;
  member_name: string;
  member_phone: string | null;
  /** Their details (0125): all optional. */
  member_email?: string | null;
  member_address?: string | null;
  member_pan?: string | null;
  work_role: 'manager' | 'accountant' | 'sales' | 'technician' | 'supervisor';
  job_title: string | null;
  work_start_time: string | null;
  work_end_time: string | null;
  /** Portal section -> 'none' | 'view' | 'edit'; a section not named is 'none'. */
  access: Record<string, 'none' | 'view' | 'edit'>;
  status: 'active' | 'paused';
  created_at: string;
  updated_at: string;
}

/** A label a reseller sorts their parties by - Customer, Vendor, Employee or
 * any they add themselves (0084_party_types.sql). */
export interface PartyType {
  id: string;
  owner_id: string;
  name: string;
  created_at: string;
}

/** Someone on a reseller's team who has no Jageer account - a record they
 * keep by hand (see manual_employees). Jobs are still only sent in-app to
 * technicians with an account. */
export interface ManualEmployee {
  id: string;
  owner_id: string;
  name: string;
  phone: string | null;
  email: string | null;
  job_title: string | null;
  work_start_time: string | null;
  work_end_time: string | null;
  note: string | null;
  is_active: boolean;
  /** Set once this person signs up as a technician with a matching phone,
   * email or (when neither was stored) name - see migration 0074. */
  linked_profile_id: string | null;
  created_at: string;
  updated_at: string;
}

export type LedgerEntryType = 'debit' | 'credit';

export interface CustomerLedgerEntry {
  id: string;
  customer_id: string;
  owner_id: string;
  entry_type: LedgerEntryType;
  amount: number;
  note: string | null;
  source: 'manual' | 'booking';
  source_type: string | null;
  source_id: string | null;
  bank_account_id: string | null;
  entry_date: string | null;
  receipt_no: string | null;
  created_at: string;
}

export type BusinessTransactionType = 'sale' | 'purchase' | 'expense';
export type PaymentMode = 'cash' | 'bank' | 'credit';

// Same shape as CustomerLedgerEntry, but opposite polarity: 'debit' = the
// business owes this vendor more (bought on credit), 'credit' = a payment
// the business made to the vendor. vendor_id points at the same `customers`
// directory Purchase's "Vendor" field picks from - vendors and customers
// share one contacts list.
export interface VendorLedgerEntry {
  id: string;
  vendor_id: string;
  owner_id: string;
  entry_type: LedgerEntryType;
  amount: number;
  note: string | null;
  source: 'manual' | 'booking';
  source_type: string | null;
  source_id: string | null;
  entry_date: string | null;
  receipt_no: string | null;
  bank_account_id: string | null;
  created_at: string;
}

export interface BillItem {
  description: string;
  /** Harmonized System code for the line - optional, absent on older bills. */
  hs_code?: string | null;
  /** The item's model number - optional, only entered on a vehicle account's Purchase bill. */
  model?: string | null;
  qty: number;
  rate: number;
  amount: number;
}

export interface ExpenseCategory {
  id: string;
  owner_id: string;
  name: string;
  /** 'direct' costs sit above gross profit in the Profit & Loss; 'indirect' (the default) below it. */
  expense_group?: 'direct' | 'indirect';
  created_at: string;
  updated_at: string;
}

/** How long a job in this category should take, set by the reseller (migration 0112) - a completed
 * job's actual time reads against this, not against a guess. One row per owner/category pair. */
export interface ResellerCategoryTarget {
  id: string;
  owner_id: string;
  category_id: string;
  target_minutes: number;
  created_at: string;
  updated_at: string;
}

export interface BankAccount {
  id: string;
  owner_id: string;
  name: string;
  bank_name: string | null;
  account_number: string | null;
  account_holder_name: string | null;
  address: string | null;
  created_at: string;
  updated_at: string;
}

export interface BusinessTransaction {
  id: string;
  owner_id: string;
  type: BusinessTransactionType;
  amount: number;
  note: string | null;
  party_name: string | null;
  customer_id: string | null;
  source_type: string | null;
  source_id: string | null;
  bill_no: string | null;
  bill_date: string | null;
  party_address: string | null;
  vat_pan_no: string | null;
  items: BillItem[];
  discount_amount: number;
  vat_amount: number;
  /** A Sale's installation charge: direct income on top of the items (0 when none). */
  installation_charge?: number;
  /** Every job a bill made from jobs covers (one bill number for several chalans). */
  source_job_ids?: string[];
  /** The service lines behind it: [{ name, amount }] - installation, wiring, configuration ... */
  service_charges?: { name: string; amount: number }[];
  expense_category_id: string | null;
  payment_mode: PaymentMode;
  bank_account_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Order {
  id: string;
  buyer_id: string;
  seller_id: string;
  total_amount: number;
  platform_fee: number;
  seller_payout: number | null;
  status: OrderStatus;
  payment_method: string | null;
  payment_reference: string | null;
  shipping_address: Record<string, unknown> | null;
  /** The order's token number, from the same serial as jobs (migration 0092). */
  ticket_no?: number | null;
  created_at: string;
  updated_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string;
  quantity: number;
  unit_price: number;
}

export interface JobCard {
  id: string;
  service_request_id: string;
  technician_id: string;
  notes: string | null;
  parts_used: Array<{ name: string; quantity: number; cost: number }> | null;
  labor_cost: number;
  parts_cost: number;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Review {
  id: string;
  service_request_id: string;
  client_id: string;
  technician_id: string;
  rating: number;
  comment: string | null;
  /** A few quick tags the client picked alongside the star rating (migration 0114) - see
   * lib/constants/reviewTags.ts for the fixed vocabulary. Empty for a review left before that. */
  tags?: string[];
  created_at: string;
}

export type MessageSubjectType = 'service_request' | 'order';

export interface Message {
  id: string;
  subject_type: MessageSubjectType;
  subject_id: string;
  sender_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
}

export type TicketStatus = 'open' | 'resolved';

export interface SupportTicket {
  id: string;
  user_id: string;
  subject: string;
  status: TicketStatus;
  created_at: string;
}

// One row per statement line (by its Reference Code) that's already been
// turned into a real Finance entry - lets re-importing the same statement,
// or one with an overlapping date range, skip rows already recorded here.
export interface StatementImport {
  id: string;
  owner_id: string;
  reference_code: string;
  created_at: string;
}

export interface ServiceCategory {
  id: string;
  label: string;
  description: string | null;
  icon: string | null;
  visual_key: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
}

// Written by the database (migrations 0082 and 0083), never by the app: one row
// per thing someone should hear about - what a technician, reseller or customer
// did on a job, and what happened in a team. The app only reads them, marks its
// own as read, and clears them.
export type NotificationKind =
  // a technician did something on a reseller's job
  | 'job_accepted'
  | 'job_declined'
  | 'hold_requested'
  | 'hold_resumed'
  | 'job_completed'
  | 'job_reopened'
  | 'payment_recorded'
  | 'chalan_added'
  | 'work_cancelled'
  // the customer's own request moved on
  | 'quote_received'
  | 'technician_assigned'
  | 'job_started'
  // the customer answered the reseller
  | 'quote_approved'
  // the reseller's side moved, for the technician
  | 'job_offered'
  | 'offer_withdrawn'
  | 'hold_approved'
  | 'hold_declined'
  // teams
  | 'team_invite'
  | 'team_application'
  | 'team_accepted'
  | 'team_declined'
  | 'team_removed'
  | 'leave_requested'
  | 'leave_approved'
  | 'leave_declined';

export interface AppNotification {
  id: string;
  user_id: string;
  kind: NotificationKind;
  request_id: string | null;
  actor_id: string | null;
  title: string;
  body: string | null;
  created_at: string;
  read_at: string | null;
}

// One row per time a client opens a reseller's public profile/shop (app/(client)/reseller/[id]),
// for that reseller's own Marketing > Visits view. No message content, no page path - just who
// looked (if signed in) and when. See migration 0110.
export interface ProfileVisit {
  id: string;
  profile_id: string;
  viewer_id: string | null;
  created_at: string;
}

// Minimal shape expected by Supabase's generated Database type.
// Expand this if/when you swap in the CLI-generated version.
export interface Database {
  public: {
    Tables: {
      profiles: { Row: Profile; Insert: Partial<Profile>; Update: Partial<Profile>; Relationships: [] };
      service_requests: {
        Row: ServiceRequest;
        Insert: Partial<ServiceRequest>;
        Update: Partial<ServiceRequest>;
        Relationships: [];
      };
      products: { Row: Product; Insert: Partial<Product>; Update: Partial<Product>; Relationships: [] };
      quotations: { Row: Quotation; Insert: Partial<Quotation>; Update: Partial<Quotation>; Relationships: [] };
      orders: { Row: Order; Insert: Partial<Order>; Update: Partial<Order>; Relationships: [] };
      order_items: { Row: OrderItem; Insert: Partial<OrderItem>; Update: Partial<OrderItem>; Relationships: [] };
      job_cards: { Row: JobCard; Insert: Partial<JobCard>; Update: Partial<JobCard>; Relationships: [] };
      notifications: {
        Row: AppNotification;
        Insert: Partial<AppNotification>;
        Update: Partial<AppNotification>;
        Relationships: [];
      };
      reviews: { Row: Review; Insert: Partial<Review>; Update: Partial<Review>; Relationships: [] };
      messages: { Row: Message; Insert: Partial<Message>; Update: Partial<Message>; Relationships: [] };
      support_tickets: {
        Row: SupportTicket;
        Insert: Partial<SupportTicket>;
        Update: Partial<SupportTicket>;
        Relationships: [];
      };
      service_categories: {
        Row: ServiceCategory;
        Insert: Partial<ServiceCategory>;
        Update: Partial<ServiceCategory>;
        Relationships: [];
      };
      catalog_products: {
        Row: CatalogProduct;
        Insert: Partial<CatalogProduct>;
        Update: Partial<CatalogProduct>;
        Relationships: [];
      };
      customers: { Row: Customer; Insert: Partial<Customer>; Update: Partial<Customer>; Relationships: [] };
      party_types: { Row: PartyType; Insert: Partial<PartyType>; Update: Partial<PartyType>; Relationships: [] };
      manual_employees: {
        Row: ManualEmployee;
        Insert: Partial<ManualEmployee>;
        Update: Partial<ManualEmployee>;
        Relationships: [];
      };
      saved_contacts: {
        Row: SavedContact;
        Insert: Partial<SavedContact>;
        Update: Partial<SavedContact>;
        Relationships: [];
      };
      quotation_templates: { Row: QuotationTemplateRow; Insert: Partial<QuotationTemplateRow>; Update: Partial<QuotationTemplateRow>; Relationships: [] };
      finance_items: { Row: FinanceItem; Insert: Partial<FinanceItem>; Update: Partial<FinanceItem>; Relationships: [] };
      account_transfers: {
        Row: AccountTransfer;
        Insert: Partial<AccountTransfer>;
        Update: Partial<AccountTransfer>;
        Relationships: [];
      };
      customer_ledger_entries: {
        Row: CustomerLedgerEntry;
        Insert: Partial<CustomerLedgerEntry>;
        Update: Partial<CustomerLedgerEntry>;
        Relationships: [];
      };
      vendor_ledger_entries: {
        Row: VendorLedgerEntry;
        Insert: Partial<VendorLedgerEntry>;
        Update: Partial<VendorLedgerEntry>;
        Relationships: [];
      };
      business_transactions: {
        Row: BusinessTransaction;
        Insert: Partial<BusinessTransaction>;
        Update: Partial<BusinessTransaction>;
        Relationships: [];
      };
      expense_categories: {
        Row: ExpenseCategory;
        Insert: Partial<ExpenseCategory>;
        Update: Partial<ExpenseCategory>;
        Relationships: [];
      };
      reseller_category_targets: {
        Row: ResellerCategoryTarget;
        Insert: Partial<ResellerCategoryTarget>;
        Update: Partial<ResellerCategoryTarget>;
        Relationships: [];
      };
      bank_accounts: {
        Row: BankAccount;
        Insert: Partial<BankAccount>;
        Update: Partial<BankAccount>;
        Relationships: [];
      };
      reward_point_events: {
        Row: RewardPointEvent;
        Insert: Partial<RewardPointEvent>;
        Update: Partial<RewardPointEvent>;
        Relationships: [];
      };
      staff_access: { Row: StaffAccess; Insert: Partial<StaffAccess>; Update: Partial<StaffAccess>; Relationships: [] };
      websites: { Row: Website; Insert: Partial<Website>; Update: Partial<Website>; Relationships: [] };
      website_leads: { Row: WebsiteLead; Insert: Partial<WebsiteLead>; Update: Partial<WebsiteLead>; Relationships: [] };
      technician_employment: {
        Row: TechnicianEmployment;
        Insert: Partial<TechnicianEmployment>;
        Update: Partial<TechnicianEmployment>;
        Relationships: [];
      };
      technician_locations: {
        Row: TechnicianLocation;
        Insert: Partial<TechnicianLocation>;
        Update: Partial<TechnicianLocation>;
        Relationships: [];
      };
      statement_imports: {
        Row: StatementImport;
        Insert: Partial<StatementImport>;
        Update: Partial<StatementImport>;
        Relationships: [];
      };
      profile_visits: {
        Row: ProfileVisit;
        Insert: Partial<ProfileVisit>;
        Update: Partial<ProfileVisit>;
        Relationships: [];
      };
    };
  };
}
