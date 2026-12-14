import "server-only";
import {
  AddressLookupTableAccount,
  ComputeBudgetProgram,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createCloseAccountInstruction,
  createTransferCheckedInstruction,
} from "@solana/spl-token";
import { config } from "./config";
import { solanaTokens, tokenSafety, type OnchainToken } from "./coingecko";
import { quote, swapInstructions, toInstruction, type JupiterQuote } from "./jupiter";
import {
  parseKey,
  connection,
  fromBaseUnits,
  SOL_RENT_ATA_LAMPORTS,
  UserError,
  usdcAta,
  walletHoldings,
  majorHoldings,
  type Holding,
} from "./solana";
import { POPULAR_MINTS, USDC_DECIMALS, USDC_MINT, USDT_MINT, WSOL_MINT } from "../constants";

const USDC = new PublicKey(USDC_MINT);
const COMPUTE_BUDGET = ComputeBudgetProgram.programId.toBase58();
/** Lamports kept aside for fees on the swap path (signature + priority fee, capped by Jupiter at 300k). */
const SWAP_FEE_RESERVE = 400_000n;
const DIRECT_FEE_RESERVE = 20_000n;
const MAJOR = new Set([USDC_MINT, USDT_MINT, WSOL_MINT]);

export type PayOption = {
  mint: string;
  symbol: string;
  name: string;
  logo: string | null;
  balance: number;
  priceUsd: number | null;
  valueUsd: number | null;
  liquidityUsd: number | null;
  route: "direct" | "swap";
  status: "ok" | "warn" | "blocked";
  /** Plain-language explanation shown to the customer. */
  reason?: string;
  /** How much of this token the payment will take (UI units, worst case incl. slippage). */
  inputAmount?: number;
  /** % paid above CoinGecko's market price because of swap fees and price impact. */
  extraCostPct?: number;
  recommended?: boolean;
};

type Internal = PayOption & { holding: Holding; quote?: JupiterQuote; maxInputRaw?: bigint };

export type PaymentContext = {
  payer: PublicKey;
  merchant: PublicKey;
  usdcRaw: bigint;
};

type Evaluation = {
  options: Internal[];
  paymentUsd: number;
  lamports: bigint;
  payerHasUsdcAta: boolean;
  merchantHasUsdcAta: boolean;
};

function fmtUsd(n: number): string {
  return n >= 100 ? `$${n.toFixed(0)}` : `$${n.toFixed(2)}`;
}

function rank(o: Internal): number {
  // Lower is better: direct USDC, then stablecoin, then SOL, then the rest by cost.
  if (o.mint === USDC_MINT) return 0;
  if (o.mint === USDT_MINT) return 1 + (o.extraCostPct ?? 0) / 100;
  if (o.mint === WSOL_MINT) return 2 + (o.extraCostPct ?? 0) / 100;
  return 3 + (o.extraCostPct ?? 5);
}

/**
 * Looks at every token in the payer's wallet and decides, in plain language,
 * whether it can pay this bill. CoinGecko supplies price and pool liquidity,
 * Jupiter supplies the actual swap route, and we compare the two so nobody
 * overpays for a thin market.
 */
