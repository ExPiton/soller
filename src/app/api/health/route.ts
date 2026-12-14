import { json } from "@/lib/server/http";
import { config } from "@/lib/server/config";

/**
 * Which services this deployment is configured to use. No secrets: only the
 * mode, so you can check a deploy picked up its environment variables.
 *   coingecko: "pro" | "demo" | "keyless" (keyless = tight public rate limits)
 *   rpc:       "custom" (e.g. Helius) | "public" (rate-limited mainnet-beta)
 */
export function GET() {
  return json({
    ok: true,
    coingecko: config.coingecko.key ? config.coingecko.plan : "keyless",
    rpc: process.env.SOLANA_RPC_URL?.trim() ? "custom" : "public",
    jupiter: config.jupiter.key ? "keyed" : "lite",
  });
}
