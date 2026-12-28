// Proof file (JSON) given to each graduate of a class, next to the PDF. It contains no
// personal data. Used by the server, the browser and the tests, so it imports nothing.

const HASH = /^0x[0-9a-f]{64}$/i;
const ADDRESS = /^0x[0-9a-f]{40}$/i;
const MAX_HASHES = 32; // enough for a batch of 4 billion diplomas

/** The proof file is malformed. The message can be shown to the user. */
export class ProofFileError extends Error {}

/** Groups the six fields required by the brief. */
export function makeProofFile({ batchId, fingerprint, proof, root, contractAddress, chainId }) {
  return { batchId: Number(batchId), fingerprint, proof, root, contractAddress, chainId: Number(chainId) };
}

/** Reads a proof file. Throws a ProofFileError if it is malformed. */
export function parseProofFile(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ProofFileError("The proof file is not valid JSON");
  }
  const rules = {
    batchId: (v) => Number.isSafeInteger(v) && v > 0,
    fingerprint: (v) => typeof v === "string" && HASH.test(v),
    proof: (v) => Array.isArray(v) && v.length <= MAX_HASHES && v.every((h) => typeof h === "string" && HASH.test(h)),
    root: (v) => typeof v === "string" && HASH.test(v),
    contractAddress: (v) => typeof v === "string" && ADDRESS.test(v),
    chainId: (v) => Number.isSafeInteger(v) && v > 0,
  };
  for (const [field, isValid] of Object.entries(rules)) {
    if (!isValid(data?.[field])) throw new ProofFileError(`The proof file has a missing or incorrect field: ${field}`);
  }
  return makeProofFile(data);
}

/** SHA-256 fingerprint of a file, computed locally: works in the browser and in Node.js. */
export async function fingerprintOf(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return "0x" + Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

export const sameHex = (a, b) => a.toLowerCase() === b.toLowerCase();
