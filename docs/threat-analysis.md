# Threat analysis (STRIDE)

STRIDE sorts threats into six categories. Each one attacks a property that the system must keep:

| Category | Meaning | Property attacked |
|---|---|---|
| **S**poofing | Pretending to be someone else | Authenticity |
| **T**ampering | Modifying data | Integrity |
| **R**epudiation | Denying an action | Traceability |
| **I**nformation disclosure | Reading what should stay private | Confidentiality |
| **D**enial of service | Making the system unavailable | Availability |
| **E**levation of privilege | Doing something without the right to | Authorisation |

**What we protect:** the validity of the registry, the ISSUER and ADMIN keys, the students'
personal data, and the ability to verify a diploma at any time.

**Assumptions:** SHA-256, Keccak-256 and Ethereum signatures are not broken, and the computers
of the university and the ministry are not fully controlled by an attacker.

Statements marked "(tested)" were checked on our system, see [Evidence](#evidence).

## Threats listed in the brief

| Threat | STRIDE | Consequences | Existing protections | Possible improvements |
|---|---|---|---|---|
| **1. Falsified diploma** | S, T | Someone without a degree is hired; the registry loses its credibility | Its fingerprint is not in the registry: Unknown (tested). A forged contract with a matching proof file is refused, because the contract address never comes from the proof file (tested). An inner node of the Merkle tree is not accepted as a diploma (tested) | Publish the contract address on the ministry's official website. Tell recruiters never to use a verification page sent by the candidate |
| **2. Modified PDF** | T | A grade or a name is changed on a real diploma | One modified byte changes the fingerprint: Unknown (tested). The fingerprint is always computed from the PDF, never read from the proof file (tested) | Sign the PDF as well, to identify its author without the registry. Warn graduates to keep the original file: saving it again is enough to change it |
| **3. Theft of the ISSUER key** | S, E | The thief issues and revokes in the university's name. A revocation is permanent | The key is encrypted on disk, and only decrypted in the memory of the application. The node refuses to use it without its password (tested). The ministry removes the stolen account, which can then do nothing (tested). Events list everything it did (tested) | Keep the key in a hardware module. Type the password at startup instead of keeping it in a file. Require two signatures. Add a function that revokes a whole class (see [Weaknesses](#main-weaknesses)) |
| **4. Fraudulent issuance** | S, E | A false diploma becomes Valid | Only ISSUER can issue: the contract refuses any other account, even the ministry's (tested). The issuing application refuses requests from other websites (tested). Every issuance is public, with its account and date | Protect the application with personal accounts. Require approval by a second person. Compare the registry with the jury's lists regularly |
| **5. Unauthorised revocation** | T, D, E | A graduate loses a valid diploma, which cannot be issued again | Only ISSUER can revoke (tested). In a class, the right proof is needed (tested). The account, date and reason are recorded | Apply a revocation after a delay, during which it can be cancelled. Notify the graduate. With several universities, let each one revoke only its own diplomas |
| **6. Unavailable node** | D | Diplomas cannot be issued or verified | Each node has a full copy of the registry. A restarted node catches up in about 10 s (tested). PoA continues with two nodes out of three (tested). The page answers "Verification impossible", never "invalid" (tested) | Host the nodes on separate sites and monitor them. Offer several verification nodes. Use 5 signers: PoA would survive two failures |
| **7. Synchronisation problems** | T, D | An isolated node says Valid for a revoked diploma (tested). A recent block can be replaced (tested) | The page warns if its node has no peers, or no recent block (tested). After reconnection, the nodes agree in about 1 s, and the discarded operations are included again (tested) | Wait for a few blocks before considering a diploma as issued. Compare the answers of two nodes: a node that has lost only some of its peers gives no warning |
| **8. Unauthorised access to the data or to RPC** | I, T, E | The registry is read, a node is controlled, or its accounts are used | RPC only listens on the machine itself (tested). The methods that control the node, its accounts, mining or the list of signers are not available over HTTP (tested). Other websites cannot read the node (tested). No personal data is on the blockchain | Accept only known addresses with `--netrestrict` and a firewall. Sign blocks with a separate tool such as Clef instead of an unlocked account. For remote access, add encryption and authentication |

## Other threats

| Threat | STRIDE | Consequences | Existing protections | Possible improvements |
|---|---|---|---|---|
| **9. Control of the majority** | T, D | Two signers out of three in PoA, or most of the computing power in PoW, can rewrite recent blocks or block a revocation. Without the ISSUER key, they still cannot issue a diploma | In PoA, only the 3 listed signers produce blocks: a foreign node is refused (tested). In PoW, there is no protection: a foreign node mined blocks of our chain (tested) | Choose PoA. Add signers from independent organisations, so that two of them are not enough |
| **10. Theft of the ADMIN key** | E | The thief appoints themselves issuer and removes the university | Account never unlocked, only used to deploy the contract and manage roles. In PoA, it is separate from the block signer | Keep it offline. Require several signatures |
| **11. Denied issuance** | R | The university denies having issued or revoked a diploma | Each operation is signed by its account and kept in the blocks with its date | The registry identifies the account, not the employee: use personal accounts, or keep a log in the application |
| **12. Data deduced from the registry** | I | Anyone who has the PDF sees the reason of a revocation. The number and dates of the diplomas are public | Only fingerprints are recorded. Reasons come from a fixed list, so no name can be written. Our diplomas contain a long random number, so a fingerprint cannot be guessed from a student's name | Put such a number on real diplomas too. Limit who can connect to the network. Replace the reason by a neutral code |

## Main weaknesses

Found by testing our own system, most serious first:

1. **A fraudulent class cannot be revoked as a whole.** After a key theft, the ministry removes
   the account, but what it issued stays Valid. Individual diplomas can be found in the events and
   revoked one by one. For a class, the contract only knows the root: revoking needs the
   fingerprints and the proofs, which only the thief has. The contract needs a `revokeBatch` function.
2. **The issuing application has no login.** It blocks other websites, but any program running on
   the university's computer can imitate the page and issue a diploma.
3. **The P2P port accepts unknown nodes.** `--nodiscover` hides the network but does not close it: a
   foreign node with the genesis file and the address of one of our nodes joined and read the
   registry. In PoW, it also mined 3 of 6 consecutive blocks.
4. **The password is stored next to the encrypted key.** Whoever can read the folder of a node can
   use its key. This is convenient for a prototype, not acceptable in production.
5. **Block signers are unlocked in PoA.** A program on the same machine can send transactions from
   them without a password. The damage is limited: they have no role in the contract, which is why
   the university and the ministry use separate accounts for diplomas and roles.

**A limit of any blockchain:** it proves that the university registered a diploma, not that the
student earned it. A false diploma registered by an authorised person is Valid.

## PoW or PoA

PoA suits this project better for security too. The participants are known organisations, so a fixed
list of signers is natural, and a foreign node cannot produce blocks. PoW only protects a network
with a lot of computing power. Ours is very low, so a single outside computer can outweigh it.

## Evidence

| Subject | Where |
|---|---|
| Roles, double issuance, Merkle proofs, revocation | [test/CertificateRegistry.js](../test/CertificateRegistry.js) |
| Modified PDF, forged contract, isolated node warning | [test/application.js](../test/application.js) |
| RPC, accounts, foreign nodes, stolen key | [security-checks.txt](evidence/week-4/security-checks.txt) |
| Stopped or isolated nodes, replaced blocks | [Resilience tests](../experiments/resilience/README.md) |

The security checks and the resilience tests were done on temporary copies of the networks, with all
nodes on one machine.
