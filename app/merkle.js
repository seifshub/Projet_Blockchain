// Merkle tree of a class. This is the only place where the application side of the
// convention is defined; the contract side is in contracts/CertificateRegistry.sol.
//
// - leaf  = keccak256(keccak256(abi.encode(fingerprint)))
// - nodes = keccak256 of the two children sorted in ascending order
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";

/**
 * @param {string[]} fingerprints SHA-256 fingerprints, as 0x-prefixed hex strings
 */
export function buildTree(fingerprints) {
  if (new Set(fingerprints.map((f) => f.toLowerCase())).size !== fingerprints.length) {
    throw new Error("The same diploma appears twice in the batch");
  }
  return StandardMerkleTree.of(
    fingerprints.map((f) => [f]),
    ["bytes32"],
  );
}

/** Merkle proof of one diploma: the ordered list of sibling hashes up to the root. */
export function proofOf(tree, fingerprint) {
  return tree.getProof([fingerprint]);
}
