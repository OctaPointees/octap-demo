/**
 * Browser-safe environment. Only `NEXT_PUBLIC_` values live here, and none of them
 * is a secret. Next.js inlines these at build time, so each one is read by its full
 * literal name.
 */
export interface PublicOctapEnv {
  apiUrl: string;
  organizationId: string;
  googleClientId: string;
}

export function getPublicOctapEnv(): PublicOctapEnv | null {
  const apiUrl = process.env.NEXT_PUBLIC_OCTAP_API_URL?.trim();
  const organizationId = process.env.NEXT_PUBLIC_OCTAP_ORG_ID?.trim();
  const googleClientId = process.env.NEXT_PUBLIC_OCTAP_GOOGLE_CLIENT_ID?.trim();
  if (!apiUrl || !organizationId || !googleClientId) return null;
  return { apiUrl, organizationId, googleClientId };
}
