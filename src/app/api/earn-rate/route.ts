import { getOctapServerEnv } from "@/lib/env";
import { customerErrorResponse } from "@/lib/octap/customer";
import { getOctapClient } from "@/lib/octap/server";
import type { EarnRate } from "@/lib/orders/earn-estimate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The program's earn rate, and the boost of the store's campaign (`OCTAP_CAMPAIGN_ID`) while it is
 * live. Public, like the rules published on chain: the order page estimates an order's points from it.
 */
export async function GET() {
  try {
    const client = getOctapClient();
    const campaignId = getOctapServerEnv()?.campaignId;
    const [program, campaign] = await Promise.all([
      client.getProgram(),
      // a campaign that can't be read only loses the boost from the estimate
      campaignId ? client.getCampaign(campaignId).catch(() => null) : Promise.resolve(null),
    ]);
    const body: EarnRate = {
      earnBps: program.earnBps,
      campaign:
        campaign?.earnBoostLive && campaign.multiplierBps
          ? { name: campaign.name, multiplierBps: campaign.multiplierBps }
          : null,
    };
    return Response.json(body, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return customerErrorResponse(error);
  }
}
