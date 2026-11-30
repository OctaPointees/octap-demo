import { ConfigNotice } from "@/components/config-notice";
import { ProductCard } from "@/components/product-card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { missingServerEnv } from "@/lib/env";
import { listProducts, type Product } from "@/lib/products";
import { isSupabaseConfigured } from "@/lib/supabase/server";

// Products come from Supabase on every request; nothing here is prerendered.
export const dynamic = "force-dynamic";

export default async function HomePage() {
  const missing = missingServerEnv();

  let products: Product[] = [];
  let loadError: string | null = null;
  if (isSupabaseConfigured()) {
    try {
      products = await listProducts();
    } catch (error) {
      loadError = error instanceof Error ? error.message : String(error);
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-2">
        <p className="text-xs font-medium tracking-widest text-muted-foreground uppercase">New season</p>
        <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">Everyday clothes, honest rewards.</h1>
        <p className="max-w-xl text-muted-foreground">
          Every order earns OctaP points. Spend them at checkout, or trade them for vouchers.
        </p>
      </section>

      {missing.length > 0 && <ConfigNotice missing={missing} />}

      {loadError && (
        <Alert variant="destructive">
          <AlertTitle>Could not load products</AlertTitle>
          <AlertDescription>{loadError}</AlertDescription>
        </Alert>
      )}

      {products.length > 0 && (
        <section aria-label="Products" className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {products.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </section>
      )}

      {isSupabaseConfigured() && !loadError && products.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No products yet. Run <code className="font-mono">npx supabase db reset</code> to apply the seed.
        </p>
      )}
    </div>
  );
}
