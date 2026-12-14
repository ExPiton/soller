"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Keypair } from "@solana/web3.js";
import { Button, CoinGeckoCredit, Label, Line, MerchantNav, Perf, Receipt } from "@/components/ui";
import { QUOTE_TTL_SECONDS } from "@/lib/constants";
import { formatFiat, formatUsdc } from "@/lib/format";
import { newId } from "@/lib/links";
import { upsertSale, useShop, type Sale, type Shop } from "@/lib/store";
import { useRate, usdcFor } from "@/lib/use-rate";
import { ChargeView } from "./charge-view";

const NO_DECIMALS = new Set(["jpy", "krw", "vnd", "idr"]);

export function Register() {
  const shop = useShop();
  const router = useRouter();
  useEffect(() => {
    if (shop === null) router.replace("/setup");
  }, [shop, router]);
  if (!shop) return null;
  return <RegisterFor shop={shop} />;
}

function RegisterFor({ shop }: { shop: Shop }) {
  const [entry, setEntry] = useState("");
  const [sale, setSale] = useState<Sale | null>(null);
  const { rate, error } = useRate(shop.currency);
  const decimals = NO_DECIMALS.has(shop.currency) ? 0 : 2;
  const amount = Number(entry || "0");
  const usdc = rate && amount > 0 ? usdcFor(amount, rate.rate) : null;
  const tooBig = usdc !== null && Number(usdc) > 10_000;

  const press = useCallback(
    (key: string) => {
      setEntry((cur) => {
        if (key === "back") return cur.slice(0, -1);
        if (key === "clear") return "";
        if (key === ".") {
          if (decimals === 0 || cur.includes(".")) return cur;
          return cur === "" ? "0." : `${cur}.`;
        }
        const [whole, frac] = cur.split(".");
        if (frac !== undefined && frac.length >= decimals) return cur;
        if (frac === undefined && whole.length >= 9) return cur;
        if (cur === "0") return key;
        return cur + key;
      });
    },
    [decimals],
  );

  const charge = useCallback(
    (fiatAmount: number) => {
      if (!rate || fiatAmount <= 0) return;
      const now = Date.now();
      const s: Sale = {
        id: newId(),
        reference: Keypair.generate().publicKey.toBase58(),
        createdAt: now,
        expiresAt: now + QUOTE_TTL_SECONDS * 1000,
        currency: shop.currency,
        fiatAmount,
        usdc: usdcFor(fiatAmount, rate.rate),
        rate: rate.rate,
        wallet: shop.wallet,
        status: "pending",
      };
      upsertSale(s);
      setSale(s);
    },
    [rate, shop.currency, shop.wallet],
  );

  // Physical keyboard support for desktop registers.
  useEffect(() => {
    if (sale) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey) return;
      // Enter or Space on a focused button is that button's click; handling it
      // here too used to ring up the same sale twice.
      if ((e.key === "Enter" || e.key === " ") && e.target instanceof HTMLButtonElement) return;
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === "." || e.key === ",") press(".");
      else if (e.key === "Backspace") press("back");
      else if (e.key === "Escape") press("clear");
      else if (e.key === "Enter" && amount > 0 && !tooBig) charge(amount);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sale, press, charge, amount, tooBig]);

  if (sale) {
    return (
      <div className="flex flex-1 flex-col">
        <MerchantNav shopName={shop.name} active="register" />
        <ChargeView
          key={sale.id}
          shop={shop}
          sale={sale}
          onDone={() => {
            setSale(null);
            setEntry("");
          }}
          onRequote={(old) => charge(old.fiatAmount)}
        />
      </div>
    );
  }

  const display = entry === "" ? formatFiat(0, shop.currency) : formatEntry(entry, shop.currency, decimals);

  return (
    <div className="flex flex-1 flex-col">
      <MerchantNav shopName={shop.name} active="register" />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 pb-6 pt-6 sm:pt-8">
        <Receipt inner="px-6 pb-6 pt-6">
          <div className="flex items-center justify-between">
            <Label>New sale</Label>
            <Label>{shop.currency.toUpperCase()}</Label>
          </div>
          <div
            className={`display mt-4 w-full truncate text-center font-bold tnum ${
              display.length > 12 ? "text-[44px]" : "text-[56px] sm:text-[64px]"
            } leading-none ${entry === "" ? "text-faint" : ""}`}
            aria-live="polite"
          >
            {display}
          </div>
          <Perf className="mt-6" />
          <div className="mt-4 space-y-1.5">
            <Line label="You receive" value={usdc ? `${formatUsdc(Number(usdc))} USDC` : "–"} strong={!!usdc} />
            <Line
              label="Rate"
              value={rate ? `1 USDC = ${formatFiat(rate.rate, shop.currency)}` : error ? "offline" : "…"}
            />
          </div>
          {error && <p className="mt-3 text-xs text-danger">Can&apos;t reach the price feed. Check your connection.</p>}
          {tooBig && <p className="mt-3 text-xs text-danger">Soller handles everyday sales up to 10,000 USDC.</p>}
        </Receipt>

        <div className="mt-5 grid grid-cols-3 gap-2.5" role="group" aria-label="Keypad">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((k) => (
            <Key key={k} label={k} onPress={() => press(k)} />
          ))}
          <Key label={decimals ? "." : ""} onPress={() => press(".")} disabled={!decimals} />
          <Key label="0" onPress={() => press("0")} />
          <Key label="⌫" aria="Delete" onPress={() => press("back")} onLong={() => press("clear")} />
        </div>

        <Button
          variant="brand"
          size="xl"
          className="mt-4 w-full"
          disabled={!rate || amount <= 0 || tooBig}
          onClick={() => charge(amount)}
        >
          {amount > 0 ? `Charge ${formatFiat(amount, shop.currency)}` : "Charge"}
        </Button>

        <p className="mt-3 text-center text-xs text-muted">Customers can pay with any Solana token. You get USDC.</p>
        <div className="mt-4 flex justify-center">
          <CoinGeckoCredit />
        </div>
      </main>
    </div>
  );
}

function formatEntry(entry: string, currency: string, decimals: number): string {
  // Keep what the cashier typed visible ("12." / "12.5") while formatting the currency.
  const [whole, frac] = entry.split(".");
  const base = formatFiat(Number(whole || "0"), currency).replace(/[.,]00$/, "");
  if (frac === undefined || decimals === 0) return base;
  return `${base}.${frac}`;
}

function Key({
  label,
  onPress,
  onLong,
  disabled,
  aria,
}: {
  label: string;
  onPress: () => void;
  onLong?: () => void;
  disabled?: boolean;
  aria?: string;
}) {
  const [timer, setTimer] = useState<ReturnType<typeof setTimeout> | null>(null);
  return (
    <button
      type="button"
      aria-label={aria ?? label}
      disabled={disabled}
      onClick={onPress}
      // Tapping a key shouldn't move focus onto it, so the next Enter still charges.
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={() => onLong && setTimer(setTimeout(onLong, 600))}
      onPointerUp={() => timer && clearTimeout(timer)}
      onPointerLeave={() => timer && clearTimeout(timer)}
      className="keycap display h-16 rounded-2xl text-[28px] font-semibold text-ink disabled:invisible tnum"
    >
      {label}
    </button>
  );
}
