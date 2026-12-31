# Resilience tests

What happens to the diplomas when nodes stop or the network is cut. Tests 1 to 3 were
repeated three times on each network, on temporary copies of the networks.

Complete logs, with the block number and hash on every node, the waiting transactions and
the status of the diploma: [poa.txt](results/poa.txt) and [pow.txt](results/pow.txt).

## Summary

| Test | PoW | PoA |
|---|---|---|
| 1. Verifier stopped, then restarted | Synchronised in 9.5 to 9.7 s, diploma found | Synchronised in 9.6 s, diploma found |
| 2. Verifier disconnected during a revocation | Still answers Valid; correct after reconnection | Still answers Valid; correct after reconnection |
| 3. University cut off, issues a diploma | Diploma valid on its side only (2 runs of 3), then removed and included again | Same (1 run of 3); otherwise it waits |
| 4. One node missing out of three | Blocks continue, more slowly | Blocks continue at the same pace |
| 4. Two nodes missing | Blocks continue, more slowly still | **No more blocks** |

No diploma or revocation was lost in the end, but a node can give an outdated answer during
an incident, and a recent block can disappear.

## Protocol

[run.js](run.js) plays the four tests and records the observations. The network is cut with
[network/partition.sh](../../network/partition.sh): it calls `admin.removePeer` on both ends
of each link, then `admin.addPeer` to reconnect. No node is stopped.

```bash
export DIPLOMA_DATA=~/diploma-resilience        # temporary copy, never the main network
bash network/poa/setup.sh && bash network/poa/start.sh && node scripts/deploy.js poa
node experiments/resilience/run.js poa          # about 10 min (20 min for pow)
bash network/poa/stop.sh
git checkout deployments/                       # deploy.js wrote the temporary address there
python experiments/resilience/plot.py           # graph, needs matplotlib
```

Each incident lasts until the connected nodes have added 6 blocks. "Synchronised" means that
all nodes have two peers, are at most one block apart, and have the same hash at the same height.

## Observations

### Test 1: a node stops and restarts

The university issues a diploma while the verifier is stopped. After the restart, the
verifier downloads the 7 to 10 missing blocks and answers Valid. The delay is always about 9.6 s,
whatever the number of blocks, so it is probably the time to find the other nodes again rather
than the transfer.

### Test 2: a node keeps running but is disconnected

A valid diploma is revoked while the verifier is cut off.

| | PoW (3 runs) | PoA (3 runs) |
|---|---|---|
| Answer of the isolated verifier | Valid, although revoked | Valid, although revoked |
| Blocks it produced alone | 7, 4 and 9 | 1, 0 and 1 |
| Age of its last block | 12 to 23 s | 30 to 35 s |
| Agreement after reconnection | 1.2 s | 0.9 to 1.2 s |

- **The isolated node cannot know that its answer is outdated.** In PoW it even keeps mining
  on its own, so its last block always looks recent.
- **The majority does not always win in PoW.** In the third run, the isolated verifier was
  lucky and produced 9 blocks, against 7 for the two other nodes. When it reconnected, its
  branch won: the other nodes discarded their 7 blocks, including the one with the revocation.
  The revocation went back to the waiting transactions and was included again 5 s later. Geth
  [logged it](results/pow-reorganisations.txt) as `drop=7 add=7`.

### Test 3: network partition

The university is alone on one side, the ministry and the verifier are on the other. The
university issues a diploma during the partition.

| | PoW (3 runs) | PoA (3 runs) |
|---|---|---|
| Blocks of the university alone | 0, 5 and 1 | 1, 0 and 0 |
| Diploma on the university side | Waiting, Valid, Valid | Valid, waiting, waiting |
| Diploma on the other side | Unknown | Unknown |
| University blocks discarded | 0, 5 and 1 | 1, 0 and 0 |
| Agreement after reconnection | 1.2 to 1.3 s | 1.1 to 1.3 s |
| Diploma valid for the verifier | after 9 to 26 s | after 4 s |

- **The chain is reorganised**: when the nodes meet again, they keep a single branch, the one
  with the highest total difficulty. The blocks of the other branch are discarded.
- **The diploma goes from Valid to Unknown, then Valid again**, in another block. Geth puts the
  transactions of discarded blocks back in the queue, so the university has nothing to redo.
- In PoA, a signer alone can sign at most one block: with 3 signers, it must then wait for
  another one to sign. A minority side is therefore almost frozen, which limits the damage.

### Test 4: missing block producers

![Blocks per minute by number of running nodes](results/producers.png)

- **PoA**: two signers out of three are enough. With only one, block production stops: a
  signer may not sign two blocks in a row. The diploma stays in the queue, and production
  resumes as soon as a second signer returns. Nothing is lost, but nothing can be issued.
- **PoW**: a single miner is enough. Production falls with the total computing power, from 14
  to 11 then 7 blocks in 2 minutes. It would return to its normal pace by itself, since the
  difficulty adapts, but slowly.

## What this means for the registry

- **A recent block is not final.** The issuer should wait for a few blocks before considering
  a diploma as issued. In our longest incident 7 blocks were discarded, so even that is not an
  absolute guarantee during a partition.
- **The recruiter must know when their node is isolated.** The age of the last block shows it
  in PoA, but not in PoW, where an isolated node keeps producing blocks. After these tests, we
  added a second check to the verification page: it warns when the node has no peers.
- **PoA favours consistency, PoW favours availability.** For a registry of diplomas, stopping
  for a while is better than two contradictory registries: PoA suits this project better.

## Limits

- The three nodes share one machine: there is no real network latency.
- Three runs show what can happen, not how often.
- Durations are approximate, to about 5 %. The PoW network was slower than in the consensus
  measurements, because the processor was partly throttled.
