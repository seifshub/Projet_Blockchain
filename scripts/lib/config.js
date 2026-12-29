// Addresses of our nodes and contracts. Kept apart from networks.js so that the
// recruiter's application does not have to load ethers, which is slow from /mnt/c.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const REPO = join(import.meta.dirname, "../..");
export const CHAIN_ID = { pow: 42, poa: 43 };
const HTTP_PORT = { university: 8042, ministry: 8043, verifier: 8044 };

export const nodeUrl = (node) => `http://127.0.0.1:${HTTP_PORT[node]}`;

export const deploymentFile = (network) => join(REPO, "deployments", `${network}.json`);

/** Address recorded by deploy.js, or null. */
export function loadDeployment(network) {
  const path = deploymentFile(network);
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
}
