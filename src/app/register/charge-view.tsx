"use client";

import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { Button, CoinGeckoCredit, Label, Line, PaidStamp, Perf, Receipt } from "@/components/ui";
import { formatFiat, formatToken, formatUsdc, shortAddress } from "@/lib/format";
import { billParams, checkoutUrl, explorerTx, solanaPayUrl } from "@/lib/links";
import { updateSale, type Sale, type Shop } from "@/lib/store";

type Paid = {
  status: "paid";
  signature: string;
  payer: string;
  receivedUsdc: number;
  blockTime: number | null;
  paidWith: { mint: string; symbol: string; amount: number };
};

export function ChargeView({
  shop,
  sale,
  onDone,
  onRequote,
}: {
  shop: Shop;
  sale: Sale;
  onDone: () => void;
  onRequote: (old: Sale) => void;
}) {
  // Only ever rendered in the browser (the register waits for the local store).
  const origin = window.location.origin;
  const [qr, setQr] = useState<string | null>(null);
  const [paid, setPaid] = useState<Paid | null>(null);
  const [short, setShort] = useState<{ signature: string; receivedUsdc: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);

  const params = useMemo(() => billParams(shop, sale), [shop, sale]);
  const payUrl = solanaPayUrl(origin, params);
  const webUrl = checkoutUrl(origin, params);
  const isLocal = /localhost|127\.0\.0\.1|\[::1\]/.test(origin);

  useEffect(() => {
    QRCode.toDataURL(payUrl, {
      margin: 1,
      width: 720,
      errorCorrectionLevel: "M",
      color: { dark: "#1a1611", light: "#fffcf5" },
    }).then(setQr);
  }, [payUrl]);

  const secondsLeft = Math.max(0, Math.ceil((sale.expiresAt - now) / 1000));
  // Keep listening a while after the timer ends: a payment signed at the last second can still land.
  const listening = !paid && now < sale.expiresAt + 90_000;

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!listening) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const res = await fetch(`/api/status?${params}`);
        const body = await res.json();
        if (!alive) return;
        if (body.status === "paid") {
          setPaid(body as Paid);
          updateSale(sale.id, {
            status: "paid",
            signature: body.signature,
            payer: body.payer,
            paidAt: (body.blockTime ?? Math.floor(Date.now() / 1000)) * 1000,
            paidWith: body.paidWith,
          });
          return;
        }
        // Money arrived for this sale but less than the bill: tell the cashier, keep listening for the rest.
        if (body.status === "underpaid") setShort({ signature: body.signature, receivedUsdc: body.receivedUsdc });
      } catch {
        // network blip: keep polling
      }
      if (alive) timer = setTimeout(poll, 2500);
    };
    poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [listening, params, sale.id]);

  if (paid) return <PaidView shop={shop} sale={sale} paid={paid} onDone={onDone} />;

  const expired = secondsLeft === 0;
  const mm = String(Math.floor(secondsLeft / 60));
  const ss = String(secondsLeft % 60).padStart(2, "0");

  return (
    <main className="mx-auto grid w-full max-w-4xl flex-1 items-start gap-6 px-4 py-6 sm:py-10 md:grid-cols-[1fr_minmax(0,22rem)]">
      <Receipt inner="flex flex-col items-center px-5 pb-8 pt-6 sm:px-8">
        <div className="flex w-full items-center justify-between">
          <Label>Scan to pay</Label>
          <Label>Solana Pay</Label>
        </div>
        <div className="relative mt-4 w-full max-w-sm">
          <div className={`aspect-square w-full transition ${expired ? "opacity-15 blur-[2px]" : ""}`}>
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qr} alt="Solana Pay QR code for this sale" className="print-in size-full rounded-lg" />
            ) : (
              <div className="size-full animate-pulse rounded-xl bg-sunk" />
            )}
          </div>
          {expired && (
            <div className="absolute inset-0 grid place-items-center">
              <Button
                onClick={() => {
                  updateSale(sale.id, { status: "expired" });
                  onRequote(sale);
                }}
              >
                Price expired · Refresh
              </Button>
            </div>
          )}
        </div>
        <p className="mt-5 text-center text-sm text-muted">
          Open <span className="text-ink">Phantom</span>, <span className="text-ink">Solflare</span> or any Solana wallet and
          scan.
          <br />
          Pay with whatever token you hold.
        </p>
      </Receipt>

      <div className="flex flex-col gap-4">
        <Receipt inner="px-6 pb-7 pt-6">
          <div className="flex items-center justify-between">
            <Label>{shop.name}</Label>
            <Label>#{sale.id.slice(0, 6)}</Label>
          </div>
          <Label className="mt-6 block">Total</Label>
          <div className="display mt-1 text-[44px] font-bold leading-none tnum">{formatFiat(sale.fiatAmount, sale.currency)}</div>
          <Perf className="my-5" />
          <div className="space-y-1.5">
            <Line label="You receive" value={`${formatUsdc(Number(sale.usdc))} USDC`} strong />
            <Line label="Rate locked" value={`1 USDC = ${formatFiat(sale.rate, sale.currency)}`} />
            <Line label="Network fee" value="≈ $0.001 · customer" />
          </div>
          <Perf className="my-5" />
          <div className="flex items-center gap-2.5 text-sm" role="status">
            {expired ? (
              <span className="text-muted">Quote expired. Still listening for a moment…</span>
            ) : (
              <>
                <span className="pulse-dot size-2.5 rounded-full bg-brand" aria-hidden />
                <span className="flex-1 font-medium">Waiting for payment</span>
                <span className="font-mono text-muted tnum" aria-label="Time left on this price">
                  {mm}:{ss}
                </span>
              </>
            )}
          </div>
          {short && (
            <p className="mt-4 rounded-xl bg-warn-soft px-3 py-2.5 text-xs text-warn" role="alert">
              Only {formatUsdc(short.receivedUsdc)} of {formatUsdc(Number(sale.usdc))} USDC arrived for this sale. Don&apos;t
              hand over the goods yet.{" "}
              <a href={explorerTx(short.signature)} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                See transaction ↗
              </a>
            </p>
          )}
        </Receipt>

        <div className="flex gap-2">
          <Button
            variant="secondary"
            className="flex-1"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(webUrl);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              } catch {
                window.prompt("Copy this payment link:", webUrl);
              }
            }}
          >
            {copied ? "Link copied" : "Copy payment link"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              updateSale(sale.id, { status: "cancelled" });
              onDone();
            }}
          >
            Cancel
          </Button>
        </div>

        {isLocal && (
          <p className="rounded-2xl border border-dashed border-warn/50 bg-warn-soft px-4 py-3 text-xs text-warn">
            You&apos;re on localhost. Phone wallets can&apos;t reach this computer, so the QR won&apos;t work from a phone yet.
            Use the payment link in a desktop wallet browser, or run Soller behind a public HTTPS URL (see README).
          </p>
        )}
        <CoinGeckoCredit className="self-center" />
      </div>
    </main>
  );
}

