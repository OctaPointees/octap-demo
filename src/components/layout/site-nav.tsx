"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/", label: "Shop" },
  { href: "/rewards", label: "Vouchers" },
  { href: "/orders", label: "Orders" },
] as const;

/** Top-level store sections; the current one is underlined in the accent red. */
export function SiteNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Store" className="flex h-full items-stretch gap-5 text-[13px] font-semibold tracking-wide uppercase">
      {LINKS.map(({ href, label }) => {
        const current = href === "/" ? pathname === "/" : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={current ? "page" : undefined}
            className={cn(
              "flex items-center border-b-2 pt-0.5 transition-colors",
              current ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
