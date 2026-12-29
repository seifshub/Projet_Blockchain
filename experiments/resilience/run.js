// Resilience tests on a running network: stopped node, disconnected node, network
// partition, and loss of block producers.
// Usage: node experiments/resilience/run.js pow|poa
//
// The tests stop nodes and cause chain reorganisations: run them on a temporary copy of
// the network (DIPLOMA_DATA=<new folder>), after setup.sh, start.sh and deploy.js.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { nodeUrl } from "../../scripts/lib/config.js";
import { connect, deployedRegistry, loadAccount, networkArgument } from "../../scripts/lib/networks.js";

const REPO = join(import.meta.dirname, "../..");
const NODES = ["university", "ministry", "verifier"];
const STATUS = ["Unknown", "Valid", "Revoked"];
const RUNS = 3;
const BLOCKS_APART = 6; // blocks to wait for on the majority side during an incident

if (!process.env.DIPLOMA_DATA) {
  console.error("Set DIPLOMA_DATA: these tests are not meant for the main network");
  process.exit(1);
}
const network = networkArgument();
// Seconds during which blocks are counted when producers are missing. PoW blocks are
// random and need a longer window.
const WINDOW = network === "pow" ? 120 : 60;
const provider = Object.fromEntries(await Promise.all(NODES.map(async (n) => [n, await connect(network, n)])));
const issuer = await loadAccount(network, "ISSUER", provider.university);
const registry = await deployedRegistry(network, issuer);
const reader = Object.fromEntries(NODES.map((n) => [n, registry.connect(provider[n])]));

