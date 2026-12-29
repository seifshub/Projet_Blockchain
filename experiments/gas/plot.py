#!/usr/bin/env python3
"""Draws results/gas-issuance.png and results/gas-revocation.png from results/poa.json.

Usage: python experiments/gas/plot.py      (needs matplotlib)

The values are the same on PoW to within a few dozen gas, so only PoA is drawn.
"""
import json
import pathlib
import sys

import matplotlib.pyplot as plt

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from style import BLUE, INK, ORANGE, SOFT, new_figure, save, thousands  # noqa: E402

data = json.loads((HERE / "results/poa.json").read_text(encoding="utf-8"))
individual = data["individual"]
batches = {b["diplomas"]: b for b in data["batches"]}


def issuance():
    fig, ax = new_figure("Issuing a class costs the same gas whatever its size",
                         "Total gas used to issue N diplomas, from transaction receipts")
    n = [i["diplomas"] for i in individual]
    ax.plot([0, *n], [0, *(i["totalGas"] for i in individual)], color=BLUE, lw=2, marker="o", ms=8,
            mec="white", mew=2, label="One by one (N transactions)", zorder=3)
    ax.plot(n, [batches[x]["gas"] for x in n], color=ORANGE, lw=2, marker="o", ms=8, mec="white", mew=2,
            label="As a class (one Merkle root)", zorder=3)
    for i in individual:
        ax.annotate(thousands(i["totalGas"]), (i["diplomas"], i["totalGas"]), (-8, 8), textcoords="offset points",
                    ha="right", color=INK, fontsize=10)
    last = n[-1]
    ax.annotate(thousands(batches[last]["gas"]), (last, batches[last]["gas"]), (0, 10), textcoords="offset points",
                ha="center", color=INK, fontsize=10)
    ax.set_xlabel("Number of diplomas (N)", color=SOFT)
    ax.set_xticks([0, *n])
    ax.set_xlim(0, last * 1.06)
    ax.set_ylim(0, individual[-1]["totalGas"] * 1.12)
    ax.yaxis.set_major_formatter(lambda v, _: f"{v / 1e6:g}M" if v else "0")
    ax.legend(loc="upper left", facecolor="white", framealpha=1, edgecolor="white", labelcolor=INK)
    save(fig, HERE / "results/gas-issuance.png")


def revocation():
    chosen = [batches[x] for x in (10, 50, 100, 500, 1000)]
    first, last = chosen[0], chosen[-1]
    more = 100 * (last["revokeOneGas"] / first["revokeOneGas"] - 1)
    fig, ax = new_figure(
        f"Revoking one diploma: {last['diplomas'] // first['diplomas']} times more diplomas, {more:.0f} % more gas",
        "Gas used by revokeInBatch, by class size and length of the Merkle proof")
    names = [f"{thousands(b['diplomas'])} diplomas, {b['proofHashes']} hashes" for b in chosen]
    ax.barh(names, [b["revokeOneGas"] for b in chosen], height=0.45, color=BLUE, zorder=3)
    for y, b in enumerate(chosen):
        ax.annotate(thousands(b["revokeOneGas"]), (b["revokeOneGas"], y), (6, 0), textcoords="offset points",
                    va="center", color=INK, fontsize=10)
    ax.invert_yaxis()
    ax.set_xlim(0, 70000)
    ax.grid(axis="y", visible=False)
    ax.grid(axis="x", visible=True)
    ax.xaxis.set_major_formatter(lambda v, _: thousands(int(v)))
    save(fig, HERE / "results/gas-revocation.png")


issuance()
revocation()
plt.close("all")
