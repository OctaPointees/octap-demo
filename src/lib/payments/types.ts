/** What a payment provider needs to know about the order it collects. */
export interface PaymentOrder {
  id: string;
  /** The amount to collect, VND minor units: `orders.total_paid_minor`. */
  amountMinor: number;
  /** Shown on the provider's page, e.g. "Thread & Co. order 1a2b3c4d". */
  description: string;
}

export interface PaymentStart {
  /** The provider wants the browser sent here (a hosted payment page). */
  redirectUrl?: string;
  /**
   * The provider settled the payment synchronously and successfully (the mock does).
   * The caller then runs `markPaidAndEarn`. Providers that confirm later (VNPay IPN)
   * leave this unset.
   */
  paid?: boolean;
}

/** The result of checking a provider's callback (VNPay's IPN, in OCT-388). */
export interface PaymentCallback {
  orderId: string;
  ok: boolean;
}

export type PaymentProviderName = "mock" | "vnpay";

/**
 * The store's payment adapter. Points are earned only once a provider reports the
 * payment as successful, never from what the browser says.
 */
export interface PaymentProvider {
  readonly name: PaymentProviderName;
  start(order: PaymentOrder): Promise<PaymentStart>;
  verifyCallback(req: Request): Promise<PaymentCallback>;
}
