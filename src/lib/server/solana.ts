import "server-only";
import { Connection, PublicKey, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { config } from "./config";
import { USDC_MINT, USDT_MINT, WSOL_MINT } from "../constants";

/** Every RPC call gives up after this long, so a slow node can't leave a wallet or a register hanging. */
export const RPC_TIMEOUT_MS = 8_000;

/**
 * fetch for RPC calls: the whole call, retries included, stays within
 * RPC_TIMEOUT_MS. A 429 (rate limit, common on the free public endpoint) gets
 * up to two quick retries with jitter; the request body is a JSON string, so it
 * can be sent again.
 */
async function rpcFetch(input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]): Promise<Response> {
  const deadline = Date.now() + RPC_TIMEOUT_MS;
  for (let attempt = 0; ; attempt++) {
    const left = deadline - Date.now();
    const res = await fetch(input, { ...init, signal: AbortSignal.timeout(Math.max(500, left)) });
    if (res.status !== 429 || attempt >= 2 || deadline - Date.now() < 1500) return res;
    await new Promise((r) => setTimeout(r, 300 * (attempt + 1) + Math.random() * 200));
  }
}

let _conn: Connection | null = null;
export function connection(): Connection {
  if (!_conn) {
    _conn = new Connection(config.solana.rpcUrl, {
      commitment: "confirmed",
      // web3.js's own retry loop can wait far too long; ours is bounded below.
      disableRetryOnRateLimit: true,
      fetch: rpcFetch,
    });
  }
  return _conn;
}

export function parseKey(value: string | null | undefined, what: string): PublicKey {
  if (!value) throw new UserError(`Missing ${what}.`);
  try {
    return new PublicKey(value);
  } catch {
    throw new UserError(`That ${what} is not a valid Solana address.`);
  }
}

/** An error whose message is safe and meant to be shown to the person paying. */
export class UserError extends Error {}

export type Holding = {
  mint: string;
  /** Raw integer amount in the token's smallest unit. */
  raw: bigint;
  decimals: number;
  programId: string;
};

export const SOL_RENT_ATA_LAMPORTS = 2_039_280n;

type ParsedList = Awaited<ReturnType<Connection["getParsedTokenAccountsByOwner"]>>["value"];

/**
 * The tokens a wallet holds, plus native SOL as the wSOL mint.
 * - `mints` given: only those tokens (cheap: one small RPC call per mint).
 * - otherwise: every token account in both token programs. Wallets full of
 *   airdropped spam can make this answer megabytes, so callers use it last.
 */
export async function walletHoldings(owner: PublicKey, mints?: string[]): Promise<{ holdings: Holding[]; lamports: bigint }> {
  const conn = connection();
  const wanted = mints?.filter((m) => m !== WSOL_MINT);
  const [lamports, lists] = await Promise.all([
    conn.getBalance(owner, "confirmed"),
    wanted
      ? Promise.all(
          wanted.map((m) =>
            conn
              .getParsedTokenAccountsByOwner(owner, { mint: new PublicKey(m) }, "confirmed")
              .then((r) => r.value)
              // A mint that doesn't exist on chain can't be held: that's "not in your wallet",
              // not a network problem. Timeouts and other errors still propagate.
              .catch((e: Error) => {
                if (/could not find mint|Invalid param/i.test(e.message)) return [] as ParsedList;
                throw e;
              }),
          ),
        )
      : Promise.all([
          conn.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }, "confirmed").then((r) => r.value),
          conn.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_2022_PROGRAM_ID }, "confirmed").then((r) => r.value),
        ]),
  ]);
  const byMint = new Map<string, Holding>();
  for (const list of lists as ParsedList[]) {
    for (const acc of list) {
      const info = acc.account.data.parsed?.info;
      if (!info || info.state === "frozen") continue;
      const raw = BigInt(info.tokenAmount.amount as string);
      if (raw === 0n) continue;
      const mint = info.mint as string;
      // Wrapped SOL sitting in a token account is counted together with native SOL below.
      const prev = byMint.get(mint);
      byMint.set(mint, {
        mint,
        raw: (prev?.raw ?? 0n) + raw,
        decimals: info.tokenAmount.decimals as number,
        programId: acc.account.owner.toBase58(),
      });
    }
  }
  const wrapped = byMint.get(WSOL_MINT)?.raw ?? 0n;
  byMint.delete(WSOL_MINT);
  const holdings = [...byMint.values()];
  const totalSol = BigInt(lamports) + wrapped;
  if (totalSol > 0n) holdings.push({ mint: WSOL_MINT, raw: totalSol, decimals: 9, programId: TOKEN_PROGRAM_ID.toBase58() });
  return { holdings, lamports: BigInt(lamports) };
}

