"use client";

import { useSyncExternalStore } from "react";

/**
 * Soller keeps no database: the shop's settings and its sales log live in the
 * register's browser, and every payment is verified on-chain. Storage access
 * is wrapped because private windows and blocked site data can make it throw.
 */

export type Shop = { name: string; wallet: string; currency: string };

export type Sale = {
  id: string;
  reference: string;
  createdAt: number;
  expiresAt: number;
  currency: string;
  fiatAmount: number;
  /** USDC the shop receives, as a decimal string ("2.95"). */
  usdc: string;
  /** Units of local currency per USDC when the sale was rung up (CoinGecko). */
  rate: number;
  /** The wallet this sale pays into. Kept per sale so changing the shop's wallet doesn't lose track of open sales. */
  wallet?: string;
  status: "pending" | "paid" | "expired" | "cancelled";
  signature?: string;
  paidAt?: number;
  payer?: string;
  paidWith?: { mint: string; symbol: string; amount: number };
};

const SHOP_KEY = "soller.shop.v1";
const SALES_KEY = "soller.sales.v1";
const EVENT = "soller-store";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage unavailable: the app still works for this session.
  }
  memory.set(key, value);
  window.dispatchEvent(new Event(EVENT));
}

// Fallback so the current tab keeps working even when localStorage throws.
const memory = new Map<string, string | null>();
function raw(key: string): string | null {
  const v = read(key);
  return v ?? memory.get(key) ?? null;
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

// useSyncExternalStore needs a stable snapshot: cache the parsed value per raw string.
const parsed = new Map<string, { raw: string | null; value: unknown }>();
function snapshot<T>(key: string, fallback: T): T {
  const r = raw(key);
  const hit = parsed.get(key);
  if (hit && hit.raw === r) return hit.value as T;
  let value: T = fallback;
  if (r) {
    try {
      value = JSON.parse(r) as T;
    } catch {
      value = fallback;
    }
  }
  parsed.set(key, { raw: r, value });
  return value;
}

const EMPTY: Sale[] = [];

/** `undefined` while rendering on the server / before hydration. */
export function useShop(): Shop | null | undefined {
  return useSyncExternalStore(
    subscribe,
    () => snapshot<Shop | null>(SHOP_KEY, null),
    () => undefined,
  );
}

export function useSales(): Sale[] | undefined {
  return useSyncExternalStore(
    subscribe,
    () => snapshot<Sale[]>(SALES_KEY, EMPTY),
    () => undefined,
  );
}

export function saveShop(shop: Shop) {
  write(SHOP_KEY, JSON.stringify(shop));
}

export function getSales(): Sale[] {
  return snapshot<Sale[]>(SALES_KEY, EMPTY);
}

export function upsertSale(sale: Sale) {
  const list = getSales().filter((s) => s.id !== sale.id);
  list.unshift(sale);
  write(SALES_KEY, JSON.stringify(list.slice(0, 500)));
}

export function updateSale(id: string, patch: Partial<Sale>) {
  const list = getSales().map((s) => (s.id === id ? { ...s, ...patch } : s));
  write(SALES_KEY, JSON.stringify(list));
}

export function clearSales() {
  write(SALES_KEY, null);
}
