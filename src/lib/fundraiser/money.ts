/**
 * Money is always stored and summed as integer paise (₹1 = 100 paise).
 * Parsing goes through string arithmetic, never floats, so ₹1,444.05 is
 * exactly 144405 paise and daily totals can never drift by a paisa.
 */

export function parseAmountToPaise(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return null;
    return Math.round(raw * 100);
  }
  let text = raw.trim().replace(/^[₹$]\s*/i, "").replace(/₹/g, "").trim();
  if (!text) return null;
  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1).trim();
  }
  if (/ (Dr|DR|Cr|CR)$/.test(text) || /^(Dr|DR|Cr|CR)\s/.test(text)) {
    negative = /(Dr|DR)$/.test(text);
    text = text.replace(/^(Dr|DR|Cr|CR)\s+/, "").replace(/\s+(Dr|DR|Cr|CR)$/, "").trim();
  }
  if (text.startsWith("-")) {
    negative = true;
    text = text.slice(1).trim();
  }
  if (text.startsWith("+")) text = text.slice(1).trim();
  text = text.replace(/,/g, "").replace(/\s/g, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  const paise = BigInt(whole ?? "0") * 100n + BigInt((fraction + "00").slice(0, 2));
  const value = Number(paise);
  if (!Number.isSafeInteger(value)) return null;
  return negative ? -value : value;
}

export function formatINR(paise: number): string {
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${sign}₹${rupees.toLocaleString("en-IN")}${rem ? `.${String(rem).padStart(2, "0")}` : ".00"}`;
}

/** en-IN grouping, e.g. 3809 -> "3,809". Kept separate so chart axes stay compact. */
export function formatRupeesShort(paise: number): string {
  const rupees = Math.round(Math.abs(paise) / 100);
  return `₹${rupees.toLocaleString("en-IN")}`;
}
