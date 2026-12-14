# Soller: the register for shops where cash melts

**Soller** (*Sol* + *seller*) is a point-of-sale for small shops in high-inflation economies. The cashier rings up the
price in **naira, pesos or rupiah** (22 currencies, live CoinGecko rate). The customer scans with **any Solana wallet**
and pays with whatever they hold. The shop keeps **dollars (USDC)** instead of a currency that loses value every month.

**CoinGecko data protects both sides of the counter:**

- **The customer** never overpays. Before any swap, Soller checks the token on CoinGecko. It refuses tokens with no
  reliable price, too little pool liquidity, or a honeypot flag. It also compares Jupiter's quote with CoinGecko's
  market price and blocks swaps that cost more than 5% extra. Every "no" comes with a plain-language reason.
- **The shopkeeper** sees what dollars saved them. The **Currency shield** uses CoinGecko's 90-day currency history to
  show how far the local currency fell and how much more their USDC sales are worth today than cash would be.

Payment and swap happen in **one Solana transaction**: Solana Pay plus a Jupiter ExactOut swap, ≈ $0.001 in fees. The
shop receives exactly the bill.

> Built for the Superteam × CoinGecko **Long Tail** hackathon (Consumer track), December 2026. New project, all code
> written from 1 Dec 2026.

- **Live app:** https://soller-beryl.vercel.app
- **Demo video (2 min):** https://drive.google.com/file/d/1e0PTTS7E4R7_Qz1pczhZkClbW_gHZNMf/view?usp=sharing

![Landing](docs/screenshots/1-landing.jpg)

Brand: the receipt. Ink on thermal paper, one Persimmon accent, a green PAID stamp. See [docs/BRAND.md](docs/BRAND.md).

| Register: rate locked, waiting for payment | Customer checkout: which tokens can pay, and at what cost |
| --- | --- |
| ![Register](docs/screenshots/2-register-charge.jpg) | ![Checkout](docs/screenshots/3-checkout-pay-with.jpg) |

## Who it's for

A café owner in Lagos or Buenos Aires who wants to accept crypto from tourists and locals but:

- doesn't want to hold volatile meme coins,
- thinks in naira or pesos, not in SOL,
- has no card terminal and doesn't want to pay 3% per sale.

The customer doesn't need to know anything either. They scan, see "Pay ₦4,500 to Café Lumen with ≈ 0.052 SOL", and
approve.

## How Soller compares

"Pay with any token, receive USDC" is a known pattern: Jupiter documents it, and several products ship it. Soller's
contribution is what sits around that swap: local-currency pricing, CoinGecko-based protection, and an in-person
register a shopkeeper can use without knowing crypto.

