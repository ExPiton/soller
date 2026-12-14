/**
 * Unit tests for Soller's pure logic. Run: npm test
 *
 * Tests describe the CORRECT behaviour. A test marked `todo: "BUG-NN"` is a
 * known bug from the QA report: it runs and reports, but doesn't fail the
 * suite until the bug is fixed (then remove the todo).
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { ParsedTransactionWithMeta } from "@solana/web3.js";

import { formatFiat, formatToken, formatUsdc, shortAddress } from "../src/lib/format";
import { usdcFor } from "../src/lib/use-rate";
import { billParams, checkoutUrl, solanaPayUrl, walletBrowseLinks } from "../src/lib/links";
import { isCurrency, CURRENCIES, USDC_MINT } from "../src/lib/constants";
import { toBaseUnits, fromBaseUnits, UserError } from "../src/lib/server/solana";
import { readBill } from "../src/lib/server/bill";
import { inspect } from "../src/lib/server/status";
import type { Sale, Shop } from "../src/lib/store";
import { PublicKey } from "@solana/web3.js";

const SHOP = "EKjtTyEUPRY4GahnLDRdpbuVvnkUYGBWAD1GrfCy8GBy";
const PAYER = "5CEbueQnq1Ym2uSSx2xXds3jQAqT1BDnkA59RZobSPAG";
const REF = "4JfcmbtvJjAgG4V2gkFUVQKEKUiGo5q9HsuHVnyWCc3X";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

describe("format", () => {
  test("formats local currency with its symbol", () => {
    assert.equal(formatFiat(4500, "ngn"), "₦4,500");
    assert.equal(formatFiat(12.5, "usd"), "$12.50");
    assert.equal(formatFiat(1500, "jpy"), "¥1,500");
  });
  test("keeps cents on amounts of 1,000 and above (BUG-03)", () => {
    assert.equal(formatFiat(1234.56, "usd"), "$1,234.56");
    assert.equal(formatFiat(1000.5, "eur"), "€1,000.50");
    assert.equal(formatFiat(1354.8356, "ngn"), "₦1,354.84");
    assert.equal(formatFiat(1000, "usd"), "$1,000");
    assert.equal(formatFiat(1234.5, "jpy"), "¥1,235", "zero-decimal currencies stay whole");
  });
  test("token amounts are readable at any size", () => {
    assert.equal(formatToken(1_480_000), "1.48M");
    assert.equal(formatToken(25.19), "25.19");
    assert.equal(formatToken(0.0467), "0.0467");
    assert.equal(formatToken(0), "0");
    assert.equal(formatUsdc(3.3), "3.30");
    assert.equal(formatUsdc(0.073251), "0.0733", "small bills keep their digits");
    assert.equal(shortAddress(SHOP), "EKjt…8GBy");
  });
});

describe("usdcFor (local price -> USDC bill)", () => {
  test("converts at the CoinGecko rate, to the micro-USDC", () => {
    assert.equal(usdcFor(4500, 1365.19), "3.296245");
    assert.equal(usdcFor(150, 50.84), "2.950433");
    assert.equal(usdcFor(3, 1), "3.00", "no float noise on exact amounts");
    assert.equal(usdcFor(2.9, 1), "2.90");
  });
  test("rounds up: the shop never receives less than the price", () => {
    for (const [fiat, rate] of [[4500, 1365.19], [100, 1365.19], [7.5, 0.9997], [99999, 50.84], [1, 1354.8356]] as const) {
      assert.ok(Number(usdcFor(fiat, rate)) * rate >= fiat - 1e-9, `${fiat} at ${rate}`);
    }
  });
  test("never bills less than one cent", () => {
    assert.equal(usdcFor(1, 1365), "0.01");
  });
  test("small sales in high-denomination currencies stay within 0.5% of the price (BUG-04)", () => {
    // ₦100 at ₦1,365.19 per USDC is 0.0732 USDC. Rounding to the cent billed 0.07 (₦95.56): the shop lost 4.4%.
    const rate = 1365.19;
    const billed = Number(usdcFor(100, rate)) * rate;
    assert.ok(Math.abs(billed - 100) / 100 < 0.005, `billed ₦${billed.toFixed(2)} for a ₦100 sale`);
  });
  test("bills are valid payment-link amounts", () => {
    for (const s of [usdcFor(4500, 1365.19), usdcFor(3, 1), usdcFor(100, 1365.19)]) {
      assert.doesNotThrow(() => toBaseUnits(s, 6), s);
    }
  });
});

describe("toBaseUnits (decimal string -> integer units)", () => {
  test("converts exactly", () => {
    assert.equal(toBaseUnits("1", 6), 1_000_000n);
    assert.equal(toBaseUnits("3.30", 6), 3_300_000n);
    assert.equal(toBaseUnits("0.000001", 6), 1n);
    assert.equal(toBaseUnits("0", 6), 0n);
  });
  test("rounds up extra precision so the shop is never short", () => {
    assert.equal(toBaseUnits("1.0000001", 6), 1_000_001n);
    assert.equal(toBaseUnits("1.0000000", 6), 1_000_000n);
  });
  test("rejects anything that isn't a plain positive decimal", () => {
    for (const bad of ["abc", "1e3", "-1", " 1", "1.", ".5", "1,5", ""]) {
      assert.throws(() => toBaseUnits(bad, 6), UserError, `accepted ${JSON.stringify(bad)}`);
    }
  });
  test("fromBaseUnits is the inverse", () => {
    assert.equal(fromBaseUnits(3_300_000n, 6), 3.3);
  });
});

describe("readBill (payment link validation)", () => {
  const ok = { recipient: SHOP, amount: "3.30", reference: REF, label: "Café Lumen", fiat: "ngn", fiatAmount: "4500", exp: "1796309365" };
  const q = (o: Record<string, string>) => new URLSearchParams(o);

  test("reads a complete bill", () => {
    const b = readBill(q(ok), { requireReference: true });
    assert.equal(b.merchant.toBase58(), SHOP);
    assert.equal(b.usdcRaw, 3_300_000n);
    assert.equal(b.reference?.toBase58(), REF);
    assert.equal(b.label, "Café Lumen");
    assert.equal(b.expiresAt, 1796309365000);
  });
  test("rejects bad links with a readable error", () => {
    const cases: Array<[string, Record<string, string>]> = [
      ["missing shop", { ...ok, recipient: "" }],
      ["bad shop", { ...ok, recipient: "not-a-key" }],
      ["zero amount", { ...ok, amount: "0" }],
      ["negative amount", { ...ok, amount: "-5" }],
      ["over 10,000 USDC", { ...ok, amount: "10000.01" }],
      ["bad reference", { ...ok, reference: "xyz" }],
    ];
    for (const [name, params] of cases) {
      assert.throws(() => readBill(q(params), { requireReference: true }), UserError, name);
    }
    const { reference: _ref, ...noRef } = ok;
    void _ref;
    assert.throws(() => readBill(q(noRef), { requireReference: true }), UserError, "missing reference");
    assert.doesNotThrow(() => readBill(q(noRef), { requireReference: false }));
  });
  test("caps the label shown in wallets", () => {
    const b = readBill(q({ ...ok, label: "x".repeat(200) }), { requireReference: true });
    assert.equal(b.label.length, 60);
  });
});

describe("links", () => {
  const shop: Shop = { name: "Café Lumen", wallet: SHOP, currency: "ngn" };
  const sale: Sale = {
    id: "abc123", reference: REF, createdAt: 0, expiresAt: 1_796_309_365_000, currency: "ngn",
    fiatAmount: 4500, usdc: "3.30", rate: 1365.19, status: "pending",
  };
  test("a bill carries everything the server needs", () => {
    const p = billParams(shop, sale);
    assert.deepEqual(Object.fromEntries(p), {
      recipient: SHOP, amount: "3.30", reference: REF, label: "Café Lumen", fiat: "ngn", fiatAmount: "4500", exp: "1796309365",
    });
  });
  test("Solana Pay URL is solana: + the URL-encoded transaction request link", () => {
    const p = billParams(shop, sale);
    const url = solanaPayUrl("https://soller.example", p);
    assert.ok(url.startsWith("solana:https%3A%2F%2Fsoller.example%2Fapi%2Fpay%3F"));
    assert.equal(decodeURIComponent(url.slice("solana:".length)), `https://soller.example/api/pay?${p}`);
    assert.equal(checkoutUrl("https://soller.example", p), `https://soller.example/pay?${p}`);
  });
  test("wallet deep links encode the page URL", () => {
    const [phantom] = walletBrowseLinks("https://soller.example/pay?a=1&b=2", "https://soller.example");
    assert.equal(phantom.href, "https://phantom.app/ul/browse/https%3A%2F%2Fsoller.example%2Fpay%3Fa%3D1%26b%3D2?ref=https%3A%2F%2Fsoller.example");
  });
});

describe("currencies", () => {
  test("22 currencies, all recognised", () => {
    assert.equal(CURRENCIES.length, 22);
    for (const c of CURRENCIES) assert.ok(isCurrency(c.code));
    assert.ok(!isCurrency("btc"));
    assert.ok(!isCurrency(null));
  });
});

// ---- payment detection on synthetic transactions -------------------------

type Bal = { accountIndex: number; mint: string; owner: string; amount: string; decimals: number };
function fakeTx(opts: { pre: Bal[]; post: Bal[]; lamportsPre: number; lamportsPost: number; fee?: number }) {
  const bal = (b: Bal) => ({
    accountIndex: b.accountIndex, mint: b.mint, owner: b.owner,
    uiTokenAmount: { amount: b.amount, decimals: b.decimals, uiAmount: null, uiAmountString: "" },
  });
  return {
    blockTime: 1_796_300_000,
    meta: {
      err: null, fee: opts.fee ?? 10_000,
      preBalances: [opts.lamportsPre], postBalances: [opts.lamportsPost],
      preTokenBalances: opts.pre.map(bal), postTokenBalances: opts.post.map(bal),
    },
    transaction: { message: { accountKeys: [{ pubkey: new PublicKey(PAYER) }] } },
  } as unknown as ParsedTransactionWithMeta;
}

describe("payment detection (inspect)", () => {
  // Token metadata lookups go to CoinGecko: answer them locally.
  const realFetch = globalThis.fetch;
  test.before(() => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ data: [{ attributes: { address: BONK, name: "Bonk", symbol: "Bonk", decimals: 5, image_url: null, coingecko_coin_id: "bonk", price_usd: "0.000002", total_reserve_in_usd: "1000000" } }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      )) as typeof fetch;
  });
  test.after(() => {
    globalThis.fetch = realFetch;
  });

  const shop = new PublicKey(SHOP);

  test("direct USDC payment is recognised", async () => {
    const tx = fakeTx({
      pre: [{ accountIndex: 1, mint: USDC_MINT, owner: PAYER, amount: "10000000", decimals: 6 }],
      post: [
        { accountIndex: 1, mint: USDC_MINT, owner: PAYER, amount: "6700000", decimals: 6 },
        { accountIndex: 2, mint: USDC_MINT, owner: SHOP, amount: "3300000", decimals: 6 },
      ],
      lamportsPre: 1_000_000_000, lamportsPost: 1_000_000_000 - 10_000,
    });
    const r = await inspect(tx, "sig", shop, 3_300_000n);
    assert.equal(r?.status, "paid");
    assert.equal(r?.receivedUsdc, 3.3);
    assert.equal(r?.paidWith.symbol, "USDC");
  });

  test("an underpayment is not a payment", async () => {
    const tx = fakeTx({
      pre: [],
      post: [{ accountIndex: 2, mint: USDC_MINT, owner: SHOP, amount: "3290000", decimals: 6 }],
      lamportsPre: 1e9, lamportsPost: 1e9,
    });
    assert.equal(await inspect(tx, "sig", shop, 3_300_000n), null);
  });

  test("swap from BONK reports BONK as the token spent", async () => {
    const tx = fakeTx({
      pre: [{ accountIndex: 1, mint: BONK, owner: PAYER, amount: "500000000000", decimals: 5 }],
      post: [
        { accountIndex: 1, mint: BONK, owner: PAYER, amount: "338000000000", decimals: 5 },
        { accountIndex: 2, mint: USDC_MINT, owner: SHOP, amount: "3300000", decimals: 6 },
      ],
      lamportsPre: 1e9, lamportsPost: 1e9 - 10_000,
    });
    const r = await inspect(tx, "sig", shop, 3_300_000n);
    assert.equal(r?.paidWith.symbol, "Bonk");
    assert.equal(r?.paidWith.amount, 1_620_000);
  });

  test("swap from SOL reports the SOL spent, not the shop's one-time account deposit (BUG-09)", async () => {
    // 0.05 SOL swapped + 0.00203928 SOL rent to open the shop's USDC account (first sale only).
    const swapped = 50_000_000, rent = 2_039_280, fee = 10_000;
    const tx = fakeTx({
      pre: [],
      post: [{ accountIndex: 2, mint: USDC_MINT, owner: SHOP, amount: "3300000", decimals: 6 }],
      lamportsPre: 1e9, lamportsPost: 1e9 - swapped - rent - fee, fee,
    });
    const r = await inspect(tx, "sig", shop, 3_300_000n);
    assert.equal(r?.paidWith.symbol, "SOL");
    assert.ok(Math.abs((r?.paidWith.amount ?? 0) - 0.05) < 0.0001, `reported ${r?.paidWith.amount} SOL`);
  });
});

describe("explainError (what people read when something upstream breaks)", () => {
  test("names the failing service instead of a generic error (BUG-10)", async () => {
    const { explainError } = await import("../src/lib/server/errors");
    const { CoinGeckoError } = await import("../src/lib/server/coingecko");
    const { JupiterError } = await import("../src/lib/server/jupiter");

    const user = explainError(new UserError("That token isn't in your wallet."));
    assert.deepEqual([user.status, user.message, user.log], [400, "That token isn't in your wallet.", null]);

    const cg = explainError(new CoinGeckoError("CoinGecko unreachable for /simple/price: TimeoutError"));
    assert.equal(cg.status, 503);
    assert.match(cg.message, /CoinGecko/);

    const jup = explainError(new JupiterError("Jupiter unreachable: TimeoutError"));
    assert.equal(jup.status, 503);
    assert.match(jup.message, /swap price/);

    const rpc = new Error("failed to get balance of account X: TypeError: fetch failed");
    assert.match(explainError(rpc).message, /Solana network is busy/);
    const timeout = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    assert.equal(explainError(timeout).status, 503);

    const bug = explainError(new TypeError("Cannot read properties of undefined"));
    assert.equal(bug.status, 502);
    assert.match(bug.message, /Something went wrong/);
    assert.ok(bug.log && bug.log.length <= 300, "one short log line");
  });
});

describe("payment detection: underpayments", () => {
  test("a payment smaller than the bill is not marked paid (BUG-12 relies on this)", async () => {
    const shop = new PublicKey(SHOP);
    const tx = fakeTx({
      pre: [{ accountIndex: 2, mint: USDC_MINT, owner: SHOP, amount: "1000000", decimals: 6 }],
      post: [{ accountIndex: 2, mint: USDC_MINT, owner: SHOP, amount: "1500000", decimals: 6 }],
      lamportsPre: 1e9, lamportsPost: 1e9 - 10_000,
    });
    assert.equal(await inspect(tx, "sig", shop, 3_300_000n), null, "0.50 of 3.30 USDC is not a payment");
    assert.equal((await inspect(tx, "sig", shop, 500_000n))?.receivedUsdc, 0.5, "existing balance is not counted");
  });
});
