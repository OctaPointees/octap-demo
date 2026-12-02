import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ConfigNotice } from "@/components/config-notice";
import { VariantPicker } from "@/components/product/variant-picker";
import { categoryLabel, filtersHref } from "@/lib/catalog";
import { missingServerEnv } from "@/lib/env";
import { formatVnd } from "@/lib/money";
import { getProductBySlug } from "@/lib/products";
import { isSupabaseConfigured } from "@/lib/supabase/server";

// Stock changes with every order: always read it live.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/products/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const product = isSupabaseConfigured() ? await getProductBySlug(slug).catch(() => null) : null;
  return { title: `${product?.name ?? "Product"} | Thread & Co.` };
}

export default async function ProductPage({ params }: PageProps<"/products/[slug]">) {
  if (!isSupabaseConfigured()) return <ConfigNotice missing={missingServerEnv()} />;
  const { slug } = await params;
  const product = await getProductBySlug(slug);
  if (!product) notFound();

  return (
    <div className="flex flex-col gap-6">
      <Link
        href={filtersHref({ category: product.category, q: "", sort: "featured" })}
        className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" aria-hidden /> {categoryLabel(product.category)}
      </Link>
      <div className="grid gap-8 md:grid-cols-2">
        <div className="relative aspect-square overflow-hidden bg-muted">
          <Image
            src={product.imageUrl}
            alt={product.name}
            fill
            priority
            sizes="(min-width: 768px) 50vw, 100vw"
            className="object-cover"
            unoptimized={product.imageUrl.endsWith(".svg")}
          />
        </div>
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <h1 className="font-heading text-3xl font-extrabold tracking-tight">{product.name}</h1>
            <p className="text-2xl font-bold tabular-nums">{formatVnd(product.priceMinor)}</p>
          </div>
          <p className="text-muted-foreground">{product.description}</p>
          <VariantPicker product={product} />
          <p className="text-sm text-muted-foreground">
            Every paid order earns OctaP points on the goods total. Shipping is a flat fee and earns no points.
          </p>
        </div>
      </div>
    </div>
  );
}
