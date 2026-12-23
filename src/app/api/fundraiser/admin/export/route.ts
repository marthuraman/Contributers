import { NextResponse, type NextRequest } from "next/server";
import { formatINR } from "@/lib/fundraiser/money";
import { publicDisplayName } from "@/lib/fundraiser/parse";
import { verifiedContributions } from "@/lib/fundraiser/aggregate";
import { buildReportPdf } from "@/lib/fundraiser/pdf";
import { ApiError } from "@/server/errors";
import { route } from "@/server/http";
import { currentAdmin } from "@/server/fundraiser/auth";
import { getStore } from "@/server/fundraiser/store";

export const GET = route(async (request: NextRequest) => {
  const actor = await currentAdmin();
  if (!actor) throw new ApiError("admin_sign_in_required");
  const format = request.nextUrl.searchParams.get("format") === "pdf" ? "pdf" : "csv";
  const includeAll = request.nextUrl.searchParams.get("scope") === "all";
  const store = getStore();
  const data = await store.load();
  const rows = includeAll ? data.contributions : verifiedContributions(data.contributions);
  const sorted = [...rows].sort((a, b) => a.dateISO.localeCompare(b.dateISO));

  if (format === "pdf") {
    const pdf = buildReportPdf(
      sorted.map((c) => ({ dateISO: c.dateISO, name: publicDisplayName(c), amountPaise: c.amountPaise, method: c.method, status: c.status })),
      sorted.filter((c) => c.status === "verified").reduce((s, c) => s + c.amountPaise, 0),
    );
    return new NextResponse(pdf as unknown as BodyInit, {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="fundraiser-report.pdf"' },
    });
  }
  const csv = [
    "date,time,display_name,method,amount_paise,amount_inr,status,source_file",
    ...sorted.map((c) =>
      [c.dateISO, c.time ?? "", `"${publicDisplayName(c).replace(/"/g, '""')}"`, c.method, c.amountPaise, formatINR(c.amountPaise), c.status, c.sourceFile].join(",")),
  ].join("\n");
  return new NextResponse(`\uFEFF${csv}`, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="fundraiser-ledger.csv"' },
  });
});
