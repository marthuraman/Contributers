import { json, route } from "@/server/http";
import { ApiError } from "@/server/errors";
import { currentAdmin } from "@/server/fundraiser/auth";
import { getStore } from "@/server/fundraiser/store";

export const dynamic = "force-dynamic";

// The existing dashboard expects this endpoint after sign-in. Keep the data private
// and use the same session check and no-store response as the other admin routes.
export const GET = route(async () => {
  const actor = await currentAdmin();
  if (!actor) throw new ApiError("admin_sign_in_required");
  const store = getStore();
  const data = await store.load();
  return json({
    actor,
    mode: store.mode,
    settings: data.settings,
    contributions: data.contributions,
    batches: data.batches,
    audit: data.audit,
    zeroDays: data.zeroDays ?? [],
  });
});
