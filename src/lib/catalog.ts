/**
 * Catalogue shapes and the filters kept in the home page's URL (OCT-399). No server-only imports:
 * client components import these. Category names are product copy, so they are in Vietnamese.
 */

export const CATEGORIES = [
  { id: "tops", label: "Áo" },
  { id: "bottoms", label: "Quần & váy" },
  { id: "outerwear", label: "Áo khoác & len" },
  { id: "accessories", label: "Phụ kiện" },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]["id"];

export const SORTS = [
  { id: "featured", label: "Featured" },
  { id: "price-asc", label: "Price: low to high" },
  { id: "price-desc", label: "Price: high to low" },
] as const;

export type SortId = (typeof SORTS)[number]["id"];

export interface CatalogFilters {
  category: CategoryId | null;
  /** The name search, trimmed; empty means no search. */
  q: string;
  sort: SortId;
}

const MAX_QUERY = 60;

/** Reads the filters from the URL, ignoring anything unknown rather than failing. */
export function parseFilters(params: Record<string, string | string[] | undefined>): CatalogFilters {
  const one = (key: string) => {
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };
  const category = CATEGORIES.find((c) => c.id === one("category"))?.id ?? null;
  const sort = SORTS.find((s) => s.id === one("sort"))?.id ?? "featured";
  const q = (one("q") ?? "").trim().slice(0, MAX_QUERY);
  return { category, q, sort };
}

/** The URL for these filters, leaving out the defaults so a plain `/` stays plain. */
export function filtersHref(filters: CatalogFilters): string {
  const params = new URLSearchParams();
  if (filters.category) params.set("category", filters.category);
  if (filters.q) params.set("q", filters.q);
  if (filters.sort !== "featured") params.set("sort", filters.sort);
  const query = params.toString();
  return query ? `/?${query}` : "/";
}

export function categoryLabel(id: string): string {
  return CATEGORIES.find((c) => c.id === id)?.label ?? id;
}

export interface VariantView {
  id: string;
  size: string;
  color: string;
  colorHex: string;
  stock: number;
}

export interface ProductSummary {
  id: string;
  slug: string;
  category: CategoryId;
  name: string;
  priceMinor: number;
  imageUrl: string;
  /** False when every variant is sold out. */
  inStock: boolean;
  /** The colours on offer, for the swatches on a card. */
  colors: { name: string; hex: string }[];
}

export interface ProductDetail extends ProductSummary {
  description: string;
  variants: VariantView[];
}

/** Sizes in the order a shop lists them; anything else (e.g. "One size") sorts after. */
const SIZE_ORDER = ["XS", "S", "M", "L", "XL", "XXL"];
export function compareSizes(a: string, b: string): number {
  const ia = SIZE_ORDER.indexOf(a);
  const ib = SIZE_ORDER.indexOf(b);
  return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
}
