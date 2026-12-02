import { SearchX } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";

export const metadata = { title: "Page not found | Thread & Co." };

/**
 * Any URL the store has no page for. Orders are read in the browser with the customer's token, so an
 * unknown order id shows its own message on the order page instead.
 */
export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
      <SearchX className="size-10 text-muted-foreground" aria-hidden />
      <h1 className="font-heading text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="text-muted-foreground">
        This page doesn&apos;t exist, or it was moved. Your cart and your points are unchanged.
      </p>
      <div className="flex gap-3">
        <Button asChild>
          <Link href="/">Back to the shop</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/account">Your rewards</Link>
        </Button>
      </div>
    </div>
  );
}
