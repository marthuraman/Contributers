export type Direction = "credit" | "debit" | "self_transfer" | "unknown";
export type ContributionStatus = "verified" | "pending" | "excluded" | "refund";
export type PaymentMethod = "UPI" | "IMPS" | "NEFT" | "RTGS" | "Card" | "Cash" | "Bank transfer" | "Unknown";

export interface ParsedTransaction {
  /** Stable de-duplication identity. Txn-ID based when present, else a content hash. */
  fingerprint: string;
  dateISO: string; // yyyy-mm-dd
  time: string | null; // "4:08 PM"
  amountPaise: number; // always positive; direction carries the sign
  direction: Direction;
  method: PaymentMethod;
  /** Extracted sender name, exactly as written in the narration — never invented. */
  senderName: string | null;
  /** Normalized identity key for repeat detection. Null when no name was extracted. */
  senderKey: string | null;
  accountLast4: string | null;
  /** First narration line only, with phone numbers stripped. Never the raw statement row. */
  narrationSummary: string | null;
  isRefund: boolean;
  /** Why a human should look before this counts. Empty = clean candidate. */
  reviewReasons: string[];
  /** What the importer decided before the admin saw it. */
  suggestion: "contribution" | "excluded" | "refund";
}

export interface Contribution extends ParsedTransaction {
  id: string; // === fingerprint
  status: ContributionStatus;
  /** Public display uses the full name only when the contributor consented. */
  consent: boolean;
  sourceFile: string;
  createdAt: string;
  updatedAt: string;
}

export interface ImportBatch {
  id: string;
  filename: string;
  importedAt: string;
  rows: ParsedTransaction[];
  publishedFingerprints: string[];
}

export interface FundraiserSettings {
  title: string;
  subtitle: string;
  goalPaise: number;
  lastVerifiedAt: string | null;
  updatedAt: string;
}

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  action: string;
  detail: string;
  fingerprint?: string;
}

export interface StoreData {
  version: 1;
  settings: FundraiserSettings;
  contributions: Contribution[];
  batches: ImportBatch[];
  audit: AuditEntry[];
}

/** What the public ever sees: verified only, name masked unless consent. */
export interface PublicContribution {
  id: string;
  dateISO: string;
  time: string | null;
  amountPaise: number;
  method: PaymentMethod;
  displayName: string;
  isRepeat: boolean;
}

export interface DayGroup {
  dateISO: string;
  totalPaise: number;
  count: number;
  contributions: PublicContribution[];
}

export interface ContributorSummary {
  senderKey: string;
  displayName: string;
  count: number;
  totalPaise: number;
  firstDateISO: string;
  lastDateISO: string;
  isRepeat: boolean;
}

export const DEFAULT_SETTINGS: FundraiserSettings = {
  title: "Every rupee, accounted for.",
  subtitle: "Transparent, day-by-day ledger of contributions — verified against imported bank statements.",
  goalPaise: 2_500_000, // ₹25,000
  lastVerifiedAt: null,
  updatedAt: new Date(0).toISOString(),
};
