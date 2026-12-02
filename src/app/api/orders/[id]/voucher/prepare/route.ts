import { requireMember } from "@/lib/octap/customer";
import { noStore, voucherErrorResponse } from "@/lib/orders/http";
import { prepareOrderVoucher } from "@/lib/orders/voucher";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** On Pay: the bytes the customer's device signs to use the selected voucher (`use: null` if already used). */
export async function POST(req: Request, ctx: RouteContext<"/api/orders/[id]/voucher/prepare">) {
  try {
    const member = await requireMember(req);
    const { id } = await ctx.params;
    return Response.json(await prepareOrderVoucher(id, member.memberId), { headers: noStore });
  } catch (error) {
    return voucherErrorResponse(error);
  }
}
