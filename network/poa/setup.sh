#!/usr/bin/env bash
# Prepares the three PoA nodes: accounts, P2P keys, static peers, genesis.
# Safe to run again: anything that already exists is kept.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
NETWORK=poa
source ../common.sh
require_geth

for n in "${NODES[@]}"; do create_identity "$n"; done
# A signer's account must stay unlocked while its node runs. Diplomas are therefore
# issued from a second university account, which is never unlocked.
create_account university issuer
issuer=$(cat "$(node_dir university)/issuer.txt")
# For the same reason the ministry has a separate account, never unlocked, to deploy
# the contract and manage its roles. scripts/deploy.js sends it some ether.
create_account ministry admin

# The Clique genesis lists the authorised signers in extraData:
# 32 zero bytes, then the signer addresses in ascending order, then 65 zero bytes.
signers=$(for n in "${NODES[@]}"; do node_address "$n"; done | sed 's/^0x//' | tr 'A-F' 'a-f' | sort | tr -d '\n')
genesis="$DATA_ROOT/$NETWORK/genesis.json"
sed -e "s/@SIGNERS@/$signers/" -e "s/@ISSUER@/$issuer/" genesis.template.json >"$genesis"

for n in "${NODES[@]}"; do
  write_peer_config "$n"
  init_chain "$n" "$genesis"
done

echo
for n in "${NODES[@]}"; do echo "$n: signer $(node_address "$n")"; done
echo "university: issuer $issuer (1000 ETH in the genesis)"
echo "ministry: admin $(cat "$(node_dir ministry)/admin.txt")"
