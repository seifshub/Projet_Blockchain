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

All commands below run in the Ubuntu (WSL) terminal, from the repository root.
On this machine that is `cd /mnt/c/Projet_Blockchain`.

## Nodes

| Node | Role | P2P | HTTP-RPC | Auth-RPC |
|---|---|---|---|---|
| `university` | Issues and revokes diplomas (ISSUER account), produces blocks | 30303 | 8042 | 8551 |
| `ministry` | Independent authority, produces blocks | 30304 | 8043 | 8552 |
| `verifier` | Recruiter's node: answers read calls, produces blocks | 30305 | 8044 | 8553 |

The verifier takes part in the consensus but holds no contract role: the
application only sends it `eth_call` requests.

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

### Files outside the repository

Keys, passwords and chain data are created in `~/diploma-network` and are never
committed. To start again from an empty chain, stop the nodes and delete
`~/diploma-network/pow` (this also deletes the accounts), then run `setup.sh`.
