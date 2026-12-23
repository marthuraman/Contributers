import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { parseJson, route } from "@/server/http";
import { ApiError } from "@/server/errors";
import { currentAdmin } from "@/server/fundraiser/auth";
import { getStore } from "@/server/fundraiser/store";

const bodySchema = z.object({
  title: z.string().min(3).max(120),
  subtitle: z.string().max(240).optional(),
  goalRupees: z.number().positive().max(100_000_000),
});

export const PUT = route(async (request: NextRequest) => {
  const actor = await currentAdmin();
  if (!actor) throw new ApiError("admin_sign_in_required");
  const parsed = bodySchema.safeParse(parseJson(await request.text()));
  if (!parsed.success) throw new ApiError("invalid_request");
  const store = getStore();
  const data = await store.load();
  data.settings = {
    ...data.settings,
    title: parsed.data.title,
    subtitle: parsed.data.subtitle ?? data.settings.subtitle,
    goalPaise: Math.round(parsed.data.goalRupees * 100),
    updatedAt: new Date().toISOString(),
  };
  await store.save(data);
  await store.audit(actor, "settings.updated", `Goal set to ₹${parsed.data.goalRupees.toLocaleString("en-IN")}`);
  return NextResponse.json({ ok: true, settings: data.settings });
});
