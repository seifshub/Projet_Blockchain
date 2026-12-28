// Verification of a diploma, with read-only calls. Used by the recruiter's page and by
// the tests.
import { sameHex } from "./proof.js";

const STATUS = ["Unknown", "Valid", "Revoked"];

/**
 * @param registry CertificateRegistry contract at the address the recruiter trusts
 * @param trusted { contractAddress, chainId } chosen by the recruiter, never read from the
 *   proof file: a forger could deploy their own contract and build a proof that matches it
 * @param fingerprint fingerprint computed from the PDF, never read from the proof file
 * @param proof content of the proof file, or null for a diploma issued individually
 * @returns {Promise<{status: "Valid"|"Revoked"|"Unknown", reason: string, revocation?: object}>}
 *   Throws if the node does not answer: this says nothing about the diploma.
 */
export async function verifyDiploma({ registry, trusted, fingerprint, proof = null }) {
  const unknown = (reason) => ({ status: "Unknown", reason });

  if (proof) {
    if (proof.chainId !== trusted.chainId) return unknown("The proof file is for another blockchain");
    if (!sameHex(proof.contractAddress, trusted.contractAddress)) {
      return unknown("The proof file refers to a contract that is not the official registry");
    }
    if (!sameHex(proof.fingerprint, fingerprint)) {
      return unknown("The proof file does not match this PDF: the PDF was modified, or the file belongs to another diploma");
    }
    const batch = await registry.batches(proof.batchId);
    if (!sameHex(batch.root, proof.root)) return unknown("The registry has no such batch with this Merkle root");
  }

  const code = proof
    ? await registry.verifyInBatch(proof.batchId, fingerprint, proof.proof)
    : await registry.verify(fingerprint);
  const status = STATUS[Number(code)];

  if (status === "Revoked") {
    const { reason, revokedAt } = await registry.revocations(fingerprint);
    return {
      status,
      reason: "The university issued this diploma, then revoked it",
      revocation: { reason: Number(reason), revokedAt: Number(revokedAt) },
    };
  }
  if (status === "Valid") {
    return { status, reason: proof ? `Issued in batch ${proof.batchId} and not revoked` : "Issued individually and not revoked" };
  }
  return unknown(proof
    ? "The Merkle proof is incorrect"
    : "No diploma with this fingerprint: the PDF was modified, was never issued, or needs its proof file");
}
