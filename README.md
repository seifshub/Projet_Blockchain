# Diploma registry on a private Ethereum blockchain

Blockchain module project, GL5, INSAT, 2026/2027.

The project guarantees the integrity and authenticity of diplomas with a private
Ethereum network. Only the SHA-256 fingerprint of each PDF (or the Merkle root of
a whole class) is written on-chain; the PDF files never leave the university.

## Requirements

| Tool | Version |
|---|---|
| Windows 11 + WSL 2 | Ubuntu 24.04 |
| Geth | **1.11.6** (last series supporting both Ethash and Clique) |
| Python | 3.12 (included in Ubuntu 24.04), for the measurements |
| Node.js | 24.8.0 |
| Hardhat, OpenZeppelin Contracts, ethers | 3.25.0, 5.6.1, 6.18.0 (exact versions in `package.json`) |

All commands below run in the Ubuntu (WSL) terminal, from the repository root.

## Nodes

| Node | Role | P2P | HTTP-RPC | Auth-RPC |
|---|---|---|---|---|
| `university` | Issues and revokes diplomas (ISSUER account), produces blocks | 30303 | 8042 | 8551 |
| `ministry` | Independent authority, produces blocks | 30304 | 8043 | 8552 |
| `verifier` | Recruiter's node: answers read calls, produces blocks | 30305 | 8044 | 8553 |

The verifier takes part in the consensus but holds no contract role: the
application only sends it read-only requests (`eth_call` for the contract).

## 1. Install Geth

```bash
bash network/install-geth.sh
```

This downloads the official archive, checks its SHA-256 and installs Geth in
`~/.local/opt/geth-1.11.6`. No `sudo` is needed.

## 2. Proof-of-Work network (Ethash)

```bash
bash network/pow/setup.sh     # once: accounts, keys, genesis, DAG (about 2 GB, 2 minutes)
bash network/pow/start.sh     # start the three nodes in the background
bash network/status.sh pow    # peers, block number and block hash on each node
bash network/pow/stop.sh      # clean shutdown
```

`start.sh` and `stop.sh` also accept node names, for example
`bash network/pow/stop.sh verifier`.

To open a Geth console on a node:

```bash
~/.local/opt/geth-1.11.6/geth attach ~/diploma-network/pow/university/geth.ipc
```

### How it works

- **Common genesis**: the three nodes are initialised from
  [network/pow/genesis.json](network/pow/genesis.json) (chain ID 42). All forks up
  to London are active from block 0, which contracts compiled for `paris` need.
  Shanghai is not activated, so there is no `PUSH0`.
- **Peers**: nodes run with `--nodiscover`, so each one declares the two others as
  static peers. Geth 1.11 ignores `static-nodes.json`; the replacement is
  `P2P.StaticNodes` in `config.toml`, which `setup.sh` generates. `admin.addPeer`
  works too, but is lost when the node restarts.
- **Difficulty**: the genesis value `0x100000` targets one block every 5 s with one
  mining thread per node. It was calibrated on the development machine (Intel
  i7-12700H, WSL limited to 4 processors, about 200 kH/s for the three nodes).
  On another machine, use roughly `5 x total hash rate`.
- **RPC access**: only `eth`, `net` and `web3` are exposed over HTTP, on 127.0.0.1.
  Administration goes through the local IPC socket. No account is unlocked.

Synchronisation evidence for both networks (peers, block hashes, restart of a node)
is in [docs/evidence/week-1/](docs/evidence/week-1/).

## 3. Proof-of-Authority network (Clique)

```bash
bash network/poa/setup.sh     # once: accounts, keys, genesis
bash network/poa/start.sh
bash network/status.sh poa
bash network/poa/stop.sh
```

Both networks use the same ports, so stop one before starting the other.

- **Signers**: the three nodes take turns signing one block every 5 s
  (chain ID 43). A signer cannot sign two blocks in a row, so two signers out of
  three are enough for the chain to continue.
