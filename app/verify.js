// Verification of a diploma, with read-only calls. Used by the recruiter's page and by
// the tests.
import { sameHex } from "./proof.js";

const STATUS = ["Unknown", "Valid", "Revoked"];
const OLD_BLOCK = 120; // seconds; our networks produce a block every 5 seconds or so

/** The only functions a recruiter needs. All are views: no transaction is possible. */
export const READ_ABI = [
  "function verify(bytes32 fingerprint) view returns (uint8)",
  "function verifyInBatch(uint256 batchId, bytes32 fingerprint, bytes32[] proof) view returns (uint8)",
  "function certificates(bytes32 fingerprint) view returns (address issuer, uint64 issuedAt)",
  "function batches(uint256 batchId) view returns (bytes32 root, address issuer, uint64 issuedAt, uint32 size)",
  "function revocations(bytes32 fingerprint) view returns (address revokedBy, uint64 revokedAt, uint8 reason)",
];

/**
 * @param registry CertificateRegistry contract at the address the recruiter trusts
 * @param trusted { contractAddress, chainId } chosen by the recruiter, never read from the
 *   proof file: a forger could deploy their own contract and build a proof that matches it
 * @param fingerprint fingerprint computed from the PDF, never read from the proof file
 * @param proof content of the proof file, or null for a diploma issued individually
 * @returns {Promise<{status: "Valid"|"Revoked"|"Unknown", reason: string, issuedAt?: number, revocation?: object}>}
 *   Dates are block timestamps, in seconds. Throws if the node does not answer: this says nothing about the diploma.
 */
export async function verifyDiploma({ registry, trusted, fingerprint, proof = null }) {
  const unknown = (reason) => ({ status: "Unknown", reason });
  let record; // the batch or the individual certificate

  if (proof) {
    if (proof.chainId !== trusted.chainId) return unknown("The proof file is for another blockchain");
    if (!sameHex(proof.contractAddress, trusted.contractAddress)) {
      return unknown("The proof file refers to a contract that is not the official registry");
    }
    if (!sameHex(proof.fingerprint, fingerprint)) {
      return unknown("The proof file does not match this PDF: the PDF was modified, or the file belongs to another diploma");
    }
    record = await registry.batches(proof.batchId);
    if (!sameHex(record.root, proof.root)) return unknown("The registry has no such batch with this Merkle root");
  } else {
    record = await registry.certificates(fingerprint);
  }

  const code = proof
    ? await registry.verifyInBatch(proof.batchId, fingerprint, proof.proof)
    : await registry.verify(fingerprint);
  const status = STATUS[Number(code)];
  // 0 for a revoked diploma of a class checked without its proof file.
  const issuedAt = Number(record.issuedAt) || undefined;

  if (status === "Revoked") {
    const { reason, revokedAt } = await registry.revocations(fingerprint);
    return {
      status,
      reason: "The university issued this diploma, then revoked it",
      issuedAt,
      revocation: { reason: Number(reason), revokedAt: Number(revokedAt) },
    };
  }
  if (status === "Valid") {
    return {
      status,
      reason: proof ? `Issued in batch ${proof.batchId} and not revoked` : "Issued individually and not revoked",
      issuedAt,
    };
  }
  return unknown(proof
    ? "The Merkle proof is incorrect"
    : "No diploma with this fingerprint: the PDF was modified, was never issued, or needs its proof file");
}

/**
 * A node cut off from the others keeps answering with what it knew before. The age of its
 * last block is not enough to detect it: in PoW, it keeps mining blocks on its own.
 * @param peers number of nodes connected to the node that answered
 * @param blockAge age of its last block, in seconds
 * @returns {string|null} warning for the recruiter, or null if the node looks up to date
 */
export function outdatedWarning({ peers, blockAge }) {
  let problem;
  if (peers === 0) problem = "is not connected to any other node";
  else if (blockAge > OLD_BLOCK) problem = `has received no block for ${Math.round(blockAge / 60)} minutes`;
  else return null;
  return `Warning: this node ${problem}. A recent issuance or revocation may be missing.`;
}
