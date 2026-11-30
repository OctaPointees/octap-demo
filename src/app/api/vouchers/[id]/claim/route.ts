import { requireMember } from "@/lib/octap/customer";
import { recordOp } from "@/lib/octap/ops";
import { getOctapClient } from "@/lib/octap/server";
import { claimKey, isUuid, rewardsError, rewardsErrorResponse, toClaimView } from "@/lib/rewards/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Buys a voucher with points for the signed-in member. Core reserves the claim and returns
 * bytes for the customer's device to sign (`auth.signAndFinalize`); the points move and the
 * voucher becomes AVAILABLE only once that signature lands on-chain.
 *
 * A repeat of the same claim (double click, second tab, retry) reaches Core under the same
 * idempotency key, so it returns the same reservation instead of a second voucher.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/vouchers/[id]/claim">) {
  try {
    const member = await requireMember(req);
    const { id: voucherId } = await ctx.params;
    if (!isUuid(voucherId)) return rewardsError(404, "not_found", "That voucher was not found.");

    const idempotencyKey = await claimKey(member.memberId, voucherId);
    const request = { organizationEndUserId: member.memberId, idempotencyKey };
    const claim = await recordOp(
      "voucher_claim",
      idempotencyKey,
      { voucherId, ...request },
      () => getOctapClient().claimVoucher(voucherId, request),
      { memberId: member.memberId },
    );
    return Response.json(toClaimView(claim), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return rewardsErrorResponse(error);
  }
}
