# Cost of issuing diplomas

Gas used by the contract, read from the `gasUsed` field of the transaction receipts on our
PoW and PoA networks.

## Results

| Diplomas | One by one (PoW) | One by one (PoA) | As a class (PoW) | As a class (PoA) | Ratio |
|---|---|---|---|---|---|
| 10 | 506,668 | 506,680 | 98,783 | 98,783 | 5 times |
| 50 | 2,533,340 | 2,533,292 | 98,783 | 98,783 | 26 times |
| 100 | 5,066,620 | 5,066,668 | 98,783 | 98,771 | 51 times |
| 500 | not measured | not measured | 98,795 | 98,795 | |
| 1,000 | not measured | not measured | 98,795 | 98,795 | |

![Gas used to issue N diplomas](results/gas-issuance.png)

Revoking one diploma of a class, on PoA:

![Gas used to revoke one diploma of a class](results/gas-revocation.png)

Raw data: [pow.json](results/pow.json) and [poa.json](results/poa.json).

## Method

[measure.js](measure.js) deploys a separate copy of the contract, so that the official
registry does not fill up with test diplomas. It then issues 10, 50 and 100 diplomas one by
one, registers classes of 2 to 1,000 diplomas, and revokes one diploma of each class.
Fingerprints are the SHA-256 of random content.

```bash
node experiments/gas/measure.js poa     # network running, contract compiled
python experiments/gas/plot.py          # graphs, needs matplotlib
```

## Comments

- **One by one, the cost is proportional to the number of diplomas**: about 50,667 gas each.
  21,000 of it is the fixed price of any transaction, and most of the rest pays for storing
  the record.
- **As a class, the cost is constant**: the contract only stores a root of 32 bytes. A class
  of 1,000 costs the same as a class of 2, that is less than 100 gas per diploma.
- **A class is cheaper from 2 diplomas**: 98,783 gas against about 101,300. The very first
  batch of a contract costs 17,100 gas more, because it initialises the batch counter.
- **The counterpart is the proof file.** The graduate must keep it, and revoking needs it. Its
  length grows with the logarithm of the class size: 4 hashes for 10 diplomas, 10 for 1,000.
  Revoking one diploma therefore costs only 8 % more in a class 100 times larger.
- **The consensus changes nothing**: both networks execute the same instructions. The gaps of
  a few dozen gas come from the random fingerprints: a zero byte costs less to send than
  another one, and a diploma can have a proof of 3 or 4 hashes in a class of 10.
- **Verifying is free**: it is a read call, without a transaction.

## Limits

Gas measures computation and storage, not time or money. On a private network it has no
price, but it still limits how many operations fit in a block: with our limit of 30 million
gas, about 590 individual diplomas, or about 300 whole classes.