- **Genesis**: Clique stores the list of authorised signers in `extraData`, so the
  genesis depends on the accounts created on each machine. `setup.sh` builds it from
  [network/poa/genesis.template.json](network/poa/genesis.template.json) into
  `~/diploma-network/poa/genesis.json`. The one we used is kept in
  [docs/evidence/week-1/poa-genesis.json](docs/evidence/week-1/poa-genesis.json).
- **Accounts**: blocks carry no reward in Clique. The genesis therefore gives 1000 ETH
  to a second university account, the *issuer*, which will send the transactions.
- **Unlocked signer accounts**: a node needs its signer's key to sign blocks, so that
  account stays unlocked. It is not funded, HTTP only listens on 127.0.0.1, and the
  issuer account is never unlocked. For the same reason the ministry has a second,
  locked account, the *admin*, which deploys the contract and manages its roles.

## 4. Consensus measurements

With the chosen network running:

```bash
python3 experiments/consensus/measure.py pow   # about 11 minutes
python3 experiments/consensus/measure.py poa   # about 5 minutes
python3 experiments/consensus/report.py        # tables from both results
```

On a new PoW network, wait about a minute after `start.sh` before measuring: the
university pays for the test transactions with the ether it mines. The script says so
and stops if it has none yet.

Method, results and comments: [experiments/consensus/README.md](experiments/consensus/README.md).

## 5. Smart contract

```bash
bash scripts/install-node.sh   # once, then open a new Ubuntu terminal
npm ci                         # once: exact package versions from package-lock.json
npx hardhat build
npx hardhat test
```

`npm ci` takes a few minutes and the tests about 30 s when the repository is on the
Windows disk (`/mnt/c`). Cloned in the Ubuntu home directory, both take a few seconds.

[CertificateRegistry.sol](contracts/CertificateRegistry.sol) records the fingerprints:

| Function | Who | Purpose |
|---|---|---|
| `issue(fingerprint)` | ISSUER | Registers one diploma, rejects a duplicate |
| `issueBatch(root, size)` | ISSUER | Registers a class through its Merkle root |
| `revoke(fingerprint, reason)` | ISSUER | Revokes a diploma issued individually |
| `revokeInBatch(batchId, fingerprint, proof, reason)` | ISSUER | Revokes one diploma of a batch |
| `verify(fingerprint)` | anyone, free | `Unknown`, `Valid` or `Revoked` |
| `verifyInBatch(batchId, fingerprint, proof)` | anyone, free | Same, for a batch diploma |
| `grantRole`, `revokeRole` | ADMIN | Approves or removes an issuer |

- **Roles**: the ministry deploys the contract and holds ADMIN (`DEFAULT_ADMIN_ROLE`).
  The university holds ISSUER. The authority that approves issuers is therefore
  separate from the one that issues diplomas.
- **Revocation reasons** are a fixed list (issued in error, fraud, administrative
  decision, other): free text could put personal data on the blockchain.
- **A revocation is final.** A corrected diploma is a different file, so it has a
  different fingerprint and is issued as a new diploma.
- **Limit**: the contract only knows the root of a batch, so it cannot detect that a
  diploma issued individually is also part of a batch.

### Merkle convention

It is the same in the contract and in the application ([app/merkle.js](app/merkle.js)),
and follows OpenZeppelin's `StandardMerkleTree`:

- leaf = `keccak256(keccak256(abi.encode(fingerprint)))`, where `fingerprint` is the
  SHA-256 of the PDF as a `bytes32`;
- parent = `keccak256` of its two children, sorted in ascending order.

Leaves are hashed twice so that an inner node of the tree cannot be presented as a
diploma. Sorting the pairs means a proof is a plain list of hashes, without left or
right markers.

### Tests

[test/CertificateRegistry.js](test/CertificateRegistry.js) covers the eight cases of the
brief, then roles, batches, revocation rules and the Merkle convention, which is also
recomputed by hand. [test/application.js](test/application.js) covers the application:
the validation scenarios of the brief, forged contracts and malformed proof files. Tests
run on a simulated network with London rules, like our own networks.

