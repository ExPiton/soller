import type { NextRequest } from "next/server";
import { fail, json } from "@/lib/server/http";
import { usdcHistory, usdcRate } from "@/lib/server/coingecko";
import { UserError } from "@/lib/server/solana";
import { isCurrency } from "@/lib/constants";

/**
 * How the shop's currency moved against USDC (CoinGecko market_chart).
 * Powers the "currency shield" card: money kept in USDC vs. in local cash.
 */
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const fiat = sp.get("fiat")?.toLowerCase();
    if (!isCurrency(fiat)) throw new UserError("Unsupported currency.");
    const days = Math.min(365, Math.max(7, Number(sp.get("days")) || 90));
    const [prices, now] = await Promise.all([usdcHistory(fiat, days), usdcRate(fiat)]);
    const first = prices[0]?.[1] ?? now.rate;
    // Local currency's loss vs USDC: if 1 USDC went from 48 to 51, cash lost 1 - 48/51.
    const localChangePct = (first / now.rate - 1) * 100;
    return json({ fiat, days, prices, rate: now.rate, localChangePct, source: "CoinGecko" });
  } catch (e) {
    return fail(e);
  }
}
