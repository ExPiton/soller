import "server-only";
import { PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { connection, SOL_RENT_ATA_LAMPORTS, usdcAta } from "./solana";
import { solanaTokens } from "./coingecko";
import { USDC_MINT, WSOL_MINT } from "../constants";

export type PaymentStatus =
  | { status: "pending" }
  | { status: "failed"; signature: string }
  /** A payment tagged with this sale arrived, but for less than the bill (e.g. an edited link). */
  | { status: "underpaid"; signature: string; receivedUsdc: number; expectedUsdc: number }
  | {
      status: "paid";
      signature: string;
      blockTime: number | null;
      payer: string;
      receivedUsdc: number;
      paidWith: { mint: string; symbol: string; amount: number };
    };

/**
 * Finds the transaction tagged with `reference` and checks that the merchant's
 * USDC account received at least `usdcRaw`. This is the Solana Pay
 * "findReference + validateTransfer" flow, done against parsed balances so it
 * also works for versioned swap transactions.
 */
export async function findPayment(reference: PublicKey, merchant: PublicKey, usdcRaw: bigint): Promise<PaymentStatus> {
  const conn = connection();
  // A reference is fresh per sale, so normally there is exactly one signature.
  const sigs = await conn.getSignaturesForAddress(reference, { limit: 5 }, "confirmed");
  if (sigs.length === 0) return { status: "pending" };

  let lastFailed: string | null = null;
  let short: { signature: string; received: bigint } | null = null;
  // Oldest first: the first valid payment wins.
  for (const s of [...sigs].reverse()) {
    if (s.err) {
      lastFailed = s.signature;
      continue;
    }
    let tx: ParsedTransactionWithMeta | null;
    try {
      tx = await conn.getParsedTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
    } catch (e) {
      // RPC hiccup (often a rate limit): report pending, the register polls again.
      console.warn("[soller] getParsedTransaction failed:", (e as Error).message.slice(0, 120));
      return { status: "pending" };
    }
    if (!tx || tx.meta?.err) {
      lastFailed = s.signature;
      continue;
    }
    const paid = await inspect(tx, s.signature, merchant, usdcRaw);
    if (paid) return paid;
    const { received } = shopUsdc(tx, merchant);
    if (received > 0n && (!short || received > short.received)) short = { signature: s.signature, received };
  }
  if (short) {
    return {
      status: "underpaid",
      signature: short.signature,
      receivedUsdc: Number(short.received) / 1e6,
      expectedUsdc: Number(usdcRaw) / 1e6,
    };
  }
  return lastFailed ? { status: "failed", signature: lastFailed } : { status: "pending" };
}

/** Did this confirmed transaction pay the merchant at least `usdcRaw` USDC? */
export async function inspect(
  tx: ParsedTransactionWithMeta,
  signature: string,
  merchant: PublicKey,
  usdcRaw: bigint,
): Promise<Extract<PaymentStatus, { status: "paid" }> | null> {
  const { received, opened } = shopUsdc(tx, merchant);
  if (received < usdcRaw) return null;
  const payer = tx.transaction.message.accountKeys[0].pubkey.toBase58();
  return {
    status: "paid",
    signature,
    blockTime: tx.blockTime ?? null,
    payer,
    receivedUsdc: Number(received) / 1e6,
    paidWith: await spentToken(tx, payer, opened),
  };
}

/**
 * How much USDC the shop's account gained in this transaction, and whether the
 * account was opened by it (first sale: the customer also paid its deposit).
 */
function shopUsdc(tx: ParsedTransactionWithMeta, merchant: PublicKey): { received: bigint; opened: boolean } {
  const ata = usdcAta(merchant).toBase58();
  const owner = merchant.toBase58();
  const keys = tx.transaction.message.accountKeys.map((k) => k.pubkey.toBase58());
  const idx = keys.indexOf(ata);
  const match = (b: { accountIndex: number; mint: string; owner?: string }) =>
    b.mint === USDC_MINT && (b.accountIndex === idx || b.owner === owner);
  const pre = tx.meta?.preTokenBalances?.find(match);
  const post = tx.meta?.postTokenBalances?.find(match);
  const before = BigInt(pre?.uiTokenAmount.amount ?? "0");
  const after = BigInt(post?.uiTokenAmount.amount ?? "0");
  return { received: after - before, opened: !pre && !!post };
}

/** Works out which token the customer actually spent (for the receipt). */
async function spentToken(
  tx: ParsedTransactionWithMeta,
  payer: string,
  shopAccountOpened: boolean,
): Promise<{ mint: string; symbol: string; amount: number }> {
  const deltas = new Map<string, { raw: bigint; decimals: number }>();
  for (const b of tx.meta?.preTokenBalances ?? []) {
    if (b.owner !== payer) continue;
    const d = deltas.get(b.mint) ?? { raw: 0n, decimals: b.uiTokenAmount.decimals };
    d.raw -= BigInt(b.uiTokenAmount.amount);
    deltas.set(b.mint, d);
  }
  for (const b of tx.meta?.postTokenBalances ?? []) {
    if (b.owner !== payer) continue;
    const d = deltas.get(b.mint) ?? { raw: 0n, decimals: b.uiTokenAmount.decimals };
    d.raw += BigInt(b.uiTokenAmount.amount);
    deltas.set(b.mint, d);
  }
  // A non-USDC token that went down is the one they paid with.
  let best: { mint: string; amount: number } | null = null;
  for (const [mint, d] of deltas) {
    if (mint === USDC_MINT || mint === WSOL_MINT || d.raw >= 0n) continue;
    const amount = Number(-d.raw) / 10 ** d.decimals;
    if (!best || amount > best.amount) best = { mint, amount };
  }
  if (!best) {
    const usdc = deltas.get(USDC_MINT);
    // Paid with SOL: lamports spent beyond the fee (rent refunds already netted out).
    const pre = BigInt(tx.meta?.preBalances?.[0] ?? 0);
    const post = BigInt(tx.meta?.postBalances?.[0] ?? 0);
    const fee = BigInt(tx.meta?.fee ?? 0);
    // The shop's one-time USDC account deposit isn't part of what was paid with.
    const deposit = shopAccountOpened ? SOL_RENT_ATA_LAMPORTS : 0n;
    const solSpent = Number(pre - post - fee - deposit) / 1e9;
    if (usdc && usdc.raw < 0n && solSpent < 0.003) {
      return { mint: USDC_MINT, symbol: "USDC", amount: Number(-usdc.raw) / 1e6 };
    }
    return { mint: WSOL_MINT, symbol: "SOL", amount: Math.max(0, solSpent) };
  }
  const meta = await solanaTokens([best.mint]).catch(() => new Map());
  return { mint: best.mint, symbol: meta.get(best.mint)?.symbol ?? "token", amount: best.amount };
}
