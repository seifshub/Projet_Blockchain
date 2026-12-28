// Verification application of the recruiter.
// Usage: node app/verifier/server.js, then open http://127.0.0.1:3002
//
// This server only delivers the page and the official contract addresses. The page
// computes the fingerprint and queries the recruiter's own node by itself: there is no
// account, no key and no server of the university involved.
import { join } from "node:path";
import { loadDeployment, nodeUrl } from "../../scripts/lib/networks.js";
import { serve } from "../server.js";

const PORT = 3002; // allowed by the verifier node, see RECRUITER_PAGE in network/common.sh
const APP = join(import.meta.dirname, "..");
const NODE = nodeUrl("verifier");

/** Contracts the recruiter trusts, as published by the ministry in deployments/. */
function registries() {
  return ["pow", "poa"]
    .map(loadDeployment)
    .filter(Boolean)
    .map(({ network, chainId, address }) => ({ network, chainId, contractAddress: address }));
}

try {
  await serve({
    port: PORT,
    files: {
      "/": join(APP, "verifier/index.html"),
      "/verifier.js": join(APP, "verifier/verifier.js"),
      "/verify.js": join(APP, "verify.js"),
      "/proof.js": join(APP, "proof.js"),
      "/ui.js": join(APP, "ui.js"),
      "/style.css": join(APP, "style.css"),
      "/ethers.js": join(APP, "../node_modules/ethers/dist/ethers.min.js"),
    },
    api: { "GET /api/config": async () => ({ node: NODE, registries: registries() }) },
    connect: [NODE],
  });
  console.log(`Verification application: http://127.0.0.1:${PORT}\nPress Ctrl+C to stop.`);
} catch (error) {
  console.error(`Error: ${error.message}`);
  process.exit(1);
}
