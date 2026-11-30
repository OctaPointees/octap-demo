import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { ConfigNotice } from "@/components/config-notice";
import { ProductCard } from "@/components/product-card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { missingServerEnv } from "@/lib/env";
import { listProducts, type Product } from "@/lib/products";
import { isSupabaseConfigured } from "@/lib/supabase/server";

// Products come from Supabase on every request; nothing here is prerendered.
export const dynamic = "force-dynamic";

const PERKS = [
  { title: "Earn", body: "Every paid order adds points to your OctaP balance." },
  { title: "Spend", body: "Use points to take money off at checkout." },
  { title: "Trade", body: "Swap points for vouchers in Rewards." },
] as const;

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
    <div className="flex flex-col gap-12">
      <section className="grid overflow-hidden bg-primary text-primary-foreground md:grid-cols-[1.4fr_1fr]">
        <div className="flex flex-col gap-5 px-6 py-10 sm:px-10 sm:py-14">
          <p className="text-xs font-semibold tracking-[0.2em] uppercase opacity-90">New season</p>
          <h1 className="font-heading text-4xl leading-[1.02] font-extrabold tracking-tight text-balance uppercase sm:text-6xl">
            Everyday clothes, honest rewards.
          </h1>
          <p className="max-w-md text-base text-white/90">
            Every order earns OctaP points. Spend them at checkout, or trade them for vouchers.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Button asChild size="lg" className="bg-white text-primary hover:bg-white/90">
              <a href="#products">Shop the collection</a>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="border-white/70 bg-transparent text-white hover:bg-white/10 hover:text-white"
            >
              <Link href="/rewards">
                See rewards <ArrowRight aria-hidden />
              </Link>
            </Button>
          </div>
        </div>
        <ul className="flex flex-col justify-center divide-y divide-white/25 bg-black/10 px-6 py-2 sm:px-10 md:py-6">
          {PERKS.map((perk) => (
            <li key={perk.title} className="flex flex-col gap-1 py-3 md:py-4">
              <span className="text-lg font-extrabold tracking-tight uppercase">{perk.title}</span>
              <span className="text-sm text-white/85">{perk.body}</span>
            </li>
          ))}
        </ul>
      </section>

      {missing.length > 0 && <ConfigNotice missing={missing} />}

      {loadError && (
        <Alert variant="destructive">
          <AlertTitle>Could not load products</AlertTitle>
          <AlertDescription>{loadError}</AlertDescription>
        </Alert>
      )}

      {products.length > 0 && (
        <section id="products" aria-labelledby="products-heading" className="flex scroll-mt-32 flex-col gap-6">
          <div className="flex items-baseline justify-between border-b pb-3">
            <h2 id="products-heading" className="font-heading text-2xl font-extrabold tracking-tight uppercase">
              New arrivals
            </h2>
            <span className="text-sm text-muted-foreground tabular-nums">{products.length} items</span>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-10 lg:grid-cols-4">
            {products.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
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
