import { requireMember } from "@/lib/octap/customer";
import { noStore, voucherErrorResponse } from "@/lib/orders/http";
import { getOrderVoucherQuote, removeOrderVoucher, selectOrderVoucher } from "@/lib/orders/voucher";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The customer's vouchers that are ready to use, and what each would add to this order's discount. */
export async function GET(req: Request, ctx: RouteContext<"/api/orders/[id]/voucher">) {
  try {
    const member = await requireMember(req);
    const { id } = await ctx.params;
    return Response.json(await getOrderVoucherQuote(id, member.memberId), { headers: noStore });
  } catch (error) {
    return voucherErrorResponse(error);
  }
}

/** `{ serialCode }`: adds that voucher (up to 3); the order is discounted, and the vouchers are used when paying. */
export async function POST(req: Request, ctx: RouteContext<"/api/orders/[id]/voucher">) {
  try {
    const member = await requireMember(req);
    const { id } = await ctx.params;
    const body: unknown = await req.json().catch(() => null);
    return Response.json(await selectOrderVoucher(id, member.memberId, body), { headers: noStore });
  } catch (error) {
    return voucherErrorResponse(error);
  }
}

/** `{ ownershipId }`: removes that selected voucher (not one already used). */
export async function DELETE(req: Request, ctx: RouteContext<"/api/orders/[id]/voucher">) {
  try {
    const member = await requireMember(req);
    const { id } = await ctx.params;
    const body: unknown = await req.json().catch(() => null);
    return Response.json(await removeOrderVoucher(id, member.memberId, body), { headers: noStore });
  } catch (error) {
    return voucherErrorResponse(error);
  }
}
