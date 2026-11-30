import { OctaApiError } from "@octap/sdk";

import { requireMember } from "@/lib/octap/customer";
import { getOctapClient } from "@/lib/octap/server";
import { isUuid, rewardsError, rewardsErrorResponse, toClaimView } from "@/lib/rewards/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const notFound = () => rewardsError(404, "not_found", "That claim was not found.");

/**
 * One claim's current state, for the browser to follow it from RESERVED to AVAILABLE.
 * Only the member who owns the claim gets it; anyone else gets the same 404 as a claim
 * that doesn't exist.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/claims/[ownershipId]">) {
  try {
    const member = await requireMember(req);
    const { ownershipId } = await ctx.params;
    if (!isUuid(ownershipId)) return notFound();

    let claim;
    try {
      claim = await getOctapClient().getVoucherClaim(ownershipId);
    } catch (error) {
      if (error instanceof OctaApiError && error.statusCode === 404) return notFound();
      throw error;
    }
    if (claim.organizationEndUserId !== member.memberId) return notFound();

    return Response.json(toClaimView(claim), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return rewardsErrorResponse(error);
  }
}
