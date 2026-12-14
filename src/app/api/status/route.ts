import type { NextRequest } from "next/server";
import { fail, json, readBill } from "@/lib/server/http";
import { findPayment } from "@/lib/server/status";

/** Polled by the register: has the payment tagged with `reference` landed? */
export async function GET(req: NextRequest) {
  try {
    const bill = readBill(req.nextUrl.searchParams, { requireReference: true });
    return json(await findPayment(bill.reference!, bill.merchant, bill.usdcRaw));
  } catch (e) {
    return fail(e);
  }
}
