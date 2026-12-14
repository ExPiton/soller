"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { VersionedTransaction } from "@solana/web3.js";
import { ConnectionProvider, WalletProvider, useConnection, useWallet } from "@solana/wallet-adapter-react";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import { Button, Card, CoinGeckoCredit, Label, Line, Logo, PaidStamp, Perf, Receipt, Spinner, TokenLogo } from "@/components/ui";
import { formatFiat, formatToken, formatUsd, formatUsdc, shortAddress } from "@/lib/format";
import { explorerTx, walletBrowseLinks } from "@/lib/links";
import type { PayOption } from "@/lib/server/payment";
import { useHydrated } from "@/lib/use-hydrated";

const ENDPOINT = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";

type Bill = {
  query: string;
  label: string;
  usdc: number;
  fiat: string | null;
  fiatAmount: number | null;
  expiresAt: number | null;
};

function readBill(sp: URLSearchParams): Bill | null {
  const usdc = Number(sp.get("amount"));
  if (!sp.get("recipient") || !sp.get("reference") || !(usdc > 0)) return null;
  const exp = Number(sp.get("exp"));
  const fiatAmount = Number(sp.get("fiatAmount"));
  return {
    query: sp.toString(),
    label: sp.get("label") || "this shop",
    usdc,
    fiat: sp.get("fiat"),
    fiatAmount: Number.isFinite(fiatAmount) && fiatAmount > 0 ? fiatAmount : null,
    expiresAt: exp > 0 ? exp * 1000 : null,
  };
}

export function Checkout() {
  const sp = useSearchParams();
  const bill = useMemo(() => readBill(new URLSearchParams(sp.toString())), [sp]);
  // Wallet detection only exists in the browser; render the flow after hydration.
  const hydrated = useHydrated();
  if (!hydrated) return null;
  return (
    <ConnectionProvider endpoint={ENDPOINT}>
      <WalletProvider wallets={[]} autoConnect>
        <div className="flex flex-1 flex-col">
          <header className="mx-auto flex w-full max-w-md items-center justify-between px-4 pt-4">
            <Logo />
            <span className="label">Secure checkout</span>
          </header>
          <main className="mx-auto w-full max-w-md flex-1 px-4 pb-10 pt-6">
            {bill ? (
              <Flow bill={bill} />
            ) : (
              <Card className="p-6 text-center text-sm text-muted">This payment link is incomplete. Ask the shop for a new one.</Card>
            )}
          </main>
        </div>
      </WalletProvider>
    </ConnectionProvider>
  );
}

function BillReceipt({ bill, children }: { bill: Bill; children?: React.ReactNode }) {
  return (
    <Receipt inner="relative px-6 pb-7 pt-6">
      <div className="flex items-center justify-between">
        <Label>{bill.label}</Label>
        <Label>Checkout</Label>
      </div>
      <Label className="mt-6 block">Total</Label>
      <div className="display mt-1 text-[52px] font-bold leading-none tnum">
        {bill.fiat && bill.fiatAmount ? formatFiat(bill.fiatAmount, bill.fiat) : `${formatUsdc(bill.usdc)} USDC`}
      </div>
      <Perf className="my-5" />
      <Line label="Shop receives" value={`${formatUsdc(bill.usdc)} USDC`} strong />
      {children}
    </Receipt>
  );
}

type Phase =
  | { kind: "choose" }
  | { kind: "building" }
  | { kind: "signing" }
  | { kind: "confirming"; signature: string; since: number }
  | { kind: "paid"; signature: string; paidWith: { symbol: string; amount: number } };

