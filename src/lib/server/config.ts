import "server-only";

/**
 * Server-side configuration. Every value can be overridden in `.env.local`
 * (see `.env.example`). Nothing here is ever sent to the browser.
 */

function env(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : undefined;
}

const cgKey = env("COINGECKO_API_KEY");
// The hackathon Analyst key and every paid plan use the Pro host.
// Free "Demo" keys use the public host with a different header.
const cgPlan = (env("COINGECKO_API_PLAN") ?? "pro").toLowerCase() === "demo" ? "demo" : "pro";

export const config = {
  coingecko: {
    key: cgKey,
    plan: cgPlan as "pro" | "demo",
    baseUrl: cgKey && cgPlan === "pro" ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3",
    keyHeader: cgPlan === "pro" ? "x-cg-pro-api-key" : "x-cg-demo-api-key",
    // Without a key, CoinGecko's onchain endpoints answer 401. For local
    // development we fall back to GeckoTerminal's public API, which is
    // CoinGecko's own onchain dataset with the same response format.
    keylessOnchainBaseUrl: "https://api.geckoterminal.com/api/v2",
  },
  jupiter: {
    baseUrl: env("JUPITER_API_URL") ?? "https://lite-api.jup.ag",
    key: env("JUPITER_API_KEY"),
  },
  solana: {
    rpcUrl: env("SOLANA_RPC_URL") ?? "https://api.mainnet-beta.solana.com",
    // Micro-lamports per compute unit for the direct USDC transfer path.
    priorityFeeMicroLamports: Number(env("PRIORITY_FEE_MICROLAMPORTS") ?? 50_000),
  },
  rules: {
    // A token is only accepted when its pools hold at least this much
    // liquidity (USD, from CoinGecko) ...
    minLiquidityUsd: Number(env("MIN_LIQUIDITY_USD") ?? 10_000),
    // ... and at least this many times the payment amount.
    liquidityMultiple: Number(env("LIQUIDITY_MULTIPLE") ?? 20),
    // Block a swap that costs more than this % above CoinGecko's market price.
    maxExtraCostPct: Number(env("MAX_EXTRA_COST_PCT") ?? 5),
    // Warn (but allow) above this %.
    warnExtraCostPct: Number(env("WARN_EXTRA_COST_PCT") ?? 1.5),
    slippageBps: Number(env("SLIPPAGE_BPS") ?? 100),
  },
} as const;
