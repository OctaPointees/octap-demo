/**
 * Browser-safe environment. Only `NEXT_PUBLIC_` values live here, and none of them
 * is a secret. Next.js inlines these at build time, so each one is read by its full
 * literal name.
 */
export interface PublicOctapEnv {
  organizationId: string;
  /** OctaP Core URL; unset means the SDK default, https://api.octap.biz. */
  apiUrl: string | undefined;
}

export function getPublicOctapEnv(): PublicOctapEnv | null {
  const organizationId = process.env.NEXT_PUBLIC_OCTAP_ORG_ID?.trim();
  const apiUrl = process.env.NEXT_PUBLIC_OCTAP_API_URL?.trim() || undefined;
  if (!organizationId) return null;
  return { organizationId, apiUrl };
}
