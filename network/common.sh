# Shared settings and helpers. Sourced by the other scripts, not run directly.
# The calling script sets NETWORK (pow or poa) before using the node helpers.

GETH_DIR="$HOME/.local/opt/geth-1.11.6"
GETH="$GETH_DIR/geth"
BOOTNODE="$GETH_DIR/bootnode"

# Node data stays in the WSL file system: Geth's IPC socket and database do not
# work well on /mnt/c, and keys must stay out of the repository.
DATA_ROOT="${DIPLOMA_DATA:-$HOME/diploma-network}"
DAG_DIR="$HOME/.ethash"

NODES=(university ministry verifier)
declare -A P2P_PORT=([university]=30303 [ministry]=30304 [verifier]=30305)
declare -A HTTP_PORT=([university]=8042 [ministry]=8043 [verifier]=8044)
declare -A AUTH_PORT=([university]=8551 [ministry]=8552 [verifier]=8553)
# The recruiter's page (app/verifier), allowed to read the verifier node from a browser.
RECRUITER_PAGE=http://127.0.0.1:3002,http://localhost:3002

die() { echo "Error: $*" >&2; exit 1; }

require_geth() { [[ -x $GETH ]] || die "Geth not found, run network/install-geth.sh first"; }

node_dir() { echo "$DATA_ROOT/$NETWORK/$1"; }

node_address() { cat "$(node_dir "$1")/address.txt"; }

check_node_names() {
  local n
  for n in "$@"; do
    [[ -n ${P2P_PORT[$n]:-} ]] || die "unknown node '$n' (expected: ${NODES[*]})"
  done
}

# Prints the PID if the node is running. The command line is checked as well, so
# a stale PID file can never point at someone else's process.
node_pid() {
  local dir pid
  dir=$(node_dir "$1")
  pid=$(cat "$dir/geth.pid" 2>/dev/null) || return 1
  tr '\0' ' ' 2>/dev/null <"/proc/$pid/cmdline" | grep -qF -- "--datadir $dir " || return 1
  echo "$pid"
}

# Creates an account in the node's keystore, encrypted with the node's password.
# The address is saved in LABEL.txt. An existing account is kept.
create_account() {
  local dir label=$2
  dir=$(node_dir "$1")
  [[ -f $dir/$label.txt ]] && return
  "$GETH" --verbosity 1 --datadir "$dir" account new --password "$dir/password.txt" |
    grep -oE '0x[0-9a-fA-F]{40}' | head -1 >"$dir/$label.txt"
}

# Creates the password, main account and P2P key of a node. Existing ones are kept.
create_identity() {
  local dir
  dir=$(node_dir "$1")
  mkdir -p "$dir/geth"
  chmod 700 "$dir"
  [[ -f $dir/password.txt ]] || (umask 077; openssl rand -hex 24 >"$dir/password.txt")
  create_account "$1" address
  [[ -f $dir/geth/nodekey ]] || "$BOOTNODE" -genkey "$dir/geth/nodekey"
}

node_enode() {
  echo "enode://$("$BOOTNODE" -nodekey "$(node_dir "$1")/geth/nodekey" -writeaddress)@127.0.0.1:${P2P_PORT[$1]}"
}

# Declares the two other nodes as static peers. Geth 1.11 ignores the old
# static-nodes.json file; P2P.StaticNodes in config.toml is its replacement.
write_peer_config() {
  local n peers=()
  for n in "${NODES[@]}"; do
    [[ $n == "$1" ]] || peers+=("  \"$(node_enode "$n")\",")
  done
  {
    echo "[Node.P2P]"
    echo "StaticNodes = ["
    printf '%s\n' "${peers[@]}"
    echo "]"
  } >"$(node_dir "$1")/config.toml"
}

# Writes block 0 from the common genesis file.
init_chain() {
  local dir
  dir=$(node_dir "$1")
  if [[ -d $dir/geth/chaindata ]]; then
    echo "$1: chain already initialised, kept"
  else
    "$GETH" --verbosity 3 --datadir "$dir" init "$2" 2>&1 |
      grep -oE 'Successfully wrote genesis state +database=chaindata +hash=\S+' | sed "s/^/$1: /"
  fi
}

# Starts Geth in the background: launch NODE geth-arguments...
launch() {
  local name=$1 dir
  shift
  dir=$(node_dir "$name")
  [[ -d $dir/geth/chaindata ]] || die "$name is not set up, run network/$NETWORK/setup.sh first"
  if node_pid "$name" >/dev/null; then
    echo "$name: already running (PID $(node_pid "$name"))"
    return
  fi
  if ss -ltnH "sport = :${HTTP_PORT[$name]}" | grep -q .; then
    die "port ${HTTP_PORT[$name]} is in use. PoW and PoA share the same ports: stop the other network first"
  fi
  setsid nohup "$GETH" --datadir "$dir" "$@" >>"$dir/geth.log" 2>&1 </dev/null &
  echo $! >"$dir/geth.pid"
  echo "$name: started (PID $!), log $dir/geth.log"
}

# Waits until the RPC socket of every given node answers.
wait_ready() {
  local n i
  for n in "$@"; do
    for ((i = 0; i < 60; i++)); do
      "$GETH" attach --exec net.version "$(node_dir "$n")/geth.ipc" >/dev/null 2>&1 && continue 2
      node_pid "$n" >/dev/null || die "$n stopped at startup, see $(node_dir "$n")/geth.log"
      sleep 0.5
    done
    die "$n does not answer, see $(node_dir "$n")/geth.log"
  done
}

# Clean shutdown (SIGINT), so that Geth writes its state to disk.
stop_nodes() {
  local n pid pids=()
  for n in "$@"; do
    if pid=$(node_pid "$n"); then
      kill -INT "$pid"
      pids+=("$pid")
      echo "$n: stopping (PID $pid)"
    else
      echo "$n: not running"
    fi
  done
  for pid in "${pids[@]}"; do
    timeout 60 tail --pid="$pid" -f /dev/null || die "PID $pid did not stop within 60 s"
  done
}
