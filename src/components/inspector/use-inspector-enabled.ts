"use client";

import { useSyncExternalStore } from "react";

const SESSION_KEY = "octap-demo:inspector";

/** Reads the flag, first saving any `?inspector=1|0` in the URL (idempotent, so safe on every read). */
function readFlag(): boolean {
  if (process.env.NEXT_PUBLIC_SHOW_INSPECTOR === "true") return true;
  const flag = new URLSearchParams(window.location.search).get("inspector");
  if (flag === "1") sessionStorage.setItem(SESSION_KEY, "1");
  if (flag === "0") sessionStorage.removeItem(SESSION_KEY);
  return sessionStorage.getItem(SESSION_KEY) === "1";
}

const noSubscription = () => () => {};

/**
 * Whether to show the SDK Inspector. Shoppers don't see it: it is a presenter's tool. It shows when
 * NEXT_PUBLIC_SHOW_INSPECTOR=true, or after opening any page with `?inspector=1`, which keeps it on
 * for the rest of the browser session (`?inspector=0` turns it off again). Hidden on the server
 * render, so the page hydrates the same either way.
 */
export function useInspectorEnabled(): boolean {
  return useSyncExternalStore(noSubscription, readFlag, () => false);
}
