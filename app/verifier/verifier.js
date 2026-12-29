// Page of the recruiter. It reads the verifier node directly, with read-only calls:
// eth_call for the contract, plus the chain ID, the contract code and the latest block.
import { Contract, FetchRequest, JsonRpcProvider } from "./ethers.js";
import { parseProofFile, ProofFileError } from "./proof.js";
import { $, facts, locked, readPdf, REASONS, show } from "./ui.js";
import { READ_ABI, verifyDiploma } from "./verify.js";

const TIMEOUT = 5000;
const OLD_BLOCK = 120; // seconds; our networks produce a block every 5 seconds or so

const formatDate = (seconds) =>
  new Date(seconds * 1000).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" });

/** Connects to the node and finds the official contract of the chain it follows. */
async function connect() {
  const config = await fetch("/api/config").then((r) => r.json()).catch(() => {
    throw new Error("The verification application does not answer: is it still running in the terminal?");
  });
  const request = new FetchRequest(config.node);
  request.timeout = TIMEOUT;
  // staticNetwork: without it, ethers would keep retrying when the node is stopped.
  const open = (chainId) => new JsonRpcProvider(request, chainId, { staticNetwork: true, batchMaxCount: 1 });

  let chainId;
  try {
    chainId = Number(await open(1).send("eth_chainId", []));
  } catch {
    throw new Error("The verifier node does not answer: is the network running?");
  }
  const trusted = config.registries.find((r) => r.chainId === chainId);
  if (!trusted) throw new Error(`No official registry is known for blockchain ${chainId}`);
  const provider = open(chainId);
  if ((await provider.getCode(trusted.contractAddress)) === "0x") {
    throw new Error("The official registry is not on this node's blockchain: it may still be synchronising");
  }
  const block = await provider.getBlock("latest");
  return { trusted, block, registry: new Contract(trusted.contractAddress, READ_ABI, provider) };
}

const TITLES = {
  Valid: ["good", "Valid diploma"],
  Revoked: ["bad", "Revoked diploma"],
  Unknown: ["neutral", "Unknown or invalid diploma"],
};

async function verify() {
  const [pdfFile] = $("pdf").files;
  const [proofFile] = $("proof").files;
  const { name, fingerprint } = await readPdf(pdfFile);
  const { registry, trusted, block } = await connect();
  drawNetwork(trusted);

  let result;
  try {
    const proof = proofFile ? parseProofFile(await proofFile.text()) : null;
    result = { proof, ...(await verifyDiploma({ registry, trusted, fingerprint, proof })) };
  } catch (error) {
    // A damaged proof file is an answer about the diploma. A node error is not.
    if (!(error instanceof ProofFileError)) throw error;
    result = { status: "Unknown", reason: error.message };
  }

  const age = Math.round(Date.now() / 1000 - block.timestamp);
  const [kind, title] = TITLES[result.status];
  show($("result"), kind, title, result.reason + ".",
    facts([
      ["File", name],
      ["SHA-256 fingerprint", fingerprint],
      ...(result.issuedAt ? [["Issued on", formatDate(result.issuedAt)]] : []),
      ...(result.revocation ? [["Revoked on", formatDate(result.revocation.revokedAt)], ["Revocation reason", REASONS[result.revocation.reason]]] : []),
      ["Checked at block", `${block.number}, ${formatDate(block.timestamp)}`],
    ]),
    ...(age > OLD_BLOCK ? [`Warning: this node has received no block for ${Math.round(age / 60)} minutes. A recent issuance or revocation may be missing.`] : []));
}

function drawNetwork({ network, chainId, contractAddress }) {
  $("network").replaceChildren(`${network === "pow" ? "PoW" : "PoA"} network, chain ${chainId}`,
    document.createElement("br"), `Official registry ${contractAddress}`);
}

$("verify").addEventListener("click", () => {
  show($("result"), "wait", "Checking…");
  locked(verify).catch((error) =>
    show($("result"), "wait", "Verification impossible", error.message, "This says nothing about the diploma."));
});

// A result must never stay on screen next to another file.
for (const id of ["pdf", "proof"]) {
  $(id).addEventListener("change", () => {
    $("result").hidden = true;
    $("verify").disabled = $("pdf").files.length === 0;
  });
}

connect().then(({ trusted }) => drawNetwork(trusted), (error) => ($("network").textContent = error.message));
