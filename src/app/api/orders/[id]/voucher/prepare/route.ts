import { requireMember } from "@/lib/octap/customer";
import { noStore, voucherErrorResponse } from "@/lib/orders/http";
import { prepareOrderVoucher } from "@/lib/orders/voucher";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** `{ serialCode }`: the bytes the customer's device signs to use that voucher on this order. */
export async function POST(req: Request, ctx: RouteContext<"/api/orders/[id]/voucher/prepare">) {
  try {
    const member = await requireMember(req);
    const { id } = await ctx.params;
    const body: unknown = await req.json().catch(() => null);
    return Response.json(await prepareOrderVoucher(id, member.memberId, body), { headers: noStore });
  } catch (error) {
    return voucherErrorResponse(error);
  }
}
