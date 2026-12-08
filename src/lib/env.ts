import "server-only";

import { publicOctapEnvFrom, type PublicOctapEnv } from "@/lib/env.public";

/**
 * Server-only environment. Every getter returns null when a required variable is
 * missing, so the app still builds and renders a "configure .env" notice instead
 * of crashing. Never import this file from a client component.
 */

function read(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

/**
 * The browser's OctaP settings, read per request (the root layout is dynamic), so they are
 * plain Worker variables or secrets: changing them needs no rebuild. Passed to the browser
 * through `<Providers>`; none of them is a secret.
 */
export function getPublicOctapEnv(): PublicOctapEnv | null {
  return publicOctapEnvFrom(read);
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

export interface EmailEnv {
  /** The Gmail address the store sends from. */
  user: string;
  /** A Google app password for that account (Google Account > Security > App passwords). */
  appPassword: string;
  /** The From header: `EMAIL_FROM`, or `Thread & Co. <GMAIL_USER>`. Gmail sends only as its own address. */
  from: string;
}

/**
 * Gmail settings for customer emails; null until `GMAIL_USER` and `GMAIL_APP_PASSWORD` are set, and
 * then the store only logs the emails it would send (`customer_emails.status = 'logged'`).
 */
export function getEmailEnv(): EmailEnv | null {
  const user = read("GMAIL_USER");
  // Google shows the app password in groups of four; the spaces are not part of it
  const appPassword = read("GMAIL_APP_PASSWORD")?.replace(/\s+/g, "");
  if (!user || !appPassword) return null;
  return { user, appPassword, from: read("EMAIL_FROM") ?? `"Thread & Co." <${user}>` };
}

/** The store's public URL (`https://shop.example`), for links in emails; null leaves them out. */
export function getStoreUrl(): string | null {
  return read("STORE_URL")?.replace(/\/+$/, "") ?? null;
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
