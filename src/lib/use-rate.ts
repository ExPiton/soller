"use client";

import { useEffect, useState } from "react";

export type Rate = { fiat: string; rate: number; updatedAt: number };

/** Live CoinGecko price of 1 USDC in `currency`, refreshed every 30 seconds. */
export function useRate(currency: string | undefined) {
  const [state, setState] = useState<{ key: string; rate: Rate | null; error: string | null }>({
    key: "",
    rate: null,
    error: null,
  });

  useEffect(() => {
    if (!currency) return;
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch(`/api/rate?fiat=${currency}`);
        const body = await res.json();
        if (!alive) return;
        if (!res.ok) throw new Error(body.error ?? "Rate unavailable");
        setState({ key: currency, rate: body as Rate, error: null });
      } catch (e) {
        if (alive) setState((s) => ({ ...s, key: currency, error: (e as Error).message }));
      }
    };
    load();
    const t = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [currency]);

  // Never show a rate that belongs to a previously selected currency.
  const fresh = state.key === currency;
  return { rate: fresh ? state.rate : null, error: fresh ? state.error : null };
}

/** USDC the shop should receive for `fiatAmount`, as a decimal string (never less than the price). */
export function usdcFor(fiatAmount: number, rate: number): string {
  // USDC has 6 decimals: bill to the micro-unit and round UP, so the shop is
  // never short (rounding ₦100 to the cent used to bill 4.4% too little).
  // The tiny epsilon keeps float noise (3 * 1e6 = 3000000.0000000005) from adding a unit.
  const micro = Math.ceil((fiatAmount / rate) * 1e6 - 1e-6);
  const v = Math.max(0.01, micro / 1e6);
  // "3.296245", "3.30", "0.073251": at least two decimals, at most six.
  return v.toFixed(6).replace(/0{1,4}$/, "");
}
