import "server-only";

import type { PaymentProvider } from "@/lib/payments/types";

/**
 * Pays every order at once, with no external service. The demo keeps it as a
 * fallback for when the VNPay sandbox can't be reached.
 */
export const mockPaymentProvider: PaymentProvider = {
  name: "mock",

  async start() {
    return { paid: true };
  },

  async verifyCallback() {
    // the mock settles inside start(), so no provider ever calls back
    throw new Error("The mock payment provider has no callback.");
  },
};
