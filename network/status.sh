#!/usr/bin/env bash
# Shows peers, block number and block hash on the three nodes.
# Usage: status.sh pow|poa
# Exits with 0 only if every node has two peers and all hashes match.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
NETWORK=${1:-}
[[ $NETWORK == pow || $NETWORK == poa ]] || die "usage: status.sh pow|poa"
require_geth

js() { "$GETH" attach --exec "$2" "$(node_dir "$1")/geth.ipc"; }

# Runs the same expression on the three nodes at once; results go to $out/NODE.
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
js_all() {
  local n
  for n in "${NODES[@]}"; do js "$n" "$1" >"$out/$n" 2>/dev/null & done
  wait
}

for n in "${NODES[@]}"; do node_pid "$n" >/dev/null || die "$n is not running"; done
ok=1

js_all 'admin.peers.map(function(p) {
  return "    " + p.name.split("/")[1] + "  " + p.network.remoteAddress + "  static=" + p.network.static
}).join("\n") + "\n  net.peerCount = " + net.peerCount + "\n  eth.blockNumber = " + eth.blockNumber'
for n in "${NODES[@]}"; do
  echo "== $n (P2P ${P2P_PORT[$n]}, HTTP ${HTTP_PORT[$n]})"
  echo "  admin.peers:"
  sed -e 's/^"//' -e 's/"$//' -e 's/\\n/\n/g' "$out/$n"
  grep -q 'net.peerCount = 2' "$out/$n" || ok=0
done

# Blocks keep arriving while we query, so hashes are compared at the highest
# block that all three nodes already have.
js_all 'eth.blockNumber'
height=$(sort -n "$out"/* | head -1)
js_all "eth.getBlock($height).hash"
echo "== Same block on every node"
for n in "${NODES[@]}"; do
  printf '  %-11s block %s  %s\n' "$n" "$height" "$(tr -d '"' <"$out/$n")"
done
(($(cat "$out"/* | sort -u | wc -l) == 1)) || ok=0

if ((ok)); then echo "SYNCHRONISED"; else echo "NOT SYNCHRONISED"; exit 1; fi
