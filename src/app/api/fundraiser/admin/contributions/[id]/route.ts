import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { deletionError } from "@/server/fundraiser/deletion";
import { z } from "zod";
import { parseJson, route } from "@/server/http";
import { ApiError } from "@/server/errors";
import { canVerify } from "@/lib/fundraiser/review";
import { normalizeSenderKey } from "@/lib/fundraiser/parse";
import { currentAdmin } from "@/server/fundraiser/auth";
import { getStore } from "@/server/fundraiser/store";

const bodySchema = z.object({
  status: z.enum(["verified", "pending", "excluded", "refund"]).optional(),
  consent: z.boolean().optional(),
  senderName: z.string().max(120).nullable().optional(),
});

const patch = async (request: NextRequest, id: string) => {
  const actor = await currentAdmin();
  if (!actor) throw new ApiError("admin_sign_in_required");
  const parsed = bodySchema.safeParse(parseJson(await request.text()));
  if (!parsed.success || Object.keys(parsed.data).length === 0) throw new ApiError("invalid_request");
  const store = getStore();
  const data = await store.load();
  const contribution = data.contributions.find((c) => c.id === id);
  if (!contribution) throw new ApiError("invalid_request", { message: "That contribution is not in the ledger." });
  const before = `${contribution.status} · ${contribution.senderName ?? "Anonymous"} · consent=${contribution.consent}`;
  if (parsed.data.status === "verified" && !canVerify(contribution)) {
    throw new ApiError("invalid_request", { message: "Only incoming, non-refund transactions can be verified." });
  }
  const wasVerified = contribution.status === "verified";
  if (parsed.data.status) contribution.status = parsed.data.status;
  if (parsed.data.consent !== undefined) contribution.consent = parsed.data.consent;
  if (parsed.data.senderName !== undefined) {
    contribution.senderName = parsed.data.senderName;
    contribution.senderKey = parsed.data.senderName ? normalizeSenderKey(parsed.data.senderName) : null;
    contribution.reviewReasons = contribution.reviewReasons.filter((r) => !r.includes("No sender name"));
  }
  contribution.updatedAt = new Date().toISOString();
  await store.updateContribution(contribution);
  if (wasVerified || contribution.status === "verified") await store.markVerified(contribution.updatedAt);
  await store.audit(actor, "contribution.updated", `${before} → ${contribution.status} · ${contribution.senderName ?? "Anonymous"} · consent=${contribution.consent}`, id);
  return NextResponse.json({ ok: true, contribution });
};

export const PATCH = (request: NextRequest, { params }: { params: Promise<{ id: string }> }) =>
  route(async (req) => patch(req, (await params).id))(request);

export const DELETE = (request: NextRequest, { params }: { params: Promise<{ id: string }> }) =>
  route(async () => {
    const actor = await currentAdmin();
    if (!actor) throw new ApiError("admin_sign_in_required");
    const id = (await params).id;
    if (!id || id.length > 128) throw new ApiError("invalid_request");
    let result;
    try { result = await getStore().deleteRecords({ kind: "transaction", id }, actor); }
    catch (error) { throw deletionError(error); }
    if (!result.found) throw new ApiError("invalid_request", { message: "That transaction is no longer in your saved records." });
    revalidatePath("/");
    revalidatePath("/fundraiser");
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  })(request);
