/**
 * Dry-run a payment without signing anything.
 *
 *   npm run simulate -- <payer wallet> <shop wallet> <usdc amount> [token mint|auto]
 *
 * Asks the running dev server (http://localhost:3000 by default, or SOLLER_URL)
 * for the payment transaction exactly like a wallet would, then has the RPC
 * simulate it with signature checks off. Prints the result and program logs.
 * Use any public wallet that holds the token you want to test.
 */
import { Connection, Keypair, VersionedTransaction } from "@solana/web3.js";

async function main() {
  const [payer, shop, amount, token = "auto"] = process.argv.slice(2);
  if (!payer || !shop || !amount) {
    console.error("usage: npm run simulate -- <payer> <shop> <usdc amount> [token|auto]");
    process.exit(1);
  }
  const base = process.env.SOLLER_URL ?? "http://localhost:3000";
  const rpc = process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com";
  const reference = Keypair.generate().publicKey.toBase58();
  const q = new URLSearchParams({ recipient: shop, amount, reference, label: "Simulation", token });

  const opts = await fetch(`${base}/api/options?${q}&account=${payer}`).then((r) => r.json());
  console.log("\nOptions for this wallet:");
  for (const o of opts.options ?? []) {
    console.log(
      `  ${o.recommended ? "★" : " "} ${o.status.padEnd(7)} ${String(o.symbol).padEnd(8)} ${o.reason ?? ""}`,
    );
  }

  const res = await fetch(`${base}/api/pay?${q}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ account: payer }),
  });
  const body = await res.json();
  if (!res.ok) {
    console.error("\n/api/pay refused:", body.error);
    process.exit(2);
  }
  console.log(`\nWallet message: ${body.message}`);
  const tx = VersionedTransaction.deserialize(Buffer.from(body.transaction, "base64"));
  console.log(`Transaction: v${tx.version}, ${tx.serialize().length} bytes, ${tx.message.compiledInstructions.length} instructions`);

  const conn = new Connection(rpc, "confirmed");
  const sim = await conn.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true });
  console.log(`\nSimulation: ${sim.value.err ? "FAILED " + JSON.stringify(sim.value.err) : "OK"}  (compute units: ${sim.value.unitsConsumed})`);
  if (sim.value.err || process.env.VERBOSE) console.log((sim.value.logs ?? []).join("\n"));
  process.exit(sim.value.err ? 3 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