export function usdcAta(owner: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(new PublicKey(USDC_MINT), owner, true);
}

/** Balance of a classic SPL token account from its raw data (amount: u64 at byte 64, state at byte 108). */
function tokenAccountAmount(data: Buffer): bigint | null {
  if (data.length < 109) return null;
  if (data[108] !== 1) return null; // 0 = uninitialised, 2 = frozen: can't spend from it
  return data.readBigUInt64LE(64);
}

/**
 * The QR fast path: SOL, plus USDC and USDT in the payer's associated token
 * accounts, and whether the shop's USDC account exists. Two RPC calls
 * (getBalance + getMultipleAccountsInfo), and no getParsedTokenAccountsByOwner,
 * which free RPC endpoints rate-limit hard and which returns megabytes for
 * spam-heavy wallets.
 */
export async function majorHoldings(
  owner: PublicKey,
  merchant: PublicKey,
): Promise<{ holdings: Holding[]; lamports: bigint; payerHasUsdcAta: boolean; merchantHasUsdcAta: boolean }> {
  const conn = connection();
  const payerUsdc = usdcAta(owner);
  const payerUsdt = getAssociatedTokenAddressSync(new PublicKey(USDT_MINT), owner, true);
  const [lamports, [usdcInfo, usdtInfo, merchantInfo]] = await Promise.all([
    conn.getBalance(owner, "confirmed"),
    conn.getMultipleAccountsInfo([payerUsdc, payerUsdt, usdcAta(merchant)], "confirmed"),
  ]);
  const holdings: Holding[] = [];
  for (const [info, mint] of [
    [usdcInfo, USDC_MINT],
    [usdtInfo, USDT_MINT],
  ] as const) {
    const raw = info && info.owner.equals(TOKEN_PROGRAM_ID) ? tokenAccountAmount(info.data) : null;
    if (raw && raw > 0n) holdings.push({ mint, raw, decimals: 6, programId: TOKEN_PROGRAM_ID.toBase58() });
  }
  if (lamports > 0) holdings.push({ mint: WSOL_MINT, raw: BigInt(lamports), decimals: 9, programId: TOKEN_PROGRAM_ID.toBase58() });
  return { holdings, lamports: BigInt(lamports), payerHasUsdcAta: usdcInfo !== null, merchantHasUsdcAta: merchantInfo !== null };
}

export async function accountExists(address: PublicKey): Promise<boolean> {
  const info = await connection().getAccountInfo(address, "confirmed");
  return info !== null;
}

export function lamportsToSol(l: bigint): number {
  return Number(l) / LAMPORTS_PER_SOL;
}

/** Decimal string -> integer base units, rounding up (never short the merchant). */
export function toBaseUnits(amount: string, decimals: number): bigint {
  if (!/^\d+(\.\d+)?$/.test(amount)) throw new UserError("Invalid amount.");
  const [whole, frac = ""] = amount.split(".");
  const kept = frac.slice(0, decimals).padEnd(decimals, "0");
  let units = BigInt(whole) * 10n ** BigInt(decimals) + BigInt(kept || "0");
  if (frac.length > decimals && /[1-9]/.test(frac.slice(decimals))) units += 1n;
  return units;
}

export function fromBaseUnits(raw: bigint, decimals: number): number {
  return Number(raw) / 10 ** decimals;
}
