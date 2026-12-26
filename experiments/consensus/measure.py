#!/usr/bin/env python3
"""Measures block time, confirmation delay and CPU load on a running network.

Usage: python3 experiments/consensus/measure.py pow|poa [--blocks N] [--txs N] [--out FILE]

- Block time: time between the arrivals of two successive blocks on the verifier.
  The interval between the timestamps written in the blocks is recorded as well.
- Confirmation delay: time between sending a transaction to the university node
  and the arrival, on the verifier, of the block that contains it.
- CPU load: processor time used by each Geth process over windows of 5 s, in
  percent of one core.

The script receives new blocks through a subscription instead of polling, so that
it adds almost no load to the nodes it measures. Standard library only.
"""
import argparse
import datetime
import json
import os
import pathlib
import platform
import random
import select
import socket
import statistics
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

REPO = pathlib.Path(__file__).resolve().parents[2]
DATA_ROOT = pathlib.Path(os.environ.get("DIPLOMA_DATA", pathlib.Path.home() / "diploma-network"))
NODES = ("university", "ministry", "verifier")
# PoW block times are random, so PoW needs more blocks for a stable average.
DEFAULT_BLOCKS = {"pow": 60, "poa": 24}
TARGET_BLOCK_TIME = 5
CPU_WINDOW = 5
POWERSHELL = "/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe"


class Ipc:
    """Minimal JSON-RPC client for Geth's local IPC socket."""

    def __init__(self, path):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.connect(str(path))
        self.buffer = b""
        self.last_id = 0
        self.events = []

    def _read(self, timeout):
        """Returns the next message, or None after `timeout` seconds."""
        deadline = time.monotonic() + timeout
        while b"\n" not in self.buffer:
            left = deadline - time.monotonic()
            if left <= 0 or not select.select([self.sock], [], [], left)[0]:
                return None
            chunk = self.sock.recv(65536)
            if not chunk:
                raise ConnectionError("Geth closed the connection")
            self.buffer += chunk
        line, self.buffer = self.buffer.split(b"\n", 1)
        return json.loads(line)

    def call(self, method, *params):
        self.last_id += 1
        request = {"jsonrpc": "2.0", "id": self.last_id, "method": method, "params": params}
        self.sock.sendall(json.dumps(request).encode())
        while True:
            message = self._read(60)
            if message is None:
                raise TimeoutError(method)
            if message.get("id") != self.last_id:
                self.events.append(message)
            elif "error" in message:
                raise RuntimeError(f"{method}: {message['error']['message']}")
            else:
                return message["result"]

    def next_event(self, timeout):
        return self.events.pop(0) if self.events else self._read(timeout)


def windows_clock():
    """Returns (Windows time, local monotonic time), or None outside WSL."""
    if not os.path.exists(POWERSHELL):
        return None
    command = "[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()"
    result = subprocess.run([POWERSHELL, "-NoProfile", "-Command", command],
                            capture_output=True, text=True, stdin=subprocess.DEVNULL, check=True)
    return int(result.stdout) / 1000, time.monotonic()


def node_file(network, node, name):
    return DATA_ROOT / network / node / name


def geth_pid(network, node):
    pid = int(node_file(network, node, "geth.pid").read_text())
    command = pathlib.Path(f"/proc/{pid}/cmdline").read_bytes().split(b"\0")
    if str(DATA_ROOT / network / node).encode() not in command:
        raise RuntimeError(f"{node} is not running")
    return pid


def cpu_seconds(pid):
    # schedstat counts nanoseconds; /proc/PID/stat only counts steps of 10 ms, too
    # coarse for PoA nodes, which are almost idle.
    tasks = pathlib.Path(f"/proc/{pid}/task").iterdir()
    return sum(int((task / "schedstat").read_text().split()[0]) for task in tasks) / 1e9


