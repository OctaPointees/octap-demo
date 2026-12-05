import { QueryClient } from "@tanstack/react-query";

import { ApiError } from "@/lib/api";

/**
 * TanStack Query keys. Everything about the signed-in customer sits under `["member", memberId]`,
 * so their data never shows for someone else and a sign-out drops it in one call.
 */
export const queryKeys = {
  member: (memberId: string) => ["member", memberId] as const,
  me: (memberId: string) => ["member", memberId, "me"] as const,
  /** The order list; one order's key starts with it, so invalidating the list refreshes both. */
  orders: (memberId: string) => ["member", memberId, "orders"] as const,
  order: (memberId: string, orderId: string) => ["member", memberId, "orders", orderId] as const,
  activity: (memberId: string) => ["member", memberId, "activity"] as const,
  myVouchers: (memberId: string) => ["member", memberId, "vouchers"] as const,
  /** The program's earn rate and any live campaign boost: the same for everyone. */
  earnRate: () => ["program", "earn-rate"] as const,
  /** The organization's claimable vouchers: the same for everyone. */
  voucherCatalog: () => ["vouchers", "catalog"] as const,
};

/** A refusal (4xx) won't change on a retry; a 5xx or a network failure gets two more tries. */
function retry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status < 500) return false;
  return failureCount < 2;
}

/** One client per browser tab, made once in `<Providers>`. */
export function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Writes invalidate what they change, so a read is reused for a short while instead of
        // being repeated by every component that shows it (the header chip and the account page).
        staleTime: 15_000,
        retry,
      },
    },
  });
}

/** The message to show for a failed read. */
export function queryErrorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
