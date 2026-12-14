import type { Metadata } from "next";
import { Suspense } from "react";
import { Checkout } from "./checkout";

export const metadata: Metadata = { title: "Pay · Soller" };

export default function PayPage() {
  return (
    <Suspense fallback={null}>
      <Checkout />
    </Suspense>
  );
}
