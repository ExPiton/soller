import type { NextRequest } from "next/server";
import { fail, json, readBill } from "@/lib/server/http";
import { evaluate, publicOption } from "@/lib/server/payment";
import { explainError } from "@/lib/server/errors";
import { parseKey } from "@/lib/server/solana";

/** Which tokens in this wallet can pay the bill, and what each would cost. */
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const bill = readBill(sp, { requireReference: false });
    const payer = parseKey(sp.get("account"), "wallet");
    const ctx = { payer, merchant: bill.merchant, usdcRaw: bill.usdcRaw };

    // List the whole wallet. If that's too slow (wallets with thousands of
    // airdropped tokens can time out the RPC), fall back to USDC, USDT and SOL.
    let ev;
    let partial = false;
    try {
      ev = await evaluate(ctx, { scope: "all" });
    } catch (e) {
      if (explainError(e).status !== 503) throw e;
      ev = await evaluate(ctx, { scope: "majors" });
      partial = true;
    }

    // Wallets can hold thousands of airdropped spam tokens. Send every usable
    // token, the priced ones that can't pay (with the reason), and only a count
    // of the tokens CoinGecko has no market for.
    const usable = ev.options.filter((o) => o.status !== "blocked");
    const blockedPriced = ev.options.filter((o) => o.status === "blocked" && o.priceUsd !== null).slice(0, 30);
    const unpriced = ev.options.filter((o) => o.status === "blocked" && o.priceUsd === null).length;

    return json({
      paymentUsd: ev.paymentUsd,
      sol: Number(ev.lamports) / 1e9,
      merchantNeedsUsdcAccount: !ev.merchantHasUsdcAta,
      options: [...usable, ...blockedPriced].map(publicOption),
      unpricedCount: unpriced,
      partial,
    });
  } catch (e) {
    return fail(e);
  }
}
