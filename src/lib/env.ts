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
  apiUrl: string;
  apiKey: string;
  webhookSecret: string | undefined;
  /** Store value of one point, in VND minor units. */
  pointValueMinor: number;
  campaignId: string | undefined;
}

export function getSupabaseEnv(): SupabaseEnv | null {
  const url = read("SUPABASE_URL");
  const serviceRoleKey = read("SUPABASE_SERVICE_ROLE_KEY");
  return url && serviceRoleKey ? { url, serviceRoleKey } : null;
}

export function getOctapServerEnv(): OctapServerEnv | null {
  const apiUrl = read("OCTAP_API_URL");
  const apiKey = read("OCTAP_API_KEY");
  if (!apiUrl || !apiKey) return null;
  const pointValue = Number(read("POINT_VALUE_MINOR") ?? "1000");
  return {
    apiUrl,
    apiKey,
    webhookSecret: read("OCTAP_WEBHOOK_SECRET"),
    pointValueMinor: Number.isFinite(pointValue) && pointValue > 0 ? pointValue : 1000,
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

/**
 * `PAYMENT_PROVIDER`, default `mock`. An unknown value falls back to `mock` with a
 * warning, so a typo never blocks checkout.
 */
export function getPaymentProviderName(): "mock" {
  const value = read("PAYMENT_PROVIDER") ?? "mock";
  if (value !== "mock") console.warn(`PAYMENT_PROVIDER=${value} is not supported; using mock`);
  return "mock";
}

/** Names of required server variables that are missing, for the config notice. */
export function missingServerEnv(): string[] {
  const required = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "OCTAP_API_URL", "OCTAP_API_KEY"];
  return required.filter((name) => !read(name));
}

/** Thrown when a route needs a service whose env is not set. Routes map it to 503. */
export class NotConfiguredError extends Error {
  constructor(readonly service: "supabase" | "octap") {
    super(`${service} is not configured: set its variables in .env.local (see .env.example)`);
    this.name = "NotConfiguredError";
  }
}
