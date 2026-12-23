import { revalidatePath } from "next/cache";
import { z } from "zod";
import { collectionDateRange } from "@/lib/fundraiser/zero-days";
import { istTodayISO } from "@/lib/fundraiser/aggregate";
import { currentAdmin } from "@/server/fundraiser/auth";
import { ApiError } from "@/server/errors";
import { json, parseJson, route } from "@/server/http";
import { getStore } from "@/server/fundraiser/store";
import type { NextRequest } from "next/server";

const schema = z.object({ start: z.string(), end: z.string().optional() });

function change(remove: boolean) {
  return route(async (request: NextRequest) => {
    const actor = await currentAdmin();
    if (!actor) throw new ApiError("admin_sign_in_required");
    const parsed = schema.safeParse(parseJson(await request.text()));
    const dates = parsed.success ? collectionDateRange(parsed.data.start, parsed.data.end ?? parsed.data.start, istTodayISO()) : null;
    if (!dates || (remove && dates.length !== 1)) throw new ApiError("invalid_request", { message: "Choose a valid date or range of up to 366 days, ending no later than today (India time)." });
    const result = await getStore().changeZeroDays(dates, remove, actor);
    revalidatePath("/");
    revalidatePath("/fundraiser");
    return json(result);
  });
}

export const POST = change(false);
export const DELETE = change(true);