const lines = [];
const start = performance.now();
const seconds = (from) => Math.round((performance.now() - from) / 100) / 10;
function log(text = "") {
  const line = text && !/^(#|\s)/.test(text) ? `[${String(Math.round(seconds(start))).padStart(4)} s] ${text}` : text;
  lines.push(line);
  console.log(line);
}
const sleep = (s) => new Promise((resolve) => setTimeout(resolve, s * 1000));

/** Runs one of the network scripts, exactly as in a terminal. */
function shell(...args) {
  log(`$ bash ${args.join(" ")}`);
  execFileSync("bash", args, { cwd: REPO, stdio: ["ignore", "ignore", "inherit"] });
}

async function rpc(node, method, ...params) {
  const response = await fetch(nodeUrl(node), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const { result, error } = await response.json();
  if (error) throw new Error(error.message);
  return result;
}
const height = async (node) => Number(await rpc(node, "eth_blockNumber"));
const hashAt = async (node, n) => (await rpc(node, "eth_getBlockByNumber", "0x" + n.toString(16), false))?.hash;

/** Head, hash, peers and waiting transactions of each node, and what it says of a diploma. */
async function showState(diploma) {
  for (const node of NODES) {
    try {
      const block = await rpc(node, "eth_getBlockByNumber", "latest", false);
      const [peers, latest, pending] = await Promise.all([
        rpc(node, "net_peerCount"),
        rpc(node, "eth_getTransactionCount", issuer.address, "latest"),
        rpc(node, "eth_getTransactionCount", issuer.address, "pending"),
      ]);
      const status = diploma ? `  diploma: ${STATUS[Number(await reader[node].verify(diploma))]}` : "";
      log(`    ${node.padEnd(10)} block ${String(Number(block.number)).padEnd(4)} ${block.hash.slice(0, 12)}  peers ${Number(peers)}  waiting tx ${Number(pending) - Number(latest)}${status}`);
    } catch {
      log(`    ${node.padEnd(10)} stopped`);
    }
  }
}

async function waitFor(condition, what, limit = 900) {
  const from = performance.now();
  while (!(await condition().catch(() => false))) {
    if (seconds(from) > limit) throw new Error(`Timeout: ${what}`);
    await sleep(0.2);
  }
  return seconds(from);
}

/** All nodes connected, at most one block apart, with the same block at the same height. */
async function agree() {
  const heights = await Promise.all(NODES.map(height));
  const low = Math.min(...heights);
  if (Math.max(...heights) - low > 1) return false;
  const hashes = await Promise.all(NODES.map((n) => hashAt(n, low)));
  const peers = await Promise.all(NODES.map((n) => rpc(n, "net_peerCount")));
  return new Set(hashes).size === 1 && peers.every((p) => Number(p) === 2);
}
const advance = async (node, blocks) => {
  const from = await height(node);
  await waitFor(async () => (await height(node)) >= from + blocks, `${blocks} blocks on ${node}`);
};
const chainOf = async (node, from) => {
  const chain = new Map();
  for (let n = from; n <= (await height(node)); n++) chain.set(n, await hashAt(node, n));
  return chain;
};
/** Number of blocks of a saved chain that are no longer in the node's main chain. */
const replaced = async (node, chain) => {
  let count = 0;
  for (const [n, hash] of chain) if ((await hashAt(node, n)) !== hash) count++;
  return count;
};
const newDiploma = () => "0x" + createHash("sha256").update(randomBytes(64)).digest("hex");
const statusOn = async (node, diploma) => STATUS[Number(await reader[node].verify(diploma))];
const statusBecomes = (node, diploma, status) =>
  waitFor(async () => (await statusOn(node, diploma)) === status, `${status} on ${node}`);
const blockOf = async (node, hash) => Number((await rpc(node, "eth_getTransactionReceipt", hash))?.blockNumber ?? NaN);

const results = { network, stoppedNode: [], disconnectedNode: [], partition: [], producers: [] };

async function stoppedNode() {
  log(`# Test 1: the verifier is stopped, a diploma is issued, the verifier restarts`);
  const diploma = newDiploma();
  const before = await height("verifier");
  shell(`network/${network}/stop.sh`, "verifier");
  await (await registry.issue(diploma)).wait();
  log("diploma issued by the university while the verifier is stopped");
  await advance("ministry", BLOCKS_APART);
  await showState(diploma);
  shell(`network/${network}/start.sh`, "verifier");
  const caughtUp = await waitFor(agree, "synchronisation");
  const missed = (await height("ministry")) - before;
  await statusBecomes("verifier", diploma, "Valid");
  log(`verifier synchronised ${caughtUp} s after its restart, ${missed} blocks recovered`);
  await showState(diploma);
  results.stoppedNode.push({ blocksMissed: missed, resyncSeconds: caughtUp });
}

async function disconnectedNode() {
  log(`# Test 2: the verifier keeps running but is disconnected while a diploma is revoked`);
  const diploma = newDiploma();
  await (await registry.issue(diploma)).wait();
  await statusBecomes("verifier", diploma, "Valid");
  shell("network/partition.sh", network, "split", "verifier");
  const splitAt = await height("verifier");
  await (await registry.revoke(diploma, 1)).wait();
  log("diploma revoked by the university, which the verifier cannot see");
  await advance("ministry", BLOCKS_APART);
  await showState(diploma);
  const answer = await statusOn("verifier", diploma);
  const last = await rpc("verifier", "eth_getBlockByNumber", "latest", false);
  const age = Math.round(Date.now() / 1000 - Number(last.timestamp));
  const alone = await chainOf("verifier", splitAt);
  log(`the disconnected verifier answers ${answer}; its last block is ${age} s old`);
  const from = performance.now();
  shell("network/partition.sh", network, "join", "verifier");
  await waitFor(agree, "synchronisation");
  const resync = seconds(from);
  await statusBecomes("verifier", diploma, "Revoked");
  const dropped = await replaced("verifier", alone);
  log(`all nodes agree ${resync} s after reconnection; ${dropped} blocks of the verifier were discarded`);
  await showState(diploma);
  results.disconnectedNode.push({ answerWhileDisconnected: answer, lastBlockAgeSeconds: age, ownBlocks: alone.size - 1, discardedBlocks: dropped, resyncSeconds: resync });
}

async function partition() {
  log(`# Test 3: the university is cut off, and issues a diploma on its side`);
  const diploma = newDiploma();
  shell("network/partition.sh", network, "split", "university");
  const splitAt = Math.min(await height("university"), await height("ministry"));
  const tx = await registry.issue(diploma, { gasLimit: 100_000 });
  log("diploma sent to the university node");
  await advance("ministry", BLOCKS_APART);
  await showState(diploma);
  const chains = { university: await chainOf("university", splitAt), ministry: await chainOf("ministry", splitAt) };
  const firstBlock = await blockOf("university", tx.hash);
  const answers = Object.fromEntries(await Promise.all(NODES.map(async (n) => [n, await statusOn(n, diploma)])));
  const from = performance.now();
  shell("network/partition.sh", network, "join", "university");
  await waitFor(agree, "synchronisation");
  const resync = seconds(from);
  const discarded = { university: await replaced("university", chains.university), ministry: await replaced("ministry", chains.ministry) };
  log(`all nodes agree ${resync} s after reconnection; discarded blocks: university ${discarded.university}, ministry ${discarded.ministry}`);
  await showState(diploma);
  await statusBecomes("verifier", diploma, "Valid");
  const validAfter = seconds(from);
  const finalBlock = await blockOf("verifier", tx.hash);
  log(`diploma valid on the verifier ${validAfter} s after reconnection, in block ${finalBlock} (during the partition: ${firstBlock ? `block ${firstBlock} of the university` : "waiting"})`);
  results.partition.push({
    statusDuringPartition: answers, blocksUniversity: chains.university.size - 1, blocksMinistry: chains.ministry.size - 1,
    discarded, resyncSeconds: resync, diplomaBlockDuring: firstBlock || null, diplomaBlockAfter: finalBlock, validOnVerifierSeconds: validAfter,
  });
}

/** Counts the blocks produced in a fixed time with 3, 2 then 1 running nodes. */
async function producers() {
  log(`# Test 4: block production with 3, 2 and 1 nodes, ${WINDOW} s each`);
  const count = async (running) => {
    await sleep(3);
    const from = await height("university");
    await sleep(WINDOW);
    const blocks = (await height("university")) - from;
    log(`${running} node${running > 1 ? "s" : ""} running: ${blocks} blocks in ${WINDOW} s`);
    results.producers.push({ running, blocks, seconds: WINDOW });
  };
  await count(3);
  shell(`network/${network}/stop.sh`, "verifier");
  await count(2);
  shell(`network/${network}/stop.sh`, "ministry");
  const diploma = newDiploma();
  const tx = await registry.issue(diploma, { gasLimit: 100_000 });
  log("diploma sent with only the university running");
  await count(1);
  const alone = await blockOf("university", tx.hash);
  log(alone ? `the university alone put the diploma in block ${alone}` : "the diploma is still waiting");
  await showState(diploma);
  shell(`network/${network}/start.sh`, "ministry");
  const from = performance.now();
  await advance("university", 1);
  const resumed = seconds(from);
  await waitFor(async () => (await blockOf("university", tx.hash)) > 0, "diploma in a block");
  log(`two nodes again: next block ${resumed} s after the ministry's restart, diploma in block ${await blockOf("university", tx.hash)}`);
  results.nextBlockAfterMinistryRestartSeconds = resumed;
  shell(`network/${network}/start.sh`, "verifier");
  await waitFor(agree, "synchronisation");
  await showState(diploma);
}

log(`# Resilience tests on ${network}, temporary copy of the network`);
await waitFor(agree, "initial synchronisation");
await showState();
for (const test of [stoppedNode, disconnectedNode, partition]) {
  for (let run = 1; run <= RUNS; run++) {
    log();
    log(`## Run ${run} of ${RUNS}`);
    await test();
  }
}
log();
await producers();
log();
log("# All tests completed");
const file = join(import.meta.dirname, "results", network);
writeFileSync(`${file}.txt`, lines.join("\n") + "\n");
writeFileSync(`${file}.json`, JSON.stringify(results, null, 2) + "\n");
process.exit(0);
