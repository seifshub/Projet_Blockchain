#!/usr/bin/env bash
# Starts the PoA nodes. Usage: start.sh [university] [ministry] [verifier]
# Without arguments, all three nodes are started.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
NETWORK=poa
source ../common.sh
require_geth

(($#)) || set -- "${NODES[@]}"
check_node_names "$@"

for n in "$@"; do
  # Same options as the PoW network, except for block production:
  # - mine: in Clique, "mining" means signing blocks with the node's account
  # - unlock: Geth needs the signer's key to sign each block. It refuses to unlock
  #   an account while HTTP is on unless allow-insecure-unlock is given. So the
  #   signer accounts are not funded, and HTTP only listens on this machine.
  # - http.corsdomain: browsers block a page that reads another address, unless that
  #   address allows it. Only the recruiter's page may read, and only the verifier node.
  cors=()
  if [[ $n == verifier ]]; then cors=(--http.corsdomain "$RECRUITER_PAGE"); fi
  launch "$n" \
    --config "$(node_dir "$n")/config.toml" \
    --identity "$n" \
    --networkid 43 \
    --nodiscover \
    --nat none \
    --port "${P2P_PORT[$n]}" \
    --syncmode full \
    --http --http.addr 127.0.0.1 --http.port "${HTTP_PORT[$n]}" --http.api eth,net,web3 "${cors[@]}" \
    --rpc.enabledeprecatedpersonal \
    --authrpc.port "${AUTH_PORT[$n]}" \
    --mine --miner.etherbase "$(node_address "$n")" \
    --unlock "$(node_address "$n")" --password "$(node_dir "$n")/password.txt" \
    --allow-insecure-unlock
done
wait_ready "$@"
echo "Ready. Check the network with: network/status.sh poa"
