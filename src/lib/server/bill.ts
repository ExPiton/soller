import "server-only";
import { PublicKey } from "@solana/web3.js";
import { UserError, parseKey, toBaseUnits } from "./solana";
import { USDC_DECIMALS } from "../constants";

export type Bill = {
  merchant: PublicKey;
  usdc: string;
  usdcRaw: bigint;
  reference: PublicKey | null;
  label: string;
  fiat: string | null;
  fiatAmount: string | null;
  expiresAt: number | null;
};

/** Reads the bill described by a payment link's query string. */
export function readBill(sp: URLSearchParams, opts: { requireReference: boolean }): Bill {
  const merchant = parseKey(sp.get("recipient"), "shop wallet");
  const usdc = sp.get("amount") ?? "";
  const usdcRaw = toBaseUnits(usdc, USDC_DECIMALS);
  if (usdcRaw <= 0n) throw new UserError("The amount must be above zero.");
  if (usdcRaw > 10_000_000_000n) throw new UserError("Soller is for everyday payments up to 10,000 USDC.");
  const ref = sp.get("reference");
  const reference = ref ? parseKey(ref, "payment reference") : null;
  if (opts.requireReference && !reference) throw new UserError("Missing payment reference.");
  const exp = Number(sp.get("exp"));
  return {
    merchant,
    usdc,
    usdcRaw,
    reference,
    label: (sp.get("label") ?? "Soller").slice(0, 60),
    fiat: sp.get("fiat"),
    fiatAmount: sp.get("fiatAmount"),
    expiresAt: Number.isFinite(exp) && exp > 0 ? exp * 1000 : null,
  };
}
