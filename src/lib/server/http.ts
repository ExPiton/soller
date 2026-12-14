import "server-only";
import { NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { explainError } from "./errors";

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};

export function json(body: unknown, init: { status?: number; cors?: boolean } = {}) {
  return NextResponse.json(body, {
    status: init.status ?? 200,
    headers: { "Cache-Control": "no-store", ...(init.cors ? CORS : {}) },
  });
}

export function fail(e: unknown, cors = false) {
  // Let Next.js's own control-flow signals (e.g. prerender bail-out) through.
  unstable_rethrow(e);
  const { status, message, log } = explainError(e);
  // One line per failure: name, message and cause, not a full object dump.
  if (log) console.error(`[soller] ${status} ${log}`);
  return json({ error: message }, { status, cors });
}

// Kept in its own module so it can be unit-tested without Next.js.
export { readBill, type Bill } from "./bill";
