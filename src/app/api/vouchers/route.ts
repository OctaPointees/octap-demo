import { customerErrorResponse } from "@/lib/octap/customer";
import { getOctapClient } from "@/lib/octap/server";
import { isClaimable, toCatalogVoucher } from "@/lib/rewards/server";
import type { CatalogVoucher } from "@/lib/rewards/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface CatalogResponse {
  vouchers: CatalogVoucher[];
}

/** The organization's claimable vouchers, cheapest first. Public: no sign-in needed to browse. */
export async function GET() {
  try {
    const all = await getOctapClient().listVouchers();
    const vouchers = all
      .filter(isClaimable)
      .map(toCatalogVoucher)
      .sort((a, b) => a.pointsCost - b.pointsCost);
    const body: CatalogResponse = { vouchers };
    return Response.json(body, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return customerErrorResponse(error);
  }
}
