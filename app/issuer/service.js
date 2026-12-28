// What the university can do with the contract. No HTTP here, so that the tests can use
// it on a simulated network.
import { buildTree, proofOf } from "../merkle.js";
import { makeProofFile, sameHex } from "../proof.js";

const STATUS = ["Unknown", "Valid", "Revoked"];

/** Error caused by the request, whose message can be shown to the user. */
export class RequestError extends Error {}

const REFUSALS = {
  AlreadyIssued: "This diploma has already been issued",
  AlreadyRevoked: "This diploma is revoked",
  NotIssued: "This diploma was not issued individually: add its proof file if it belongs to a class",
  NotInBatch: "The proof file does not match this diploma",
  AccessControlUnauthorizedAccount: "This account does not have the ISSUER role",
};

/** Message for a refusal by the contract, or undefined for any other error. */
function refusalOf(registry, error) {
  // ethers decodes the error of our networks, but not the one of the simulated network.
  const name = error.revert?.name ?? (error.data ? registry.interface.parseError(error.data)?.name : undefined);
  return REFUSALS[name];
}

/**
 * @param registry CertificateRegistry contract connected to the ISSUER account
 * @param chainId chain ID written in the proof files
 */
export function createIssuer(registry, chainId) {
  // One transaction at a time, so that two requests never use the same nonce.
  let queue = Promise.resolve();

  function checkDistinct(fingerprints) {
    if (new Set(fingerprints.map((f) => f.toLowerCase())).size !== fingerprints.length) {
      throw new RequestError("The same diploma appears twice in the class");
    }
  }

  /** Simulates the call to get the reason of a refusal for free, then sends it. */
  function send(method, ...args) {
    const run = queue.then(async () => {
      try {
        await registry[method].staticCall(...args);
      } catch (error) {
        const refusal = refusalOf(registry, error);
        throw refusal ? new RequestError(refusal) : error;
      }
      const receipt = await (await registry[method](...args)).wait();
      return { transactionHash: receipt.hash, blockNumber: receipt.blockNumber, gasUsed: Number(receipt.gasUsed) };
    });
    queue = run.catch(() => {});
    return run;
  }

  const statusOf = async (fingerprint) => STATUS[Number(await registry.verify(fingerprint))];

  return {
    /**
     * Status of each diploma, and the batch made of exactly these diplomas if there is
     * one. The contract only knows the root of a class: a valid diploma of a class is
     * Unknown on its own.
     */
    async status(fingerprints) {
      checkDistinct(fingerprints);
      const [batchId, ...statuses] = await Promise.all([
        fingerprints.length > 0 ? registry.batchIdOf(buildTree(fingerprints).root) : 0n,
        ...fingerprints.map(statusOf),
      ]);
      return { statuses, batchId: Number(batchId) || null };
    },

    issue: (fingerprint) => send("issue", fingerprint),

    /**
     * Issues a class with one transaction and returns one proof file per diploma, in the
     * same order. A class that is already registered only gets its proof files again.
     */
    async issueBatch(fingerprints) {
      checkDistinct(fingerprints);
      const tree = buildTree(fingerprints);
      let batchId = await registry.batchIdOf(tree.root);
      let transaction = null;
      if (batchId === 0n) {
        // The contract only receives the root, so only the application can see this.
        const statuses = await Promise.all(fingerprints.map(statusOf));
        const known = statuses.filter((status) => status !== "Unknown").length;
        if (known > 0) throw new RequestError(`${known} of these diplomas are already issued or revoked`);

        transaction = await send("issueBatch", tree.root, fingerprints.length);
        batchId = await registry.batchIdOf(tree.root);
      }
      const contractAddress = await registry.getAddress();
      const proofs = fingerprints.map((fingerprint) =>
        makeProofFile({ batchId, fingerprint, proof: proofOf(tree, fingerprint), root: tree.root, contractAddress, chainId }),
      );
      return { batchId: Number(batchId), root: tree.root, transaction, proofs };
    },

    /** @param proof content of the proof file, or null for a diploma issued individually */
    async revoke(fingerprint, reason, proof = null) {
      if (!proof) return send("revoke", fingerprint, reason);
      if (!sameHex(proof.fingerprint, fingerprint)) throw new RequestError(REFUSALS.NotInBatch);
      return send("revokeInBatch", proof.batchId, fingerprint, proof.proof, reason);
    },
  };
}
