import type { Sale, Shop } from "./store";

/** Query string that fully describes a bill. Shared by the QR, the web checkout and the status check. */
export function billParams(shop: Shop, sale: Sale): URLSearchParams {
  return new URLSearchParams({
    // Sales from before this field existed fall back to the shop's current wallet.
    recipient: sale.wallet ?? shop.wallet,
    amount: sale.usdc,
    reference: sale.reference,
    label: shop.name,
    fiat: sale.currency,
    fiatAmount: String(sale.fiatAmount),
    exp: String(Math.floor(sale.expiresAt / 1000)),
  });
}

/**
 * Solana Pay transaction request URL. Wallets (Phantom, Solflare, Backpack…)
 * scan it, GET our label and icon, then POST the customer's account to receive
 * the transaction to sign. The inner link must be URL-encoded because it has a query.
 */
export function solanaPayUrl(origin: string, params: URLSearchParams): string {
  return `solana:${encodeURIComponent(`${origin}/api/pay?${params}`)}`;
}

/** Browser checkout for customers paying remotely or from a desktop wallet. */
export function checkoutUrl(origin: string, params: URLSearchParams): string {
  return `${origin}/pay?${params}`;
}

export function explorerTx(signature: string): string {
  return `https://solscan.io/tx/${signature}`;
}

export function explorerAccount(address: string): string {
  return `https://solscan.io/account/${address}`;
}

/** Open the current page inside a mobile wallet's in-app browser. */
export function walletBrowseLinks(url: string, origin: string) {
  const u = encodeURIComponent(url);
  const ref = encodeURIComponent(origin);
  return [
    { name: "Phantom", href: `https://phantom.app/ul/browse/${u}?ref=${ref}` },
    { name: "Solflare", href: `https://solflare.com/ul/v1/browse/${u}?ref=${ref}` },
  ];
}

export function newId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
