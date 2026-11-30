import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

export interface Product {
  id: string;
  name: string;
  description: string;
  /** VND minor units (đồng). */
  price_minor: number;
  image_url: string;
}

export async function listProducts(): Promise<Product[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("products")
    .select("id, name, description, price_minor, image_url")
    .order("price_minor", { ascending: true });
  if (error) throw new Error(`Could not load products: ${error.message}`);
  return data ?? [];
}

export async function getProduct(id: string): Promise<Product | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("products")
    .select("id, name, description, price_minor, image_url")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Could not load product ${id}: ${error.message}`);
  return data;
}
