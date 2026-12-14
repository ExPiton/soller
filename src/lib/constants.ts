/** Constants shared by the server and the browser. */

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDC_DECIMALS = 6;
export const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
export const WSOL_MINT = "So11111111111111111111111111111111111111112";

/**
 * Well-known tokens, looked up first so a wallet full of airdropped spam
 * can't push them out of the price lookup. Ordering hint only.
 */
export const POPULAR_MINTS = new Set([
  "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", // JUP
  "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", // BONK
  "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", // WIF
  "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3", // PYTH
  "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL", // JTO
  "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", // RAY
  "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", // mSOL
  "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", // JitoSOL
  "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr", // POPCAT
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
]);

/** How long a quoted exchange rate stays valid on the register screen. */
export const QUOTE_TTL_SECONDS = 5 * 60;

export type Currency = { code: string; name: string };

/**
 * Local currencies a shop can price in. All of them are CoinGecko
 * `vs_currencies`, so the USDC rate comes straight from /simple/price.
 */
export const CURRENCIES: Currency[] = [
  { code: "usd", name: "US Dollar" },
  { code: "eur", name: "Euro" },
  { code: "gbp", name: "British Pound" },
  { code: "ngn", name: "Nigerian Naira" },
  { code: "ars", name: "Argentine Peso" },
  { code: "brl", name: "Brazilian Real" },
  { code: "mxn", name: "Mexican Peso" },
  { code: "php", name: "Philippine Peso" },
  { code: "idr", name: "Indonesian Rupiah" },
  { code: "inr", name: "Indian Rupee" },
  { code: "myr", name: "Malaysian Ringgit" },
  { code: "thb", name: "Thai Baht" },
  { code: "vnd", name: "Vietnamese Dong" },
  { code: "pkr", name: "Pakistani Rupee" },
  { code: "try", name: "Turkish Lira" },
  { code: "uah", name: "Ukrainian Hryvnia" },
  { code: "zar", name: "South African Rand" },
  { code: "aed", name: "UAE Dirham" },
  { code: "cad", name: "Canadian Dollar" },
  { code: "aud", name: "Australian Dollar" },
  { code: "jpy", name: "Japanese Yen" },
  { code: "krw", name: "South Korean Won" },
];

export const CURRENCY_CODES = new Set(CURRENCIES.map((c) => c.code));

export function isCurrency(code: string | null | undefined): code is string {
  return !!code && CURRENCY_CODES.has(code.toLowerCase());
}