export async function evaluate(
  ctx: PaymentContext,
  opts: { only?: string; scope?: "all" | "majors"; preferDirect?: boolean } = {},
): Promise<Evaluation> {
  const { only } = opts;
  const payerAta = usdcAta(ctx.payer);
  const merchantAta = usdcAta(ctx.merchant);
  let holdings: Holding[];
  let lamports: bigint;
  let payerHasUsdcAta: boolean;
  let merchantHasUsdcAta: boolean;
  if (!only && opts.scope === "majors") {
    // QR fast path: SOL, USDC, USDT in two cheap RPC calls.
    ({ holdings, lamports, payerHasUsdcAta, merchantHasUsdcAta } = await majorHoldings(ctx.payer, ctx.merchant));
  } else {
    // One token (web checkout) or the whole wallet; one RPC call checks both USDC accounts.
    const [w, [payerAtaInfo, merchantAtaInfo]] = await Promise.all([
      walletHoldings(ctx.payer, only ? [only] : undefined),
      connection().getMultipleAccountsInfo([payerAta, merchantAta], "confirmed"),
    ]);
    ({ holdings, lamports } = w);
    payerHasUsdcAta = payerAtaInfo !== null;
    merchantHasUsdcAta = merchantAtaInfo !== null;
  }

  // Majors first, then everything else, so spam airdrops can't crowd out real tokens.
  const others = holdings.map((h) => h.mint).filter((m) => !MAJOR.has(m));
  const lookup = [
    USDC_MINT,
    WSOL_MINT,
    USDT_MINT,
    ...others.filter((m) => POPULAR_MINTS.has(m)),
    ...others.filter((m) => !POPULAR_MINTS.has(m)),
  ];
  const unchecked = new Set<string>();
  const tokens = await solanaTokens(lookup, unchecked);
  const usdcPrice = tokens.get(USDC_MINT)?.priceUsd ?? 1;
  const paymentUsd = fromBaseUnits(ctx.usdcRaw, USDC_DECIMALS) * usdcPrice;
  const merchantRent = merchantHasUsdcAta ? 0n : SOL_RENT_ATA_LAMPORTS;
  // Shown to people: the bill as the dollar figure on screen (1 USDC = $1).
  const bill = `$${fromBaseUnits(ctx.usdcRaw, USDC_DECIMALS).toFixed(2)}`;

  const options: Internal[] = holdings
    .filter((h) => !only || h.mint === only)
    .map((h) => {
      const t: OnchainToken | undefined = tokens.get(h.mint);
      const balance = fromBaseUnits(h.raw, h.decimals);
      const priceUsd = t?.priceUsd ?? null;
      return {
        holding: h,
        mint: h.mint,
        symbol: t?.symbol ?? `${h.mint.slice(0, 4)}…`,
        name: t?.name ?? "Unknown token",
        logo: t?.imageUrl ?? null,
        balance,
        priceUsd,
        valueUsd: priceUsd !== null ? balance * priceUsd : null,
        liquidityUsd: t?.liquidityUsd ?? null,
        route: h.mint === USDC_MINT ? "direct" : "swap",
        status: "blocked",
      } satisfies Internal;
    });

  const minLiquidity = Math.max(config.rules.minLiquidityUsd, paymentUsd * config.rules.liquidityMultiple);
  const toQuote: Internal[] = [];

  for (const o of options) {
    const isSol = o.mint === WSOL_MINT;
    if (o.mint === USDC_MINT) {
      if (o.holding.raw < ctx.usdcRaw) {
        o.reason = `Not enough USDC. You have ${o.balance.toFixed(2)}, the bill is ${fromBaseUnits(ctx.usdcRaw, 6).toFixed(2)}.`;
      } else if (lamports < DIRECT_FEE_RESERVE + merchantRent) {
        o.reason = "You need a tiny bit of SOL (about 0.003) to pay the network fee.";
      } else {
        o.status = "ok";
        o.inputAmount = fromBaseUnits(ctx.usdcRaw, 6);
        o.extraCostPct = 0;
        o.reason = "No swap needed";
      }
      continue;
    }
    if (o.priceUsd === null || o.valueUsd === null) {
      o.reason = unchecked.has(o.mint)
        ? "Couldn't check this token's price on CoinGecko right now. Try again in a moment."
        : "CoinGecko has no reliable market price for this token, so we can't price it fairly.";
      continue;
    }
    if (o.valueUsd < paymentUsd * 1.01) {
      o.reason = `Not enough. You hold about ${fmtUsd(o.valueUsd)} of ${o.symbol}, the bill is ${bill}.`;
      continue;
    }
    if ((o.liquidityUsd ?? 0) < minLiquidity) {
      o.reason = `Too few buyers for ${o.symbol} right now (${fmtUsd(o.liquidityUsd ?? 0)} in trading pools). Paying with it would cost you extra.`;
      continue;
    }
    if (isSol && lamports < SWAP_FEE_RESERVE + merchantRent + 3n * SOL_RENT_ATA_LAMPORTS) {
      o.reason = "Not enough SOL left after network fees.";
      continue;
    }
    toQuote.push(o);
  }

  // Quote the most valuable candidates against Jupiter (bounded to keep things fast).
  // When the QR flow will pick plain USDC anyway, skip the swap quotes altogether.
  toQuote.sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0));
  const directOk = options.some((o) => o.route === "direct" && o.status === "ok");
  const quoted = opts.preferDirect && directOk ? [] : toQuote.slice(0, 6);
  for (const o of toQuote.slice(quoted.length)) {
    o.reason = directOk ? "Not needed: you can pay with USDC directly." : "Skipped: you have better options above.";
  }

  await Promise.all(
    quoted.map(async (o) => {
      try {
        const q = await bestQuote(o, ctx.usdcRaw, paymentUsd);
        if (!q) {
          o.reason = `No swap route from ${o.symbol} to USDC right now.`;
          return;
        }
        o.quote = q.quote;
        o.maxInputRaw = q.maxInputRaw;
        const expectedIn = fromBaseUnits(BigInt(q.quote.inAmount), o.holding.decimals);
        o.inputAmount = fromBaseUnits(q.maxInputRaw, o.holding.decimals);
        o.extraCostPct = Math.max(0, ((expectedIn * (o.priceUsd ?? 0)) / paymentUsd - 1) * 100);

        // Can the wallet cover the worst case plus fees?
        let available = o.holding.raw;
        if (o.mint === WSOL_MINT) {
          const tempRent = (payerHasUsdcAta ? 0n : SOL_RENT_ATA_LAMPORTS) + SOL_RENT_ATA_LAMPORTS; // USDC + temp wSOL
          available = available - SWAP_FEE_RESERVE - merchantRent - tempRent;
        } else {
          const needLamports = SWAP_FEE_RESERVE + merchantRent + (payerHasUsdcAta ? 0n : SOL_RENT_ATA_LAMPORTS);
          if (lamports < needLamports) {
            o.reason = `You need about ${(Number(needLamports) / 1e9).toFixed(3)} SOL for network fees.`;
            return;
          }
        }
        if (available < q.maxInputRaw) {
          o.reason = `Not enough ${o.symbol} once swap slippage and network fees are included.`;
          return;
        }
        if (o.extraCostPct > config.rules.maxExtraCostPct) {
          o.reason = `Swapping ${o.symbol} would cost you ${o.extraCostPct.toFixed(1)}% more than its CoinGecko price. Try another token.`;
          return;
        }
        if (!MAJOR.has(o.mint)) {
          const safety = await tokenSafety(o.mint).catch(() => null);
          if (safety?.honeypot === "yes") {
            o.reason = "CoinGecko flags this token as a honeypot (it may not be sellable).";
            return;
          }
        }
        o.status = o.extraCostPct > config.rules.warnExtraCostPct ? "warn" : "ok";
        o.reason =
          o.status === "warn"
            ? `Works, but costs ${o.extraCostPct.toFixed(1)}% more than the market price.`
            : `Fair price · ${o.extraCostPct < 0.1 ? "under 0.1" : o.extraCostPct.toFixed(1)}% swap cost`;
      } catch (e) {
        console.error("[soller] quote failed", o.mint, e);
        o.reason = "Couldn't get a swap price right now. Try again in a moment.";
      }
    }),
  );

  const usable = options.filter((o) => o.status !== "blocked").sort((a, b) => rank(a) - rank(b));
  if (usable[0]) usable[0].recommended = true;

  options.sort((a, b) => {
    const s = { ok: 0, warn: 1, blocked: 2 } as const;
    if (s[a.status] !== s[b.status]) return s[a.status] - s[b.status];
    if (a.status !== "blocked") return rank(a) - rank(b);
    return (b.valueUsd ?? 0) - (a.valueUsd ?? 0);
  });

  return { options, paymentUsd, lamports, payerHasUsdcAta, merchantHasUsdcAta };
}

