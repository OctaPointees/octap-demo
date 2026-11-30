import { requireMember } from "@/lib/octap/customer";
import { getOctapClient } from "@/lib/octap/server";
import { rewardsErrorResponse, toMemberVoucher } from "@/lib/rewards/server";
import type { MemberVoucher } from "@/lib/rewards/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface MyVouchersResponse {
  vouchers: MemberVoucher[];
}

/** The vouchers the signed-in member holds, newest first. */
export async function GET(req: Request) {
  try {
    const member = await requireMember(req);
    const owned = await getOctapClient().listMemberVouchers(member.memberId);
    const vouchers = owned.map(toMemberVoucher).sort((a, b) => b.claimedAt.localeCompare(a.claimedAt));
    const body: MyVouchersResponse = { vouchers };
    return Response.json(body, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return rewardsErrorResponse(error);
  }
}
