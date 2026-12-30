import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { istTodayISO } from "@/lib/fundraiser/aggregate";
import { formatINR } from "@/lib/fundraiser/money";
import { buildManualContribution } from "@/lib/fundraiser/manual";
import { currentAdmin } from "@/server/fundraiser/auth";
import { ApiError } from "@/server/errors";
import { json, parseJson, route } from "@/server/http";
import { getStore } from "@/server/fundraiser/store";

const schema = z.object({
  senderName: z.string().min(1).max(120),
  amountRupees: z.union([z.string(), z.number()]),
  dateISO: z.string(),
  time: z.string().max(12).nullable().optional(),
  method: z.enum(["UPI", "IMPS", "NEFT", "RTGS", "Card", "Cash", "Bank transfer", "Unknown"]).optional(),
  status: z.enum(["verified", "pending"]).optional(),
  consent: z.boolean().optional(),
});

/** Add one contribution by hand — no statement import needed. */
export const POST = route(async (request) => {
  const actor = await currentAdmin();
  if (!actor) throw new ApiError("admin_sign_in_required");
  const parsed = schema.safeParse(parseJson(await request.text()));
  if (!parsed.success) throw new ApiError("invalid_request", { message: "Enter a name, amount and date for the contribution." });
  const result = buildManualContribution(parsed.data, `manual-${randomUUID()}`, new Date(), istTodayISO());
  if ("error" in result) throw new ApiError("invalid_request", { message: result.error });
  const { contribution } = result;
  const store = getStore();
  await store.addContribution(contribution);
  if (contribution.status === "verified") await store.markVerified(contribution.updatedAt);
  await store.audit(actor, "contribution.added",
    `Manual entry: ${contribution.senderName} · ${formatINR(contribution.amountPaise)} · ${contribution.dateISO} · ${contribution.status} · consent=${contribution.consent}`,
    contribution.id);
  revalidatePath("/");
  revalidatePath("/fundraiser");
  return json({ ok: true, contribution });
});
