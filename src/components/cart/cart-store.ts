"use client";

import { useSyncExternalStore } from "react";

/**
 * The cart lives in the browser only (localStorage). Prices here are for display:
 * the server prices the order again from `products` when it is placed.
 */
export interface CartLine {
  productId: string;
  name: string;
  /** Display price, VND minor units. */
  priceMinor: number;
  imageUrl: string;
  qty: number;
}

/** Same cap as the server (`MAX_QTY` in the order service). */
export const MAX_QTY_PER_PRODUCT = 10;

const STORAGE_KEY = "thread-co:cart:v1";
const EMPTY: CartLine[] = [];

let lines: CartLine[] | null = null;
const listeners = new Set<() => void>();

function isLine(value: unknown): value is CartLine {
  const v = value as Partial<CartLine> | null;
  return (
    !!v &&
    typeof v.productId === "string" &&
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

export function addToCart(product: Omit<CartLine, "qty">, qty = 1): void {
  const current = snapshot();
  const existing = current.find((line) => line.productId === product.productId);
  if (existing) {
    setQty(product.productId, existing.qty + qty);
  } else {
    write([...current, { ...product, qty: Math.min(qty, MAX_QTY_PER_PRODUCT) }]);
  }
}

/** Sets a line's quantity; 0 or less removes it. */
export function setQty(productId: string, qty: number): void {
  const next = snapshot()
    .map((line) => (line.productId === productId ? { ...line, qty: Math.min(qty, MAX_QTY_PER_PRODUCT) } : line))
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
