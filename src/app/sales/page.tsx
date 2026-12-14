import type { Metadata } from "next";
import { Sales } from "./sales";

export const metadata: Metadata = { title: "Sales · Soller" };

export default function SalesPage() {
  return <Sales />;
}
