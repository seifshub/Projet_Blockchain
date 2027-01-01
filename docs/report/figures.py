#!/usr/bin/env python3
"""Draws the graphs of the report, in French, from the results in experiments/.

Usage: python docs/report/figures.py      (needs matplotlib)
"""
import json
import pathlib
import random
import sys

import matplotlib.pyplot as plt

HERE = pathlib.Path(__file__).resolve().parent
EXPERIMENTS = HERE.parents[1] / "experiments"
sys.path.insert(0, str(EXPERIMENTS))
from style import BLUE, INK, ORANGE, SOFT  # noqa: E402

NETWORKS = [("PoW", "pow", BLUE), ("PoA", "poa", ORANGE)]


def load(study):
    return {n: json.loads((EXPERIMENTS / study / f"results/{n}.json").read_text(encoding="utf-8")) for n in ("pow", "poa")}


def number(value, digits=0):
    """1234.5 -> 1 234,5"""
    return f"{value:,.{digits}f}".replace(",", "\u202f").replace(".", ",")


def note(ax, text, position, offset, **options):
    ax.annotate(text, position, offset, textcoords="offset points", color=INK, fontsize=10, **options)


def save(fig, name):
    fig.tight_layout()
    fig.savefig(HERE / "figures" / name, dpi=200, facecolor="white")
    print(f"Saved {name}")


def delays():
    data = load("consensus")
    fig, axes = plt.subplots(1, 2, figsize=(10, 3.3), sharey=True)
    for ax, title, raw, summary in [
        (axes[0], "Temps entre deux blocs", "block_intervals_s", "block_time_s"),
        (axes[1], "Délai de confirmation d'une transaction", "confirmation_delays_s", "confirmation_delay_s"),
    ]:
        noise = random.Random(1)
        for y, (_, file, colour) in enumerate(NETWORKS):
            values, mean = data[file]["raw"][raw], data[file]["summary"][summary]["mean"]
            ax.scatter(values, [y + noise.uniform(-0.17, 0.17) for _ in values], s=26, color=colour, alpha=0.55,
                       linewidths=0, zorder=3)
            ax.plot([mean, mean], [y - 0.3, y + 0.3], color=INK, lw=2, zorder=4)
            note(ax, f"moyenne {number(mean, 2)} s", (mean, y - 0.32), (0, 2), ha="center", va="bottom",
                 bbox={"facecolor": "white", "edgecolor": "none", "pad": 1}, zorder=5)
        ax.set_title(title, loc="left", fontsize=11, color=INK)
        ax.set_yticks(range(2), [name for name, _, _ in NETWORKS])
        ax.set_ylim(1.45, -0.7)
        ax.set_xlim(left=0)
        ax.set_xticks(range(0, 21, 5))
        ax.set_xlabel("secondes", color=SOFT)
        ax.grid(axis="x")
    save(fig, "delais.png")


def gas():
    data = load("gas")["pow"]
    individual, batches = data["individual"], {b["diplomas"]: b["gas"] for b in data["batches"]}
    n = [i["diplomas"] for i in individual]
    fig, ax = plt.subplots(figsize=(8.4, 3.9))
    style = {"lw": 2, "marker": "o", "ms": 8, "mec": "white", "mew": 2, "zorder": 3}
    ax.plot([0, *n], [0, *(i["totalGas"] for i in individual)], color=BLUE, label="Un par un", **style)
    ax.plot(n, [batches[x] for x in n], color=ORANGE, label="Par promotion", **style)
    for i in individual:
        note(ax, number(i["totalGas"]), (i["diplomas"], i["totalGas"]), (-8, 8), ha="right")
    note(ax, number(batches[n[-1]]), (n[-1], batches[n[-1]]), (0, 10), ha="center")
    ax.set_xlabel("Nombre de diplômes", color=SOFT)
    ax.set_ylabel("millions de gas", color=SOFT)
    ax.set_xticks([0, *n])
    ax.set_xlim(0, n[-1] * 1.06)
    ax.set_ylim(0, individual[-1]["totalGas"] * 1.12)
    ax.yaxis.set_major_formatter(lambda v, _: f"{v / 1e6:g}")
    ax.grid(axis="y")
    ax.legend(loc="upper left", facecolor="white", framealpha=1, edgecolor="white", labelcolor=INK)
    save(fig, "gas.png")


def producers():
    fig, ax = plt.subplots(figsize=(8.4, 3.5))
    for i, (name, file, colour) in enumerate(NETWORKS):
        rate = {p["running"]: 60 * p["blocks"] / p["seconds"] for p in load("resilience")[file]["producers"]}
        for x, running in enumerate((3, 2, 1)):
            position = x + (i - 0.5) * 0.3
            ax.bar(position, rate[running], width=0.27, color=colour, label=name if x == 0 else None, zorder=3)
            note(ax, f"{rate[running]:g}".replace(".", ","), (position, rate[running]), (0, 4), ha="center")
    ax.set_xticks(range(3), ["3 nœuds", "2 nœuds", "1 nœud"])
    ax.set_ylim(0, 13.5)
    ax.set_ylabel("blocs par minute", color=SOFT)
    ax.grid(axis="y")
    ax.legend(loc="upper right", facecolor="white", framealpha=1, edgecolor="white", labelcolor=INK)
    save(fig, "production.png")


delays()
gas()
producers()
