#!/usr/bin/env bash
# Installs Node.js 24.8.0 in the WSL home directory (no sudo).
set -euo pipefail

VERSION=v24.8.0
NAME="node-$VERSION-linux-x64"
SHA256=2598641d188b41793930917f1a99a81c9615856b4205d408a44ab676c1acbb3d
DEST="$HOME/.local/opt/$NAME"
BIN="$HOME/.local/bin"

if [[ -x $DEST/bin/node ]]; then
  echo "Already installed in $DEST"
else
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  echo "Downloading Node.js $VERSION"
  curl -fsSL -o "$tmp/node.tar.xz" "https://nodejs.org/dist/$VERSION/$NAME.tar.xz"
  echo "$SHA256  $tmp/node.tar.xz" | sha256sum --check --quiet
  mkdir -p "$HOME/.local/opt"
  tar -xJf "$tmp/node.tar.xz" -C "$HOME/.local/opt"
fi

# Ubuntu puts ~/.local/bin first in the PATH of new terminals when it exists.
mkdir -p "$BIN"
for tool in node npm npx; do ln -sfn "$DEST/bin/$tool" "$BIN/$tool"; done

"$DEST/bin/node" --version
echo "Open a new Ubuntu terminal so that 'node' and 'npm' are found."
