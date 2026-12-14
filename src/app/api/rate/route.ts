import type { NextRequest } from "next/server";
import { fail, json } from "@/lib/server/http";
import { usdcRate } from "@/lib/server/coingecko";
import { UserError } from "@/lib/server/solana";
import { isCurrency } from "@/lib/constants";

/** Live price of 1 USDC in the shop's currency (CoinGecko /simple/price). */
export async function GET(req: NextRequest) {
  try {
    const fiat = req.nextUrl.searchParams.get("fiat")?.toLowerCase();
    if (!isCurrency(fiat)) throw new UserError("Unsupported currency.");
    const r = await usdcRate(fiat);
    return json({ fiat, rate: r.rate, usdcUsd: r.usd, updatedAt: r.updatedAt, source: "CoinGecko" });
  } catch (e) {
    return fail(e);
  }
}
