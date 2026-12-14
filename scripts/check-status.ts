/**
 * See how the register reads a payment.
 *
 *   npm run check-status -- <reference> <shop wallet> <usdc amount>
 *       look up the sale tagged with this Solana Pay reference
 *   npm run check-status -- --tx <signature> <shop wallet> <usdc amount>
 *       inspect one transaction directly (handy for testing the parser)
 */
import { PublicKey } from "@solana/web3.js";
import { findPayment, inspect } from "../src/lib/server/status";
import { connection, toBaseUnits } from "../src/lib/server/solana";

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--tx") {
    const [, sig, shop, amount] = args;
    const tx = await connection().getParsedTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
    if (!tx) throw new Error("transaction not found");
    const r = await inspect(tx, sig, new PublicKey(shop), toBaseUnits(amount, 6));
    console.log(JSON.stringify(r ?? { status: "not a payment of that size to this shop" }, null, 2));
    return;
  }
  const [reference, shop, amount] = args;
  console.log(JSON.stringify(await findPayment(new PublicKey(reference), new PublicKey(shop), toBaseUnits(amount, 6)), null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
