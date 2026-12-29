#!/usr/bin/env python3
"""Draws results/producers.png: block production when nodes are missing.

Usage: python experiments/resilience/plot.py      (needs matplotlib)
"""
import json
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from style import BLUE, INK, ORANGE, SOFT, new_figure, save  # noqa: E402

SERIES = [("PoW", "pow", BLUE), ("PoA", "poa", ORANGE)]
rates = {file: {p["running"]: 60 * p["blocks"] / p["seconds"]
                for p in json.loads((HERE / f"results/{file}.json").read_text(encoding="utf-8"))["producers"]}
         for _, file, _ in SERIES}

fig, ax = new_figure("PoW slows down as nodes stop; PoA holds with two signers, then stops",
                     "Blocks per minute, by number of running nodes")
for i, (name, file, colour) in enumerate(SERIES):
    for x, running in enumerate((3, 2, 1)):
        value = rates[file][running]
        position = x + (i - 0.5) * 0.3
        ax.bar(position, value, width=0.27, color=colour, label=name if x == 0 else None, zorder=3)
        ax.annotate(f"{value:g}", (position, value), (0, 4), textcoords="offset points", ha="center", color=INK, fontsize=10)
ax.set_xticks(range(3), ["3 nodes", "2 nodes", "1 node"])
ax.set_ylim(0, 1.25 * max(max(r.values()) for r in rates.values()))
ax.set_ylabel("blocks per minute", color=SOFT)
ax.legend(loc="upper right", facecolor="white", framealpha=1, edgecolor="white", labelcolor=INK)
save(fig, HERE / "results/producers.png")
