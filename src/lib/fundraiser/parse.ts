import { createHash } from "node:crypto";
import { parseAmountToPaise } from "./money";
import type { Direction, ParsedTransaction, PaymentMethod } from "./types";

/**
 * Bank-statement parsing. Designed for the Navi export format first
 * (Date / Transaction details / Account / Amount, direction in the text)
 * and generic banks second (separate Credit/Debit columns, many date forms).
 *
 * Rules that are never broken:
 *  - Only credits can be contributions. Debits, self-transfers and recharges
 *    are classified as excluded, never silently counted.
 *  - A sender name is taken only from the narration itself. If the
 *    narration has no name, senderName stays null and the row is flagged.
 *  - Amounts stay integer paise from the first character read.
 */

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
  january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9,
  october: 10, november: 11, december: 12,
};

const BUSINESS_MARKERS =
  /\b(ENTERPRISES?|BHANDAR|STORE|MARKET|TRADERS?|SHOP|RESTAURANT|HOTEL|PHARMAC(Y|IES)|MEDICAL|JEWELLERS?|MOBILE|RETAIL|SOLUTIONS?|TECHNOLOGIES|CORPORATION|LIMITED|LTD\.?|PVT\.?|INDIA|WATCH|IRCTC|SWIGGY|BLINKIT|ZOMATO|AMAZON|FLIPKART|RELIANCE|JIO|BSNL|METRO|AIRWAYS|NAVGURU|UPI|PAYTM|PHONEPE|GPAY|GOOGLE PAY)\b/i;

const TITLE_PREFIXES = /^(mr\.?|mrs\.?|ms\.?|miss|shri|dr\.?)\s+/i;

