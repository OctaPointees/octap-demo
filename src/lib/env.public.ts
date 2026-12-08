/**
 * Browser-safe OctaP settings: the organization ID and the Core URL. Neither is a secret.
 * The server reads them per request (`getPublicOctapEnv` in `env.ts`) and hands them to the
 * browser through the root layout, so changing them in Cloudflare needs no rebuild.
 */
export interface PublicOctapEnv {
  organizationId: string;
  /** OctaP Core URL; unset means the SDK default, https://api.octap.biz. */
  apiUrl: string | undefined;
}

/** Null without an organization ID: the store then shows its set-up notice. */
export function publicOctapEnvFrom(read: (name: string) => string | undefined): PublicOctapEnv | null {
  const organizationId = read("NEXT_PUBLIC_OCTAP_ORG_ID")?.trim();
  const apiUrl = read("NEXT_PUBLIC_OCTAP_API_URL")?.trim() || undefined;
  if (!organizationId) return null;
  return { organizationId, apiUrl };
}
