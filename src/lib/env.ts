import "server-only";

/**
 * Server-only environment. Every getter returns null when a required variable is
 * missing, so the app still builds and renders a "configure .env" notice instead
 * of crashing. Never import this file from a client component.
 */

function read(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

export interface SupabaseEnv {
  url: string;
  serviceRoleKey: string;
}

export interface OctapServerEnv {
  /** OctaP Core URL, shared with the browser; unset means the SDK default, https://api.octap.biz. */
  apiUrl: string | undefined;
  apiKey: string;
  webhookSecret: string | undefined;
  /** Store value of one point, in VND minor units. */
  pointValueMinor: number;
  campaignId: string | undefined;
  orgId: string;
}

export function getSupabaseEnv(): SupabaseEnv | null {
  const url = read("SUPABASE_URL");
  const serviceRoleKey = read("SUPABASE_SERVICE_ROLE_KEY");
  return url && serviceRoleKey ? { url, serviceRoleKey } : null;
}

export function getOctapServerEnv(): OctapServerEnv | null {
  const apiUrl = read("NEXT_PUBLIC_OCTAP_API_URL");
  const apiKey = read("OCTAP_API_KEY");
  const orgId = read("NEXT_PUBLIC_OCTAP_ORG_ID");
  if (!apiKey || !orgId) return null;
  // One point is worth one đồng by default, so the points a customer holds read as the đồng they
  // can spend. Set it together with the program's earn rate: at 1 đồng a point, an earn rate of 5%
  // gives back 5% of what the customer paid.
  const pointValue = Number(read("POINT_VALUE_MINOR") ?? "1");
  return {
    apiUrl,
    orgId,
    apiKey,
    webhookSecret: read("OCTAP_WEBHOOK_SECRET"),
    pointValueMinor:
      Number.isFinite(pointValue) && pointValue > 0 ? pointValue : 1,
    campaignId: read("OCTAP_CAMPAIGN_ID"),
  };
}

/**
 * The secret OctaP signs webhooks with (the console shows it once, on register or
 * rotate). Read on its own: the webhook route needs no API key.
 */
export function getOctapWebhookSecret(): string | null {
  return read("OCTAP_WEBHOOK_SECRET") ?? null;
}

export type PaymentProviderName = "mock" | "vnpay";

/**
 * `PAYMENT_PROVIDER`: `mock` (default) or `vnpay`. An unknown value falls back to
 * `mock` with a warning, so a typo never blocks checkout.
 */
export function getPaymentProviderName(): PaymentProviderName {
  const value = read("PAYMENT_PROVIDER") ?? "mock";
  if (value === "mock" || value === "vnpay") return value;
  console.warn(`PAYMENT_PROVIDER=${value} is not supported; using mock`);
  return "mock";
}

export interface VnpayEnv {
  tmnCode: string;
  hashSecret: string;
  /** The payment page, e.g. https://sandbox.vnpayment.vn/paymentv2/vpcpay.html */
  url: string;
  /** Where VNPay sends the customer back: this store's /payments/vnpay/return. */
  returnUrl: string;
}

/** VNPay sandbox merchant settings; null until all four are set. */
export function getVnpayEnv(): VnpayEnv | null {
  const tmnCode = read("VNPAY_TMN_CODE");
  const hashSecret = read("VNPAY_HASH_SECRET");
  const url = read("VNPAY_URL");
  const returnUrl = read("VNPAY_RETURN_URL");
  return tmnCode && hashSecret && url && returnUrl
    ? { tmnCode, hashSecret, url, returnUrl }
    : null;
}

/** Names of required server variables that are missing, for the config notice. */
export function missingServerEnv(): string[] {
  const required = [
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "NEXT_PUBLIC_OCTAP_ORG_ID",
    "OCTAP_API_KEY",
  ];
  return required.filter((name) => !read(name));
}

/** Thrown when a route needs a service whose env is not set. Routes map it to 503. */
export class NotConfiguredError extends Error {
  constructor(readonly service: "supabase" | "octap" | "vnpay") {
    super(
      `${service} is not configured: set its variables in .env.local (see .env.example)`,
    );
    this.name = "NotConfiguredError";
  }
}
