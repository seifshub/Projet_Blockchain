import { createHash } from "node:crypto";
import { expect } from "chai";
import { network } from "hardhat";
import { buildTree, proofOf } from "../app/merkle.js";

const { ethers } = await network.create();

const Status = { Unknown: 0n, Valid: 1n, Revoked: 2n };
const Reason = { IssuedInError: 0n, Fraud: 1n, AdministrativeDecision: 2n, Other: 3n };

// Fictional diplomas: the contract only ever sees the SHA-256 of a file.
const sha256 = (content) => "0x" + createHash("sha256").update(content).digest("hex");
const diploma = sha256("fictional diploma");
const promotion = Array.from({ length: 10 }, (_, i) => sha256(`fictional diploma ${i}`));

describe("CertificateRegistry", () => {
  let registry, ministry, university, stranger;
  let ADMIN, ISSUER;

  beforeEach(async () => {
    [ministry, university, stranger] = await ethers.getSigners();
    registry = await ethers.deployContract("CertificateRegistry", [university.address], ministry);
    ADMIN = await registry.DEFAULT_ADMIN_ROLE();
    ISSUER = await registry.ISSUER_ROLE();
    registry = registry.connect(university);
  });

  const unauthorised = (call, account, role) =>
    expect(call)
      .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount")
      .withArgs(account.address, role);

  async function issuePromotion() {
    const tree = buildTree(promotion);
    await registry.issueBatch(tree.root, promotion.length);
    return { tree, batchId: 1n };
  }

  describe("The eight cases of the brief", () => {
    it("1. issues a diploma", async () => {
      await expect(registry.issue(diploma))
        .to.emit(registry, "CertificateIssued")
        .withArgs(diploma, university.address);
      const block = await ethers.provider.getBlock("latest");
      expect(await registry.certificates(diploma)).to.deep.equal([university.address, BigInt(block.timestamp)]);
    });

    it("2. rejects a second issuance of the same diploma", async () => {
      await registry.issue(diploma);
      await expect(registry.issue(diploma))
        .to.be.revertedWithCustomError(registry, "AlreadyIssued")
        .withArgs(diploma);
    });

    it("3. rejects issuance by an unauthorised account", async () => {
      await unauthorised(registry.connect(stranger).issue(diploma), stranger, ISSUER);
      expect(await registry.verify(diploma)).to.equal(Status.Unknown);
    });

    it("4. verifies a diploma", async () => {
      expect(await registry.verify(diploma)).to.equal(Status.Unknown);
      await registry.issue(diploma);
      expect(await registry.connect(stranger).verify(diploma)).to.equal(Status.Valid);
      expect(await registry.verify(sha256("fictional diploma, modified"))).to.equal(Status.Unknown);
    });

    it("5. revokes a diploma with a reason", async () => {
      await registry.issue(diploma);
      await expect(registry.revoke(diploma, Reason.Fraud))
        .to.emit(registry, "CertificateRevoked")
        .withArgs(diploma, university.address, Reason.Fraud);
      const { revokedBy, reason } = await registry.revocations(diploma);
      expect([revokedBy, reason]).to.deep.equal([university.address, Reason.Fraud]);
    });

    it("6. reports a revoked diploma as revoked", async () => {
      await registry.issue(diploma);
      await registry.revoke(diploma, Reason.IssuedInError);
      expect(await registry.verify(diploma)).to.equal(Status.Revoked);
    });

    it("7. accepts a valid Merkle proof for every diploma of a batch", async () => {
      const { tree, batchId } = await issuePromotion();
      for (const fingerprint of promotion) {
        expect(await registry.verifyInBatch(batchId, fingerprint, proofOf(tree, fingerprint))).to.equal(Status.Valid);
      }
    });

    it("8. rejects an incorrect Merkle proof", async () => {
      const { tree, batchId } = await issuePromotion();
      const proof = proofOf(tree, promotion[0]);
      const altered = [proof[0].replace(/.$/, (c) => (c === "0" ? "1" : "0")), ...proof.slice(1)];
      const rejected = {
        "one digit changed": [batchId, promotion[0], altered],
        "one element missing": [batchId, promotion[0], proof.slice(1)],
        "proof of another diploma": [batchId, promotion[0], proofOf(tree, promotion[1])],
        "empty proof": [batchId, promotion[0], []],
        "diploma outside the batch": [batchId, diploma, proof],
        "batch that does not exist": [batchId + 1n, promotion[0], proof],
      };
      for (const [name, args] of Object.entries(rejected)) {
        expect(await registry.verifyInBatch(...args), name).to.equal(Status.Unknown);
      }
    });
  });

  describe("Roles", () => {
    it("gives ADMIN to the ministry only and ISSUER to the university only", async () => {
      const roles = async (a) => [await registry.hasRole(ADMIN, a.address), await registry.hasRole(ISSUER, a.address)];
      expect(await roles(ministry)).to.deep.equal([true, false]);
      expect(await roles(university)).to.deep.equal([false, true]);
      expect(await roles(stranger)).to.deep.equal([false, false]);
    });

    it("does not let the ministry issue or revoke diplomas", async () => {
      await registry.issue(diploma);
      await unauthorised(registry.connect(ministry).issue(promotion[0]), ministry, ISSUER);
      await unauthorised(registry.connect(ministry).revoke(diploma, Reason.Other), ministry, ISSUER);
    });

    it("lets only the ministry approve and remove an issuer", async () => {
      await unauthorised(registry.grantRole(ISSUER, stranger.address), university, ADMIN);
      await registry.connect(ministry).grantRole(ISSUER, stranger.address);
      await registry.connect(stranger).issue(diploma);

      await registry.connect(ministry).revokeRole(ISSUER, stranger.address);
      await unauthorised(registry.connect(stranger).issue(promotion[0]), stranger, ISSUER);
      expect(await registry.verify(diploma), "earlier diplomas stay valid").to.equal(Status.Valid);
    });
  });

  describe("Batches", () => {
    it("records the batch and emits an event", async () => {
      const { root } = buildTree(promotion);
      await expect(registry.issueBatch(root, promotion.length))
        .to.emit(registry, "BatchIssued")
        .withArgs(1n, root, university.address, promotion.length);
      const batch = await registry.batches(1n);
      expect([batch.root, batch.issuer, batch.size]).to.deep.equal([root, university.address, 10n]);
      expect(await registry.batchIdOf(root)).to.equal(1n);
    });

    it("rejects a duplicate, an empty batch and an unauthorised account", async () => {
      const { tree } = await issuePromotion();
      await expect(registry.issueBatch(tree.root, 10))
        .to.be.revertedWithCustomError(registry, "BatchAlreadyIssued")
        .withArgs(1n);
      await expect(registry.issueBatch(ethers.ZeroHash, 10)).to.be.revertedWithCustomError(registry, "EmptyBatch");
      await expect(registry.issueBatch(diploma, 0)).to.be.revertedWithCustomError(registry, "EmptyBatch");
      await unauthorised(registry.connect(stranger).issueBatch(diploma, 10), stranger, ISSUER);
    });

    it("revokes one diploma without affecting the rest of the batch", async () => {
      const { tree, batchId } = await issuePromotion();
      const [revoked, ...others] = promotion;
      await expect(registry.revokeInBatch(batchId, revoked, proofOf(tree, revoked), Reason.AdministrativeDecision))
        .to.emit(registry, "CertificateRevoked")
        .withArgs(revoked, university.address, Reason.AdministrativeDecision);

      expect(await registry.verifyInBatch(batchId, revoked, proofOf(tree, revoked))).to.equal(Status.Revoked);
      expect(await registry.verify(revoked), "also without the proof").to.equal(Status.Revoked);
      for (const fingerprint of others) {
        expect(await registry.verifyInBatch(batchId, fingerprint, proofOf(tree, fingerprint))).to.equal(Status.Valid);
      }
    });

    it("cannot revoke a diploma that is not in the batch", async () => {
      const { tree, batchId } = await issuePromotion();
      await expect(registry.revokeInBatch(batchId, diploma, proofOf(tree, promotion[0]), Reason.Fraud))
        .to.be.revertedWithCustomError(registry, "NotInBatch")
        .withArgs(batchId, diploma);
    });
  });

  describe("Revocation rules", () => {
    it("rejects an unknown diploma, a second revocation and an unauthorised account", async () => {
      await expect(registry.revoke(diploma, Reason.Fraud))
        .to.be.revertedWithCustomError(registry, "NotIssued")
        .withArgs(diploma);
      await registry.issue(diploma);
      await unauthorised(registry.connect(stranger).revoke(diploma, Reason.Fraud), stranger, ISSUER);
      await registry.revoke(diploma, Reason.Fraud);
      await expect(registry.revoke(diploma, Reason.Other))
        .to.be.revertedWithCustomError(registry, "AlreadyRevoked")
        .withArgs(diploma);
    });

    it("rejects a reason outside the list", async () => {
      await registry.issue(diploma);
      await expect(registry.revoke(diploma, 4)).to.be.revertedWithoutReason(ethers);
    });

    it("does not let a revoked diploma be issued again", async () => {
      const { tree, batchId } = await issuePromotion();
      await registry.revokeInBatch(batchId, promotion[0], proofOf(tree, promotion[0]), Reason.Fraud);
      await expect(registry.issue(promotion[0])).to.be.revertedWithCustomError(registry, "AlreadyRevoked");

      await registry.issue(diploma);
      await registry.revoke(diploma, Reason.Fraud);
      await expect(registry.issue(diploma)).to.be.revertedWithCustomError(registry, "AlreadyIssued");
    });

    it("rejects an empty fingerprint", async () => {
      await expect(registry.issue(ethers.ZeroHash)).to.be.revertedWithCustomError(registry, "EmptyFingerprint");
    });
  });

  describe("Merkle convention", () => {
    // Recomputed by hand from the documented rules, without the Merkle library.
    const { keccak256, concat } = ethers;
    const leaf = (fingerprint) => keccak256(keccak256(fingerprint)); // abi.encode(bytes32) is the value itself
    const node = (a, b) => keccak256(concat(BigInt(a) < BigInt(b) ? [a, b] : [b, a]));

    it("gives the same leaves in the contract, the application and by hand", async () => {
      const tree = buildTree(promotion);
      for (const fingerprint of promotion) {
        expect(await registry.leafOf(fingerprint)).to.equal(leaf(fingerprint));
        expect(tree.leafHash([fingerprint])).to.equal(leaf(fingerprint));
      }
    });

    it("gives the same root for two diplomas, whatever their order", async () => {
      const [a, b] = promotion;
      expect(buildTree([a, b]).root).to.equal(node(leaf(a), leaf(b)));
      expect(buildTree([b, a]).root).to.equal(buildTree([a, b]).root);
    });

    it("works for every batch size from 1 to 9", async () => {
      for (let size = 1; size <= 9; size++) {
        const batch = promotion.slice(0, size);
        const tree = buildTree(batch);
        await registry.issueBatch(tree.root, size);
        for (const f of batch) {
          expect(await registry.verifyInBatch(size, f, proofOf(tree, f)), `size ${size}`).to.equal(Status.Valid);
        }
      }
    });

    it("does not accept an inner node of the tree as a diploma", async () => {
      const [a, b, c, d] = promotion;
      const inner = node(leaf(a), leaf(b));
      const other = node(leaf(c), leaf(d));
      await registry.issueBatch(node(inner, other), 4);
      expect(await registry.verifyInBatch(1n, inner, [other])).to.equal(Status.Unknown);
    });

    it("refuses to build a batch containing the same diploma twice", () => {
      expect(() => buildTree([diploma, diploma])).to.throw("appears twice");
    });
  });
});
