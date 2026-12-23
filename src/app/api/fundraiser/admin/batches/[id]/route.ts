import type { NextRequest } from "next/server";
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
  await store.saveBatch(target);
  await store.audit(actor, "draft.saved", `${result.discarded.length} transactions removed from the draft; nothing published.`);
  return json({ batch: target });
})(request);
