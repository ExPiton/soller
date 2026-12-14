import type { NextRequest } from "next/server";
import { CORS, fail, json, readBill } from "@/lib/server/http";
import { buildPayment } from "@/lib/server/payment";
import { parseKey, UserError } from "@/lib/server/solana";
import { formatFiat, formatToken, shortAddress } from "@/lib/format";

/**
 * Solana Pay transaction request endpoint.
 * The register's QR code encodes `solana:<this URL>?recipient=…&amount=…&reference=…`.
 *  GET  -> label + icon the wallet shows before the customer approves
 *  POST -> { account } in, unsigned transaction + human message out
 * The web checkout page calls the same POST with an explicit `token`.
 */

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function GET(req: NextRequest) {
  const label = req.nextUrl.searchParams.get("label")?.slice(0, 60) || "Soller";
  return json({ label, icon: `${publicOrigin(req)}/icon.svg` }, { cors: true });
}

/**
 * The origin the wallet reached us on. Behind a proxy or tunnel the request
 * arrives on an internal host, sometimes marked plain http even though the
 * public side is TLS, so use the forwarded host and https for anything that
 * isn't localhost. Wallets want an https icon URL.
 */
function publicOrigin(req: NextRequest): string {
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  return `${local ? "http" : "https"}://${host}`;
}

export async function POST(req: NextRequest) {
  try {
    const bill = readBill(req.nextUrl.searchParams, { requireReference: true });
    if (bill.expiresAt && Date.now() > bill.expiresAt + 60_000) {
      throw new UserError("This price has expired. Ask the shop to refresh the QR code.");
    }
    let account: string | undefined;
    try {
      account = ((await req.json()) as { account?: string }).account;
    } catch {
      throw new UserError("Missing wallet account.");
    }
    const payer = parseKey(account, "wallet");
    if (payer.equals(bill.merchant)) throw new UserError("The shop can't pay itself.");
    const token = req.nextUrl.searchParams.get("token") || "auto";

    const built = await buildPayment({
      payer,
      merchant: bill.merchant,
      usdcRaw: bill.usdcRaw,
      reference: bill.reference!,
      token,
    });

    const price =
      bill.fiat && bill.fiatAmount ? formatFiat(Number(bill.fiatAmount), bill.fiat) : `${bill.usdc} USDC`;
    const using =
      built.option.route === "direct"
        ? "with USDC"
        : `with ≈${formatToken(built.option.inputAmount ?? 0)} ${built.option.symbol} (swapped to USDC)`;
    // Anyone can make a link with any shop name, so the wallet message also shows
    // where the money actually goes.
    const to = `${bill.label} (${shortAddress(bill.merchant.toBase58())})`;
    return json(
      { transaction: built.transaction, message: `Pay ${price} to ${to} ${using}`, token: built.option },
      { cors: true },
    );
  } catch (e) {
    return fail(e, true);
  }
}