## 6. Deployment on our networks

With the chosen network running (`pow` or `poa`) and the contract compiled:

```bash
node scripts/deploy.js poa      # deploy, then save the address in deployments/poa.json
node scripts/scenario.js poa    # issue, verify, refuse and revoke on the real network
```

| | PoW | PoA |
|---|---|---|
| Contract address | `0x7D5BBBdbE32387AaF070126f4f207414c2F11283` | `0x030B3d6ee81673dd8c11F1080D79e6AA7D39b883` |
| Deployment block | 144 | 91 |

Transaction, accounts and block hash are in [deployments/](deployments/). These addresses
belong to our own chains: on a new network, `deploy.js` deploys again and replaces them.

- **Each organisation uses its own node**: the ministry deploys through 8043, the
  university issues through 8042, and the recruiter reads through 8044 without any account.
- **Keys** stay in Geth's encrypted keystore. The scripts decrypt them in memory only.
- **Confirmations**: `deploy.js` waits for 3 blocks, since a recent block can still be
  replaced by another branch.
- On a new PoW network, wait about a minute before deploying: accounts have no ether
  until they have mined a block.

The scenario checks that a modified PDF, a duplicate, a wrong Merkle proof and an account
without the ISSUER role are all refused. Its output on both networks is in
[docs/evidence/week-2/](docs/evidence/week-2/).

### First gas measurements

`gasUsed` read from the transaction receipts on our networks:

| Operation | PoW | PoA |
|---|---|---|
| Deployment | 959,602 | 959,602 |
| `issue`, one diploma | 50,668 | 50,668 |
| `issueBatch`, class of 10 (first batch) | 115,883 | 115,883 |
| `revoke` | 51,548 | 51,548 |
| `revokeInBatch`, class of 10, proof of 3 hashes | 55,038 | 55,016 |

- Gas does not depend on the consensus: both networks execute the same instructions.
- `revokeInBatch` depends on the proof. In a class of 10, a diploma has a proof of 3 or 4
  hashes depending on its place in the tree, which costs about 55,000 or 55,800 gas. For
  the same length, the values of the hashes only change the cost by a few dozen gas.
- Issuing 10 diplomas one by one would cost about 506,680 gas, over 4 times the batch. The
  cost of a batch does not depend on its size, so the gap grows with the class.
- The first batch also pays to initialise the batch counter; later ones cost about 98,800.

`npx hardhat test --gas-stats` reports the gas of every function over the test suite, on
batches of other sizes ([report](docs/evidence/week-2/test-report.txt)).

## 7. Application

Two local web pages in plain JavaScript with ethers.js, one per organisation. With a
network running and the contract deployed, start each one in its own terminal:

```bash
node app/issuer/server.js poa   # university: http://127.0.0.1:3001 (pow or poa)
node app/verifier/server.js     # recruiter:  http://127.0.0.1:3002 (finds the network itself)
```

| | Issuing application | Verification application |
|---|---|---|
| Node | University (8042) | Verifier (8044) |
| Account | ISSUER, signs the transactions | None |
| Input | PDF files | One PDF, and its proof file if it was issued in a class |
| Result | Issues one by one or as a class, writes the proof files, revokes | Valid, Revoked, Unknown or invalid |

`node scripts/make-diplomas.js demo/1` creates 12 new fictional diplomas to try it. A
diploma can only be issued once, so use a new folder each time.

### How it works

- **Fingerprints** are computed in the browser: the PDF never leaves the page.
- **Issuing**: a local server holds the ISSUER key, decrypted in memory only. It builds the
  Merkle tree and sends the transaction. It refuses requests that do not come from its own
  page, because any website open in the browser can send requests to 127.0.0.1.
- **Proof files** are written in `proofs/<network>/`. Choosing the same class again
  recreates them without a new transaction.
