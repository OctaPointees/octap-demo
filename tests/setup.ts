// Load .env.local when it exists, so database scenarios can reach the local Supabase.
// Tests that need the database skip themselves when SUPABASE_* is not set (as in CI).
try {
  process.loadEnvFile(".env.local");
} catch {
  // no .env.local: pure tests still run
}
