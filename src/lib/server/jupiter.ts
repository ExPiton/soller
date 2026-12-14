import "server-only";
import { PublicKey, TransactionInstruction } from "@solana/web3.js";
import { config } from "./config";

/** Jupiter Swap API v1 (https://dev.jup.ag/docs/swap-api). Used to turn any token into USDC. */

export type JupiterQuote = {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  swapMode: "ExactIn" | "ExactOut";
  slippageBps: number;
  priceImpactPct: string;
  routePlan: Array<{ swapInfo: { label?: string } }>;
  [k: string]: unknown;
};

type RawIx = {
  programId: string;
  accounts: Array<{ pubkey: string; isSigner: boolean; isWritable: boolean }>;
  data: string;
};

export type SwapInstructions = {
  computeBudgetInstructions: RawIx[];
  setupInstructions: RawIx[];
  swapInstruction: RawIx;
  cleanupInstruction: RawIx | null;
  otherInstructions: RawIx[];
  addressLookupTableAddresses: string[];
};

function headers(): Record<string, string> {
  const h: Record<string, string> = { accept: "application/json", "content-type": "application/json" };
  if (config.jupiter.key) h["x-api-key"] = config.jupiter.key;
  return h;
}

export async function quote(params: {
  inputMint: string;
  outputMint: string;
  amount: bigint;
  swapMode: "ExactIn" | "ExactOut";
  maxAccounts?: number;
}): Promise<JupiterQuote | null> {
  const q = new URLSearchParams({
    inputMint: params.inputMint,
    outputMint: params.outputMint,
    amount: params.amount.toString(),
    swapMode: params.swapMode,
    slippageBps: String(config.rules.slippageBps),
    restrictIntermediateTokens: "true",
    maxAccounts: String(params.maxAccounts ?? 30),
  });
  const res = await fetch(`${config.jupiter.baseUrl}/swap/v1/quote?${q}`, {
    headers: headers(),
    cache: "no-store",
    signal: AbortSignal.timeout(6_000),
  });
  if (!res.ok) return null; // "no route" and similar: the caller explains it to the user
  const body = (await res.json()) as JupiterQuote & { error?: string };
  if (body.error || !body.outAmount) return null;
  return body;
}

/** A Jupiter failure, named so the user gets "couldn't get a swap price" rather than a generic error. */
export class JupiterError extends Error {}

export async function swapInstructions(quoteResponse: JupiterQuote, user: PublicKey): Promise<SwapInstructions> {
  let res: Response;
  try {
    res = await fetch(`${config.jupiter.baseUrl}/swap/v1/swap-instructions`, {
      method: "POST",
      headers: headers(),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        quoteResponse,
        userPublicKey: user.toBase58(),
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
        prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 300_000, priorityLevel: "medium" } },
      }),
    });
  } catch (e) {
    throw new JupiterError(`Jupiter unreachable: ${(e as Error).name} ${(e as Error).message}`);
  }
  if (!res.ok) throw new JupiterError(`Jupiter swap-instructions ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = (await res.json()) as SwapInstructions & { error?: string };
  if (body.error) throw new JupiterError(`Jupiter swap-instructions: ${body.error}`);
  return body;
}

export function toInstruction(ix: RawIx): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(ix.programId),
    keys: ix.accounts.map((a) => ({ pubkey: new PublicKey(a.pubkey), isSigner: a.isSigner, isWritable: a.isWritable })),
    data: Buffer.from(ix.data, "base64"),
  });
}
