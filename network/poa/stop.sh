#!/usr/bin/env bash
# Stops the PoA nodes cleanly. Usage: stop.sh [university] [ministry] [verifier]
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
NETWORK=poa
source ../common.sh

(($#)) || set -- "${NODES[@]}"
check_node_names "$@"
stop_nodes "$@"