async function bestQuote(
  o: Internal,
  usdcRaw: bigint,
  paymentUsd: number,
): Promise<{ quote: JupiterQuote; maxInputRaw: bigint } | null> {
  // Preferred: ExactOut, so the merchant gets exactly the bill in USDC.
  const exactOut = await quote({ inputMint: o.mint, outputMint: USDC_MINT, amount: usdcRaw, swapMode: "ExactOut" });
  if (exactOut) return { quote: exactOut, maxInputRaw: BigInt(exactOut.otherAmountThreshold) };

  // Fallback: ExactIn with a small cushion; any USDC left over stays with the customer.
  if (!o.priceUsd) return null;
  let cushion = 1.02 + config.rules.slippageBps / 10_000;
  for (let attempt = 0; attempt < 2; attempt++) {
    const tokens = (paymentUsd * cushion) / o.priceUsd;
    const raw = BigInt(Math.ceil(tokens * 10 ** o.holding.decimals));
    const q = await quote({ inputMint: o.mint, outputMint: USDC_MINT, amount: raw, swapMode: "ExactIn" });
    if (!q) return null;
    const minOut = BigInt(q.otherAmountThreshold);
    if (minOut >= usdcRaw) return { quote: q, maxInputRaw: raw };
    cushion *= Number(usdcRaw) / Number(minOut) + 0.005;
  }
  return null;
}

