import { requireMember } from "@/lib/octap/customer";
import { noStore, voucherErrorResponse } from "@/lib/orders/http";
import { applyOrderVoucher } from "@/lib/orders/voucher";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * `{ ownershipId }`: puts a used voucher's discount on this order. 409 `confirming` while the
 * chain hasn't marked it used yet; the browser asks again.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/orders/[id]/voucher/apply">) {
  try {
    const member = await requireMember(req);
    const { id } = await ctx.params;
    const body: unknown = await req.json().catch(() => null);
    return Response.json(await applyOrderVoucher(id, member.memberId, body), { headers: noStore });
  } catch (error) {
    return voucherErrorResponse(error);
  }
}
