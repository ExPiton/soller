/** Formatting helpers shared by server and browser. */

/** Currencies whose everyday prices have no minor unit. */
export const ZERO_DECIMAL_CURRENCIES = new Set(["JPY", "KRW", "VND", "IDR"]);

/**
 * Local money, the way a receipt shows it: "₦4,500", "$12.50", "$1,234.56".
 * Whole amounts drop ".00"; any amount with cents shows both digits.
 */
export function formatFiat(amount: number, currency: string, opts: { compact?: boolean } = {}): string {
  const code = currency.toUpperCase();
  const whole = ZERO_DECIMAL_CURRENCIES.has(code) || Math.abs(Math.round(amount * 100) % 100) === 0;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      currencyDisplay: "narrowSymbol",
      notation: opts.compact ? "compact" : "standard",
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: whole ? 0 : 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${code}`;
  }
}

/** Token amounts: readable at any magnitude (1,480,000 BONK, 0.0473 SOL). */
export function formatToken(amount: number): string {
  if (!Number.isFinite(amount)) return "–";
  if (amount === 0) return "0";
  if (amount >= 1_000_000) return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(amount);
  if (amount >= 1000) return amount.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (amount >= 1) return amount.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return amount.toLocaleString("en-US", { maximumSignificantDigits: 3 });
}

/** USDC with cents; small bills keep up to 4 decimals so "0.0733" doesn't read as "0.07". */
export function formatUsdc(amount: number): string {
  return amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: amount < 1 ? 4 : 2 });
}

export function formatUsd(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: amount >= 1_000_000 ? "compact" : "standard",
    maximumFractionDigits: amount >= 100 ? 0 : 2,
  }).format(amount);
}

export function shortAddress(a: string): string {
  return a.length > 10 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a;
}
