#!/usr/bin/env bash
# Prepares the three PoW nodes: accounts, P2P keys, static peers, genesis, DAG.
# Safe to run again: anything that already exists is kept.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
NETWORK=pow
source ../common.sh
require_geth

for n in "${NODES[@]}"; do create_identity "$n"; done
for n in "${NODES[@]}"; do
  write_peer_config "$n"
  init_chain "$n" genesis.json
done

# Ethash needs a dataset (DAG) of about 1 GB per epoch of 30000 blocks, and Geth
# also prepares the next one. Generating both here, once, avoids having three
# miners each build their own copy and distort the CPU measurements.
mkdir -p "$DAG_DIR"
if (($(find "$DAG_DIR" -name 'full-R23-*' ! -name '*.*' | wc -l) < 2)); then
  echo "Generating the DAG files in $DAG_DIR (about 2 GB, only once)"
  "$GETH" --verbosity 2 makedag 0 "$DAG_DIR"
  "$GETH" --verbosity 2 makedag 30000 "$DAG_DIR"
fi

echo
for n in "${NODES[@]}"; do echo "$n: account $(node_address "$n")"; done
