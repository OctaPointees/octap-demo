import type { PrepareVoucherUseResponse } from "@octap/sdk";

import { requireMember } from "@/lib/octap/customer";
import { recordOp } from "@/lib/octap/ops";
import { getOctapClient } from "@/lib/octap/server";
import {
  isPrepareAgain,
  isSerialCode,
  nextVoucherUseKey,
  rewardsError,
  rewardsErrorResponse,
  voucherUseKey,
} from "@/lib/rewards/server";
import type { UseView } from "@/lib/rewards/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const notFound = () => rewardsError(404, "not_found", "You don't hold a voucher with that code.");
const alreadyUsed = () => rewardsError(409, "already_used", "This voucher was already used. Each voucher works once.");

/**
 * Prepares a use of one of the signed-in member's vouchers. Returns the bytes their device
 * signs (`auth.signAndFinalizeVoucherUse`): only that signature marks the voucher used, and the
 * store delivers the benefit on the `voucher.redeemed` webhook.
 *
 * Body: `{ serialCode }`. A serial the member doesn't hold gets 404, the same as one that
 * doesn't exist.
 */
export async function POST(req: Request) {
  try {
    const member = await requireMember(req);
    const body = (await req.json().catch(() => null)) as { serialCode?: unknown } | null;
    const serialCode = body?.serialCode;
    if (!isSerialCode(serialCode)) return rewardsError(400, "invalid_request", "Send the voucher's serialCode.");

    const client = getOctapClient();
    const owned = await client.listMemberVouchers(member.memberId);
    const voucher = owned.find((o) => o.serialCode === serialCode);
    if (!voucher) return notFound();

    const prepare = (idempotencyKey: string) =>
      recordOp(
        "voucher_use",
        idempotencyKey,
        { serialCode, idempotencyKey },
        () => client.prepareVoucherUse({ serialCode, idempotencyKey }),
        { memberId: member.memberId },
      );

    let key = await voucherUseKey(member.memberId, serialCode);
    let use: PrepareVoucherUseResponse;
    try {
      use = await prepare(key);
    } catch (error) {
      // The earlier attempt ended unsigned: Core only takes a new key for another try.
      if (!isPrepareAgain(error)) throw error;
      key = nextVoucherUseKey(key);
      use = await prepare(key);
    }

    // Same key after a finished use: Core answers with the settled use and nothing to sign.
    if (use.status === "REDEEMED") return alreadyUsed();
    if (!use.digest || !use.transactionBytes) {
      return rewardsError(409, "in_progress", "This voucher is still being confirmed. Try again in a moment.");
    }

    const view: UseView = {
      ownershipId: use.voucherOwnershipId,
      serialCode: use.serialCode,
      title: use.voucherTitle,
      discountType: use.discountType ?? null,
      discountValue: use.discountValue ?? null,
      digest: use.digest,
      transactionBytes: use.transactionBytes,
    };
    return Response.json(view, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return rewardsErrorResponse(error);
  }
}
