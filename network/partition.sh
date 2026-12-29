#!/usr/bin/env bash
# Cuts one node off from the two others, or reconnects it. No node is stopped.
# Usage: partition.sh pow|poa split|join [NODE]     (NODE is university by default)
#
# Both ends must forget each other: each node knows the others as static peers and
# would call them back at once.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
NETWORK=${1:-} ACTION=${2:-} ISOLATED=${3:-university}
usage="usage: partition.sh pow|poa split|join [${NODES[*]}]"
[[ $NETWORK == pow || $NETWORK == poa ]] || die "$usage"
case $ACTION in
  split) command=removePeer expected=0 ;;
  join) command=addPeer expected=2 ;;
  *) die "$usage" ;;
esac
check_node_names "$ISOLATED"
require_geth

js() { "$GETH" --verbosity 1 attach --exec "$2" "$(node_dir "$1")/geth.ipc"; }

for n in "${NODES[@]}"; do node_pid "$n" >/dev/null || die "$n is not running"; done
for other in "${NODES[@]}"; do
  [[ $other == "$ISOLATED" ]] && continue
  js "$ISOLATED" "admin.$command('$(node_enode "$other")')" >/dev/null
  js "$other" "admin.$command('$(node_enode "$ISOLATED")')" >/dev/null
done

# Geth waits up to 35 s before calling again a node it has just called.
for ((i = 0; i < 60; i++)); do
  if [[ $(js "$ISOLATED" net.peerCount) == "$expected" ]]; then
    for n in "${NODES[@]}"; do echo "$n: $(js "$n" net.peerCount) peers"; done
    exit 0
  fi
  sleep 1
done
die "$ISOLATED still has $(js "$ISOLATED" net.peerCount) peers, expected $expected"
