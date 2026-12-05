import "server-only";

import { OctaPointClient } from "@octap/sdk";

import { getOctapServerEnv, NotConfiguredError } from "@/lib/env";

let client: OctaPointClient | null = null;

/** True when OCTAP_API_KEY is set. */
export function isOctapConfigured(): boolean {
  return getOctapServerEnv() !== null;
}

/**
 * The one OctaP client for the whole server. It holds the organization API key,
 * so it must never reach the browser (`server-only` enforces that at build time).
 * Routes that call it should `export const runtime = "nodejs"`.
 * Throws NotConfiguredError when the env is missing.
 */
export function getOctapClient(): OctaPointClient {
  if (client) return client;
  const env = getOctapServerEnv();
  if (!env) throw new NotConfiguredError("octap");
  client = new OctaPointClient({
    ...(env.apiUrl ? { baseUrl: env.apiUrl } : {}),
    credentials: { apiKey: env.apiKey },
    organizationId: env.orgId,
  });
  return client;
}
