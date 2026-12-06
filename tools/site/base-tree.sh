#!/usr/bin/env bash
# Extracts the paths of a commit into a new temporary folder with links to the installed packages
# of the repository (tools/site/link-modules.sh), and prints the folder. Thus a tool with no --base
# runs on the code of the commit: copy a newer tool into the folder if the commit does not have
# it, and run it there. The default paths are the paths of a probe of a commit (PROBE_PATHS of
# tools/site/src/ref-tree.ts), each one only when the commit holds it. A tool that reads a model or a
# reference file needs its path too, such as assets/models/wolf.
#
# Usage: tools/site/base-tree.sh <ref> [<path>...]
#        tools/site/base-tree.sh --remove <folder>...
#
# The folder is outside the repository and is an empty git repository, so that a git command of a
# tool stays in it. It has no index, so run a tool with a cache by tree with PROBE_NO_CACHE=1.
#
# The file .main-checkout of the folder holds the path of the main checkout of the caller, and
# tools/measure/measure-lock.sh reads it. Thus a timed run from the folder waits for the shared lock of
# scratch/measure.lock/ in the main checkout. When the folder has tools/, the script also copies
# the tools/measure/measure-lock.sh of the caller into it, because the script of an old commit does not read
# the file.
#
# Remove the folder at the end with --remove. It removes only a folder base-tree-* of the
# temporary folder (TMPDIR, or /tmp) that holds a .git folder. It refuses each other path, and
# then it removes no folder. It does not follow the links in node_modules.
#
#   dir=$(tools/site/base-tree.sh 4fca86e5)
#   cp tools/rig/src/bind-supination.ts "$dir/tools/"
#   (cd "$dir" && PROBE_NO_CACHE=1 node tools/rig/src/bind-supination.ts wolf)
#   tools/site/base-tree.sh --remove "$dir"
#
# Remove only the folders that you made, because another agent can use its folder at the same time.
#
# Exit codes: 0 with the folder on the output (or after the removal), 2 for a wrong call, a ref
# that git does not know, or a path that --remove refuses.
set -euo pipefail

usage() {
  echo "Usage: tools/site/base-tree.sh <ref> [<path>...]" >&2
  echo "       tools/site/base-tree.sh --remove <folder>..." >&2
  exit 2
}

# Prints the physical path of a folder, or nothing when it is no folder.
physical() {
  (cd "$1" 2>/dev/null && pwd -P) || true
}

# Removes the base tree folders of the arguments, or refuses all of them.
remove() {
  [ $# -gt 0 ] || usage
  local temps path real refused='' kept=()
  temps=" $(physical "${TMPDIR:-/tmp}") $(physical /tmp) "
  for path in "$@"; do
    real=$(physical "$path")
    if [ -z "$real" ] || [ -L "${path%/}" ]; then
      echo "base-tree: refuses $path: it is a link or no folder." >&2
      refused=1
    elif [[ "$temps" != *" $(dirname "$real") "* ]]; then
      echo "base-tree: refuses $path: it is not in a temporary folder:${temps% }." >&2
      refused=1
    elif [[ "$(basename "$real")" != base-tree-?????? ]] || [ ! -d "$real/.git" ]; then
      echo "base-tree: refuses $path: it is no base-tree-* folder with a .git folder." >&2
      refused=1
    else
      kept+=("$real")
    fi
  done
  if [ -n "$refused" ]; then
    echo "base-tree: removes no folder." >&2
    exit 2
  fi
  for real in "${kept[@]}"; do
    rm -rf -- "$real"
    echo "base-tree: removed $real" >&2
  done
}

if [ "${1:-}" = '--remove' ]; then
  shift
  remove "$@"
  exit 0
fi
if [ $# -lt 1 ] || [[ "$1" == --* ]]; then
  usage
fi
ref=$1
shift
defaults=0
if [ $# -eq 0 ]; then
  defaults=1
  set -- src packages apps package.json pnpm-workspace.yaml demos/src demos/patches.json \
    demos/README.md tools
fi

top=$(git rev-parse --show-toplevel 2>/dev/null) || {
  echo "base-tree: run it in a git worktree." >&2
  exit 2
}
if ! git rev-parse --verify --quiet "$ref^{commit}" >/dev/null; then
  echo "base-tree: git does not know the commit $ref." >&2
  exit 2
fi
# The main checkout of the caller, by the rule of tools/measure/measure-lock.sh.
if [ -f "$top/.main-checkout" ]; then
  main=$(cat "$top/.main-checkout")
else
  main=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
fi

# A default path that the commit does not hold, such as packages/ in an older commit, drops out, so
# that git archive does not stop.
if [ "$defaults" = 1 ]; then
  for path in "$@"; do
    shift
    if git cat-file -e "$ref:$path" 2>/dev/null; then
      set -- "$@" "$path"
    fi
  done
fi

dir=$(mktemp -d "${TMPDIR:-/tmp}/base-tree-XXXXXX")
if ! git -C "$top" archive "$ref" -- "$@" | tar -x -C "$dir"; then
  rm -rf "$dir"
  echo "base-tree: git archive of $ref failed." >&2
  exit 2
fi
"$top/tools/site/link-modules.sh" "$top" "$dir"
git -C "$dir" init --quiet
echo "$main" >"$dir/.main-checkout"
if [ -d "$dir/tools/measure" ]; then
  cp "$top/tools/measure/measure-lock.sh" "$dir/tools/measure/measure-lock.sh"
elif [ -d "$dir/tools" ]; then
  # A tree of a commit before the packages of tools/ has the lock script in tools/ itself.
  cp "$top/tools/measure/measure-lock.sh" "$dir/tools/measure-lock.sh"
fi
echo "$dir"
