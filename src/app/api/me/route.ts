import type { CreditBalanceSnapshot, LoyaltyTransactionDto } from "@octap/sdk";

import { customerErrorResponse, requireMember } from "@/lib/octap/customer";
import { getOctapClient } from "@/lib/octap/server";
import type { EarnLevel } from "@/lib/orders/earn-estimate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface MeResponse {
  memberId: string;
  suiAddress: string;
  balance: CreditBalanceSnapshot;
  transactions: LoyaltyTransactionDto[];
  /** The customer's membership level and its boost on earns; `null` without one, or when it can't be read. */
  level: EarnLevel | null;
}

/** The signed-in customer's balance, their latest 20 transactions and their membership level. */
export async function GET(req: Request) {
  try {
    const member = await requireMember(req);
    const client = getOctapClient();
    const [balance, page, progress] = await Promise.all([
      client.getBalance(member.memberId),
      client.listTransactions(member.memberId, { limit: 20 }),
      // a level that can't be read only leaves its boost out of the points estimate
      client.getMemberLevel(member.memberId).catch(() => null),
    ]);
    const body: MeResponse = {
      memberId: member.memberId,
      suiAddress: member.suiAddress,
      balance,
      transactions: page.items,
      level: progress?.level ? { name: progress.level.name, multiplierBps: progress.level.multiplierBps } : null,
    };
    return Response.json(body, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return customerErrorResponse(error);
  }
}
