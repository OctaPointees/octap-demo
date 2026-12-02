"use client";

import { Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { cn } from "cn";
import { CATEGORIES, filtersHref, SORTS, type CatalogFilters, type SortId } from "@/lib/catalog";

/**
 * The catalogue's filters. Every change is a new URL, so a filtered view can be shared or
 * reloaded, and the page renders it on the server.
 */
export function CatalogControls({ filters }: { filters: CatalogFilters }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(filters.q);

  const go = (next: Partial<CatalogFilters>) =>
    startTransition(() => router.push(filtersHref({ ...filters, ...next }), { scroll: false }));

  return (
    <div className={cn("flex flex-col gap-4", pending && "opacity-70")}>
      <nav aria-label="Categories" className="flex flex-wrap gap-2">
        {[{ id: null, label: "All" }, ...CATEGORIES].map((category) => {
          const active = filters.category === category.id;
          return (
            <Link
              key={category.id ?? "all"}
              href={filtersHref({ ...filters, category: category.id })}
              scroll={false}
              aria-current={active ? "page" : undefined}
              className={cn(
                "border px-3 py-1.5 text-sm font-medium transition-colors",
                active ? "border-foreground bg-foreground text-background" : "border-foreground/25 hover:border-foreground",
              )}
            >
              {category.label}
            </Link>
          );
        })}
      </nav>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <form
          role="search"
          className="flex flex-1 items-center border border-foreground/25 focus-within:border-foreground"
          onSubmit={(event) => {
            event.preventDefault();
            go({ q: q.trim() });
          }}
        >
          <Search className="ml-3 size-4 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder="Search by name"
            aria-label="Search by name"
            maxLength={60}
            className="h-10 flex-1 bg-transparent px-3 text-sm outline-none"
          />
          {filters.q && (
            <button
              type="button"
              onClick={() => {
                setQ("");
                go({ q: "" });
              }}
              className="mr-2 p-1 text-muted-foreground hover:text-foreground"
              aria-label="Clear the search"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </form>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Sort</span>
          <select
            value={filters.sort}
            onChange={(event) => go({ sort: event.target.value as SortId })}
            className="h-10 border border-foreground/25 bg-transparent px-2 text-sm"
          >
            {SORTS.map((sort) => (
              <option key={sort.id} value={sort.id}>
                {sort.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
