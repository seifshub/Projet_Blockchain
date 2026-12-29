#!/usr/bin/env python3
"""Draws results/delays.png and results/cpu.png from the two runs of each network.

Usage: python experiments/consensus/plot.py      (needs matplotlib)
"""
import json
import pathlib
import random
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from style import BLUE, INK, ORANGE, SOFT, new_figure, save  # noqa: E402

RUNS = [("PoW, run 1", "pow", BLUE), ("PoW, run 2", "pow-run2", BLUE),
        ("PoA, run 1", "poa", ORANGE), ("PoA, run 2", "poa-run2", ORANGE)]
data = {file: json.loads((HERE / "results" / f"{file}.json").read_text(encoding="utf-8")) for _, file, _ in RUNS}


def strip(ax, title, raw, summary):
    """One dot per measurement, shifted vertically at random so that dots stay visible."""
    noise = random.Random(1)
    for y, (_, file, colour) in enumerate(RUNS):
        values = data[file]["raw"][raw]
        ax.scatter(values, [y + noise.uniform(-0.17, 0.17) for _ in values], s=26, color=colour, alpha=0.55,
                   linewidths=0, zorder=3)
        mean = data[file]["summary"][summary]["mean"]
        ax.plot([mean, mean], [y - 0.3, y + 0.3], color=INK, lw=2, zorder=4)
        ax.annotate(f"mean {mean:.2f} s", (mean, y - 0.32), (0, 2), textcoords="offset points", ha="center",
                    va="bottom", color=INK, fontsize=9.5,
                    bbox={"facecolor": "white", "edgecolor": "none", "pad": 1}, zorder=5)
    ax.set_title(title, loc="left", fontsize=11, color=INK)
    ax.set_yticks(range(len(RUNS)), [name for name, _, _ in RUNS])
    ax.set_ylim(len(RUNS) - 0.55, -0.7)
    ax.set_xlim(left=0)
    ax.set_xlabel("seconds", color=SOFT)
    ax.grid(axis="y", visible=False)
    ax.grid(axis="x", visible=True)


def delays():
    fig, (left, right) = new_figure("Similar average block time, but PoA is far more regular",
                                    "One dot per measurement; the black line is the mean of the run",
                                    columns=2, size=(10.5, 5), sharey=True)
    strip(left, "Time between two blocks", "block_intervals_s", "block_time_s")
    strip(right, "Confirmation delay of a transaction", "confirmation_delays_s", "confirmation_delay_s")
    save(fig, HERE / "results/delays.png")


def cpu():
    fig, ax = new_figure("A PoW node keeps a whole core busy; a PoA node is almost idle",
                         "Processor time per node, in % of one core (mean of the three nodes)", size=(8.4, 3.4))
    for y, (_, file, colour) in enumerate(RUNS):
        nodes = data[file]["summary"]["cpu_percent_of_one_core"].values()
        value = sum(n["mean"] for n in nodes) / len(nodes)
        ax.barh(y, value, height=0.45, color=colour, zorder=3)
        ax.annotate(f"{value:.1f} %", (value, y), (6, 0), textcoords="offset points", va="center", color=INK, fontsize=10)
    ax.set_yticks(range(len(RUNS)), [name for name, _, _ in RUNS])
    ax.invert_yaxis()
    ax.set_xlim(0, 115)
    ax.set_xticks(range(0, 101, 25))
    ax.grid(axis="y", visible=False)
    ax.grid(axis="x", visible=True)
    save(fig, HERE / "results/cpu.png")


delays()
cpu()
