// Access to our two networks from the scripts: nodes, accounts, deployed contract.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Contract, JsonRpcProvider, Wallet } from "ethers";
import { CHAIN_ID, loadDeployment, nodeUrl, REPO } from "./config.js";

export { deploymentFile, loadDeployment } from "./config.js";

const DATA_ROOT = process.env.DIPLOMA_DATA ?? join(homedir(), "diploma-network");

/** Reads the network name from the command line and checks it. */
export function networkArgument() {
  const name = process.argv[2];
  if (!(name in CHAIN_ID)) {
    console.error(`Usage: node ${process.argv[1]} pow|poa`);
    process.exit(1);
  }
  return name;
}

/** Connects to the node of one organisation and checks that it is on the right chain. */
export async function connect(network, node) {
  const provider = new JsonRpcProvider(nodeUrl(node), CHAIN_ID[network], { staticNetwork: true, pollingInterval: 500 });
  let chainId;
  try {
    chainId = Number(await provider.send("eth_chainId", []));
  } catch {
    throw new Error(`The ${node} node does not answer: run network/${network}/start.sh first`);
  }
  if (chainId !== CHAIN_ID[network]) {
    throw new Error(`Chain ${chainId} is running, expected ${CHAIN_ID[network]} (${network})`);
  }
  return provider;
}

/**
 * Loads the account of a role from the node's encrypted keystore. The key is only
 * decrypted in the memory of this process.
 *
 * Block signers are unlocked in PoA, so the roles use separate accounts there
 * (admin.txt, issuer.txt). In PoW nothing is unlocked and each node has one account.
 */
export async function loadAccount(network, role, provider) {
  const [node, label] = { ADMIN: ["ministry", "admin"], ISSUER: ["university", "issuer"] }[role];
  const dir = join(DATA_ROOT, network, node);
  const read = (file) => readFileSync(join(dir, file), "utf8").trim();
  if (network === "poa" && !existsSync(join(dir, `${label}.txt`))) {
    throw new Error(`No ${role} account yet: run network/poa/setup.sh`);
  }
  const address = read(network === "poa" ? `${label}.txt` : "address.txt");
  const suffix = address.slice(2).toLowerCase();
  const file = readdirSync(join(dir, "keystore")).find((name) => name.toLowerCase().endsWith(suffix));
  if (!file) throw new Error(`No key for ${address} in ${dir}/keystore`);
  const wallet = await Wallet.fromEncryptedJson(read(join("keystore", file)), read("password.txt"));
  return wallet.connect(provider);
}

/** Compiled contract, produced by `npx hardhat build`. */
export function loadArtifact() {
  const path = join(REPO, "artifacts/contracts/CertificateRegistry.sol/CertificateRegistry.json");
  if (!existsSync(path)) throw new Error("Contract not compiled: run npx hardhat build first");
  return JSON.parse(readFileSync(path, "utf8"));
}

/** The deployed contract. `runner` is a provider (read only) or an account. */
export async function deployedRegistry(network, runner) {
  const deployment = loadDeployment(network);
  const provider = runner.provider ?? runner;
  if (!deployment || (await provider.getCode(deployment.address)) === "0x") {
    throw new Error(`No contract on this chain: run node scripts/deploy.js ${network}`);
  }
  return new Contract(deployment.address, loadArtifact().abi, runner);
}

/** Waits until a node has received a given block. */
export async function waitForBlock(provider, number) {
  while ((await provider.getBlockNumber()) < number) {
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
