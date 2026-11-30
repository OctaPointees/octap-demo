import Link from "next/link";

import { CartButton } from "@/components/cart/cart-button";
import { HeaderAccountSlot, HeaderBalanceSlot } from "@/components/layout/slots";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-6 px-4 sm:px-6">
        <Link href="/" className="flex items-baseline gap-1.5">
          <span className="font-heading text-lg font-semibold tracking-tight">Thread &amp; Co.</span>
          <span className="hidden text-xs text-muted-foreground sm:inline">rewards by OctaP</span>
        </Link>
        <nav className="flex items-center gap-4 text-sm text-muted-foreground">
          <Link href="/" className="transition-colors hover:text-foreground">
            Shop
          </Link>
          <Link href="/rewards" className="transition-colors hover:text-foreground">
            Rewards
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <CartButton />
          <HeaderBalanceSlot />
          <HeaderAccountSlot />
        </div>
      </div>
    </header>
  );
}
