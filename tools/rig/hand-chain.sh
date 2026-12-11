#!/bin/zsh
# Usage: tools/rig/hand-chain.sh <species>... | --all [--build | --check]
#
# Rebuilds the hand rig of a Tripo body from its chain in tools/rig/blender/hand/<species>/
# (tools/rig/blender/hand/README.md). The steps run in this order, and the script stops at the first
# fault with the tail of its log:
#
#   1. make_config.py writes tools/rig/mesh-rigs/simple/<species>-tripo.json.
#   2. build.py writes assets/models/<species>/tripo-hand/<species>.blend in headless Blender.
#   3. tools/rig/blender/export_rig.py (pnpm rig-export) writes <species>.rig.glb and
#      <species>.rig.json.
#   4. tools/rig/src/body-module.ts writes packages/core/src/models/bodies/<species>.ts, the module of its texture points
#      packages/core/src/models/bodies/<species>-uvs.ts, and packages/core/src/models/body-heights.ts.
#   5. With --build, pnpm build builds the app.
#
# The logs go into scratch/hand/<species>/. Blender comes from the variable BLENDER, or from the
# path. At the end, the script prints the head height and the seat height of the body. --all runs
# each folder of tools/rig/blender/hand/ with a build.py. The script stops before the first step for
# a Blender below 5.2. It pins numpy, and prints the versions of Blender, Python, and numpy into
# versions.log of its log folder.
#
# --check writes no tracked file. It copies the tracked files of tools/, packages/, and assets/models/
# of the working tree into scratch/chain-check/tree/, removes the outputs there, and runs the steps
# 1 to 4 there. Then it compares the SHA-256 of each output with the file of HEAD, and prints one
# line for each file: `same`, `DIFF`, `NEW` (no file in HEAD), or `GONE` (no output for a file of
# HEAD). It compares the rig config, the rig file, its summary, the body module, the module of its
# texture points, and the band faces of a chain that writes them. It does not compare the .blend,
# because each run writes it with other bytes. A step fault prints `FAIL <species>`, and the check
# goes on with the next species. The logs go into scratch/chain-check/<species>/. After a fault,
# the copy stays for a look, and the next run removes it.
#
# Exit codes: 0 all same, 1 a step fault or a line of --check that is not `same`, 2 a wrong usage.
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"
export BLENDER="${BLENDER:-blender}"

# The lowest Blender of the rig tools (docs/agents/commands.md, "Rig tools").
blender_min=5.2
# The numpy of make_config.py. Its call of tools/rig/leg_turns.py runs with the same Python.
numpy_pin=2.5.5

usage() {
  echo "Usage: tools/rig/hand-chain.sh <species>... | --all [--build | --check]" >&2
  echo "The chains of tools/rig/blender/hand/:" >&2
  print -l "$root"/tools/rig/blender/hand/*/build.py(:h:t) >&2
  exit 2
}

mode=run
species=()
for arg in "$@"; do
  case "$arg" in
    --build | --check)
      [[ "$mode" == run ]] || usage
      mode="${arg#--}"
      ;;
    --all) species+=("$root"/tools/rig/blender/hand/*/build.py(:h:t)) ;;
    -*) usage ;;
    *) species+=("$arg") ;;
  esac
