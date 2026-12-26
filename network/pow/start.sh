#!/usr/bin/env bash
# Starts the PoW nodes. Usage: start.sh [university] [ministry] [verifier]
# Without arguments, all three nodes are started.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
NETWORK=pow
source ../common.sh
require_geth

(($#)) || set -- "${NODES[@]}"
check_node_names "$@"

for n in "$@"; do
  # - nodiscover: no automatic discovery, peers come from config.toml
  # - mine: every node mines with one thread; no unlocked account is needed
  # - http: read and raw-transaction methods only, reachable from this machine only
  # - personal: signing with a password, only through the local IPC socket
  launch "$n" \
    --config "$(node_dir "$n")/config.toml" \
    --identity "$n" \
    --networkid 42 \
    --nodiscover \
    --nat none \
    --port "${P2P_PORT[$n]}" \
    --syncmode full \
    --http --http.addr 127.0.0.1 --http.port "${HTTP_PORT[$n]}" --http.api eth,net,web3 \
    --rpc.enabledeprecatedpersonal \
    --authrpc.port "${AUTH_PORT[$n]}" \
    --mine --miner.threads 1 --miner.etherbase "$(node_address "$n")" \
    --ethash.dagdir "$DAG_DIR"
done
wait_ready "$@"
echo "Ready. Check the network with: network/status.sh pow"
