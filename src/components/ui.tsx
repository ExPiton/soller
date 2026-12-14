import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

/**
 * The Soller mark: a Persimmon receipt with a torn zigzag edge, carrying an
 * ink S monogram. Fixed colors in every theme (it's a logo, not UI), and no
 * SVG ids, so any number of marks can share a page.
 */
export const MARK_RECEIPT =
  "M14 11a6 6 0 0 1 6-6h24a6 6 0 0 1 6 6v40l-3 5-3-5-3 5-3-5-3 5-3-5-3 5-3-5-3 5-3-5-3 5-3-5z";
export const MARK_S = "M38.06 17.5A7 7 0 1 0 32 28A7 7 0 1 1 25.94 38.5";
export const MARK_COLORS = { receipt: "#f0532a", s: "#1a1611" };

export function Mark({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="8 2 48 58" className={`shrink-0 ${className}`} aria-hidden>
      <path fill={MARK_COLORS.receipt} d={MARK_RECEIPT} />
      <path d={MARK_S} fill="none" stroke={MARK_COLORS.s} strokeWidth="6.5" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ className = "", size = "md" }: { className?: string; size?: "md" | "lg" }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <Mark className={size === "lg" ? "size-10" : "size-7"} />
      <span className={`display font-extrabold leading-none ${size === "lg" ? "text-3xl" : "text-[22px]"}`}>soller</span>
    </span>
  );
}

/**
 * CoinGecko attribution, shown next to every place its data appears.
 * Follows brand.coingecko.com/resources/attribution-guide: text attribution
 * "Powered by CoinGecko API" (covers price AND on-chain data from the API),
 * linked to the API page. No logo: the guide allows text alone and forbids
 * altered logos, so we don't draw one.
 */
export const COINGECKO_ATTRIBUTION_URL = "https://www.coingecko.com/en/api?utm_source=soller&utm_medium=referral";

export function CoinGeckoCredit({ className = "" }: { className?: string }) {
  return (
    <a
      href={COINGECKO_ATTRIBUTION_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center text-xs text-muted underline-offset-2 hover:text-ink hover:underline ${className}`}
    >
      Powered by CoinGecko API
    </a>
  );
}

type Variant = "brand" | "primary" | "secondary" | "ghost";
type Size = "md" | "lg" | "xl";

const base =
  "inline-flex items-center justify-center gap-2 rounded-2xl font-semibold transition disabled:opacity-40 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand select-none";
const variants: Record<Variant, string> = {
  // Persimmon: the one money action on a screen (Charge, Pay).
  brand: "keycap-brand",
  // Ink: every other primary action.
  primary: "bg-ink text-on-ink hover:opacity-90 active:scale-[0.98]",
  secondary: "keycap text-ink",
  ghost: "text-muted hover:text-ink hover:bg-sunk active:scale-[0.98]",
};
const sizes: Record<Size, string> = {
  md: "h-11 px-4 text-sm",
  lg: "h-14 px-6 text-base",
  xl: "h-16 px-6 text-lg display font-bold tracking-tight",
};

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  ...props
}: ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button className={`${base} ${variants[variant]} ${sizes[size]} ${className}`} {...props} />;
}

export function ButtonLink({
  href,
  variant = "primary",
  size = "md",
  className = "",
  children,
  external,
}: {
  href: string;
  variant?: Variant;
  size?: Size;
  className?: string;
  children: ReactNode;
  external?: boolean;
}) {
  const cls = `${base} ${variants[variant]} ${sizes[size]} ${className}`;
  if (external)
    return (
      <a href={href} className={cls} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  return (
    <Link href={href} className={cls}>
      {children}
    </Link>
  );
}

/** Plain surface for settings, lists and stats. */
export function Card({ className = "", children }: { className?: string; children: ReactNode }) {
  return <div className={`rounded-[20px] border border-line bg-card shadow-card ${className}`}>{children}</div>;
}

/** A receipt: the brand's signature surface, with a torn zigzag bottom. Use for money moments. */
export function Receipt({ className = "", inner = "", children }: { className?: string; inner?: string; children: ReactNode }) {
  return (
    <div className={`receipt-shadow ${className}`}>
      <div className="receipt">
        <div className={inner}>{children}</div>
      </div>
    </div>
  );
}

export function Perf({ className = "" }: { className?: string }) {
  return <hr className={`perf ${className}`} />;
}

export function Label({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`label ${className}`}>{children}</span>;
}

/** A receipt line: LABEL ........ value */
export function Line({ label, value, strong }: { label: ReactNode; value: ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className="label">{label}</span>
      <span className={`font-mono text-[13px] tnum text-right ${strong ? "font-semibold text-ink" : "text-muted"}`}>{value}</span>
    </div>
  );
}

/** The green ink PAID stamp that lands on a receipt. */
export function PaidStamp({ date, className = "" }: { date?: string; className?: string }) {
  return (
    <div
      className={`stamp-in pointer-events-none inline-flex flex-col items-center rounded-xl border-[3px] border-ok px-4 py-1.5 text-ok mix-blend-multiply dark:mix-blend-screen ${className}`}
      style={{ boxShadow: "inset 0 0 0 2px var(--card), inset 0 0 0 3.5px var(--ok)" }}
      aria-label="Paid"
    >
      <span className="display text-4xl font-extrabold leading-none tracking-[0.06em]">PAID</span>
      {date && <span className="mt-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.18em]">{date}</span>}
    </div>
  );
}

export function MerchantNav({ shopName, active }: { shopName: string; active: "register" | "sales" | "setup" }) {
  const item = (href: string, key: typeof active, label: string) => (
    <Link
      href={href}
      aria-current={active === key ? "page" : undefined}
      className={`rounded-xl px-3 py-1.5 text-sm font-medium transition ${
        active === key ? "bg-ink text-on-ink" : "text-muted hover:text-ink"
      }`}
    >
      {label}
    </Link>
  );
  return (
    <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3 px-4 pt-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <Link href="/" aria-label="Soller home">
          <Logo />
        </Link>
        <span className="hidden truncate font-mono text-xs uppercase tracking-[0.14em] text-muted sm:inline">
          {shopName}
        </span>
      </div>
      <nav className="flex items-center gap-1">
        {item("/register", "register", "Register")}
        {item("/sales", "sales", "Sales")}
        {item("/setup", "setup", "Shop")}
      </nav>
    </header>
  );
}

export function Spinner({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`animate-spin ${className}`} aria-hidden>
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function TokenLogo({ src, symbol, className = "size-9" }: { src: string | null; symbol: string; className?: string }) {
  if (src)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" className={`${className} shrink-0 rounded-full bg-sunk object-cover`} />;
  return (
    <span className={`${className} grid shrink-0 place-items-center rounded-full bg-sunk font-mono text-[10px] font-semibold text-muted`}>
      {symbol.slice(0, 3).toUpperCase()}
    </span>
  );
}
