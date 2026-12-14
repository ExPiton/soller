import type { Metadata } from "next";
import { SetupForm } from "./setup-form";

export const metadata: Metadata = { title: "Shop settings · Soller" };

export default function SetupPage() {
  return <SetupForm />;
}
