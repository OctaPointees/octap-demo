import "server-only";

import { getPaymentProviderName } from "@/lib/env";
import { mockPaymentProvider } from "@/lib/payments/mock";
import type { PaymentProvider } from "@/lib/payments/types";

/** The provider chosen by `PAYMENT_PROVIDER` (default `mock`). */
export function getPaymentProvider(): PaymentProvider {
  switch (getPaymentProviderName()) {
    case "mock":
      return mockPaymentProvider;
  }
}

export type { PaymentProvider } from "@/lib/payments/types";