export function parseDateTime(raw: string): { dateISO: string; time: string | null } | null {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let time: string | null = null;
  for (const line of lines) {
    const m = /(\d{1,2})(?::(\d{2}))?\s*(AM|PM|am|pm)\b/.exec(line);
    if (m) {
      const hour = m[1]; const meridiem = m[3]; if (hour && meridiem) time = `${Number(hour)}:${m[2] ?? "00"} ${meridiem.toUpperCase()}`;
    }
  }
  const dateText = lines.find((l) => !/^(\d{1,2}:)?\d{2}\s*(AM|PM)/i.test(l)) ?? lines[0] ?? "";
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(dateText);
  if (iso && iso[1] && iso[2] && iso[3]) return { dateISO: padDate(Number(iso[1]), Number(iso[2]), Number(iso[3])), time };
  const dmy = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/.exec(dateText);
  if (dmy && dmy[1] && dmy[2] && dmy[3]) {
    const year = dmy[3].length === 2 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
    return { dateISO: padDate(year, Number(dmy[2]), Number(dmy[1])), time };
  }
  const named = /^(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(\d{4})/.exec(dateText) ??
    /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(dateText);
  if (named && named[1] && named[2] && named[3]) {
    const isDayFirst = /^\d/.test(named[1]);
    const day = Number(isDayFirst ? named[1] : named[2]);
    const monthName = isDayFirst ? named[2] : named[1];
    const month = MONTHS[monthName.toLowerCase()];
    if (month) return { dateISO: padDate(Number(named[3]), month, day), time };
  }
  return null;
}

function padDate(y: number, m: number, d: number): string {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return "1970-01-01";
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const input = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(field); field = "";
    } else if (ch === "\n") {
      row.push(field); rows.push(row); row = []; field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

export function detectColumns(headers: string[]): Record<string, number> | null {
  const norm = headers.map((h) => h.trim().toLowerCase().replace(/\s+/g, " "));
  const find = (...words: string[]) => norm.findIndex((h) => words.some((w) => h.includes(w)));
  const date = find("date", "transaction date", "value date", "posted");
  const details = find("transaction details", "narration", "description", "particulars", "details", "remarks");
  const amount = find("amount");
  const credit = find("credit", "deposit", "inflow");
  const debit = find("debit", "withdrawal", "outflow", "payment");
  const account = find("account");
  if (date < 0 || details < 0 || (amount < 0 && credit < 0 && debit < 0)) return null;
  return { date, details, amount: amount ?? -1, credit: credit ?? -1, debit: debit ?? -1, account: account ?? -1 };
}

function cleanSender(raw: string): string | null {
  const name = raw.replace(TITLE_PREFIXES, "").replace(/\s+/g, " ").trim();
  if (!name || name.length < 2 || /^\d/.test(name)) return null;
  if (!/[A-Za-z]/.test(name)) return null;
  // A bare UPI handle / phone number is not a name.
  if (/^[A-Za-z0-9._-]*@[A-Za-z]/.test(name) || /^\d[\d\s-]{7,}$/.test(name)) return null;
  return name;
}

export function normalizeSenderKey(name: string): string {
  return name.toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

export function extractSender(details: string, direction: Direction): { sender: string | null; kind: string } {
  const first = details.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? "";
  const received = /^received\s+from\s+(.+)$/i.exec(first);
  if (received && received[1]) return { sender: cleanSender(received[1]), kind: "received" };
  const creditFrom = /^(?:credit|deposited|added)\s+from\s+(.+)$/i.exec(first);
  if (creditFrom && creditFrom[1]) return { sender: cleanSender(creditFrom[1]), kind: "received" };
  if (direction === "credit") {
    // Generic banks: the first line often *is* the counterparty name.
    if (!/^(upi|imps|neft|rtgs|transfer|by|from|to|refund|reversal)/i.test(first)) {
      const candidate = first.split(/\s+-\s+/)[0] ?? "";
      return { sender: cleanSender(candidate), kind: "generic" };
    }
  }
  return { sender: null, kind: "unknown" };
}

export function detectMethod(details: string): PaymentMethod {
  const upper = details.toUpperCase();
  if (/\bUPI\b/.test(upper)) return "UPI";
  if (/\bIMPS\b/.test(upper)) return "IMPS";
  if (/\bNEFT\b/.test(upper)) return "NEFT";
  if (/\bRTGS\b/.test(upper)) return "RTGS";
  if (/\bCARD\b/.test(upper)) return "Card";
  if (/\bCASH\b/.test(upper)) return "Cash";
  return "Unknown";
}

export function extractTxnId(details: string): string | null {
  const m =
    /(?:txn(?:\s*id|\s*no\.?)?|transaction\s*(?:id|no\.?)?|utr|ref(?:\s*no\.?)?|rrn)[:\s#]*([A-Za-z0-9]{6,})/i.exec(details) ??
    /\b(?:[A-Z]{2}\d{10,}|[A-Z0-9]{12,})\b/.exec(details);
  return m && m[1] ? m[1].toUpperCase() : null;
}

export function fingerprintFor(input: {
  dateISO: string; amountPaise: number; direction: Direction; senderKey: string | null; method: PaymentMethod; txnId: string | null;
}): string {
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  if (input.txnId) return `txn:${hash(input.txnId).slice(0, 32)}`;
  return `row:${hash(`${input.dateISO}|${input.amountPaise}|${input.direction}|${input.senderKey ?? ""}|${input.method}`).slice(0, 32)}`;
}

export function stripSensitive(text: string): string {
  return text.replace(/(?<!\d)(\d[\d\s-]{8,}\d)(?!\d)/g, "•").replace(/[\w.-]+@[\w.-]+/g, "•").trim();
}

export function buildTransaction(input: {
  dateRaw: string; details: string; account?: string; amountRaw?: string | number;
  creditRaw?: string | number; debitRaw?: string | number; sourceHint?: string;
}): ParsedTransaction | null {
  const parsedDate = parseDateTime(input.dateRaw);
  if (!parsedDate) return null;
  const details = input.details.trim();
  if (!details) return null;

  let direction: Direction = "unknown";
  let amountPaise: number | null = null;
  if (input.creditRaw !== undefined && input.creditRaw !== "") {
    amountPaise = parseAmountToPaise(input.creditRaw);
    direction = "credit";
  } else if (input.debitRaw !== undefined && input.debitRaw !== "") {
    amountPaise = parseAmountToPaise(input.debitRaw);
    direction = "debit";
  } else if (input.amountRaw !== undefined) {
    amountPaise = parseAmountToPaise(input.amountRaw);
    if (/self\s+transferred/i.test(details)) direction = "self_transfer";
    else if (/^received\s+from/i.test(details) || /^credit\s+from/i.test(details)) direction = "credit";
    else if (/^(paid to|sent to|debit|payment to)/i.test(details) || /^recharge of/i.test(details)) direction = "debit";
    else direction = "unknown";
  }
  if (amountPaise === null || amountPaise === 0) return null;
  amountPaise = Math.abs(amountPaise);

  const { sender, kind } = extractSender(details, direction);
  const senderKey = sender ? normalizeSenderKey(sender) : null;
  const method = detectMethod(details);
  const txnId = extractTxnId(details);
  const isRefund = /\b(refund|reversal|reversed|return(ed)?\s+payment|chargeback)\b/i.test(details);

  const reviewReasons: string[] = [];
  if (direction === "credit" && !sender) reviewReasons.push("No sender name in the narration — needs manual verification.");
  if (sender && BUSINESS_MARKERS.test(sender) && kind === "received") {
    reviewReasons.push("Sender looks like a business or service, not a person. Confirm it is a contribution.");
  }
  if (isRefund) reviewReasons.push("Looks like a refund or reversal — track separately, do not count as a new contribution.");
  if (direction === "unknown") reviewReasons.push("Could not tell whether this money came in or went out.");

  const suggestion: ParsedTransaction["suggestion"] =
    direction === "credit" && isRefund ? "refund" : direction === "credit" ? "contribution" : "excluded";

  const accountLast4 = input.account ? (/\b(\d{4})\s*$/.exec(input.account.trim())?.[1] ?? null) : null;
  void accountLast4;

  return {
    fingerprint: fingerprintFor({ dateISO: parsedDate.dateISO, amountPaise, direction, senderKey, method, txnId }),
    dateISO: parsedDate.dateISO,
    time: parsedDate.time,
    amountPaise,
    direction,
    method,
    senderName: sender,
    senderKey,
    accountLast4,
    narrationSummary: stripSensitive(details.split(/\r?\n/)[0] ?? ""),
    isRefund,
    reviewReasons,
    suggestion,
  };
}

export function parseCsvStatement(text: string, sourceHint?: string): ParsedTransaction[] {
  return parseStatementRows(parseCsv(text), sourceHint);
}

/** Parse worksheet or CSV cells without round-tripping multiline Excel cells through CSV. */
export function parseStatementRows(rows: string[][], sourceHint?: string): ParsedTransaction[] {
  const out: ParsedTransaction[] = [];
  let columns: Record<string, number> | null = null;
  for (const row of rows) {
    // Bank exports can have a statement title, blank rows and repeated headers.
    const header = detectColumns(row);
    if (header) { columns = header; continue; }
    if (!columns) continue;
    const cell = (idx: number | undefined) => (idx !== undefined && idx >= 0 && idx < row.length ? row[idx] ?? "" : undefined);
    const tx = buildTransaction({
      dateRaw: cell(columns.date) ?? "",
      details: cell(columns.details) ?? "",
      account: cell(columns.account),
      amountRaw: cell(columns.amount),
      creditRaw: cell(columns.credit),
      debitRaw: cell(columns.debit),
      sourceHint,
    });
    if (tx) out.push(tx);
  }
  return out;
}

/** Fallback line parser for PDF text / OCR output: one transaction per block, amounts on their own line. */
export function parseLooseText(text: string): ParsedTransaction[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: ParsedTransaction[] = [];
  let current: { dateRaw: string; details: string[]; amountRaw?: string } | null = null;
  const flush = () => {
    if (current?.dateRaw && current.details.length) {
      const tx = buildTransaction({ dateRaw: current.dateRaw, details: current.details.join("\n"), amountRaw: current.amountRaw });
      if (tx) out.push(tx);
    }
    current = null;
  };
  for (const line of lines) {
    if (parseDateTime(line) && !/^\d{1,2}:\d{2}/.test(line)) {
      flush();
      current = { dateRaw: line, details: [] };
      continue;
    }
    if (!current) continue;
    if (/^₹?\s*-?[\d,]+\.\d{2}\s*$/.test(line) || /^₹?\s*-?[\d,]+$/.test(line)) {
      current.amountRaw = line;
    } else {
      current.details.push(line);
    }
  }
  flush();
  return out;
}

/** Mask a name for public display: first letter of each part, the rest hidden. */
export function maskName(name: string | null): string {
  if (!name) return "Anonymous Contributor";
  const parts = name.replace(TITLE_PREFIXES, "").split(/\s+/).filter(Boolean);
  if (!parts.length) return "Anonymous Contributor";
  return parts.map((part) => `${(part[0] ?? "?").toUpperCase()}${"•".repeat(Math.min(4, Math.max(1, part.length - 1)))}`).join(" ");
}

export function publicDisplayName(tx: { senderName: string | null; consent: boolean }): string {
  if (!tx.senderName) return "Anonymous Contributor";
  return tx.consent ? tx.senderName : maskName(tx.senderName);
}
