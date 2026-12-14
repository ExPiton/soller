"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { PublicKey } from "@solana/web3.js";
import { Button, Card, CoinGeckoCredit, Logo, MerchantNav, Spinner } from "@/components/ui";
import { CURRENCIES } from "@/lib/constants";
import { formatFiat } from "@/lib/format";
import { saveShop, useShop, type Shop } from "@/lib/store";
import { useRate } from "@/lib/use-rate";

function validWallet(v: string): boolean {
  try {
    return PublicKey.isOnCurve(new PublicKey(v.trim()).toBytes());
  } catch {
    return false;
  }
}

export function SetupForm() {
  const shop = useShop();
  if (shop === undefined) return null; // waiting for the browser store
  return <Form key={shop?.wallet ?? "new"} initial={shop} />;
}

function Form({ initial }: { initial: Shop | null }) {
  const router = useRouter();
  const [name, setName] = useState(initial?.name ?? "");
  const [wallet, setWallet] = useState(initial?.wallet ?? "");
  const [currency, setCurrency] = useState(initial?.currency ?? "usd");
  const [touched, setTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const { rate } = useRate(currency);

  const walletOk = validWallet(wallet);
  const [check, setCheck] = useState<{ wallet: string; usdcAccount: boolean } | null>(null);

  useEffect(() => {
    if (!walletOk) return;
    const w = wallet.trim();
    let alive = true;
    fetch(`/api/shop-check?wallet=${w}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => alive && b && setCheck({ wallet: w, usdcAccount: !!b.usdcAccount }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [wallet, walletOk]);
  const walletCheck = walletOk && check?.wallet === wallet.trim() ? check : null;

  const canSave = name.trim().length > 0 && walletOk;

  function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    setSubmitted(true);
    if (!canSave) return;
    saveShop({ name: name.trim(), wallet: wallet.trim(), currency });
    router.push("/register");
  }

  return (
    <div className="flex flex-1 flex-col">
      {initial ? (
        <MerchantNav shopName={initial.name} active="setup" />
      ) : (
        <header className="mx-auto w-full max-w-5xl px-4 pt-4 sm:px-6">
          <Logo />
        </header>
      )}
      <main className="mx-auto w-full max-w-lg flex-1 px-4 py-8 sm:px-6">
        <h1 className="display text-3xl font-bold">{initial ? "Shop settings" : "Set up your register"}</h1>
        <p className="mt-1 text-sm text-muted">Takes a minute. Everything stays on this device; payments go straight to your wallet.</p>

        <Card className="mt-6 p-5 sm:p-6">
          <form onSubmit={submit} className="space-y-5">
            <label className="block">
              <span className="text-sm font-medium">Shop name</span>
              <span className="block text-xs text-muted">Customers see this in their wallet before they pay.</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={40}
                placeholder="Café Lumen"
                aria-invalid={submitted && !name.trim()}
                className="mt-2 h-12 w-full rounded-2xl border border-line bg-paper px-4 text-base outline-none focus:border-ink"
              />
              {submitted && !name.trim() && (
                <span className="mt-2 block text-xs text-danger">Enter your shop&apos;s name.</span>
              )}
            </label>

            <label className="block">
              <span className="text-sm font-medium">Your Solana wallet address</span>
              <span className="block text-xs text-muted">Where your USDC arrives. Copy it from Phantom, Solflare or any Solana wallet.</span>
              <input
                value={wallet}
                onChange={(e) => setWallet(e.target.value)}
                onBlur={() => setTouched(true)}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                placeholder="e.g. 7xKX…9fQa"
                className="mt-2 h-12 w-full rounded-2xl border border-line bg-paper px-4 font-mono text-sm outline-none focus:border-ink"
              />
              {touched && wallet && !walletOk && (
                <span className="mt-2 block text-xs text-danger">That doesn&apos;t look like a Solana wallet address.</span>
              )}
              {submitted && !wallet.trim() && (
                <span className="mt-2 block text-xs text-danger">Paste the wallet address where you want to be paid.</span>
              )}
              {walletOk && !walletCheck && (
                <span className="mt-2 flex items-center gap-2 text-xs text-muted">
                  <Spinner className="size-3" /> Checking wallet…
                </span>
              )}
              {walletCheck?.usdcAccount && (
                <span className="mt-2 block text-xs text-ok">✓ Ready to receive USDC.</span>
              )}
              {walletCheck && !walletCheck.usdcAccount && (
                <span className="mt-2 block text-xs text-warn">
                  This wallet hasn&apos;t held USDC yet. The first payment opens a USDC account for it (a one-time ≈0.002 SOL
                  deposit, included in that customer&apos;s transaction).
                </span>
              )}
            </label>

            <label className="block">
              <span className="text-sm font-medium">Your currency</span>
              <span className="block text-xs text-muted">You type prices in this currency. Customers pay the equivalent.</span>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="mt-2 h-12 w-full rounded-2xl border border-line bg-paper px-4 text-base outline-none focus:border-ink"
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code.toUpperCase()} · {c.name}
                  </option>
                ))}
              </select>
              <span className="mt-2 block text-xs text-muted tnum">
                {rate ? <>Right now 1 USDC = {formatFiat(rate.rate, currency)}</> : <>Loading rate…</>}
              </span>
            </label>

            <Button type="submit" size="lg" className="w-full">
              {initial ? "Save" : "Open the register"}
            </Button>
          </form>
        </Card>
        <CoinGeckoCredit className="mt-4" />
      </main>
    </div>
  );
}
