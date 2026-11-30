import "server-only";

import { getPaymentProviderName } from "@/lib/env";
import { mockPaymentProvider } from "@/lib/payments/mock";
import type { PaymentProvider } from "@/lib/payments/types";
import { vnpayPaymentProvider } from "@/lib/payments/vnpay";

/** The provider chosen by `PAYMENT_PROVIDER`: `mock` (default) or `vnpay`. */
export function getPaymentProvider(): PaymentProvider {
  switch (getPaymentProviderName()) {
    case "mock":
      return mockPaymentProvider;
    case "vnpay":
      return vnpayPaymentProvider;
  }
}

export type { PaymentProvider } from "@/lib/payments/types";
