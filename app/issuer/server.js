// Issuing application of the university.
// Usage: node app/issuer/server.js pow|poa, then open http://127.0.0.1:3001
//
// This server holds the ISSUER key, decrypted in memory, and signs the transactions. The
// browser never receives the key, and the server never receives the PDF files: the page
// only sends their fingerprints and names.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { connect, deployedRegistry, loadAccount, networkArgument } from "../../scripts/lib/networks.js";
import { parseProofFile } from "../proof.js";
import { HttpError, serve } from "../server.js";
import { createIssuer, RequestError } from "./service.js";

const PORT = 3001;
const MAX_CLASS = 1000;
const APP = join(import.meta.dirname, "..");
const REPO = join(APP, "..");

/** Turns a file name chosen by the user into a safe name for the proof file. */
function proofFileName(name, used) {
  const base = String(name).replace(/\.pdf$/i, "").replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 100) || "diploma";
  let result = base;
  for (let i = 2; used.has(result.toLowerCase()); i++) result = `${base}-${i}`;
  used.add(result.toLowerCase());
  return `${result}.proof.json`;
}

function checkFingerprint(value) {
  if (typeof value !== "string" || !/^0x[0-9a-f]{64}$/i.test(value)) throw new HttpError(400, "Invalid fingerprint");
  return value;
}

/** Runs an operation and translates its errors for the page. */
async function run(operation) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof RequestError) throw new HttpError(409, error.message);
    if (error.code === "INSUFFICIENT_FUNDS") throw new HttpError(409, "The university account has no ether for gas");
    if (error.code === "ECONNREFUSED" || error.code === "ECONNRESET") {
      throw new HttpError(424, "The university node does not answer: is the network running?");
    }
    throw error;
  }
}

async function main() {
  const network = networkArgument();
  const provider = await connect(network, "university");
  const account = await loadAccount(network, "ISSUER", provider);
  const registry = await deployedRegistry(network, account);
  const { chainId } = await provider.getNetwork();
  const contractAddress = await registry.getAddress();
  const issuer = createIssuer(registry, chainId);

  await serve({
    port: PORT,
    files: {
      "/": join(APP, "issuer/index.html"),
      "/issuer.js": join(APP, "issuer/issuer.js"),
      "/proof.js": join(APP, "proof.js"),
      "/ui.js": join(APP, "ui.js"),
      "/style.css": join(APP, "style.css"),
    },
    api: {
      "GET /api/info": async () => ({ network, chainId: Number(chainId), contractAddress, account: account.address }),

      "POST /api/status": ({ fingerprints }) => {
        if (!Array.isArray(fingerprints) || fingerprints.length > MAX_CLASS) throw new HttpError(400, "Invalid list");
        return run(() => issuer.status(fingerprints.map(checkFingerprint)));
      },

      "POST /api/issue": ({ fingerprint }) => run(() => issuer.issue(checkFingerprint(fingerprint))),

      "POST /api/issue-batch": ({ diplomas }) => {
        if (!Array.isArray(diplomas) || diplomas.length === 0 || diplomas.length > MAX_CLASS) {
          throw new HttpError(400, `A class has 1 to ${MAX_CLASS} diplomas`);
        }
        const fingerprints = diplomas.map((d) => checkFingerprint(d?.fingerprint));
        return run(async () => {
          const { proofs, ...batch } = await issuer.issueBatch(fingerprints);
          // The root is part of the name: batch numbers start again at 1 on a new chain.
          const folder = join(REPO, "proofs", network, `batch-${batch.batchId}-${batch.root.slice(2, 10)}`);
          mkdirSync(folder, { recursive: true });
          const used = new Set();
          const files = proofs.map((content, i) => ({ name: proofFileName(diplomas[i].name, used), content }));
          for (const { name, content } of files) writeFileSync(join(folder, name), JSON.stringify(content, null, 2) + "\n");
          return { ...batch, folder: relative(REPO, folder), files };
        });
      },

      "POST /api/revoke": ({ fingerprint, reason, proofFile }) => {
        checkFingerprint(fingerprint);
        if (!Number.isInteger(reason) || reason < 0 || reason > 3) throw new HttpError(400, "Invalid reason");
        let proof = null;
        if (proofFile != null) {
          try {
            proof = parseProofFile(String(proofFile));
          } catch (error) {
            throw new HttpError(400, error.message);
          }
        }
        return run(() => issuer.revoke(fingerprint, reason, proof));
      },
    },
  });
  console.log(`Issuing application on ${network}: http://127.0.0.1:${PORT}\nPress Ctrl+C to stop.`);
}

main().catch((error) => {
  console.error(`Error: ${error.message}`);
  process.exit(1);
});