const altCache = new Map<string, { at: number; alt: AddressLookupTableAccount }>();
async function lookupTables(addresses: string[]): Promise<AddressLookupTableAccount[]> {
  const conn = connection();
  const out = await Promise.all(
    addresses.map(async (a) => {
      const hit = altCache.get(a);
      if (hit && Date.now() - hit.at < 5 * 60_000) return hit.alt;
      const res = await conn.getAddressLookupTable(new PublicKey(a));
      if (res.value) altCache.set(a, { at: Date.now(), alt: res.value });
      return res.value;
    }),
  );
  return out.filter((x): x is AddressLookupTableAccount => x !== null);
}

function bumpComputeLimit(ixs: TransactionInstruction[], extra: number): TransactionInstruction[] {
  let found = false;
  const out = ixs.map((ix) => {
    if (ix.programId.toBase58() !== COMPUTE_BUDGET || ix.data[0] !== 2) return ix;
    found = true;
    const units = Math.min(1_400_000, ix.data.readUInt32LE(1) + extra);
    return ComputeBudgetProgram.setComputeUnitLimit({ units });
  });
  if (!found) out.unshift(ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 + extra }));
  return out;
}

export type BuiltPayment = {
  transaction: string;
  option: PayOption;
};

/**
 * Builds the single transaction the customer signs:
 *   [compute budget] [Jupiter: token -> USDC into payer's account]
 *   [create merchant USDC account if missing]
 *   [transferChecked exact USDC -> merchant, tagged with the Solana Pay reference]
 *   [close the payer's temporary USDC account to refund its rent]
 * For a payer who already holds enough USDC, only the transfer is included.
 */
