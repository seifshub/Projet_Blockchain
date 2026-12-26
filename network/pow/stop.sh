#!/usr/bin/env bash
# Stops the PoW nodes cleanly. Usage: stop.sh [university] [ministry] [verifier]
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
NETWORK=pow
source ../common.sh

(($#)) || set -- "${NODES[@]}"
check_node_names "$@"
stop_nodes "$@"
