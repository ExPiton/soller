# Soller brand book

**Soller** = *Sol* (Solana) + *seller*. The register for small shops that takes any token and pays out in dollars.

## Concept: the receipt

The paper receipt is the most universal, most trusted object of a sale. You find it at a kiosk in Lagos, a café in
Buenos Aires and a corner shop in Manila. Every Soller screen is a receipt:

- **Thermal-paper surfaces** with a torn zigzag edge (`.receipt`) and dashed perforations between sections (`.perf`).
- **Ink-black type** and **receipt-printer figures**: monospaced uppercase labels (`TOTAL`, `RATE LOCKED`) and big
  confident amounts.
- **One loud color, Persimmon**, the color of the "SALE" flag on an old register. It's used for the logo and for
  *the one money action on a screen* (Charge, Pay). Nothing else.
- **A green ink PAID stamp** that lands on the receipt when the payment confirms. It's the brand's signature moment.

## Logo

![Soller mark](../public/brand/soller-logo.svg)

A Persimmon receipt with a torn zigzag bottom edge, carrying a bold ink **S**. The wordmark is `soller`, lowercase,
Bricolage Grotesque ExtraBold, set right of the mark with an 8px gap.

| File | Use |
| --- | --- |
| `public/brand/soller-mark.svg` | The mark alone, transparent. Favicon, inline UI. |
| `public/brand/soller-app-icon.svg` | Mark on an ink tile. Wallet label icon (Solana Pay), app icon. |
| `public/brand/soller-logo.svg` | Mark on a paper tile. Light contexts, social. |

Rules:
- The mark's colors are fixed in every theme: receipt `#F0532A`, S `#1A1611`.
- Minimum size 16px tall. Keep clear space of half the mark's width on every side.
- Don't round the zigzag, recolor the S, add a sun, or put the mark on Persimmon. These rules keep it distinct from
  other Solana brands (Phantom's ghost, Solflare's flare).

## Color

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `paper` | `#F3EEE3` | `#12100D` | Page background |
| `card` | `#FFFCF5` | `#1C1915` | Receipt and card surfaces |
| `sunk` | `#EBE4D6` | `#26221C` | Wells, pressed keys |
| `ink` | `#1A1611` | `#F4EEE2` | Text, primary buttons |
| `on-ink` | `#FFFCF5` | `#12100D` | Text on ink |
| `muted` | `#675F52` | `#A99F90` | Secondary text, labels |
| `faint` | `#958B7B` | `#6E665A` | Placeholders and large empty states only |
| `line` | `#E1D8C7` | `#322C25` | Rules, borders, key edges |
| `brand` (Persimmon) | `#F0532A` | `#FF6B42` | Logo, the one money action |
| `brand-strong` | `#D8431D` | `#E85A33` | Keycap edge, hover |
| `brand-deep` | `#B23A17` | `#FF8E6B` | Persimmon as small text |
| `brand-soft` | `#FCE1D6` | `#3A2017` | Highlights |
| `brand-ink` | `#1A1611` | `#12100D` | Text on Persimmon |
| `ok` (Ledger green) | `#11704A` | `#45C48F` | Paid, success, the stamp |
| `warn` | `#965700` | `#F0AA3C` | Waiting, costly swap |
| `danger` | `#B42318` | `#FF7A6B` | Errors |

All text pairs meet WCAG AA (4.5:1) in both themes. Persimmon buttons carry **ink** text (5.1:1), never white.

## Type

| Role | Face | Where |
| --- | --- | --- |
| Display | **Bricolage Grotesque** 700–800, tracking −3% | Amounts, headlines, keypad digits (`.display`) |
| Text | **Geist** 400–600 | Body, buttons, UI |
| Receipt | **Geist Mono** 11px, uppercase, tracking 14% | Labels and receipt lines (`.label`, `Line`) |

## Components

- **Receipt** (`<Receipt>`): every money moment (the bill, the charge, the confirmation). Wrapped in `.receipt-shadow`
  so the shadow follows the teeth.
- **Line** (`<Line label value>`): `LABEL ........ value` receipt rows in mono.
- **Keycap**: register keys with a 3px key edge that travels 2px on press. `variant="brand"` for Charge and Pay.
- **PaidStamp**: double-ruled Ledger-green stamp, rotated −9°, lands with a short overshoot (520ms). The receipt
  "thunks" 3px as it hits. Respects `prefers-reduced-motion`.

## Voice

Plain words a shopkeeper uses. Numbers first. Never jargon in the customer's path. Say "too few buyers", not
"liquidity", and "swap cost", not "slippage". Every "no" comes with the reason and what to do next.
