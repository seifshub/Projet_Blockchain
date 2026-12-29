"""Common look of the graphs. Colours are chosen to stay distinct for colour-blind readers."""
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

BLUE, ORANGE = "#257de0", "#f47230"
INK, SOFT, GRID = "#191919", "#666666", "#e4e4e4"

plt.rcParams.update({
    "font.family": "sans-serif", "font.sans-serif": ["Segoe UI", "DejaVu Sans"], "font.size": 11,
    "axes.edgecolor": GRID, "axes.spines.top": False, "axes.spines.right": False, "axes.spines.left": False,
    "axes.axisbelow": True, "grid.color": GRID, "grid.linewidth": 1, "xtick.color": SOFT, "ytick.color": SOFT,
    "xtick.major.size": 0, "ytick.major.size": 0,
})


def thousands(value):
    return f"{value:,}"


def titled(fig, title, subtitle):
    fig.text(0.02, 0.965, title, fontsize=14, fontweight="bold", color=INK, va="top")
    fig.text(0.02, 0.895, subtitle, fontsize=11, color=SOFT, va="top")


def new_figure(title, subtitle, columns=1, size=(8.4, 4.6), **options):
    fig, axes = plt.subplots(1, columns, figsize=size, **options)
    titled(fig, title, subtitle)
    for ax in [axes] if columns == 1 else axes:
        ax.grid(axis="y")
    return fig, axes


def save(fig, path):
    fig.tight_layout(rect=(0, 0, 1, 0.86))
    fig.savefig(path, dpi=200, facecolor="white")
    print(f"Saved {path.name}")
