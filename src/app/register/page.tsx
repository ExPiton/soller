import type { Metadata } from "next";
import { Register } from "./register";

export const metadata: Metadata = { title: "Register · Soller" };

export default function RegisterPage() {
  return <Register />;
}