- **Verifying**: the page queries the verifier node directly, with read-only calls: no
  transaction, no gas. `--http.corsdomain` lets this page, and no other site, read that node.
- **The proof file is not trusted**: the fingerprint comes from the PDF, and the contract
  address and chain ID come from [deployments/](deployments/). Otherwise a forger could
  deploy their own contract and supply a proof that matches it.
- If the node does not answer, the page says that the verification is impossible, never that
  the diploma is invalid. It also warns when the node is not connected to any other node, or
  has received no block for 2 minutes, since a recent revocation could be missing.

### Proof file

One JSON file per diploma of a class, without any personal data:

| Field | Content |
|---|---|
| `batchId` | Batch number in the contract |
| `fingerprint` | SHA-256 of the PDF |
| `proof` | Ordered list of hashes, from the leaf to the root |
| `root` | Merkle root of the class |
| `contractAddress`, `chainId` | Contract and network where the class was issued |

### Validation scenarios

[samples/](samples/) contains 12 fictional diplomas and the proof files of the class for
each network. On our networks they are already issued and can be verified directly:

| Scenario | Files | Expected result |
|---|---|---|
| 1. Issued by the university | `diplomas/single/diploma-11.pdf` | Valid |
| 2. Modified PDF | `modified/diploma-11.pdf` (one byte added) | Unknown or invalid |
| 3. Revoked diploma | `diplomas/single/diploma-12.pdf` | Revoked |
| 4. Unauthorised account | `node scripts/scenario.js poa`, part 2 | Transaction refused |
| 5. Issued in a class | `diplomas/class/diploma-01.pdf` and its file in `proofs/` | Valid |
| 6. Modified Merkle proof | `diplomas/class/diploma-01.pdf` and its file in `modified/` | Unknown or invalid |

`diploma-10` was also revoked, which does not affect the rest of its class. On a new
network, issue the samples again: the contract address in the proof files will differ.
Recorded results are in [docs/evidence/week-3/](docs/evidence/week-3/).

## 8. Evaluation

Graphs, tables and comments are in each folder. The `plot.py` scripts need matplotlib.

| Study | Main result |
|---|---|
| [Consensus](experiments/consensus/README.md) | Similar block time, but PoA is regular, confirms faster and uses almost no processor |
| [Gas](experiments/gas/README.md) | A class costs about 98,800 gas whatever its size; 100 individual diplomas cost 51 times more |
| [Resilience](experiments/resilience/README.md) | No diploma is lost, but an isolated node gives outdated answers and recent blocks can be replaced |

The [threat analysis](docs/threat-analysis.md) applies the STRIDE method to the system and lists
its main weaknesses.

### Network partition

Validation scenarios 7 and 8 of the brief can be played by hand, on a running network:

```bash
bash network/poa/stop.sh verifier          # 7. a node stops, then catches up
bash network/poa/start.sh verifier

bash network/partition.sh poa split        # 8. cut the university off from the two others
bash network/status.sh poa                 #    0 peers, different blocks
bash network/partition.sh poa join         #    reconnect, the nodes agree again
```

## Documents

- [Project brief](docs/Projet_Blockchain.pdf) (in French)
- [Feasibility report](docs/report/rapport.pdf) (in French)
- [Bibliography note](docs/bibliography/note-bibliographique.pdf) on Blockcerts, EBSI and
  scientific work (in French)
- [Week 1 synchronisation evidence](docs/evidence/week-1/)
- [Week 2 deployment, scenario and test evidence](docs/evidence/week-2/)
- [Week 3 application evidence](docs/evidence/week-3/)
- [Threat analysis](docs/threat-analysis.md) and its [security checks](docs/evidence/week-4/security-checks.txt)

## Files outside the repository

Keys, passwords and chain data are created in `~/diploma-network` and are never
committed. To start again from an empty chain, stop the nodes and delete
`~/diploma-network/pow` or `~/diploma-network/poa` (this also deletes the accounts),
then run the matching `setup.sh`.