| | **Soller** | [Settlix](https://github.com/ItsSVK/settlix) | [Jupiter Mobile QR Pay](https://docs.jup.ag/user-docs/global/spend/qr-pay) | [MoonPay Commerce](https://commerce.moonpay.com) (ex-Helio) | [Decaf](https://solana.com/ecosystem/decaf) |
| --- | --- | --- | --- | --- | --- |
| Built for | In-person shops | Payment links, invoices, subscriptions | Customers paying local QR codes | Online checkout, Shopify | In-person shops |
| Price in local currency | **22 currencies** (CoinGecko) | USDC amounts | Local QR amount | Not confirmed | Not confirmed |
| Customer pays with | Any token, **any Solana wallet** | Any SPL token | Any token (iOS app only), USDC on Android | Any Solana token | USDC |
| Merchant receives | USDC, exact | USDC, exact | Local fiat via local rails | USDC (or fiat off-ramp) | USDC |
| Checks before swapping | **Price, liquidity, fair price vs CoinGecko, honeypot** | None described | None described | None described | Not applicable |
| Shows the merchant's currency risk | **Currency shield** (CoinGecko history) | No | No | No | No |
| Fees / sign-up | No platform fee, no account | No platform fee, account | No Jupiter fee, KYC + 10 countries | 0.25% swap fee, account | Account |

Comparison as of 3 Dec 2026, from each project's public docs and README. "Not confirmed" means we couldn't find it
documented, not that it's absent.

**Where others are ahead:** Jupiter QR Pay needs no SOL for fees (it takes gas from the payment). A Soller customer
still needs ≈ 0.001–0.003 SOL. Sponsoring that fee is the obvious next step.

## How it works

```
 Cashier                     Soller server                               Customer wallet
 ───────                     ───────────                               ───────────────
 types ₦4,500  ──►  CoinGecko /simple/price: 1 USDC = ₦1,365
                    → bill = 3.30 USDC, locked 5 min
 shows QR  (solana:https://…/api/pay?recipient&amount&reference…)
                                                             ◄── scans (Solana Pay
                                                                  transaction request)
                    reads wallet balances (RPC)
                    CoinGecko onchain: price, logo, pool liquidity
                    Jupiter: ExactOut quote  token → 3.30 USDC
                    CoinGecko price vs. Jupiter cost → fair?
                    builds ONE transaction:
                      swap token→USDC · transferChecked 3.30 USDC
                      to shop (+reference) · refund temp account rent
                                                             ──► "Pay ₦4,500 to Café
                                                                  Lumen with ≈0.052 SOL"
                                                             ◄── approves & sends
 polls /api/status ──► getSignaturesForAddress(reference)
                       verifies the shop's USDC balance rose by ≥ 3.30
 ✓ Paid (green)
```

Customers paying remotely, or from a desktop wallet, use the **payment link** instead (`/pay?…`). It's the same bill,
with a token picker that shows which tokens can pay and why the others can't.

## How the CoinGecko API is used

CoinGecko data is the decision engine: it prices the bill, values the customer's tokens, and decides which tokens are
safe and fair to pay with.

| Endpoint | Where | What it decides |
| --- | --- | --- |
| `GET /simple/price?ids=usd-coin&vs_currencies={fiat}` | `src/lib/server/coingecko.ts` → `usdcRate` | Converts the cashier's local-currency price into the USDC bill (22 currencies). Locked per sale. |
| `GET /onchain/networks/solana/tokens/multi/{addresses}` | `solanaTokens` | Price, symbol, logo and **total pool liquidity** of every token in the customer's wallet (batched by 30, spam-resistant ordering). |
| `GET /onchain/networks/solana/tokens/{address}/info` | `tokenSafety` | Refuses tokens CoinGecko flags as **honeypots**. |
| `GET /coins/usd-coin/market_chart?vs_currency={fiat}&days=90` | `usdcHistory` | The **Currency shield** chart and "your currency lost X% vs the dollar" insight. |

Rules applied with that data (`src/lib/server/payment.ts → evaluate`):

1. No CoinGecko price → refused ("we can't price it fairly").
2. Wallet value < bill → refused, with how much they hold vs. the bill.
3. Pool liquidity < max($10k, 20× bill) → refused ("too few buyers right now").
4. **Fair-price check:** Jupiter's quoted input × CoinGecko price vs. the bill. Above 5% extra → refused. Above 1.5% →
   allowed with a "costly" warning. Otherwise shown as "Fair price · 0.4% swap cost".
5. Honeypot flag → refused.

Without a key, the app falls back to keyless `/simple/price` and GeckoTerminal's public API for onchain data, so judges
can run it immediately. Set `COINGECKO_API_KEY` for production limits. Every screen that shows CoinGecko data carries
the text attribution **"Powered by CoinGecko API"** next to it, linked to coingecko.com/en/api, as CoinGecko's
[attribution guide](https://brand.coingecko.com/resources/attribution-guide) asks.

**When CoinGecko, the RPC or Jupiter is down**, every call gives up after 8 seconds and the person sees which service is
unreachable ("The price feed (CoinGecko) can't be reached right now…"), never a generic error or a wrong "no price for
this token".

## How Solana is used

- **Solana Pay transaction requests** (`src/app/api/pay/route.ts`): the QR encodes
  `solana:https://<host>/api/pay?...`. Wallets `GET` the label and icon, then `POST` the customer's account. Soller returns
  a custom, unsigned **v0 transaction** with a human-readable message.
- **Jupiter swap, composed into the same transaction** (`buildPayment`): `/swap/v1/quote` in **ExactOut** mode (the shop
  gets exactly the bill, with ExactIn plus a buffer as fallback) and `/swap/v1/swap-instructions`. These are combined with
  address lookup tables, an idempotent ATA creation for the shop if needed, an SPL `transferChecked` of the exact USDC
  tagged with the Solana Pay **reference** key, and a `closeAccount` that refunds the customer's temporary USDC account
  rent. If the price moves past slippage, the whole thing reverts and nobody loses anything.
- **On-chain verification** (`src/lib/server/status.ts`): the register finds the payment by its reference and verifies
  the shop's USDC balance delta from parsed pre/post token balances. It also reports which token the customer actually
  spent.
- **Wallet adapter** (`src/app/pay/checkout.tsx`): browser checkout with any Wallet Standard wallet (Phantom, Solflare,
  Backpack…), plus "Open in Phantom/Solflare" deep links on mobile.
- Soller is **non-custodial and stateless**: no database and no keys on the server. Settings and the sales log live in the
  register's browser, and every sale is verifiable on-chain and exportable to CSV.

## Run it locally

Requirements: Node 20+.

```bash
npm install
cp .env.example .env.local   # optional: add COINGECKO_API_KEY and an RPC URL
npm run dev
```

Open http://localhost:3000 → **Open your register** → enter a shop name, your Solana wallet address and currency.

**Paying from a phone** needs a public HTTPS URL, because the wallet app must reach `/api/pay`. Either deploy (Vercel works
out of the box: import the repo and add the env vars) or tunnel your dev server:

```bash
npx cloudflared tunnel --url http://localhost:3000
```

If Cloudflare's account-less tunnels are rate-limited (HTTP 429), `ssh -R 80:localhost:3000 nokey@localhost.run` works
without an account too. Then open the register **on the tunnel URL** and scan with Phantom or Solflare.

**No wallet?** Open any payment link and use *"Just looking? Check what any wallet address could pay with"*. It runs the
full CoinGecko and Jupiter analysis read-only for any public address.

### Tests

```bash
npm test            # 25 unit tests: pricing, rounding, link validation, payment detection, error messages
npm run test:api    # 34 end-to-end API tests against a running server (mainnet data, read-only)
```

### Dry-run tools (no signing, no funds)

```bash
# Build the exact transaction a wallet would get, and simulate it on mainnet
npm run simulate -- <payer wallet> <shop wallet> <usdc amount> [token mint|auto]

# See how the register reads a payment
npm run check-status -- <reference> <shop wallet> <usdc amount>
npm run check-status -- --tx <signature> <shop wallet> <usdc amount>
```

Sample `simulate` output against real mainnet wallets during development:

```
Wallet message: Pay 2.95 USDC to Simulation with ≈1.48M Bonk (swapped to USDC)
Transaction: v0, 1017 bytes, 5 instructions
Simulation: OK  (compute units: 112919)
```

Paths verified this way: direct USDC, BONK, SOL, USDT, a shop wallet without a USDC account, and a customer without a
USDC account (temporary account opened and closed in the same transaction).

## Project layout

```
src/app/                 pages: / (landing), /setup, /register, /sales, /pay
src/app/api/pay          Solana Pay transaction request (GET label, POST transaction)
src/app/api/options      which of a wallet's tokens can pay, and at what cost
src/app/api/status       has the payment for this reference landed?
src/app/api/rate         CoinGecko local currency → USDC rate
src/app/api/history      CoinGecko 90-day USDC/local currency history
src/lib/server/          coingecko.ts · jupiter.ts · payment.ts · status.ts · solana.ts
scripts/                 simulate.ts · check-status.ts
```

## Limits and honest notes

- Mainnet only (Jupiter and CoinGecko prices are mainnet). Test with small amounts.
- The customer needs a little SOL (≈0.001–0.003) for the network fee, even when paying with another token.
- Sales history is per device (by design: no backend, no accounts). The chain is the source of truth.
- Crypto payments for goods are restricted in some countries. Check local rules before using Soller in a shop.
