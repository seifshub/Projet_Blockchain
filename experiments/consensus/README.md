# Consensus measurements: PoW (Ethash) and PoA (Clique)

## Results

Measured with Geth 1.11.6, 40 transactions per network. Mean ± standard deviation:

| | PoW | PoA |
|---|---|---|
| Time between two blocks | 4.12 ± 4.21 s | 5.00 ± 0.01 s |
| Interval between block timestamps | 4.10 ± 4.13 s | 5.00 ± 0.00 s |
| Confirmation delay of a transaction | 5.29 ± 4.60 s | 3.33 ± 1.39 s |
| CPU per node, % of one core | 100.6 | 0.2 |

![Block time and confirmation delay](results/delays.png)

![CPU load](results/cpu.png)

Extreme values, figures per node, sample sizes and measurement conditions are in
[results/tables.md](results/tables.md). The raw data is in `results/pow.json` and
`results/poa.json`. The graphs are drawn by [plot.py](plot.py).

## Method

Both networks ran on the same machine, one after the other, with the three nodes
producing blocks. [measure.py](measure.py) records three things during the same run:

- **Block time**: time between the arrivals of two successive blocks on the verifier
  (143 blocks in PoW, 48 in PoA). PoW needs more because its block times are random.
- **Confirmation delay**: time between sending a transaction to the university node and
  the arrival, on the verifier, of the block containing it. 40 transactions of 1 wei,
  signed in advance and sent at random moments.
- **CPU load**: processor time used by each Geth process, over windows of 5 s.

On WSL, Ubuntu's time service was stopped during the runs, so that nothing resets the clock
of the nodes: `sudo systemctl stop systemd-timesyncd`. It starts again with WSL.

## Comments

**Block time.** The averages are close because we chose them: the PoW difficulty was
calibrated for blocks of about 5 s, to match the Clique period. It then adapts slowly to the
available computing power, so the PoW average can move a little. The real difference is
regularity. In PoW the standard deviation is as large as the mean, which is expected
from a random search: some blocks arrive together, others after 21 s. In PoA a block
arrives every 5 s, within a tenth of a second.

**Confirmation delay.** PoA confirms faster on average, and more predictably, although
blocks are equally frequent. With regular blocks, a transaction sent at a random moment
waits half a period on average. With random blocks, it waits a full average block time,
because it is more likely to fall in a long gap than in a short one. Both delays are
about 1 s above these values, which is consistent with Geth refreshing the block under
preparation only every 2 s: a transaction arriving just before a block often waits for
the next one. The gap between PoW and PoA (2.0 s) is larger than the uncertainty on the
means (± 0.7 s and ± 0.2 s).

**CPU load.** Each PoW node keeps one core fully busy at all times, even without any
transaction. A PoA node only computes a signature when its turn comes. The three nodes
together use about 400 times less processor time in PoA.

**Block producers.** Blocks are shared almost equally in both cases: by chance in PoW
(52, 52 and 39 blocks, with equal computing power), by turns in PoA (16 each).

## Limits

- The nodes share one machine, so there is no real network latency. This probably
  explains why no chain reorganisation was observed.
- Samples are small. The standard error is about ± 0.4 s on the PoW block time and
  ± 0.7 s on the PoW confirmation delay.
- "Confirmed" means included in one block. In PoW, a recent block can still be replaced
  by a longer branch, so a real application would wait for several blocks.
- PoW CPU load depends on the number of mining threads, which we set to one per node.
- The PoW difficulty is very low (about 200 kH/s for the whole network). It is suited to
  measurements but offers no protection against an attacker with more computing power.
