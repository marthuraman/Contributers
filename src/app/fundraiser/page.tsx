import { redirect } from "next/navigation";

/** The public ledger lives at the root route; keep /fundraiser as a stable alias. */
export default function FundraiserAliasPage() {
  redirect("/");
}
