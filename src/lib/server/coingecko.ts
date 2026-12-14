import "server-only";
import { config } from "./config";

/**
 * CoinGecko API client. Soller uses CoinGecko for four things:
 *  1. /simple/price                         local currency -> USDC rate for every sale
 *  2. /onchain/networks/solana/tokens/multi  price, logo and pool liquidity of the
 *                                           tokens in the customer's wallet
 *  3. /onchain/networks/solana/tokens/{a}/info  honeypot check before we route a swap
 *  4. /coins/usd-coin/market_chart           how much the local currency lost vs USDC
 */

type CacheEntry = { at: number; value: unknown };
const cache = new Map<string, CacheEntry>();

// Requests already on their way to CoinGecko, so ten registers asking for the
// same rate at once share one call instead of spending ten credits.
const inflight = new Map<string, Promise<unknown>>();

async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;
  const p = load()
    .then((value) => {
      cache.set(key, { at: Date.now(), value });
      if (cache.size > 500) {
        // Drop the oldest entries; this is a tiny process-local cache.
        const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 100);
        for (const [k] of oldest) cache.delete(k);
      }
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export class CoinGeckoError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

let warnedKeyless = false;

async function cgFetch<T>(path: string, opts: { onchain?: boolean } = {}): Promise<T> {
  const { key, baseUrl, keyHeader, keylessOnchainBaseUrl } = config.coingecko;
  let url: string;
  const headers: Record<string, string> = { accept: "application/json" };
  if (opts.onchain && !key) {
    if (!warnedKeyless) {
      console.warn("[soller] COINGECKO_API_KEY is not set: using GeckoTerminal's public onchain API for development.");
      warnedKeyless = true;
    }
    url = `${keylessOnchainBaseUrl}${path}`;
  } else {
    url = `${baseUrl}${opts.onchain ? "/onchain" : ""}${path}`;
    if (key) headers[keyHeader] = key;
  }
  let res: Response;
  try {
    res = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(8_000) });
  } catch (e) {
    // Timeouts and network failures: name the service so the user gets the right message.
    throw new CoinGeckoError(`CoinGecko unreachable for ${path}: ${(e as Error).name} ${(e as Error).message}`);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new CoinGeckoError(`CoinGecko ${res.status} for ${path}: ${body.slice(0, 200)}`, res.status);
  }
  return (await res.json()) as T;
}

/** How many units of `fiat` one USDC is worth right now. */
export async function usdcRate(fiat: string): Promise<{ rate: number; usd: number; updatedAt: number }> {
  const f = fiat.toLowerCase();
  return cached(`rate:${f}`, 30_000, async () => {
    const vs = f === "usd" ? "usd" : `${encodeURIComponent(f)},usd`;
    const data = await cgFetch<Record<string, Record<string, number>>>(
      `/simple/price?ids=usd-coin&vs_currencies=${vs}&include_last_updated_at=true&precision=full`,
    );
    const row = data["usd-coin"];
    const rate = row?.[f];
    if (!rate || !Number.isFinite(rate)) throw new CoinGeckoError(`No USDC rate for ${f}`);
    return { rate, usd: row.usd ?? 1, updatedAt: (row.last_updated_at ?? Math.floor(Date.now() / 1000)) * 1000 };
  });
}

export type OnchainToken = {
  address: string;
  name: string;
  symbol: string;
  decimals: number;
  imageUrl: string | null;
  priceUsd: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  coingeckoId: string | null;
};

type MultiResponse = {
  data: Array<{
    attributes: {
      address: string;
      name: string;
      symbol: string;
      decimals: number;
      image_url: string | null;
      coingecko_coin_id: string | null;
      price_usd: string | null;
      total_reserve_in_usd: string | null;
      volume_usd?: { h24?: string | null } | null;
    };
  }>;
};

function num(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

const MAX_TOKENS_PER_WALLET = 90;

/**
 * Price, logo and total pool liquidity for Solana tokens (batched by 30).
 * Wallets often hold dozens of airdropped spam tokens, so the caller passes
 * addresses in priority order and we look up at most 90. A failed batch
 * (rate limit, outage) only leaves those tokens unpriced and adds them to
 * `failed`, so callers can say "couldn't check" instead of "no price".
 */
export async function solanaTokens(addresses: string[], failed?: Set<string>): Promise<Map<string, OnchainToken>> {
  const unique = [...new Set(addresses)].slice(0, MAX_TOKENS_PER_WALLET);
  const out = new Map<string, OnchainToken>();
  const missing: string[] = [];
  for (const a of unique) {
    const hit = cache.get(`tok:${a}`);
    if (hit && Date.now() - hit.at < (hit.value ? 60_000 : 30 * 60_000)) {
      if (hit.value) out.set(a, hit.value as OnchainToken);
    } else missing.push(a);
  }
  for (let i = 0; i < missing.length; i += 30) {
    const chunk = missing.slice(i, i + 30);
    let data: MultiResponse;
    try {
      data = await cgFetch<MultiResponse>(`/networks/solana/tokens/multi/${chunk.join(",")}`, { onchain: true });
    } catch (e) {
      console.warn("[soller] token lookup failed for a batch:", (e as Error).message.slice(0, 120));
      for (const a of chunk) failed?.add(a);
      continue;
    }
    const seen = new Set<string>();
    for (const row of data.data ?? []) {
      const a = row.attributes;
      const token: OnchainToken = {
        address: a.address,
        name: a.name,
        symbol: a.symbol,
        decimals: a.decimals,
        imageUrl: a.image_url && a.image_url !== "missing.png" ? a.image_url : null,
        priceUsd: num(a.price_usd),
        liquidityUsd: num(a.total_reserve_in_usd),
        volume24hUsd: num(a.volume_usd?.h24 ?? null),
        coingeckoId: a.coingecko_coin_id,
      };
      out.set(a.address, token);
      cache.set(`tok:${a.address}`, { at: Date.now(), value: token });
      seen.add(a.address);
    }
    // Remember tokens CoinGecko does not know, so we don't ask again every request.
    for (const a of chunk) if (!seen.has(a)) cache.set(`tok:${a}`, { at: Date.now(), value: null });
  }
  return out;
}

export type TokenSafety = { honeypot: "yes" | "no" | "unknown"; gtScore: number | null };

/** Honeypot flag and GeckoTerminal trust score for one token. */
export async function tokenSafety(address: string): Promise<TokenSafety> {
  return cached(`info:${address}`, 10 * 60_000, async () => {
    const data = await cgFetch<{ data: { attributes: { is_honeypot?: string | boolean; gt_score?: number } } }>(
      `/networks/solana/tokens/${address}/info`,
      { onchain: true },
    );
    const a = data.data?.attributes ?? {};
    const hp = a.is_honeypot;
    return {
      honeypot: hp === true || hp === "yes" ? "yes" : hp === false || hp === "no" ? "no" : "unknown",
      gtScore: num(a.gt_score ?? null),
    };
  });
}

/** Daily price of 1 USDC in `fiat` over the last `days` days. */
export async function usdcHistory(fiat: string, days: number): Promise<Array<[number, number]>> {
  const f = fiat.toLowerCase();
  return cached(`hist:${f}:${days}`, 30 * 60_000, async () => {
    const data = await cgFetch<{ prices: Array<[number, number]> }>(
      `/coins/usd-coin/market_chart?vs_currency=${encodeURIComponent(f)}&days=${days}&interval=daily`,
    );
    return data.prices ?? [];
  });
}
