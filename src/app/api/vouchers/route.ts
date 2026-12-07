import { customerErrorResponse } from "@/lib/octap/customer";
import { getOctapClient } from "@/lib/octap/server";
import { isClaimable, toCatalogVoucher } from "@/lib/rewards/server";
import { orderCatalog, type CatalogVoucher } from "@/lib/rewards/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface CatalogResponse {
  vouchers: CatalogVoucher[];
}

/**
 * The organization's claimable vouchers: open ones first, cheapest first, then the scheduled ones
 * (claims not open yet), soonest first. Public: no sign-in needed to browse.
 */
export async function GET() {
  try {
    const all = await getOctapClient().listVouchers();
    const vouchers = orderCatalog(all.filter(isClaimable).map(toCatalogVoucher));
    const body: CatalogResponse = { vouchers };
    return Response.json(body, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return customerErrorResponse(error);
  }
}
