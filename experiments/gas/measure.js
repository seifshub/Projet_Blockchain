// Measures the gas of the contract on a running network, from transaction receipts.
// Usage: node experiments/gas/measure.js pow|poa
//
// A separate copy of the contract is deployed, so that the official registry does not
// fill up with test diplomas. Fingerprints are the SHA-256 of random content.
import { createHash, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Contract, ContractFactory } from "ethers";
import { buildTree, proofOf } from "../../app/merkle.js";
import { connect, loadAccount, loadArtifact, networkArgument } from "../../scripts/lib/networks.js";

const INDIVIDUAL = [10, 50, 100]; // sizes required by the brief
const BATCH = [2, 10, 50, 100, 500, 1000];
const CHUNK = 50; // transactions waiting at the same time in the node

const network = networkArgument();
const university = await connect(network, "university");
const ministry = await connect(network, "ministry");
const issuer = await loadAccount(network, "ISSUER", university);
const admin = await loadAccount(network, "ADMIN", ministry);

const { abi, bytecode } = loadArtifact();
const deployed = await new ContractFactory(abi, bytecode, admin).deploy(issuer.address);
const deployment = await deployed.deploymentTransaction().wait();
const registry = new Contract(await deployed.getAddress(), abi, issuer);
console.log(`Network ${network}: test copy of the contract at ${registry.target}, gas ${deployment.gasUsed}`);

const diplomas = (n) => Array.from({ length: n }, () => "0x" + createHash("sha256").update(randomBytes(64)).digest("hex"));
const gasOf = (receipt) => {
  if (receipt.status !== 1) throw new Error(`Transaction ${receipt.hash} failed`);
  return Number(receipt.gasUsed);
};
const send = async (method, ...args) => gasOf(await (await registry[method](...args)).wait());

/** Issues diplomas one by one and returns the gas of each transaction. */
async function issueOneByOne(fingerprints) {
  const gas = [];
  let nonce = await university.getTransactionCount(issuer.address);
  for (let i = 0; i < fingerprints.length; i += CHUNK) {
    const sent = [];
    for (const f of fingerprints.slice(i, i + CHUNK)) sent.push(await registry.issue(f, { nonce: nonce++, gasLimit: 100_000 }));
    gas.push(...(await Promise.all(sent.map((tx) => tx.wait()))).map(gasOf));
  }
  return gas;
}

const individual = [];
for (const n of INDIVIDUAL) {
  const gas = await issueOneByOne(diplomas(n));
  individual.push({ diplomas: n, transactions: gas.length, totalGas: gas.reduce((a, b) => a + b), minGas: Math.min(...gas), maxGas: Math.max(...gas) });
  console.log(`${n} diplomas one by one: ${individual.at(-1).totalGas} gas`);
}

// The very first batch also initialises the batch counter: measured apart.
const firstBatch = await send("issueBatch", buildTree(diplomas(2)).root, 2);
console.log(`first batch of the contract: ${firstBatch} gas`);

const batches = [];
for (const n of BATCH) {
  const fingerprints = diplomas(n);
  const tree = buildTree(fingerprints);
  const gas = await send("issueBatch", tree.root, n);
  // Revoking one diploma needs its proof, whose length depends on the class size.
  const proof = proofOf(tree, fingerprints[0]);
  const batchId = await registry.batchIdOf(tree.root);
  const revokeGas = await send("revokeInBatch", batchId, fingerprints[0], proof, 0);
  batches.push({ diplomas: n, gas, proofHashes: proof.length, revokeOneGas: revokeGas });
  console.log(`class of ${n}: ${gas} gas; revoking one diploma: ${revokeGas} gas, proof of ${proof.length} hashes`);
}

const file = join(import.meta.dirname, "results", `${network}.json`);
writeFileSync(file, JSON.stringify({
  network,
  geth: await university.send("web3_clientVersion", []),
  contract: registry.target,
  deploymentGas: Number(deployment.gasUsed),
  individual, firstBatchGas: firstBatch, batches,
}, null, 2) + "\n");
console.log(`Saved in ${file}`);
process.exit(0);
