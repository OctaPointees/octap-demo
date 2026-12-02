/**
 * Shipping at checkout (OCT-399): a flat fee and the recipient's details. Shared by the server,
 * which prices the order, and the browser, which shows the fee and checks the form first. The
 * server always checks again: the browser's copy is only for showing errors early.
 */

import type { ShippingDetails } from "@/lib/orders/types";

/** The flat shipping fee, in đồng. It is paid, but earns no points. */
export const SHIPPING_FEE_MINOR = 30_000;

const MAX_NAME = 100;
const MAX_ADDRESS = 300;

/**
 * A Vietnamese mobile number: `0` or `+84` and nine digits starting 3, 5, 7, 8 or 9, with spaces,
 * dots and dashes allowed. Returned in the `0xxxxxxxxx` form, or `null` when it isn't one.
 */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/[\s.-]/g, "");
  const match = /^(?:\+?84|0)([35789]\d{8})$/.exec(digits);
  return match ? `0${match[1]}` : null;
}

export type ShippingField = keyof ShippingDetails;

/** The cleaned details, or the first field that is wrong and why. */
export function checkShipping(
  input: unknown,
): { ok: true; details: ShippingDetails } | { ok: false; field: ShippingField; message: string } {
  const body = (input ?? {}) as Partial<Record<ShippingField, unknown>>;
  const name = typeof body.recipientName === "string" ? body.recipientName.trim() : "";
  if (!name) return { ok: false, field: "recipientName", message: "Enter the recipient's name." };
  if (name.length > MAX_NAME) {
    return { ok: false, field: "recipientName", message: `The name is at most ${MAX_NAME} characters.` };
  }
  const phone = typeof body.phone === "string" ? normalizePhone(body.phone) : null;
  if (!phone) {
    return { ok: false, field: "phone", message: "Enter a Vietnamese mobile number, like 0912 345 678." };
  }
  const address = typeof body.address === "string" ? body.address.trim() : "";
  if (address.length < 10) {
    return { ok: false, field: "address", message: "Enter the full address: street, ward, district and city." };
  }
  if (address.length > MAX_ADDRESS) {
    return { ok: false, field: "address", message: `The address is at most ${MAX_ADDRESS} characters.` };
  }
  return { ok: true, details: { recipientName: name, phone, address } };
}
