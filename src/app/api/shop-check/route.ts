import type { NextRequest } from "next/server";
import { fail, json } from "@/lib/server/http";
import { accountExists, parseKey, usdcAta } from "@/lib/server/solana";

/** Can this wallet already receive USDC? (Has its USDC token account been opened?) */
export async function GET(req: NextRequest) {
  try {
    const wallet = parseKey(req.nextUrl.searchParams.get("wallet"), "wallet");
    return json({ wallet: wallet.toBase58(), usdcAccount: await accountExists(usdcAta(wallet)) });
  } catch (e) {
    return fail(e);
  }
}
