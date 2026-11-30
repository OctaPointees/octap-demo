import "server-only";

import { customerErrorResponse } from "@/lib/octap/customer";
import { RedeemError } from "@/lib/orders/redeem";
import { OrderError } from "@/lib/orders/service";

/** OrderError → its own status; everything else as any customer route maps it. */
export function orderErrorResponse(error: unknown): Response {
  if (error instanceof OrderError) {
    return Response.json({ error: error.code, message: error.message }, { status: error.status });
  }
  return customerErrorResponse(error);
}

/** RedeemError → its own status and code (the browser picks its message by code). */
export function redeemErrorResponse(error: unknown): Response {
  if (error instanceof RedeemError) {
    return Response.json({ error: error.code, message: error.message }, { status: error.status });
  }
  return orderErrorResponse(error);
}

export const noStore = { "cache-control": "no-store" } as const;
