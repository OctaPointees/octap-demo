import Link from "next/link";

import { CartButton } from "@/components/cart/cart-button";
import { HeaderAccountSlot, HeaderBalanceSlot } from "@/components/layout/slots";
import { SiteNav } from "@/components/layout/site-nav";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 bg-background">
      <p className="bg-ink px-4 py-2 text-center text-xs text-white/85">
        Members earn <span className="font-semibold text-white">OctaP points</span> on every order and spend them at
        checkout.
      </p>
      <div className="border-b">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-stretch gap-5 px-4 sm:gap-8 sm:px-6">
          <Link href="/" className="flex flex-col justify-center leading-none">
            <span className="font-heading text-lg font-extrabold whitespace-nowrap sm:text-xl tracking-tight uppercase">Thread &amp; Co.</span>
            <span className="mt-1 hidden text-[11px] font-semibold text-primary sm:inline">rewards by OctaP</span>
          </Link>
          <SiteNav />
          <div className="ml-auto flex items-center gap-3">
            <CartButton />
            <HeaderBalanceSlot />
            <HeaderAccountSlot />
          </div>
        </div>
      </div>
    </header>
  );
}