def sign_transactions(network, count):
    """Signs `count` transfers of 1 wei in advance, so that signing is not measured."""
    issuer = node_file(network, "university", "issuer.txt")
    if not issuer.exists():  # PoW: the university uses its single account
        issuer = node_file(network, "university", "address.txt")
    address = issuer.read_text().strip()
    password = node_file(network, "university", "password.txt").read_text().strip()
    ipc_path = node_file(network, "university", "geth.ipc")
    node = Ipc(ipc_path)
    if int(node.call("eth_getBalance", address, "latest"), 16) < 10**16:
        sys.exit("The university account has no ether yet: let the network mine a few more blocks")
    first_nonce = int(node.call("eth_getTransactionCount", address, "pending"), 16)

    def sign(i):
        transaction = {
            "from": address, "to": address, "value": "0x1", "gas": hex(21000),
            "maxFeePerGas": hex(100 * 10**9), "maxPriorityFeePerGas": hex(2 * 10**9),
            "nonce": hex(first_nonce + i),
        }
        return Ipc(ipc_path).call("personal_signTransaction", transaction, password)["raw"]

    with ThreadPoolExecutor(2) as pool:
        return list(pool.map(sign, range(count)))


def conditions(network, node):
    genesis = node.call("eth_getBlockByNumber", "0x0", False)
    cpu = next(line.split(":")[1].strip() for line in open("/proc/cpuinfo") if line.startswith("model name"))
    memory = next(int(line.split()[1]) for line in open("/proc/meminfo") if line.startswith("MemTotal"))
    result = {
        "date": datetime.datetime.now().isoformat(timespec="seconds"),
        "machine": cpu,
        "processors_available_to_wsl": os.cpu_count(),
        "memory_gib": round(memory / 2**20, 1),
        "kernel": platform.release(),
        "geth": node.call("web3_clientVersion"),
        "chain_id": int(node.call("eth_chainId"), 16),
        "genesis_hash": genesis["hash"],
    }
    if network == "pow":
        result["genesis_difficulty"] = int(genesis["difficulty"], 16)
        result["miner_threads_per_node"] = 1
    else:
        config = json.loads((DATA_ROOT / network / "genesis.json").read_text())["config"]
        result["clique_period_s"] = config["clique"]["period"]
        result["signers"] = len(node.call("clique_getSigners"))
    return result


