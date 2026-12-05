import "server-only";

import { OctaApiError } from "@octap/sdk";

import { getOctapServerEnv, NotConfiguredError } from "@/lib/env";
import { getOctapClient } from "@/lib/octap/server";

/** What the store reads of a member's profile (`GET /v1/members/:id`). */
export interface MemberProfile {
  id: string;
  displayName: string | null;
  email: string | null;
  status: string;
}

type WithProfile = { getMemberProfile?: (memberId: string) => Promise<MemberProfile> };

/**
 * A member's name and email, read with the store's API key. Uses the SDK's `getMemberProfile` once the
 * installed `@octap/sdk` has it; until then it calls the same route directly. Null when OctaP doesn't
 * know the member (404).
 */
export async function getMemberProfile(memberId: string): Promise<MemberProfile | null> {
  const client = getOctapClient() as unknown as WithProfile;
  try {
    if (typeof client.getMemberProfile === "function") return await client.getMemberProfile(memberId);
  } catch (error) {
    if (error instanceof OctaApiError && error.statusCode === 404) return null;
    throw error;
  }

  const env = getOctapServerEnv();
  if (!env) throw new NotConfiguredError("octap");
  const base = (env.apiUrl ?? "https://api.octap.biz").replace(/\/+$/, "");
  const res = await fetch(`${base}/v1/members/${encodeURIComponent(memberId)}`, {
    headers: { authorization: `Bearer ${env.apiKey}`, "x-organization-id": env.orgId, accept: "application/json" },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`OctaP answered ${res.status} to GET /v1/members/:id`);
  return (await res.json()) as MemberProfile;
}
