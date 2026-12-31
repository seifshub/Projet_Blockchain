import { expect } from "chai";
import { network } from "hardhat";
import { createIssuer } from "../app/issuer/service.js";
import { fingerprintOf, makeProofFile, parseProofFile } from "../app/proof.js";
import { outdatedWarning, READ_ABI, verifyDiploma } from "../app/verify.js";

const { ethers } = await network.create();

const CHAIN_ID = 43;
const FRAUD = 1;
const ISSUED_IN_ERROR = 0;
const pdf = (name) => new TextEncoder().encode(`%PDF- fictional diploma ${name}`);

describe("Application", () => {
  let registry, issuer, asRecruiter, trusted, single, promotion;

  beforeEach(async () => {
    const [ministry, university, recruiter] = await ethers.getSigners();
    const contract = await ethers.deployContract("CertificateRegistry", [university.address], ministry);
    registry = contract.connect(university);
    asRecruiter = new ethers.Contract(await contract.getAddress(), READ_ABI, recruiter);
    issuer = createIssuer(registry, CHAIN_ID);
    trusted = { contractAddress: await contract.getAddress(), chainId: CHAIN_ID };
    single = await fingerprintOf(pdf("single"));
    promotion = await Promise.all(Array.from({ length: 10 }, (_, i) => fingerprintOf(pdf(i))));
  });

  const verify = (fingerprint, proof) => verifyDiploma({ registry: asRecruiter, trusted, fingerprint, proof });
  const refusal = (promise) => promise.then(() => "accepted", (error) => error.message);

  describe("Validation scenarios of the brief", () => {
    it("1. verifies a diploma issued individually", async () => {
      expect((await verify(single)).status).to.equal("Unknown");
      await issuer.issue(single);
      const result = await verify(single);
      expect(result.status).to.equal("Valid");
      expect(result.issuedAt).to.equal(Number((await registry.certificates(single)).issuedAt)).and.above(0);
    });

    it("2. rejects a modified PDF, with or without a proof file", async () => {
      await issuer.issue(single);
      const { proofs } = await issuer.issueBatch(promotion);
      expect((await verify(await fingerprintOf(pdf("single ")))).status).to.equal("Unknown");
      const result = await verify(await fingerprintOf(pdf("0 ")), proofs[0]);
      expect(result.status).to.equal("Unknown");
      expect(result.reason).to.include("does not match this PDF");
    });

    it("3. reports a revoked diploma with its reason, without affecting its class", async () => {
      await issuer.issue(single);
      await issuer.revoke(single, FRAUD);
      const result = await verify(single);
      expect(result.status).to.equal("Revoked");
      expect(result.revocation.reason).to.equal(FRAUD);

      const { proofs } = await issuer.issueBatch(promotion);
      await issuer.revoke(promotion[0], ISSUED_IN_ERROR, proofs[0]);
      expect((await verify(promotion[0], proofs[0])).status).to.equal("Revoked");
      expect((await verify(promotion[0])).status).to.equal("Revoked");
      expect((await verify(promotion[1], proofs[1])).status).to.equal("Valid");
    });

    it("4. does not let an unauthorised account issue diplomas", async () => {
      const [, , stranger] = await ethers.getSigners();
      const intruder = createIssuer(registry.connect(stranger), CHAIN_ID);
      expect(await refusal(intruder.issue(single))).to.equal("This account does not have the ISSUER role");
      expect(await refusal(intruder.issueBatch(promotion))).to.equal("This account does not have the ISSUER role");
      expect((await verify(single)).status).to.equal("Unknown");
    });

    it("5. verifies every diploma of a class with its proof file", async () => {
      const { proofs } = await issuer.issueBatch(promotion);
      for (const [i, fingerprint] of promotion.entries()) {
        const file = parseProofFile(JSON.stringify(proofs[i])); // as written on disk
        expect((await verify(fingerprint, file)).status).to.equal("Valid");
      }
      expect((await verify(promotion[0])).status).to.equal("Unknown"); // proof file forgotten
    });

    it("6. rejects a proof file with any field modified", async () => {
      const [proof] = (await issuer.issueBatch(promotion)).proofs;
      await issuer.issueBatch([single]);
      const flip = (hex) => hex.slice(0, -1) + (hex.endsWith("0") ? "1" : "0");
      const changes = {
        batchId: 2,
        fingerprint: flip(proof.fingerprint),
        proof: [flip(proof.proof[0]), ...proof.proof.slice(1)],
        root: flip(proof.root),
        contractAddress: flip(proof.contractAddress),
        chainId: 42,
      };
      expect(Object.keys(changes)).to.have.members(Object.keys(proof));
      for (const [field, value] of Object.entries(changes)) {
        expect((await verify(promotion[0], { ...proof, [field]: value })).status, field).to.equal("Unknown");
      }
    });
  });

  describe("Recruiter", () => {
    it("does not trust a forged contract with a valid proof", async () => {
      const [, , forger] = await ethers.getSigners();
      const fake = await ethers.deployContract("CertificateRegistry", [forger.address], forger);
      const { proofs } = await createIssuer(fake, CHAIN_ID).issueBatch([single]);
      expect((await verify(single, proofs[0])).reason).to.include("not the official registry");
      // Same file, with the official address written in it.
      expect((await verify(single, { ...proofs[0], contractAddress: trusted.contractAddress })).status).to.equal("Unknown");
    });

    it("throws instead of answering Unknown when the node does not answer", async () => {
      const fail = () => Promise.reject(new Error("offline"));
      const offline = { verify: fail, verifyInBatch: fail, certificates: fail, batches: fail, revocations: fail };
      const [proof] = (await issuer.issueBatch(promotion)).proofs;
      expect(await refusal(verifyDiploma({ registry: offline, trusted, fingerprint: single }))).to.equal("offline");
      expect(await refusal(verifyDiploma({ registry: offline, trusted, fingerprint: promotion[0], proof }))).to.equal("offline");
    });

    it("warns when the node is isolated, even if its last block is recent", () => {
      expect(outdatedWarning({ peers: 0, blockAge: 5 })).to.include("not connected to any other node");
      expect(outdatedWarning({ peers: 2, blockAge: 600 })).to.include("no block for 10 minutes");
      expect(outdatedWarning({ peers: 1, blockAge: 5 })).to.equal(null);
    });

    it("can only read the contract", () => {
      expect(asRecruiter.interface.fragments.every((f) => f.type === "function" && f.stateMutability === "view")).to.equal(true);
    });
  });

  describe("Issuing", () => {
    it("recreates the proof files of a class without a new transaction, in any order", async () => {
      const first = await issuer.issueBatch(promotion);
      const again = await issuer.issueBatch(promotion.toReversed());
      expect(again.transaction).to.equal(null);
      expect(again.proofs.toReversed()).to.deep.equal(first.proofs);
      expect(await registry.batchCount()).to.equal(1n);
    });

    it("recognises a class already issued", async () => {
      expect((await issuer.status(promotion)).batchId).to.equal(null);
      const { proofs } = await issuer.issueBatch(promotion);
      await issuer.revoke(promotion[0], FRAUD, proofs[0]);
      const { batchId, statuses } = await issuer.status(promotion);
      expect(batchId).to.equal(1);
      expect(statuses).to.deep.equal(["Revoked", ...Array(9).fill("Unknown")]);
      expect((await issuer.status(promotion.slice(1))).batchId).to.equal(null);
    });

    it("refuses duplicates and diplomas already issued or revoked", async () => {
      await issuer.issue(single);
      expect(await refusal(issuer.issue(single))).to.equal("This diploma has already been issued");
      expect(await refusal(issuer.issueBatch([single, ...promotion]))).to.include("already issued");
      expect(await refusal(issuer.issueBatch([promotion[0], promotion[0]]))).to.include("twice");
    });

    it("asks for the proof file to revoke a diploma of a class", async () => {
      const { proofs } = await issuer.issueBatch(promotion);
      expect(await refusal(issuer.revoke(promotion[0], FRAUD))).to.include("add its proof file");
      expect(await refusal(issuer.revoke(promotion[0], FRAUD, proofs[1]))).to.include("does not match");
    });

    it("continues after a refusal and handles simultaneous requests", async () => {
      await issuer.issue(single);
      const results = await Promise.allSettled([issuer.issue(promotion[0]), issuer.issue(single), issuer.issue(promotion[1])]);
      expect(results.map((r) => r.status)).to.deep.equal(["fulfilled", "rejected", "fulfilled"]);
    });
  });

  describe("Proof file", () => {
    it("contains exactly the fields of the brief", async () => {
      const { proofs } = await issuer.issueBatch(promotion);
      expect(proofs[0]).to.have.all.keys("batchId", "fingerprint", "proof", "root", "contractAddress", "chainId");
    });

    it("rejects a malformed file", () => {
      const hash = "0x" + "ab".repeat(32);
      const valid = makeProofFile({
        batchId: 1n, fingerprint: hash, proof: [hash], root: hash, contractAddress: "0x" + "cd".repeat(20), chainId: 43n,
      });
      expect(parseProofFile(JSON.stringify(valid))).to.deep.equal(valid);
      expect(() => parseProofFile("not json")).to.throw("not valid JSON");
      for (const text of ["null", "[]", "42"]) expect(() => parseProofFile(text)).to.throw("batchId");
      const wrong = { batchId: "1", fingerprint: [hash], proof: ["0x12"], root: null, contractAddress: hash, chainId: -1 };
      for (const [field, value] of Object.entries(wrong)) {
        expect(() => parseProofFile(JSON.stringify({ ...valid, [field]: value }))).to.throw(field);
      }
    });
  });
});
