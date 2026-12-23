import { revalidatePath } from "next/cache";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { json, parseJson, route } from "@/server/http";
import { ApiError } from "@/server/errors";
import { currentAdmin } from "@/server/fundraiser/auth";
import { getStore } from "@/server/fundraiser/store";
import { RECOGNITION_THEMES } from "@/lib/fundraiser/types";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  title: z.string().trim().min(3).max(120),
  subtitle: z.string().trim().max(240).optional(),
  goalRupees: z.number().positive().max(100_000_000),
  showTopContributors: z.boolean().optional(),
  recognitionTheme: z.enum(RECOGNITION_THEMES).optional(),
});

export const PUT = route(async (request: NextRequest) => {
  const actor = await currentAdmin();
  if (!actor) throw new ApiError("admin_sign_in_required");
  const parsed = bodySchema.safeParse(parseJson(await request.text()));
  if (!parsed.success) throw new ApiError("invalid_request");
  const store = getStore();
  const data = await store.load();
  const settings = await store.saveSettings({
    ...data.settings,
    title: parsed.data.title,
    subtitle: parsed.data.subtitle ?? data.settings.subtitle,
    goalPaise: Math.round(parsed.data.goalRupees * 100),
    showTopContributors: parsed.data.showTopContributors ?? data.settings.showTopContributors,
    recognitionTheme: parsed.data.recognitionTheme ?? data.settings.recognitionTheme,
    updatedAt: new Date().toISOString(),
  });
  await store.audit(actor, "settings.updated", `Goal set to ₹${parsed.data.goalRupees.toLocaleString("en-IN")}; recognition: ${settings.showTopContributors ? settings.recognitionTheme : "hidden"}`);
  revalidatePath("/");
  return json({ ok: true, settings, mode: store.mode });
});
