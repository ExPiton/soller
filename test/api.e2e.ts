/**
 * End-to-end API tests against a running Soller server (mainnet data).
 *   npm run dev            # in one terminal
 *   npm run test:api       # SOLLER_URL defaults to http://localhost:3000
 *
 * Read-only: builds transactions but never signs or sends anything.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { Keypair, VersionedTransaction } from "@solana/web3.js";

const BASE = process.env.SOLLER_URL ?? "http://localhost:3000";
const SHOP = "EKjtTyEUPRY4GahnLDRdpbuVvnkUYGBWAD1GrfCy8GBy"; // fresh wallet: no USDC account
const PAYER = "4jHcKHTfb7XN6HaFTczERYRi7HRcHFaRT9ncgbJm8dZY"; // public wallet holding SOL
const fresh = () => Keypair.generate().publicKey.toBase58();
const future = () => String(Math.floor(Date.now() / 1000) + 300);

async function get(path: string) {
  const t = Date.now();
  const r = await fetch(BASE + path);
  const body = await r.json().catch(() => null);
  return { status: r.status, body, headers: r.headers, ms: Date.now() - t };
}
async function post(path: string, body: unknown, raw = false) {
  const t = Date.now();
  const r = await fetch(BASE + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: raw ? (body as string) : JSON.stringify(body),
  });
  return { status: r.status, body: await r.json().catch(() => null), headers: r.headers, ms: Date.now() - t };
}
const bill = (o: Record<string, string> = {}) =>
  new URLSearchParams({ recipient: SHOP, amount: "1.00", reference: fresh(), label: "QA Shop", exp: future(), ...o });

describe("GET /api/rate", () => {
  test("live CoinGecko rate", async () => {
    const r = await get("/api/rate?fiat=ngn");
    assert.equal(r.status, 200);
    assert.ok(r.body.rate > 100, `rate ${r.body.rate}`);
    assert.equal(r.body.source, "CoinGecko");
    assert.equal(r.headers.get("cache-control"), "no-store");
  });
  test("accepts upper-case codes", async () => assert.equal((await get("/api/rate?fiat=NGN")).status, 200));
  test("rejects unknown or missing currency", async () => {
    for (const q of ["?fiat=xyz", "?fiat=btc", ""]) {
      const r = await get("/api/rate" + q);
      assert.equal(r.status, 400, q);
      assert.equal(r.body.error, "Unsupported currency.");
    }
  });
  test("is cached: 10 parallel calls finish fast", async () => {
    // One server shares its cache; serverless hosts (Vercel) may spread the
    // calls over cold instances with separate caches, so allow more time there.
    const limit = new URL(BASE).hostname === "localhost" ? 3000 : 15000;
    const t = Date.now();
    const rs = await Promise.all(Array.from({ length: 10 }, () => get("/api/rate?fiat=eur")));
    assert.ok(rs.every((r) => r.status === 200));
    assert.ok(Date.now() - t < limit, `${Date.now() - t}ms`);
  });
});

describe("GET /api/history", () => {
  test("90 daily points and a % change", async () => {
    const r = await get("/api/history?fiat=try&days=90");
    assert.equal(r.status, 200);
    assert.ok(r.body.prices.length >= 89, `${r.body.prices.length} points`);
    assert.equal(typeof r.body.localChangePct, "number");
  });
  test("clamps days to 7..365", async () => {
    assert.equal((await get("/api/history?fiat=usd&days=5000")).body.days, 365);
    assert.equal((await get("/api/history?fiat=usd&days=1")).body.days, 7);
    assert.equal((await get("/api/history?fiat=usd&days=abc")).body.days, 90);
  });
  test("rejects unknown currency", async () => assert.equal((await get("/api/history?fiat=zzz")).status, 400));
});

describe("GET /api/shop-check", () => {
  test("reports whether the wallet can receive USDC", async () => {
    const r = await get(`/api/shop-check?wallet=${SHOP}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.usdcAccount, false);
    assert.equal((await get(`/api/shop-check?wallet=${PAYER}`)).body.usdcAccount, false);
  });
  test("rejects bad input", async () => {
    assert.equal((await get("/api/shop-check?wallet=nope")).status, 400);
    assert.equal((await get("/api/shop-check")).status, 400);
  });
});

describe("Solana Pay transaction request: GET/OPTIONS /api/pay", () => {
  test("label and https icon for wallets, with CORS", async () => {
    const r = await get("/api/pay?label=Caf%C3%A9%20Lumen");
    assert.equal(r.status, 200);
    assert.equal(r.body.label, "Café Lumen");
    // http on localhost, https on any public host (wallets want https icons)
    const { hostname, host } = new URL(BASE);
    const expected = hostname === "localhost" ? `http://${host}/icon.svg` : `https://${host}/icon.svg`;
    assert.equal(r.body.icon, expected);
    assert.equal(r.headers.get("access-control-allow-origin"), "*");
  });
  test("default and capped label", async () => {
    assert.equal((await get("/api/pay")).body.label, "Soller");
    assert.equal((await get(`/api/pay?label=${"x".repeat(100)}`)).body.label.length, 60);
  });
  test("CORS preflight", async () => {
    const r = await fetch(BASE + "/api/pay", { method: "OPTIONS" });
    assert.equal(r.status, 204);
    assert.match(r.headers.get("access-control-allow-methods") ?? "", /POST/);
  });
});

describe("POST /api/pay: refusals are clear and safe", () => {
  const cases: Array<[string, () => Promise<{ status: number; body: { error?: string } }>, RegExp]> = [
    ["no body", () => post(`/api/pay?${bill()}`, "", true), /Missing wallet account/],
    ["broken JSON", () => post(`/api/pay?${bill()}`, "{oops", true), /Missing wallet account/],
    ["bad account", () => post(`/api/pay?${bill()}`, { account: "nope" }), /not a valid Solana address/],
    ["shop pays itself", () => post(`/api/pay?${bill()}`, { account: SHOP }), /can't pay itself/],
    ["expired price", () => post(`/api/pay?${bill({ exp: String(Math.floor(Date.now() / 1000) - 600) })}`, { account: PAYER }), /expired/],
    ["zero amount", () => post(`/api/pay?${bill({ amount: "0" })}`, { account: PAYER }), /above zero/],
    ["too large", () => post(`/api/pay?${bill({ amount: "20000" })}`, { account: PAYER }), /10,000 USDC/],
    ["missing reference", () => post(`/api/pay?${new URLSearchParams({ recipient: SHOP, amount: "1" })}`, { account: PAYER }), /reference/],
    ["token not held", () => post(`/api/pay?${bill({ token: fresh() })}`, { account: PAYER }), /isn't in your wallet/],
    ["token not an address", () => post(`/api/pay?${bill({ token: "abc" })}`, { account: PAYER }), /token is not a valid Solana address/],
    ["empty wallet", () => post(`/api/pay?${bill()}`, { account: fresh() }), /no tokens that can pay/],
  ];
  for (const [name, run, expect] of cases) {
    test(name, async () => {
      const r = await run();
      assert.equal(r.status, 400, `${name}: ${JSON.stringify(r.body)}`);
      assert.match(r.body.error ?? "", expect);
    });
  }
});

describe("POST /api/pay: builds a real transaction", () => {
  test("SOL holder gets a signable v0 transaction and a human message", async () => {
    const r = await post(`/api/pay?${bill({ fiat: "ngn", fiatAmount: "1365" })}`, { account: PAYER });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.message, /^Pay ₦1,365 to QA Shop \(EKjt…8GBy\) with ≈[\d.]+ SOL \(swapped to USDC\)$/);
    const tx = VersionedTransaction.deserialize(Buffer.from(r.body.transaction, "base64"));
    assert.equal(tx.version, 0);
    assert.equal(tx.message.staticAccountKeys[0].toBase58(), PAYER, "customer pays the fee");
    assert.ok(tx.serialize().length <= 1232);
    assert.equal(tx.signatures.length, 1);
    assert.ok(tx.signatures[0].every((b) => b === 0), "unsigned");
    console.log(`    POST /api/pay took ${r.ms}ms`);
  });
  test("wallet answer time stays under 10 s (wallets time out)", async () => {
    const r = await post(`/api/pay?${bill()}`, { account: PAYER });
    assert.equal(r.status, 200);
    assert.ok(r.ms < 10_000, `${r.ms}ms`);
  });
});

describe("GET /api/options", () => {
  test("lists tokens with plain-language reasons", async () => {
    const r = await get(`/api/options?${bill()}&account=${PAYER}`);
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.body.options));
    for (const o of r.body.options) {
      assert.ok(["ok", "warn", "blocked"].includes(o.status));
      assert.equal(typeof o.reason, "string");
      assert.equal(o.holding, undefined, "internal fields stripped");
      assert.equal(o.quote, undefined, "internal fields stripped");
    }
    assert.equal(r.body.merchantNeedsUsdcAccount, true);
    assert.equal(typeof r.body.partial, "boolean");
    console.log(`    GET /api/options took ${r.ms}ms (${r.body.options.length} options, ${r.body.unpricedCount} unpriced)`);
  });
  test("rejects a bad account", async () => assert.equal((await get(`/api/options?${bill()}&account=x`)).status, 400));
});

describe("GET /api/status", () => {
  test("unknown reference is pending", async () => {
    const r = await get(`/api/status?${bill()}`);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { status: "pending" });
  });
  test("missing reference is refused", async () => {
    assert.equal((await get(`/api/status?recipient=${SHOP}&amount=1`)).status, 400);
  });
});

describe("secrets", () => {
  test("no API key in any response or browser bundle", async () => {
    // CHECK_SECRET: comma-separated secrets to search for (API keys); never printed.
    const keys = (process.env.CHECK_SECRET ?? "").split(",").map((k) => k.trim()).filter(Boolean);
    if (!keys.length) return;
    for (const p of ["/", "/register", "/pay", "/sales", "/setup", "/api/rate?fiat=usd", "/api/pay"]) {
      const text = await (await fetch(BASE + p)).text();
      for (const [i, key] of keys.entries()) assert.ok(!text.includes(key), `secret #${i + 1} leaked in ${p}`);
    }
  });
});

describe("pages", () => {
  test("security headers on every page (BUG-18)", async () => {
    for (const p of ["/", "/register", "/pay"]) {
      const r = await fetch(BASE + p);
      assert.equal(r.headers.get("content-security-policy"), "frame-ancestors 'none'", p);
      assert.equal(r.headers.get("x-content-type-options"), "nosniff", p);
    }
  });
  test("branded 404 (BUG-21)", async () => {
    const r = await fetch(BASE + "/no-such-page");
    assert.equal(r.status, 404);
    assert.match(await r.text(), /Not found/);
  });
  test("social card image (BUG-21)", async () => {
    const r = await fetch(BASE + "/opengraph-image");
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("content-type"), "image/png");
    const html = await (await fetch(BASE + "/")).text();
    assert.match(html, /property="og:image"/);
  });
  test("CoinGecko attribution follows the guide (BUG-06)", async () => {
    const html = await (await fetch(BASE + "/register")).text();
    assert.ok(!html.includes("8DC63F"), "no redrawn CoinGecko logo");
    const landing = await (await fetch(BASE + "/")).text();
    assert.match(landing, /Powered by CoinGecko API/);
    assert.match(landing, /coingecko\.com\/en\/api\?utm_source=soller&amp;utm_medium=referral/);
  });
});