done
(( ${#species} > 0 )) || usage
for s in "${species[@]}"; do
  [[ -f "$root/tools/rig/blender/hand/$s/build.py" ]] || usage
done

# Runs one step with its output in the log $out/<name>.log, and prints the tail of the log after a
# fault. $1 is the name, and the rest is the command. Returns 1 after a fault.
step() {
  local name="$1"
  shift
  if ! "$@" > "$out/$name.log" 2>&1; then
    echo "hand-chain: step $name failed ($out/$name.log):" >&2
    command grep -v '^Fra' "$out/$name.log" | tail -25 >&2
    return 1
  fi
}

# Runs the steps 1 to 4 for the species $1 in the current folder. Returns 1 after a fault.
chain() {
  local s="$1"
  local rig="assets/models/$s/tripo-hand/$s"
  step config uv run -q --no-project --with "numpy==$numpy_pin" python -I \
    "tools/rig/blender/hand/$s/make_config.py" &&
    step blender "$BLENDER" -b --factory-startup --python-exit-code 1 \
      --python "tools/rig/blender/hand/$s/build.py" -- --out "$rig.blend" &&
    step export "$BLENDER" -b --factory-startup --python-exit-code 1 \
      --python tools/rig/blender/export_rig.py -- "$s" --blend "$rig.blend" --out "$rig.rig.glb" &&
    step body node tools/rig/src/body-module.ts "$s"
}

# Writes the versions of Blender, Python, and numpy into the log $1/versions.log, and prints them.
# Exits with the code 1 for a Blender below $blender_min.
versions() {
  local blender python
  blender="$("$BLENDER" --version 2>/dev/null | command grep -m1 -oE 'Blender [0-9]+\.[0-9]+(\.[0-9]+)?' |
    cut -d' ' -f2)" || true
  if [[ -z "$blender" ]]; then
    echo "hand-chain: $BLENDER gives no Blender version. Set BLENDER to Blender $blender_min or later." >&2
    exit 1
  fi
  autoload -Uz is-at-least
  if ! is-at-least "$blender_min" "$blender"; then
    echo "hand-chain: Blender $blender is below $blender_min. Set BLENDER to Blender $blender_min or later." >&2
    exit 1
  fi
  python="$(uv run -q --no-project --with "numpy==$numpy_pin" python -I -c \
    'import platform, numpy; print(platform.python_version(), numpy.__version__)')"
  mkdir -p "$1"
  print "hand-chain: Blender $blender, Python ${python% *}, numpy ${python#* }" | tee "$1/versions.log"
}

if [[ "$mode" != check ]]; then
  versions scratch/hand
  for s in "${species[@]}"; do
    out="scratch/hand/$s"
    mkdir -p "$out"
    chain "$s" || exit 1
    command grep -oE '(headHeight|seatHeight): [0-9.]+' "packages/core/src/models/bodies/$s.ts"
  done
  if [[ "$mode" == build ]]; then
    out=scratch/hand
    step app-build pnpm build || exit 1
  fi
  exit 0
fi

versions "$root/scratch/chain-check"
tree="$root/scratch/chain-check/tree"
rm -rf "$tree"
mkdir -p "$tree"
git ls-files -z -- tools packages assets/models package.json pnpm-workspace.yaml .oxfmtrc.json |
  rsync -a --from0 --files-from=- "$root/" "$tree/"
"$root/tools/site/link-modules.sh" "$root" "$tree"

code=0
for s in "${species[@]}"; do
  out="$root/scratch/chain-check/$s"
  rm -rf "$out"
  mkdir -p "$out"
  rig="assets/models/$s/tripo-hand/$s"
  outputs=("tools/rig/mesh-rigs/simple/$s-tripo.json" "$rig.rig.glb" "$rig.rig.json"
    "packages/core/src/models/bodies/$s.ts" "packages/core/src/models/bodies/$s-uvs.ts" "${rig}-bands.json")
  # A compared file must come from this run, so the copies of HEAD go first. The body module and
  # the module of its texture points stay, because tools/rig/src/body-module.ts imports the modules of each
  # body, and it writes them each time that the step passes.
  for file in "${outputs[@]:#packages/*}"; do
    rm -f "$tree/$file"
  done
  if ! (cd "$tree" && chain "$s"); then
    echo "FAIL $s"
    code=1
    continue
  fi
  for file in "${outputs[@]}"; do
    in_head=0
    git cat-file -e "HEAD:$file" 2>/dev/null && in_head=1
    if [[ ! -f "$tree/$file" ]]; then
      if (( in_head )); then
        echo "GONE $s $file"
        code=1
      fi
      continue
    fi
    new="$(shasum -a 256 < "$tree/$file" | cut -c1-64)"
    if (( ! in_head )); then
      echo "NEW $s $file"
      code=1
    elif [[ "$new" == "$(git show "HEAD:$file" | shasum -a 256 | cut -c1-64)" ]]; then
      echo "same $s $file"
    else
      echo "DIFF $s $file"
      code=1
    fi
  done
done
if (( code == 0 )); then
  rm -rf "$tree"
fi
exit "$code"
