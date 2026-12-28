// Deploys CertificateRegistry on one of our networks.
// Usage: node scripts/deploy.js pow|poa
//
// The ministry deploys and becomes ADMIN; the university receives ISSUER. The address
// is saved in deployments/NETWORK.json.
import { writeFileSync } from "node:fs";
import { ContractFactory, formatEther, parseEther } from "ethers";
import {
  connect, deploymentFile, loadAccount, loadArtifact, loadDeployment, networkArgument, waitForBlock,
} from "./lib/networks.js";

// A recent block can still be replaced by another branch, so we wait for a few more.
const CONFIRMATIONS = 3;

const network = networkArgument();
const [ministry, university, verifier] = await Promise.all(
  ["ministry", "university", "verifier"].map((node) => connect(network, node)),
);

const previous = loadDeployment(network);
if (previous && (await verifier.getCode(previous.address)) !== "0x") {
  console.log(`Already deployed on ${network} at ${previous.address}`);
  process.exit(0);
}

const artifact = loadArtifact();
const [admin, issuer] = await Promise.all([
  loadAccount(network, "ADMIN", ministry),
  loadAccount(network, "ISSUER", university),
]);
console.log(`Network ${network}, chain ID ${(await ministry.getNetwork()).chainId}`);
console.log(`ADMIN  (ministry):   ${admin.address}`);
console.log(`ISSUER (university): ${issuer.address}`);

if ((await ministry.getBalance(admin.address)) < parseEther("1")) {
  if ((await university.getBalance(issuer.address)) < parseEther("11")) {
    throw new Error("Not enough ether yet: on a new PoW network, let it mine for a minute and try again");
  }
  const transfer = await issuer.sendTransaction({ to: admin.address, value: parseEther("10") });
  const { blockNumber } = await transfer.wait();
  await waitForBlock(ministry, blockNumber);
  console.log(`University sent 10 ETH to the ministry for gas (block ${blockNumber})`);
}
console.log(`Ministry balance: ${formatEther(await ministry.getBalance(admin.address))} ETH`);

const factory = new ContractFactory(artifact.abi, artifact.bytecode, admin);
const contract = await factory.deploy(issuer.address);
const transaction = contract.deploymentTransaction();
console.log(`Deployment transaction: ${transaction.hash}`);
const receipt = await transaction.wait(CONFIRMATIONS);

// Check from the verifier node, which took no part in the deployment.
await waitForBlock(verifier, receipt.blockNumber);
const seen = contract.connect(verifier);
const [adminRole, issuerRole] = await Promise.all([seen.DEFAULT_ADMIN_ROLE(), seen.ISSUER_ROLE()]);
const roles = await Promise.all([
  seen.hasRole(adminRole, admin.address), seen.hasRole(issuerRole, issuer.address),
  seen.hasRole(adminRole, issuer.address), seen.hasRole(issuerRole, admin.address),
]);
if (roles.join() !== "true,true,false,false") throw new Error(`Unexpected roles: ${roles}`);

const deployment = {
  network,
  chainId: Number((await verifier.getNetwork()).chainId),
  address: receipt.contractAddress,
  admin: admin.address,
  issuer: issuer.address,
  transactionHash: receipt.hash,
  blockNumber: receipt.blockNumber,
  blockHash: receipt.blockHash,
  gasUsed: Number(receipt.gasUsed),
};
writeFileSync(deploymentFile(network), JSON.stringify(deployment, null, 2) + "\n");

console.log(`Contract address: ${deployment.address}`);
console.log(`Block ${deployment.blockNumber}, ${CONFIRMATIONS} confirmations, gas used ${deployment.gasUsed}`);
console.log("Roles checked from the verifier node");
console.log(`Saved in deployments/${network}.json`);
