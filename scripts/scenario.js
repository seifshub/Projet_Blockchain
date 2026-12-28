// Plays a complete scenario on a real network, each organisation using its own node.
// Usage: node scripts/scenario.js pow|poa
//
// Diplomas are fictional and new at each run, since a fingerprint can only be issued
// once. The script stops with an error as soon as a result is not the expected one.
import { createHash } from "node:crypto";
import { buildTree, proofOf } from "../app/merkle.js";
import { connect, deployedRegistry, loadAccount, networkArgument, waitForBlock } from "./lib/networks.js";

const STATUS = ["Unknown", "Valid", "Revoked"];
const FRAUD = 1;
const ISSUED_IN_ERROR = 0;

const network = networkArgument();
const [university, ministry, verifier] = await Promise.all(
  ["university", "ministry", "verifier"].map((node) => connect(network, node)),
);
const [issuer, admin] = await Promise.all([
  loadAccount(network, "ISSUER", university),
  loadAccount(network, "ADMIN", ministry),
]);
const asUniversity = await deployedRegistry(network, issuer);
const asMinistry = await deployedRegistry(network, admin);
// The recruiter has no account: a provider alone can only send eth_call requests.
const asRecruiter = await deployedRegistry(network, verifier);

console.log(`Network ${network}, contract ${await asRecruiter.getAddress()}\n`);

function check(label, actual, expected) {
  console.log(`  ${actual === expected ? "OK  " : "FAIL"} ${label}: ${actual}`);
  if (actual !== expected) throw new Error(`${label}: expected ${expected}, got ${actual}`);
}

/** Waits for the transaction, then for the verifier node to receive its block. */
async function send(label, call) {
  const receipt = await (await call).wait();
  await waitForBlock(verifier, receipt.blockNumber);
  console.log(`  ${label}: block ${receipt.blockNumber}, gas used ${receipt.gasUsed}`);
  return receipt;
}

const sha256 = (content) => "0x" + createHash("sha256").update(content).digest("hex");
const run = new Date().toISOString();
const pdf = (name) => `fictional diploma ${name}, run ${run}`;
const single = sha256(pdf("single"));
const promotion = Array.from({ length: 10 }, (_, i) => sha256(pdf(i)));

const verify = async (f) => STATUS[await asRecruiter.verify(f)];
const verifyInBatch = async (id, f, proof) => STATUS[await asRecruiter.verifyInBatch(id, f, proof)];

console.log("1. The university issues one diploma, the recruiter checks it");
check("before issuance", await verify(single), "Unknown");
await send("issue", asUniversity.issue(single));
check("after issuance", await verify(single), "Valid");
check("modified PDF", await verify(sha256(pdf("single") + " ")), "Unknown");

console.log("\n2. Issuances that must be refused");
const duplicate = await asUniversity.issue.staticCall(single).then(() => "accepted", (e) => e.revert?.name);
check("same diploma twice", duplicate, "AlreadyIssued");
// Sent for real, with a gas limit set by hand because the estimation would refuse it.
const forged = sha256(pdf("forged"));
const attempt = await asMinistry.issue(forged, { gasLimit: 100_000 });
const refused = await attempt.wait().catch((e) => e.receipt);
await waitForBlock(verifier, refused.blockNumber);
check("issuance by the ministry, not an issuer (transaction status)", refused.status, 0);
check("its diploma", await verify(forged), "Unknown");

console.log("\n3. The university issues a class of 10 with one Merkle root");
const tree = buildTree(promotion);
await send("issueBatch", asUniversity.issueBatch(tree.root, promotion.length));
const batchId = await asRecruiter.batchIdOf(tree.root);
const statuses = await Promise.all(promotion.map((f) => verifyInBatch(batchId, f, proofOf(tree, f))));
check(`valid diplomas in batch ${batchId}`, statuses.filter((s) => s === "Valid").length, 10);
check("proof of another diploma", await verifyInBatch(batchId, promotion[0], proofOf(tree, promotion[1])), "Unknown");

console.log("\n4. Revocations");
await send("revoke", asUniversity.revoke(single, FRAUD));
check("diploma issued individually", await verify(single), "Revoked");
const [first, second] = promotion;
await send("revokeInBatch", asUniversity.revokeInBatch(batchId, first, proofOf(tree, first), ISSUED_IN_ERROR));
check("diploma revoked in the batch", await verifyInBatch(batchId, first, proofOf(tree, first)), "Revoked");
check("another diploma of the batch", await verifyInBatch(batchId, second, proofOf(tree, second)), "Valid");

console.log("\n5. History read from the events, on the verifier node");
for (const [event, fingerprint] of [["CertificateIssued", single], ["CertificateRevoked", single], ["CertificateRevoked", first]]) {
  const logs = await asRecruiter.queryFilter(asRecruiter.filters[event](fingerprint));
  check(`${event} events for ${fingerprint.slice(0, 10)}…`, logs.length, 1);
}

console.log("\nScenario completed");
