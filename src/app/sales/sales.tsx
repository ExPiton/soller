"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ButtonLink, Card, CoinGeckoCredit, MerchantNav } from "@/components/ui";
import { formatFiat, formatToken, formatUsdc } from "@/lib/format";
import { billParams, explorerTx } from "@/lib/links";
import { getSales, updateSale, useSales, useShop, type Sale, type Shop } from "@/lib/store";
import { useRate } from "@/lib/use-rate";

type History = { prices: Array<[number, number]>; rate: number; localChangePct: number };

export function Sales() {
  const shop = useShop();
  const sales = useSales();
  const router = useRouter();
  useEffect(() => {
    if (shop === null) router.replace("/setup");
  }, [shop, router]);
  if (!shop || !sales) return null;
  return <SalesFor shop={shop} sales={sales} />;
}

function SalesFor({ shop, sales }: { shop: Shop; sales: Sale[] }) {
  const { rate } = useRate(shop.currency);
  const [history, setHistory] = useState<{ key: string; data: History } | null>(null);
  const hist = history?.key === shop.currency ? history.data : null;

  useEffect(() => {
    let alive = true;
    fetch(`/api/history?fiat=${shop.currency}&days=90`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && d && setHistory({ key: shop.currency, data: d }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [shop.currency]);

  // Re-check sales the register stopped watching (tab closed mid-payment, etc.).
  useEffect(() => {
    const stale = getSales().filter((s) => s.status === "pending");
    let alive = true;
    (async () => {
      for (const s of stale) {
        try {
          const r = await fetch(`/api/status?${billParams(shop, s)}`);
          const body = await r.json();
          if (!alive) return;
          if (body.status === "paid") {
            updateSale(s.id, {
              status: "paid",
              signature: body.signature,
              payer: body.payer,
              paidAt: (body.blockTime ?? Math.floor(Date.now() / 1000)) * 1000,
              paidWith: body.paidWith,
            });
          } else if (Date.now() > s.expiresAt + 120_000) {
            updateSale(s.id, { status: "expired" });
          }
        } catch {}
      }
    })();
    return () => {
      alive = false;
    };
  }, [shop]);

  const paid = useMemo(() => sales.filter((s) => s.status === "paid"), [sales]);
  const local = paid.filter((s) => s.currency === shop.currency);
  const totalUsdc = paid.reduce((a, s) => a + Number(s.usdc), 0);
  const valueThen = local.reduce((a, s) => a + s.fiatAmount, 0);
  const valueNow = rate ? local.reduce((a, s) => a + Number(s.usdc) * rate.rate, 0) : null;
  const shield = valueNow !== null ? valueNow - valueThen : null;

  return (
    <div className="flex flex-1 flex-col">
      <MerchantNav shopName={shop.name} active="sales" />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="display text-3xl font-bold">Sales</h1>
            <p className="mt-1 text-sm text-muted">Every sale is verified on Solana. Your USDC is in your own wallet.</p>
          </div>
          {paid.length > 0 && (
            <button
              className="text-sm text-muted underline-offset-2 hover:text-ink hover:underline"
              onClick={() => downloadCsv(sales)}
            >
              Export CSV
            </button>
          )}
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <Stat label="Paid sales" value={String(paid.length)} />
          <Stat label="USDC received" value={formatUsdc(totalUsdc)} />
          <Stat
            label={`Worth today in ${shop.currency.toUpperCase()}`}
            value={valueNow !== null ? formatFiat(valueNow, shop.currency) : "…"}
            hint={local.length ? `Rung up as ${formatFiat(valueThen, shop.currency)}` : undefined}
          />
        </div>

        {shop.currency === "usd" ? (
          <Card className="mt-4 p-5 sm:p-6">
            <h2 className="label">Currency shield</h2>
            <p className="mt-3 text-sm text-muted">
              You price in US dollars, so there&apos;s no local-currency risk to shield. Every sale settles in USDC, a dollar
              stablecoin.
            </p>
            {/* "Worth today" above still uses CoinGecko's USDC price, so the credit stays. */}
            <CoinGeckoCredit className="mt-3" />
          </Card>
        ) : (
        <Card className="mt-4 overflow-hidden">
          <div className="grid gap-6 p-5 sm:p-6 md:grid-cols-[minmax(0,18rem)_1fr]">
            <div>
              <h2 className="label">Currency shield</h2>
              {hist ? (
                <p className="mt-3 text-lg leading-snug">
                  {hist.localChangePct < -0.05 ? (
                    <>
                      The {shop.currency.toUpperCase()} lost{" "}
                      <span className="font-semibold text-danger tnum">{Math.abs(hist.localChangePct).toFixed(1)}%</span> against the
                      dollar in 90 days.
                    </>
                  ) : hist.localChangePct > 0.05 ? (
                    <>
                      The {shop.currency.toUpperCase()} gained{" "}
                      <span className="font-semibold tnum">{hist.localChangePct.toFixed(1)}%</span> against the dollar in 90 days.
                    </>
                  ) : (
                    <>The {shop.currency.toUpperCase()} held steady against the dollar over 90 days.</>
                  )}
                </p>
              ) : (
                <div className="mt-3 h-14 animate-pulse rounded-xl bg-sunk" />
              )}
              <p className="mt-3 text-sm text-muted">
                {shield !== null && local.length > 0 ? (
                  shield >= 0 ? (
                    <>
                      Because you were paid in USDC, your sales are worth{" "}
                      <span className="font-semibold text-ok tnum">+{formatFiat(shield, shop.currency)}</span> more today than if
                      you&apos;d been paid in cash.
                    </>
                  ) : (
                    <>
                      Your USDC sales are worth <span className="font-semibold tnum">{formatFiat(Math.abs(shield), shop.currency)}</span>{" "}
                      less in {shop.currency.toUpperCase()} today than when rung up.
                    </>
                  )
                ) : (
                  <>Every sale is settled in USDC, so its value tracks the dollar, not your local currency.</>
                )}
              </p>
            </div>
            <div>
              {hist && hist.prices.length > 1 ? (
                <RateChart prices={hist.prices} currency={shop.currency} />
              ) : (
                <div className="h-40 animate-pulse rounded-2xl bg-sunk" />
              )}
            </div>
          </div>
          <div className="border-t border-line px-5 py-3 sm:px-6">
            <CoinGeckoCredit />
          </div>
        </Card>
        )}

        <h2 className="label mt-10 block">History</h2>
        {sales.length === 0 ? (
          <Card className="mt-3 flex flex-col items-center gap-4 p-10 text-center">
            <p className="text-sm text-muted">No sales yet. Ring up your first one.</p>
            <ButtonLink href="/register">Open register</ButtonLink>
          </Card>
        ) : (
          <Card className="mt-3 divide-y divide-line">
            {sales.slice(0, 100).map((s) => (
              <SaleRow key={s.id} s={s} />
            ))}
          </Card>
        )}
      </main>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="p-5">
      <div className="label">{label}</div>
      <div className="display mt-1.5 text-3xl font-bold tnum">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted tnum">{hint}</div>}
    </Card>
  );
}

const STATUS: Record<Sale["status"], { label: string; cls: string }> = {
  paid: { label: "Paid", cls: "bg-ok-soft text-ok" },
  pending: { label: "Waiting", cls: "bg-warn-soft text-warn" },
  expired: { label: "Unpaid", cls: "bg-sunk text-muted" },
  cancelled: { label: "Cancelled", cls: "bg-sunk text-muted" },
};

function SaleRow({ s }: { s: Sale }) {
  const st = STATUS[s.status];
  const when = new Date(s.paidAt ?? s.createdAt);
  return (
    <div className="flex items-center gap-4 px-5 py-4 text-sm">
      <div className="w-20 shrink-0 text-xs text-muted tnum">
        {when.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
        <br />
        {when.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-medium tnum">{formatFiat(s.fiatAmount, s.currency)}</div>
        <div className="truncate text-xs text-muted tnum">
          {formatUsdc(Number(s.usdc))} USDC
          {s.paidWith && s.paidWith.symbol !== "USDC" && <> · paid with ≈ {formatToken(s.paidWith.amount)} {s.paidWith.symbol}</>}
        </div>
      </div>
      <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${st.cls}`}>{st.label}</span>
      {s.signature ? (
        <a
          href={explorerTx(s.signature)}
          target="_blank"
          rel="noopener noreferrer"
          className="hidden text-xs text-muted hover:text-ink sm:inline"
          aria-label="View on Solscan"
        >
          Solscan ↗
        </a>
      ) : (
        <span className="hidden w-[4.2rem] sm:inline" />
      )}
    </div>
  );
}

function RateChart({ prices, currency }: { prices: Array<[number, number]>; currency: string }) {
  const W = 600;
  const H = 160;
  const pad = 6;
  const ys = prices.map((p) => p[1]);
  const min = Math.min(...ys);
  const max = Math.max(...ys);
  const span = max - min || max * 0.01 || 1;
  const pts = prices.map((p, i) => {
    const x = (i / (prices.length - 1)) * W;
    const y = pad + (1 - (p[1] - min) / span) * (H - pad * 2);
    return [x, y] as const;
  });
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${line} L${W},${H} L0,${H} Z`;
  const first = prices[0];
  const last = prices[prices.length - 1];
  const fmtDate = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });

  return (
    <figure>
      <figcaption className="flex items-baseline justify-between text-xs text-muted tnum">
        <span>1 USDC in {currency.toUpperCase()}</span>
        <span>
          {formatFiat(first[1], currency)} → <span className="font-medium text-ink">{formatFiat(last[1], currency)}</span>
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-2 h-40 w-full" role="img" aria-label={`Price of 1 USDC in ${currency.toUpperCase()} over 90 days`}>
        <defs>
          <linearGradient id="soller-area" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--brand)" stopOpacity="0.22" />
            <stop offset="1" stopColor="var(--brand)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#soller-area)" />
        <path d={line} fill="none" stroke="var(--brand)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <div className="mt-1 flex justify-between text-[11px] text-faint tnum">
        <span>{fmtDate(first[0])}</span>
        <span>{fmtDate(last[0])}</span>
      </div>
    </figure>
  );
}

function downloadCsv(sales: Sale[]) {
  const rows = [
    ["date", "status", "currency", "amount", "usdc", "rate", "paid_with", "paid_with_amount", "payer", "signature"],
    ...sales.map((s) => [
      new Date(s.paidAt ?? s.createdAt).toISOString(),
      s.status,
      s.currency.toUpperCase(),
      String(s.fiatAmount),
      s.usdc,
      String(s.rate),
      s.paidWith?.symbol ?? "",
      s.paidWith ? String(s.paidWith.amount) : "",
      s.payer ?? "",
      s.signature ?? "",
    ]),
  ];
  const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `soller-sales-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
