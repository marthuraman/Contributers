import { revalidatePath } from "next/cache";
import { z } from "zod";
import { currentAdmin } from "@/server/fundraiser/auth";
import { ApiError } from "@/server/errors";
import { json, parseJson, route } from "@/server/http";
import { getStore } from "@/server/fundraiser/store";

const schema = z.object({ consent: z.boolean() });

/** Show or hide every contributor name at once (bulk consent flip). */
export const POST = route(async (request) => {
  const actor = await currentAdmin();
  if (!actor) throw new ApiError("admin_sign_in_required");
  const parsed = schema.safeParse(parseJson(await request.text()));
  if (!parsed.success) throw new ApiError("invalid_request");
  const store = getStore();
  const { updated } = await store.setAllConsent(parsed.data.consent);
  await store.audit(actor, "visibility.updated",
    parsed.data.consent ? `All names shown publicly (${updated} rows updated).` : `All names hidden (${updated} rows updated).`);
  revalidatePath("/");
  revalidatePath("/fundraiser");
  return json({ ok: true, consent: parsed.data.consent, updated });
});
