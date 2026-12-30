import { parseAmountToPaise } from "./money";
import { normalizeSenderKey } from "./parse";
import { isCalendarDate } from "./zero-days";
import type { Contribution, PaymentMethod } from "./types";

/**
 * A contribution typed in by the leader instead of imported from a statement.
 * Manual entries are always incoming gifts (credit, never a refund) and are
 * marked with sourceFile "Manual entry" so the audit trail stays honest.
 */
export interface ManualContributionInput {
  senderName: string;
  /** Raw form input, e.g. "1,500" or "1500.50" — parsed to exact paise. */
  amountRupees: string | number;
  dateISO: string;
  time?: string | null;
  method?: PaymentMethod;
  status?: "verified" | "pending";
  consent?: boolean;
}

export type ManualContributionResult =
  | { contribution: Contribution }
  | { error: string };

const MAX_AMOUNT_PAISE = 1_000_000_000; // ₹1 crore sanity bound
const TIME_PATTERN = /^\d{1,2}:\d{2}(\s*[AP]M)?$/i;

/**
 * Validate a manual entry and build the ledger row. Returns a plain-English
 * error instead of throwing so the API route can surface it directly.
 * `fingerprint` is supplied by the caller (server-generated UUID) because a
 * content hash would wrongly collide when the same person gives twice.
 */
export function buildManualContribution(
  input: ManualContributionInput,
  fingerprint: string,
  now: Date,
  todayISO: string,
): ManualContributionResult {
  const senderName = input.senderName.trim().replace(/\s+/g, " ");
  if (senderName.length < 2) return { error: "Enter the contributor’s name (at least 2 characters)." };
  if (senderName.length > 120) return { error: "The name is too long — keep it under 120 characters." };

  const amountPaise = parseAmountToPaise(input.amountRupees);
  if (amountPaise === null || amountPaise <= 0) return { error: "Enter a valid amount greater than ₹0." };
  if (amountPaise > MAX_AMOUNT_PAISE) return { error: "That amount is too large for a single contribution." };

  if (!isCalendarDate(input.dateISO)) return { error: "Choose a valid date." };
  if (input.dateISO > todayISO) return { error: "The date can’t be in the future." };

  const time = input.time?.trim() || null;
  if (time && !TIME_PATTERN.test(time)) return { error: "Time should look like 4:08 PM (or leave it blank)." };

  const at = now.toISOString();
  return {
    contribution: {
      id: fingerprint,
      fingerprint,
      dateISO: input.dateISO,
      time,
      amountPaise,
      direction: "credit",
      method: input.method ?? "UPI",
      senderName,
      senderKey: normalizeSenderKey(senderName),
      accountLast4: null,
      narrationSummary: null,
      isRefund: false,
      reviewReasons: [],
      suggestion: "contribution",
      status: input.status ?? "pending",
      consent: input.consent ?? false,
      sourceFile: "Manual entry",
      createdAt: at,
      updatedAt: at,
    },
  };
}
