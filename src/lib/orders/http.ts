import "server-only";

import { customerErrorResponse } from "@/lib/octap/customer";
import { OrderError } from "@/lib/orders/service";

/** OrderError → its own status; everything else as any customer route maps it. */
export function orderErrorResponse(error: unknown): Response {
  if (error instanceof OrderError) {
    return Response.json({ error: error.code, message: error.message }, { status: error.status });
  }
  return customerErrorResponse(error);
}

export const noStore = { "cache-control": "no-store" } as const;