function Flow({ bill }: { bill: Bill }) {
  const { publicKey, wallet, disconnect, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const [data, setData] = useState<{ key: string; options: PayOption[]; unpriced: number; partial: boolean } | null>(null);
  const [failure, setFailure] = useState<{ key: string; msg: string } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "choose" });
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // Read-only preview of any wallet address (no wallet needed): see what it could pay with.
  const [watch, setWatch] = useState<string | null>(null);
  const account = publicKey?.toBase58() ?? watch;
  const readOnly = !publicKey && !!watch;

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const expired = bill.expiresAt !== null && now > bill.expiresAt + 60_000 && phase.kind === "choose";

  // Ask the server which of this wallet's tokens can pay (CoinGecko prices + liquidity, Jupiter routes).
  useEffect(() => {
    if (!account) return;
    let alive = true;
    fetch(`/api/options?${bill.query}&account=${account}`)
      .then(async (r) => {
        const body = await r.json();
        if (!alive) return;
        if (!r.ok) throw new Error(body.error ?? "Couldn't read your wallet.");
        setData({ key: account, options: body.options, unpriced: body.unpricedCount ?? 0, partial: !!body.partial });
        setFailure(null);
      })
      .catch((e) => {
        if (!alive) return;
        setData(null);
        setFailure({ key: account, msg: (e as Error).message });
      });
    return () => {
      alive = false;
    };
  }, [account, bill.query]);

  const options = data?.key === account ? data.options : null;
  const loadError = failure?.key === account ? failure.msg : null;
  const usable = options?.filter((o) => o.status !== "blocked") ?? [];
  const blocked = options?.filter((o) => o.status === "blocked") ?? [];
  const unpriced = data?.key === account ? data.unpriced : 0;
  const cantUse = blocked.length + unpriced;
  const partial = data?.key === account && data.partial;
  // A transaction that hasn't landed after 90 s probably expired (blockhashes live ~60–90 s).
  const stuck = phase.kind === "confirming" && now - phase.since > 90_000;
  const selected = usable.find((o) => o.mint === picked) ?? usable.find((o) => o.recommended) ?? usable[0];

  // Once the transaction is sent, wait for the same on-chain check the register uses.
  useEffect(() => {
    if (phase.kind !== "confirming") return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const r = await fetch(`/api/status?${bill.query}`);
        const body = await r.json();
        if (!alive) return;
        if (body.status === "paid") {
          setPhase({ kind: "paid", signature: body.signature, paidWith: body.paidWith });
          return;
        }
        if (body.status === "failed") {
          setError("The payment failed on-chain. Nothing was charged except the network fee. Please try again.");
          setPhase({ kind: "choose" });
          return;
        }
        if (body.status === "underpaid") {
          setError(
            `The shop received only ${formatUsdc(body.receivedUsdc)} of ${formatUsdc(body.expectedUsdc)} USDC. Show this to the cashier.`,
          );
          setPhase({ kind: "choose" });
          return;
        }
      } catch {}
      if (alive) timer = setTimeout(poll, 2000);
    };
    poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [phase, bill.query]);

  async function pay() {
    if (!publicKey || !selected) return;
    setError(null);
    setPhase({ kind: "building" });
    try {
      const r = await fetch(`/api/pay?${bill.query}&token=${selected.mint}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ account: publicKey.toBase58() }),
      });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error ?? "Couldn't prepare the payment.");
      const tx = VersionedTransaction.deserialize(Uint8Array.from(atob(body.transaction), (c) => c.charCodeAt(0)));
      setPhase({ kind: "signing" });
      const signature = await sendTransaction(tx, connection, { maxRetries: 3 });
      setPhase({ kind: "confirming", signature, since: Date.now() });
    } catch (e) {
      const msg = (e as Error).message || "";
      setError(/reject|cancel|denied|declined/i.test(msg) ? "You cancelled in your wallet. Nothing was paid." : msg || "Payment failed.");
      setPhase({ kind: "choose" });
    }
  }

  if (phase.kind === "paid") {
    const stampDate = new Date().toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" });
    return (
      <div className="thunk">
        <BillReceipt bill={bill}>
          <PaidStamp date={stampDate} className="absolute right-6 top-16" />
          <div className="mt-1.5">
            <Line
              label="You paid with"
              value={phase.paidWith.symbol === "USDC" ? "USDC" : `≈ ${formatToken(phase.paidWith.amount)} ${phase.paidWith.symbol}`}
            />
          </div>
          <Perf className="my-5" />
          <p className="display text-2xl font-bold">Thank you!</p>
          <a
            href={explorerTx(phase.signature)}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-block font-mono text-xs uppercase tracking-[0.14em] text-muted underline-offset-4 hover:text-ink hover:underline"
          >
            Verify on Solscan ↗
          </a>
        </BillReceipt>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <BillReceipt bill={bill} />

      {expired ? (
        <Card className="p-5 text-center text-sm text-muted">This price has expired. Ask {bill.label} for a fresh QR code or link.</Card>
      ) : !account ? (
        <ConnectWallet onWatch={setWatch} />
      ) : (
        <>
          <div className="flex items-center justify-between text-xs text-muted">
            <span>
              {readOnly ? "Checking" : "Paying from"} <span className="font-mono text-ink">{shortAddress(account)}</span>
              {readOnly ? " · read-only" : wallet && <> · {wallet.adapter.name}</>}
            </span>
            <button
              className="underline-offset-2 hover:text-ink hover:underline"
              onClick={() => {
                setWatch(null);
                setPicked(null);
                if (publicKey) disconnect();
              }}
            >
              {readOnly ? "Back" : "Switch"}
            </button>
          </div>

          {!options && !loadError && (
            <Card className="flex items-center gap-3 p-5 text-sm text-muted">
              <Spinner /> Checking your tokens against CoinGecko prices…
            </Card>
          )}
          {loadError && <Card className="p-5 text-sm text-danger">{loadError}</Card>}

          {options && (
            <section aria-label="Pay with">
              <h2 className="label mb-2.5 block">Pay with</h2>
              {usable.length === 0 && (
                <Card className="p-5 text-sm text-muted">
                  {cantUse > 0
                    ? "None of the tokens in this wallet can cover this bill right now. See why below."
                    : "This wallet is empty. Add a little SOL or USDC to it, then try again."}
                </Card>
              )}
              {partial && (
                <p className="mb-2 text-xs text-muted">
                  This wallet holds a lot of tokens, so we&apos;re showing USDC, USDT and SOL only.
                </p>
              )}
              <div className="space-y-2" role="radiogroup">
                {usable.map((o) => (
                  <OptionRow key={o.mint} o={o} selected={selected?.mint === o.mint} onSelect={() => setPicked(o.mint)} />
                ))}
              </div>
              {cantUse > 0 && (
                <details className="mt-3 rounded-2xl border border-line bg-card px-4 py-3 text-sm">
                  <summary className="cursor-pointer text-muted">
                    {cantUse.toLocaleString("en-US")} token{cantUse > 1 ? "s" : ""} can&apos;t be used
                  </summary>
                  <ul className="mt-3 space-y-3">
                    {blocked.map((o) => (
                      <li key={o.mint} className="flex gap-3">
                        <TokenLogo src={o.logo} symbol={o.symbol} className="size-7" />
                        <div className="min-w-0">
                          <div className="font-medium">
                            {o.symbol}{" "}
                            <span className="font-normal text-muted tnum">
                              {formatToken(o.balance)}
                              {o.valueUsd !== null && ` · ${formatUsd(o.valueUsd)}`}
                            </span>
                          </div>
                          <div className="text-xs text-muted">{o.reason}</div>
                        </div>
                      </li>
                    ))}
                    {unpriced > 0 && (
                      <li className="text-xs text-muted">
                        {blocked.length > 0 ? "Plus " : ""}
                        {unpriced.toLocaleString("en-US")} token{unpriced > 1 ? "s" : ""} with no market on CoinGecko (often
                        airdropped spam). We won&apos;t touch them.
                      </li>
                    )}
                  </ul>
                </details>
              )}
            </section>
          )}

          {error && <p className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>}

          {stuck && phase.kind === "confirming" && (
            <div className="rounded-2xl bg-warn-soft px-4 py-3 text-sm text-warn" role="alert">
              <p>
                Not confirmed yet. It can still land, or it may have expired without charging you. Check your wallet&apos;s
                activity before paying again.
              </p>
              <div className="mt-2 flex gap-4 text-xs">
                <a href={explorerTx(phase.signature)} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                  See transaction ↗
                </a>
                <button className="underline underline-offset-2" onClick={() => setPhase({ kind: "choose" })}>
                  Try again
                </button>
              </div>
            </div>
          )}

          {selected && readOnly && (
            <p className="rounded-2xl bg-sunk px-4 py-3 text-center text-sm text-muted">
              Read-only preview. Connect this wallet to pay.
            </p>
          )}
          {selected && !readOnly && (
            <Button variant="brand" size="xl" className="w-full" onClick={pay} disabled={phase.kind !== "choose"}>
              {phase.kind === "building" && (
                <>
                  <Spinner /> Preparing…
                </>
              )}
              {phase.kind === "signing" && (
                <>
                  <Spinner /> Approve in your wallet…
                </>
              )}
              {phase.kind === "confirming" && (
                <>
                  <Spinner /> Confirming on Solana…
                </>
              )}
              {phase.kind === "choose" &&
                (selected.route === "direct"
                  ? `Pay ${formatUsdc(bill.usdc)} USDC`
                  : `Pay with ≈ ${formatToken(selected.inputAmount ?? 0)} ${selected.symbol}`)}
            </Button>
          )}
          {selected && !readOnly && selected.route === "swap" && phase.kind === "choose" && (
            <p className="text-center text-xs text-muted">
              Your {selected.symbol} is swapped to exactly {formatUsdc(bill.usdc)} USDC in the same transaction. If the price moves
              too much, nothing happens and you keep your tokens.
            </p>
          )}
        </>
      )}

      <div className="flex justify-center pt-2">
        <CoinGeckoCredit />
      </div>
    </div>
  );
}

function OptionRow({ o, selected, onSelect }: { o: PayOption; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`flex w-full items-center gap-3 rounded-2xl border bg-card px-4 py-3 text-left shadow-card transition ${
        selected ? "border-brand ring-2 ring-brand/25" : "border-line hover:border-faint"
      }`}
    >
      <TokenLogo src={o.logo} symbol={o.symbol} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="font-medium">{o.symbol}</span>
          {o.recommended && (
            <span className="rounded-full bg-ok-soft px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-ok">
              Best
            </span>
          )}
          {o.status === "warn" && (
            <span className="rounded-full bg-warn-soft px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-warn">
              Costly
            </span>
          )}
        </div>
        <div className={`truncate text-xs ${o.status === "warn" ? "text-warn" : "text-muted"}`}>{o.reason}</div>
      </div>
      <div className="text-right text-sm tnum">
        <div className="font-medium">
          {o.route === "direct" ? formatUsdc(o.inputAmount ?? 0) : `≈ ${formatToken(o.inputAmount ?? 0)}`}
        </div>
        <div className="text-xs text-muted">of {formatToken(o.balance)}</div>
      </div>
    </button>
  );
}

function WatchAddress({ onWatch }: { onWatch: (address: string) => void }) {
  const [value, setValue] = useState("");
  const [bad, setBad] = useState(false);
  return (
    <form
      className="mt-5 border-t border-line pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        const v = value.trim();
        if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v)) onWatch(v);
        else setBad(true);
      }}
    >
      <label className="text-xs text-muted" htmlFor="watch">
        Just looking? Check what any wallet address could pay with (read-only).
      </label>
      <div className="mt-2 flex gap-2">
        <input
          id="watch"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setBad(false);
          }}
          spellCheck={false}
          autoCapitalize="off"
          placeholder="Wallet address"
          className="h-11 min-w-0 flex-1 rounded-2xl border border-line bg-paper px-3 font-mono text-xs outline-none focus:border-ink"
        />
        <Button type="submit" variant="secondary">
          Check
        </Button>
      </div>
      {bad && <p className="mt-2 text-xs text-danger">That isn&apos;t a Solana address.</p>}
    </form>
  );
}

function ConnectWallet({ onWatch }: { onWatch: (address: string) => void }) {
  const { wallets, select, connecting } = useWallet();
  const available = wallets.filter(
    (w) => w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable,
  );
  // Only rendered after hydration (see Checkout), so window is available.
  const here = window.location.href;
  const origin = window.location.origin;

  return (
    <Card className="p-5">
      <h2 className="display text-xl font-bold">Connect a Solana wallet</h2>
      <p className="mt-1 text-xs text-muted">We&apos;ll show which of your tokens can pay. Nothing moves until you approve.</p>
      {available.length > 0 ? (
        <div className="mt-4 space-y-2">
          {available.map((w) => (
            <Button
              key={w.adapter.name}
              variant="secondary"
              className="w-full justify-start"
              disabled={connecting}
              onClick={() => select(w.adapter.name)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={w.adapter.icon} alt="" className="size-5 rounded" />
              {w.adapter.name}
              {connecting && <Spinner className="ml-auto size-4" />}
            </Button>
          ))}
        </div>
      ) : (
        <div className="mt-4 space-y-2">
          <p className="text-xs text-muted">No wallet found in this browser. On your phone? Open this page in your wallet app:</p>
          {walletBrowseLinks(here, origin).map((l) => (
            <a
              key={l.name}
              href={l.href}
              className="flex h-11 items-center justify-center rounded-2xl border border-line bg-card text-sm font-medium hover:bg-sunk"
            >
              Open in {l.name}
            </a>
          ))}
        </div>
      )}
      <WatchAddress onWatch={onWatch} />
    </Card>
  );
}
