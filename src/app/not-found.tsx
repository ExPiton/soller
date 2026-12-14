import Link from "next/link";
import { ButtonLink, Label, Line, Logo, Perf, Receipt } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto w-full max-w-md px-4 pt-5">
        <Link href="/" aria-label="Soller home">
          <Logo />
        </Link>
      </header>
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-10">
        <Receipt inner="px-6 pb-8 pt-6">
          <div className="flex items-center justify-between">
            <Label>Soller</Label>
            <Label>Error 404</Label>
          </div>
          <Label className="mt-6 block">Total</Label>
          <div className="display mt-1 text-[52px] font-bold leading-none">Not found</div>
          <Perf className="my-5" />
          <Line label="Page" value="doesn't exist" />
          <Line label="Your money" value="untouched" strong />
          <Perf className="my-5" />
          <p className="text-sm text-muted">
            This link may be mistyped or old. If a shop sent it, ask them for a fresh QR code or payment link.
          </p>
        </Receipt>
        <ButtonLink href="/" variant="primary" size="lg" className="mt-6 w-full">
          Go to Soller
        </ButtonLink>
      </main>
    </div>
  );
}