export async function buildPayment(ctx: PaymentContext & { reference: PublicKey; token: string }): Promise<BuiltPayment> {
  const only = ctx.token === "auto" ? undefined : parseKey(ctx.token, "token").toBase58();
  // Ask for the blockhash now, in parallel with everything else: one round trip
  // fewer before the wallet gets its transaction. (Still valid ~60 s later.)
  const blockhashP = connection().getLatestBlockhash("confirmed");
  blockhashP.catch(() => {}); // awaited below; don't let an early failure go unhandled
  let ev: Evaluation;
  if (only) {
    ev = await evaluate(ctx, { only });
  } else {
    // QR flow: try USDC, USDT and SOL first (a few small RPC calls). Only scan
    // the whole wallet, which can be megabytes of airdropped spam, if none of
    // them can pay.
    ev = await evaluate(ctx, { scope: "majors", preferDirect: true });
    if (!ev.options.some((o) => o.recommended)) ev = await evaluate(ctx, { scope: "all" });
  }
  const pick = only ? ev.options[0] : ev.options.find((o) => o.recommended);
  if (!pick) {
    if (only) throw new UserError("That token isn't in your wallet.");
    const blocked = ev.options[0];
    throw new UserError(
      blocked?.reason
        ? `None of your tokens can pay this bill. ${blocked.reason}`
        : "Your wallet has no tokens that can pay this bill.",
    );
  }
  if (pick.status === "blocked") throw new UserError(pick.reason ?? "This token can't pay this bill.");

  const payer = ctx.payer;
  const payerAta = usdcAta(payer);
  const merchantAta = usdcAta(ctx.merchant);

  const transfer = createTransferCheckedInstruction(payerAta, USDC, merchantAta, payer, ctx.usdcRaw, USDC_DECIMALS);
  // Solana Pay: tag the transfer with the reference so the register can find it.
  transfer.keys.push({ pubkey: ctx.reference, isSigner: false, isWritable: false });

  const tail: TransactionInstruction[] = [];
  if (!ev.merchantHasUsdcAta) {
    tail.push(createAssociatedTokenAccountIdempotentInstruction(payer, merchantAta, ctx.merchant, USDC));
  }
  tail.push(transfer);

  let instructions: TransactionInstruction[];
  let alts: AddressLookupTableAccount[] = [];

  if (pick.route === "direct") {
    instructions = [
      ComputeBudgetProgram.setComputeUnitLimit({ units: ev.merchantHasUsdcAta ? 40_000 : 70_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: config.solana.priorityFeeMicroLamports }),
      ...tail,
    ];
  } else {
    if (!pick.quote) throw new UserError(pick.reason ?? "No swap route right now.");
    const si = await swapInstructions(pick.quote, payer);
    const closeTemp = !ev.payerHasUsdcAta && pick.quote.swapMode === "ExactOut";
    if (closeTemp) tail.push(createCloseAccountInstruction(payerAta, payer, payer));
    instructions = [
      ...bumpComputeLimit(si.computeBudgetInstructions.map(toInstruction), 90_000),
      ...si.setupInstructions.map(toInstruction),
      toInstruction(si.swapInstruction),
      ...(si.cleanupInstruction ? [toInstruction(si.cleanupInstruction)] : []),
      ...tail,
    ];
    alts = await lookupTables(si.addressLookupTableAddresses);
  }

  const { blockhash } = await blockhashP;
  const message = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions }).compileToV0Message(alts);
  const tx = new VersionedTransaction(message);
  let bytes: Uint8Array;
  try {
    bytes = tx.serialize();
  } catch {
    throw new UserError(`The swap route for ${pick.symbol} is too complex right now. Try another token.`);
  }
  if (bytes.length > 1232) throw new UserError(`The swap route for ${pick.symbol} is too complex right now. Try another token.`);

  return { transaction: Buffer.from(bytes).toString("base64"), option: publicOption(pick) };
}

export function publicOption(o: Internal): PayOption {
  // Strip internal fields before sending to the browser.
  return {
    mint: o.mint,
    symbol: o.symbol,
    name: o.name,
    logo: o.logo,
    balance: o.balance,
    priceUsd: o.priceUsd,
    valueUsd: o.valueUsd,
    liquidityUsd: o.liquidityUsd,
    route: o.route,
    status: o.status,
    reason: o.reason,
    inputAmount: o.inputAmount,
    extraCostPct: o.extraCostPct,
    recommended: o.recommended,
  };
}
