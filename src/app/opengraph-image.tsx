import { ImageResponse } from "next/og";
import { MARK_COLORS, MARK_RECEIPT, MARK_S } from "@/components/ui";

// The card shown when a Soller link is shared on X, Telegram, WhatsApp…
export const alt = "Soller: take any token, get paid in dollars";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          background: "#f3eee3",
          padding: "0 96px",
          gap: 72,
          fontFamily: "sans-serif",
        }}
      >
        <svg width="260" height="314" viewBox="8 2 48 58">
          <path fill={MARK_COLORS.receipt} d={MARK_RECEIPT} />
          <path d={MARK_S} fill="none" stroke={MARK_COLORS.s} strokeWidth="6.5" strokeLinecap="round" />
        </svg>
        <div style={{ display: "flex", flexDirection: "column", color: "#1a1611" }}>
          <div style={{ fontSize: 40, fontWeight: 700, color: "#b23a17", letterSpacing: 2 }}>SOLLER</div>
          <div style={{ fontSize: 84, fontWeight: 800, lineHeight: 1.02, marginTop: 18, letterSpacing: -2 }}>Take any token.</div>
          <div style={{ fontSize: 84, fontWeight: 800, lineHeight: 1.02, letterSpacing: -2 }}>Get paid in dollars.</div>
          <div style={{ fontSize: 30, color: "#675f52", marginTop: 28 }}>
            The register for shops on Solana · Powered by CoinGecko API
          </div>
        </div>
      </div>
    ),
    size,
  );
}
