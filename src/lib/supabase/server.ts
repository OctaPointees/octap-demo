import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { getSupabaseEnv, NotConfiguredError } from "@/lib/env";

let admin: SupabaseClient | null = null;

/** True when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set. */
export function isSupabaseConfigured(): boolean {
  return getSupabaseEnv() !== null;
}

/**
 * The service-role Supabase client. It bypasses RLS, so it lives on the server only.
 * Throws NotConfiguredError when the env is missing.
 */
export function getSupabaseAdmin(): SupabaseClient {
  if (admin) return admin;
  const env = getSupabaseEnv();
  if (!env) throw new NotConfiguredError("supabase");
  admin = createClient(env.url, env.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return admin;
}
