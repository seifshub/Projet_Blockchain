#!/usr/bin/env bash
# Installs Geth 1.11.6 in the WSL home directory (no sudo).
# 1.11.x is the last series that supports both Ethash (PoW) and Clique (PoA).
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

ARCHIVE=geth-alltools-linux-amd64-1.11.6-ea9e62ca
URL="https://gethstore.blob.core.windows.net/builds/$ARCHIVE.tar.gz"
SHA256=2b1f251341a1958e81bc132462aeeafdbe2098b327cd9dbed019b889d193ab4d

if [[ -x $GETH && -x $BOOTNODE ]]; then
  echo "Already installed in $GETH_DIR"
else
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  echo "Downloading $URL (93 MB)"
  curl -fsSL -o "$tmp/geth.tar.gz" "$URL"
  echo "$SHA256  $tmp/geth.tar.gz" | sha256sum --check --quiet
  tar -xzf "$tmp/geth.tar.gz" -C "$tmp"
  mkdir -p "$GETH_DIR"
  # bootnode is only used to derive a node's public enode ID from its key.
  install -m 755 "$tmp/$ARCHIVE/geth" "$tmp/$ARCHIVE/bootnode" "$GETH_DIR/"
fi

"$GETH" version
