import "server-only";

import { createHash } from "node:crypto";

import { OctaApiError } from "@octap/sdk";

import { NotConfiguredError } from "@/lib/env";
import { recordCompletedOp } from "@/lib/octap/ops";
import { getOctapClient } from "@/lib/octap/server";

export interface VerifiedMember {
  memberId: string;
  endUserId: string | null;
  suiAddress: string;
}

/** A refusal `requireMember` maps to an HTTP response. */
export class MemberAuthError extends Error {
  constructor(
    readonly status: 401 | 403,
    readonly code: "missing_token" | "invalid_token" | "not_enrolled" | "inactive_member",
    message: string,
  ) {
    super(message);
    this.name = "MemberAuthError";
  }
}

function bearerToken(req: Request): string | null {
  const header = req.headers.get("authorization");
  if (!header) return null;
  const [scheme, token] = header.split(" ");
  return scheme?.toLowerCase() === "bearer" && token ? token.trim() : null;
}

/**
 * Checks the customer behind a request with `verifyCustomer(idToken)`. The browser
 * sends the id_token from `@octap/browser-sdk` as `Authorization: Bearer <token>`.
 * A member ID sent by the browser is never trusted.
 *
 * - no token, a token Core refuses, or no memberId → MemberAuthError 401
 * - an enrolled member that is not active → MemberAuthError 403
 *
 * Successful checks are logged to `octap_ops` (kind `verify_customer`) once per
 * token, so the Inspector shows them without one row per request.
 */
export async function requireMember(req: Request): Promise<VerifiedMember> {
  const idToken = bearerToken(req);
  if (!idToken) throw new MemberAuthError(401, "missing_token", "Sign in to continue.");

  let verified;
  try {
    verified = await getOctapClient().verifyCustomer(idToken);
  } catch (error) {
    if (error instanceof OctaApiError && (error.statusCode === 400 || error.statusCode === 401)) {
      throw new MemberAuthError(401, "invalid_token", "Session expired, sign in again.");
    }
    throw error;
  }

  if (!verified.memberId) {
    throw new MemberAuthError(401, "not_enrolled", "This account is not a member of the store yet. Sign in again.");
  }

  const tokenHash = createHash("sha256").update(idToken).digest("hex").slice(0, 16);
  await recordCompletedOp(
    "verify_customer",
    `verify:${verified.memberId}:${tokenHash}`,
    { idToken: "[redacted]" },
    verified,
    { memberId: verified.memberId },
  );

  if (!verified.active) {
    throw new MemberAuthError(403, "inactive_member", "This membership is not active.");
  }
  return { memberId: verified.memberId, endUserId: verified.endUserId, suiAddress: verified.suiAddress };
}

/**
 * Maps errors from a customer route to a JSON response: MemberAuthError → 401/403,
 * NotConfiguredError → 503, an OctaP API error → 502, anything else → 500.
 */
export function customerErrorResponse(error: unknown): Response {
  if (error instanceof MemberAuthError) {
    return Response.json({ error: error.code, message: error.message }, { status: error.status });
  }
  if (error instanceof NotConfiguredError) {
    return Response.json({ error: "not_configured", message: error.message }, { status: 503 });
  }
  if (error instanceof OctaApiError) {
    console.error("OctaP API error", error.statusCode, error.message);
    return Response.json(
      { error: "octap_error", message: `OctaP answered ${error.statusCode}.`, status: error.statusCode },
      { status: 502 },
    );
  }
  console.error(error);
  return Response.json({ error: "internal", message: "Something went wrong." }, { status: 500 });
}
