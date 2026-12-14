import Link from "next/link";
import { ButtonLink, Card, CoinGeckoCredit, Label, Line, Logo, Mark, PaidStamp, Perf, Receipt } from "@/components/ui";

export default function Home() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 pt-5 sm:px-6">
        <Logo />
        <Link href="/register" className="text-sm font-medium text-muted hover:text-ink">
          Open register →
        </Link>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 sm:px-6">
        <section className="grid items-center gap-14 pb-28 pt-14 md:grid-cols-[1.15fr_1fr] md:pb-28 md:pt-20">
          <div>
            <Label className="text-brand-deep">The register for any token</Label>
            <h1 className="display mt-4 text-[44px] font-extrabold leading-[0.98] sm:text-[68px]">
              Take{" "}
              <span className="bg-[linear-gradient(transparent_64%,var(--brand-soft)_64%,var(--brand-soft)_92%,transparent_92%)]">
                any token.
              </span>
              <br />
              Get paid in dollars.
            </h1>
            <p className="mt-6 max-w-md text-lg text-muted">
              Ring up the price in naira, pesos or rupiah. Your customer scans and pays with SOL, BONK, JUP or whatever they
              hold. You receive USDC in seconds, for a fraction of a cent.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink href="/register" variant="brand" size="lg">
                Open your register
              </ButtonLink>
              <ButtonLink href="#how" variant="secondary" size="lg">
                How it works
              </ButtonLink>
            </div>
            <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
              No sign-up · No card terminal · No custody
            </p>
          </div>

          <div className="relative mx-auto w-full max-w-sm" aria-hidden>
            <Receipt inner="relative px-6 pb-8 pt-6" className="-rotate-1">
              <div className="flex items-center justify-between">
                <Label>Café Lumen · Lagos</Label>
                <Label>#A41F</Label>
              </div>
              <div className="mt-5 space-y-1.5">
                <Line label="2× Flat white" value="₦3,000" />
                <Line label="1× Chin chin" value="₦1,500" />
              </div>
              <Perf className="my-5" />
              <Label>Total</Label>
              <div className="display mt-1 text-[52px] font-bold leading-none tnum">₦4,500</div>
              <PaidStamp date="03 Dec 2026" className="absolute right-5 top-[150px]" />
              <Perf className="my-5" />
              <div className="space-y-1.5">
                <Line label="Paid with" value="≈ 1.71M BONK" />
                <Line label="You received" value="3.30 USDC" strong />
                <Line label="Fee" value="$0.001" />
              </div>
            </Receipt>
            <Card className="absolute -bottom-[96px] -left-2 w-64 rotate-2 p-4 shadow-lift sm:-left-10">
              <Label>Customer&apos;s wallet</Label>
              <div className="mt-2.5 flex items-center gap-2.5">
                <span className="grid size-8 place-items-center rounded-full bg-[#f8a428] font-mono text-xs font-bold text-[#1a1611]">B</span>
                <div className="text-sm">
                  <div className="font-semibold">Pay with BONK</div>
                  <div className="font-mono text-[11px] text-ok">Fair price · 0.8% swap cost</div>
                </div>
              </div>
            </Card>
          </div>
        </section>

        <section id="how" className="scroll-mt-10 py-14">
          <Perf />
          <h2 className="display mt-14 text-3xl font-bold">How it works</h2>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            <Step n="01" title="Ring it up in your currency">
              Type the price on the keypad. Soller converts it to USDC at the live CoinGecko rate and locks it for 5 minutes.
            </Step>
            <Step n="02" title="Customer scans with any wallet">
              Phantom, Solflare, Backpack… They pay with any token they hold. Soller checks its CoinGecko price and liquidity
              so nobody overpays in a thin market.
            </Step>
            <Step n="03" title="You get exactly the USDC">
              Their token is swapped and sent to you in one Solana transaction. The receipt gets its PAID stamp within
              seconds.
            </Step>
          </div>
        </section>

        <section className="grid gap-8 py-14 md:grid-cols-2">
          <div>
            <h2 className="display text-3xl font-bold">Built for places where cash melts</h2>
            <p className="mt-4 text-muted">
              When your currency loses value every month, every sale kept in cash shrinks. Soller settles every sale in USDC,
              and the Sales page shows exactly how much that protected you, using CoinGecko&apos;s currency history.
            </p>
          </div>
          <dl className="grid gap-3 text-sm">
            <Fact title="Fees" text="About $0.001 network fee per sale, paid by the customer. No percentage cut." />
            <Fact title="Custody" text="None. Money goes straight from the customer's wallet to yours." />
            <Fact title="Safety" text="Tokens CoinGecko can't price, flags as honeypots, or that lack liquidity are refused." />
            <Fact title="Records" text="Every sale is verifiable on Solana and exportable as CSV for your accountant." />
          </dl>
        </section>
      </main>

      <footer className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 pb-8 pt-4 sm:px-6">
        <span className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
          <Mark className="size-4" /> Soller · Solana Pay · Jupiter · CoinGecko
        </span>
        <CoinGeckoCredit />
      </footer>
    </div>
  );
}

function Step({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <Card className="p-6">
      <span className="font-mono text-sm font-semibold text-brand-deep">{n}</span>
      <h3 className="display mt-3 text-xl font-bold">{title}</h3>
      <p className="mt-2 text-sm text-muted">{children}</p>
    </Card>
  );
}

function Fact({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex gap-4 rounded-2xl border border-line bg-card px-4 py-3">
      <dt className="label w-20 shrink-0 pt-0.5">{title}</dt>
      <dd className="text-muted">{text}</dd>
    </div>
  );
}