function PaidView({ shop, sale, paid, onDone }: { shop: Shop; sale: Sale; paid: Paid; onDone: () => void }) {
  const when = new Date(paid.blockTime ? paid.blockTime * 1000 : sale.createdAt);
  const stampDate = when.toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" });
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 py-8 sm:py-12">
      <Receipt inner="relative px-6 pb-8 pt-6" className="thunk">
        <div className="flex items-center justify-between">
          <Label>{shop.name}</Label>
          <Label>#{sale.id.slice(0, 6)}</Label>
        </div>
        <Label className="mt-6 block">Total</Label>
        <div className="display mt-1 text-[52px] font-bold leading-none tnum">{formatFiat(sale.fiatAmount, sale.currency)}</div>
        <PaidStamp date={stampDate} className="absolute right-6 top-16" />
        <Perf className="my-5" />
        <div className="space-y-1.5">
          <Line label="You received" value={`${formatUsdc(paid.receivedUsdc)} USDC`} strong />
          <Line
            label="Paid with"
            value={paid.paidWith.symbol === "USDC" ? "USDC" : `≈ ${formatToken(paid.paidWith.amount)} ${paid.paidWith.symbol}`}
          />
          <Line label="From" value={shortAddress(paid.payer)} />
          <Line label="To" value={shortAddress(sale.wallet ?? shop.wallet)} />
          <Line label="Time" value={when.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })} />
        </div>
        <Perf className="my-5" />
        <a
          href={explorerTx(paid.signature)}
          target="_blank"
          rel="noopener noreferrer"
          className="font-mono text-xs uppercase tracking-[0.14em] text-muted underline-offset-4 hover:text-ink hover:underline"
        >
          Verify on Solscan ↗
        </a>
      </Receipt>

      <Button variant="brand" size="xl" className="mt-6 w-full" onClick={onDone} autoFocus>
        New sale
      </Button>
    </main>
  );
}
