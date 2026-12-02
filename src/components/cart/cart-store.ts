"use client";

import { useSyncExternalStore } from "react";

/**
 * The cart lives in the browser only (localStorage). One line per variant (size and colour).
 * Prices here are for display: the server prices the order again when it is placed.
 */
export interface CartLine {
  variantId: string;
  productId: string;
  /** The product page, for a link from the cart. */
  slug: string;
  name: string;
  size: string;
  color: string;
  /** Display price, VND minor units. */
  priceMinor: number;
  imageUrl: string;
  qty: number;
}

/** Same cap as the server (`MAX_QTY` in the order service), per variant. */
export const MAX_QTY_PER_PRODUCT = 10;

// v2: lines are variants. A v1 cart (products, no size or colour) is left behind, not converted.
const STORAGE_KEY = "thread-co:cart:v2";
const EMPTY: CartLine[] = [];

let lines: CartLine[] | null = null;
const listeners = new Set<() => void>();

function isLine(value: unknown): value is CartLine {
  const v = value as Partial<CartLine> | null;
  return (
    !!v &&
    typeof v.variantId === "string" &&
    typeof v.productId === "string" &&
    typeof v.slug === "string" &&
    typeof v.size === "string" &&
    typeof v.color === "string" &&
    typeof v.name === "string" &&
    typeof v.priceMinor === "number" &&
    typeof v.imageUrl === "string" &&
    typeof v.qty === "number" &&
    Number.isInteger(v.qty) &&
    v.qty > 0
  );
}

function load(): CartLine[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter(isLine) : EMPTY;
  } catch {
    return EMPTY;
  }
}

function snapshot(): CartLine[] {
  if (lines === null) lines = load();
  return lines;
}

function write(next: CartLine[]): void {
  lines = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // private mode or a full quota: the cart still works for this page
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // another tab changed the cart
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    lines = load();
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function addToCart(item: Omit<CartLine, "qty">, qty = 1): void {
  const current = snapshot();
  const existing = current.find((line) => line.variantId === item.variantId);
  if (existing) {
    setQty(item.variantId, existing.qty + qty);
  } else {
    write([...current, { ...item, qty: Math.min(qty, MAX_QTY_PER_PRODUCT) }]);
  }
}

/** Sets a line's quantity; 0 or less removes it. */
export function setQty(variantId: string, qty: number): void {
  const next = snapshot()
    .map((line) => (line.variantId === variantId ? { ...line, qty: Math.min(qty, MAX_QTY_PER_PRODUCT) } : line))
    .filter((line) => line.qty > 0);
  write(next);
}

export function clearCart(): void {
  write(EMPTY);
}

export interface CartState {
  lines: CartLine[];
  count: number;
  subtotalMinor: number;
}

/** The cart, re-rendered on every change. The server render always sees an empty cart. */
export function useCart(): CartState {
  const current = useSyncExternalStore(subscribe, snapshot, () => EMPTY);
  return {
    lines: current,
    count: current.reduce((sum, line) => sum + line.qty, 0),
    subtotalMinor: current.reduce((sum, line) => sum + line.qty * line.priceMinor, 0),
  };
}
