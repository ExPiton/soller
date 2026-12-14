import "server-only";
import { UserError } from "./solana";
import { CoinGeckoError } from "./coingecko";
import { JupiterError } from "./jupiter";

export type Explained = { status: number; message: string; log: string | null };

/**
 * Turns any error into what the person paying (or the cashier) should read,
 * and a one-line log entry. Upstream outages get a 503 that names the service,
 * so nobody is told "no price for this token" when the price feed is just down.
 */
export function explainError(e: unknown): Explained {
  if (e instanceof UserError) return { status: 400, message: e.message, log: null };

  const err = e as Error & { cause?: unknown };
  const cause = err?.cause as (Error & { code?: string }) | undefined;
  const line = `${err?.name ?? "Error"}: ${err?.message ?? String(e)}${cause ? ` (cause: ${cause.code ?? cause.name ?? ""} ${cause.message ?? ""})` : ""}`.slice(0, 300);

  if (e instanceof CoinGeckoError) {
    return {
      status: 503,
      message: "The price feed (CoinGecko) can't be reached right now. Please try again in a minute.",
      log: line,
    };
  }
  if (e instanceof JupiterError) {
    return { status: 503, message: "Couldn't get a swap price right now. Try again, or pay with another token.", log: line };
  }
  const text = `${line}`;
  if (/Timeout|timed out|aborted|fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|UND_ERR|socket|429|Too many requests|failed to get/i.test(text)) {
    return { status: 503, message: "The Solana network is busy right now. Please try again in a moment.", log: line };
  }
  return { status: 502, message: "Something went wrong on our side. Please try again.", log: line };
}
