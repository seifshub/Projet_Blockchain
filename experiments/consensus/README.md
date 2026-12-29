# Consensus measurements: PoW (Ethash) and PoA (Clique)

## First run

Week 1 measurements, taken with Geth 1.11.6. Mean ± standard deviation:

| | PoW | PoA |
|---|---|---|
| Time between two blocks | 4.75 ± 4.84 s | 4.99 ± 0.41 s |
| Interval between block timestamps | 4.85 ± 4.63 s | 5.00 ± 0.00 s |
| Confirmation delay of a transaction | 6.05 ± 3.95 s | 3.36 ± 1.05 s |
| CPU per node, % of one core | 100.3 | 0.3 |

Extreme values, figures per node, sample sizes and measurement conditions are in
[results/tables.md](results/tables.md). The raw data is in `results/pow.json` and
`results/poa.json`.

## Second run

The same measurements were repeated in week 4, to check that they are reproducible:

| | PoW, run 1 | PoW, run 2 | PoA, run 1 | PoA, run 2 |
|---|---|---|---|---|
| Time between two blocks, s | 4.75 ± 4.84 | 4.41 ± 3.43 | 4.99 ± 0.41 | 4.95 ± 0.59 |
| Interval between block timestamps, s | 4.85 ± 4.63 | 4.44 ± 3.44 | 5.00 ± 0.00 | 5.00 ± 0.00 |
| Confirmation delay, s | 6.05 ± 3.95 | 4.01 ± 2.96 | 3.36 ± 1.05 | 2.83 ± 1.35 |
| CPU per node, % of one core | 100.3 | 100.7 | 0.3 | 0.2 |

![Block time and confirmation delay](results/delays.png)

![CPU load](results/cpu.png)

- **PoA repeats almost exactly.** PoW varies more from one run to the next: its confirmation
  delay went from 6.05 to 4.01 s with the same settings, by chance alone.
- Over the two runs together (40 transactions per network), the confirmation delay is
  5.03 ± 3.60 s in PoW and 3.09 ± 1.22 s in PoA. PoA stays faster, and the gap is larger
  than the uncertainty on the means (± 0.57 s and ± 0.19 s).
- The verifier briefly switched branch once in PoA, when two signers proposed a block at the
  same height. Clique solves this by itself: only one of the two blocks is kept.

Raw data: `results/pow-run2.json` and `results/poa-run2.json`. The graphs are drawn by
[plot.py](plot.py), which needs matplotlib. The sections below describe the method and the
first run.

## Method

Both networks ran on the same machine, one after the other, with the three nodes
producing blocks. [measure.py](measure.py) records three things during the same run:

- **Block time**: time between the arrivals of two successive blocks on the verifier
  (60 blocks in PoW, 24 in PoA). PoW needs more because its block times are random.
- **Confirmation delay**: time between sending a transaction to the university node and
  the arrival, on the verifier, of the block containing it. 20 transactions of 1 wei,
  signed in advance and sent at random moments.
- **CPU load**: processor time used by each Geth process, over windows of 5 s.

**Clock correction.** During these runs WSL's timer ran about 4 % faster than Windows,
which stayed stable against an internet time server. The error changes from one WSL
session to another. Every measured duration is
corrected with the ratio observed during the run (0.963). To check it: a program
keeping one core busy reads 96 % without the correction and 99.8 % with it.

## Comments

**Block time.** The averages are close because we chose them: the PoW difficulty was
calibrated for blocks of about 5 s, to match the Clique period. The real difference is
regularity. In PoW the standard deviation is as large as the mean, which is expected
from a random search: some blocks arrive together, others after 17 s. In PoA the
timestamps are exactly 5 s apart. The ± 0.41 s seen at arrival comes from WSL
setting its clock back by about 1 s every 30 s, not from Clique. A short run the next
day, in a WSL session with a nearly exact timer (factor 1.008), confirmed it: 5.04 ± 0.02 s
over 10 blocks ([log](../../docs/evidence/week-1/rebuild-from-readme.txt)).

**Confirmation delay.** PoA confirms faster on average, and more predictably, although
blocks are equally frequent. With regular blocks, a transaction sent at a random moment
waits half a period on average. With random blocks, it waits a full average block time,
because it is more likely to fall in a long gap than in a short one. Both delays are
about 1 s above these values, which is consistent with Geth refreshing the block under
preparation only every 2 s: a transaction arriving just before a block often waits for
the next one.

**CPU load.** Each PoW node keeps one core fully busy at all times, even without any
transaction. A PoA node only computes a signature when its turn comes. The three nodes
together use about 350 times less processor time in PoA.

**Block producers.** Blocks are shared almost equally in both cases: by chance in PoW
(20, 18 and 22 blocks, with equal computing power), by turns in PoA (7, 8 and 9).

## Limits

- The nodes share one machine, so there is no real network latency. This probably
  explains why no chain reorganisation was observed.
- Samples are small. The standard error is about ± 0.6 s on the PoW block time and
  ± 0.9 s on the PoW confirmation delay.
- "Confirmed" means included in one block. In PoW, a recent block can still be replaced
  by a longer branch, so a real application would wait for several blocks.
- PoW CPU load depends on the number of mining threads, which we set to one per node.
- The PoW difficulty is very low (about 200 kH/s for the whole network). It is suited to
  measurements but offers no protection against an attacker with more computing power.
