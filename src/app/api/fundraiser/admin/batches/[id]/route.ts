import type { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { deletionError } from "@/server/fundraiser/deletion";
import { ApiError } from "@/server/errors";
import { json, parseJson, route } from "@/server/http";
import { currentAdmin } from "@/server/fundraiser/auth";
import { getStore } from "@/server/fundraiser/store";
import { reviewSchema, validateReview } from "@/server/fundraiser/review";

export const PATCH = (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => route(async (req) => {
  const actor = await currentAdmin();
  if (!actor) throw new ApiError("admin_sign_in_required");
  const parsed = reviewSchema.safeParse(parseJson(await req.text()));
  if (!parsed.success) throw new ApiError("invalid_request");
  const store = getStore();
  const data = await store.load();
  const id = (await params).id;
  const target = data.batches.find((b) => b.id === id);
  if (!target) throw new ApiError("invalid_request", { message: "Import not found. Upload it again." });
  const result = validateReview(target, parsed.data);
  target.reviewDecisions = result.decisions;
  target.discardedFingerprints = result.discarded;
  await store.writeReview(target, [], actor, false);
  return json({ batch: target });
})(request);

const deleteSchema = z.object({ removeLinked: z.boolean() });
export const DELETE = (request: NextRequest, { params }: { params: Promise<{ id: string }> }) =>
  route(async (req) => {
    const actor = await currentAdmin();
    if (!actor) throw new ApiError("admin_sign_in_required");
    const parsed = deleteSchema.safeParse(parseJson(await req.text()));
    const id = (await params).id;
    if (!parsed.success || !id || id.length > 128) throw new ApiError("invalid_request");
    let result;
    try { result = await getStore().deleteRecords({ kind: "statement", id, removeLinked: parsed.data.removeLinked }, actor); }
    catch (error) { throw deletionError(error); }
    if (!result.found) throw new ApiError("invalid_request", { message: "That statement is no longer in your imports." });
    revalidatePath("/");
    revalidatePath("/fundraiser");
    return json(result);
  })(request);