def summary(values):
    return {"n": len(values), "mean": statistics.mean(values), "stdev": statistics.stdev(values),
            "min": min(values), "max": max(values)}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("network", choices=("pow", "poa"))
    parser.add_argument("--blocks", type=int, help="block intervals to measure")
    parser.add_argument("--txs", type=int, default=20)
    parser.add_argument("--out", type=pathlib.Path)
    args = parser.parse_args()
    network = args.network
    blocks = args.blocks or DEFAULT_BLOCKS[network]
    out = args.out or REPO / "experiments/consensus/results" / f"{network}.json"

    if subprocess.run(["bash", REPO / "network/status.sh", network], stdout=subprocess.DEVNULL).returncode:
        sys.exit(f"The {network} network is not running or not synchronised")

    pids = {n: geth_pid(network, n) for n in NODES}
    university = Ipc(node_file(network, "university", "geth.ipc"))
    verifier = Ipc(node_file(network, "verifier", "geth.ipc"))
    heads = Ipc(node_file(network, "verifier", "geth.ipc"))
    info = conditions(network, verifier)
    print(f"{network}: signing {args.txs} transactions")
    signed = sign_transactions(network, args.txs)

    heads.call("eth_subscribe", "newHeads")
    for _ in range(2):  # let the nodes settle after signing
        heads.next_event(300)
    windows_clock()  # the first call is slow, discard it
    clock_start = windows_clock()
    heads.events.clear()
    while heads.next_event(0.01):
        pass

    # Transactions are spread over the whole run at random moments, so that they
    # do not follow the rhythm of the blocks.
    spacing = blocks * TARGET_BLOCK_TIME / args.txs
    start = time.monotonic()
    send_at = [start + spacing * (i + random.random()) for i in range(args.txs)]
    arrivals, sent, confirmed, producers, cpu = [], {}, {}, [], {n: [] for n in NODES}
    late_heads = 0  # heads at a height already seen: the verifier switched branch
    usage = {n: cpu_seconds(pids[n]) for n in NODES}
    window_start = time.monotonic()
    last_head = window_start
    print(f"{network}: measuring {blocks} blocks, about {blocks * TARGET_BLOCK_TIME // 60 + 1} min")

    while len(arrivals) <= blocks or len(confirmed) < args.txs:
        next_action = window_start + CPU_WINDOW
        if len(sent) < args.txs:
            next_action = min(next_action, send_at[len(sent)])
        event = heads.next_event(max(0, next_action - time.monotonic()))
        now = time.monotonic()

        if event:
            last_head = now
            head = event["params"]["result"]
            number = int(head["number"], 16)
            if arrivals and number <= arrivals[-1][0]:
                late_heads += 1
            else:
                arrivals.append((number, now))
            for tx in verifier.call("eth_getBlockByHash", head["hash"], False)["transactions"]:
                if tx in sent:
                    confirmed.setdefault(tx, now)
        if now - last_head > 180:
            sys.exit("No block for 3 minutes, measurement abandoned")
        if len(sent) < args.txs and now >= send_at[len(sent)]:
            before = time.monotonic()
            sent[university.call("eth_sendRawTransaction", signed[len(sent)])] = before
        if now >= window_start + CPU_WINDOW:
            for n in NODES:
                used = cpu_seconds(pids[n])
                cpu[n].append(100 * (used - usage[n]) / (now - window_start))
                usage[n] = used
            window_start = now

    # WSL's timer can run a few percent off. Durations are corrected with the ratio
    # to Windows time over the whole run. CPU windows are timed with the same timer
    # and need the correction too (the kernel counts processor time accurately: a
    # busy loop reads 96 % without the correction and 99.8 % with it).
    factor = 1.0
    if clock_start:
        clock_end = windows_clock()
        factor = (clock_end[0] - clock_start[0]) / (clock_end[1] - clock_start[1])

    cpu = {n: [value / factor for value in values] for n, values in cpu.items()}

    for tx in sent:
        receipt = verifier.call("eth_getTransactionReceipt", tx)
        if not receipt or receipt["status"] != "0x1":
            sys.exit(f"Transaction {tx} is not in the final chain")
    first, last = arrivals[0][0], arrivals[-1][0]
    difficulties = []
    timestamps = [int(verifier.call("eth_getBlockByNumber", hex(first), False)["timestamp"], 16)]
    for number in range(first + 1, last + 1):
        block = verifier.call("eth_getBlockByNumber", hex(number), False)
        timestamps.append(int(block["timestamp"], 16))
        difficulties.append(int(block["difficulty"], 16))
        producers.append(block["miner"] if network == "pow" else verifier.call("clique_getSigner", hex(number)))
    names = {node_file(network, n, "address.txt").read_text().strip().lower(): n for n in NODES}

    # An interval that covers several blocks (received together) is split evenly.
    intervals = []
    for (n0, t0), (n1, t1) in zip(arrivals, arrivals[1:]):
        intervals += [(t1 - t0) * factor / (n1 - n0)] * (n1 - n0)
    header_intervals = [b - a for a, b in zip(timestamps, timestamps[1:])]
    delays = [(confirmed[tx] - at) * factor for tx, at in sent.items()]

    result = {
        "network": network,
        "conditions": info | {
            "clock_correction_factor": factor,
            "first_block": first, "last_block": last,
            "difficulty_first": difficulties[0], "difficulty_last": difficulties[-1],
        },
        "summary": {
            "block_time_s": summary(intervals),
            "block_header_interval_s": summary(header_intervals),
            "confirmation_delay_s": summary(delays),
            "cpu_percent_of_one_core": {n: summary(cpu[n]) for n in NODES},
            "blocks_per_node": {n: sum(names[p.lower()] == n for p in producers) for n in NODES},
            "branch_switches_seen": late_heads,
        },
        "raw": {"block_intervals_s": intervals, "block_header_intervals_s": header_intervals,
                "confirmation_delays_s": delays, "cpu_percent": cpu},
    }
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps({"clock_correction_factor": factor} | result["summary"], indent=2))
    print(f"Saved in {out}")


if __name__ == "__main__":
    main()
