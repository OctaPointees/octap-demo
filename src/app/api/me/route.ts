import type { CreditBalanceSnapshot, LoyaltyTransactionDto } from "@octap/sdk";

import { customerErrorResponse, requireMember } from "@/lib/octap/customer";
import { getOctapClient } from "@/lib/octap/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface MeResponse {
  memberId: string;
  suiAddress: string;
  balance: CreditBalanceSnapshot;
  transactions: LoyaltyTransactionDto[];
}

/** The signed-in customer's balance and their latest 20 transactions. */
export async function GET(req: Request) {
  try {
    const member = await requireMember(req);
    const client = getOctapClient();
    const [balance, page] = await Promise.all([
      client.getBalance(member.memberId),
      client.listTransactions(member.memberId, { limit: 20 }),
    ]);
    const body: MeResponse = {
      memberId: member.memberId,
      suiAddress: member.suiAddress,
      balance,
      transactions: page.items,
    };
    return Response.json(body, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return customerErrorResponse(error);
  }
}
