#!/usr/bin/env bash
# Gives a tree of a commit the installed packages of a checkout: the root node_modules, and the
# node_modules of each workspace package (packages/*, apps/*, tools/*) that the tree holds.
#
# A link to the whole node_modules folder is not correct in a workspace. pnpm links a workspace
# package with a relative link, such as node_modules/@pawchestra/core -> ../../packages/core.
# Through a folder link, that link goes to the packages of the checkout, not to the packages of the
# tree. Thus this script makes each node_modules folder a real folder in the tree, with one link
# for each entry:
# - A link entry keeps its relative target, so that it finds the same path in the tree.
# - A scope folder (@types, @pawchestra) becomes a real folder with the same rule for its entries.
# - Each other entry (.pnpm, .bin, .modules.yaml) gets an absolute link to the checkout.
#
# A removal with rm -rf, git worktree remove, or rmSync removes only the links. None of them
# follows a link.
#
# Usage: tools/site/link-modules.sh <checkout> <tree>
#   <tree> must have no node_modules yet.
set -euo pipefail

if [ $# -ne 2 ]; then
  echo "Usage: tools/site/link-modules.sh <checkout> <tree>" >&2
  exit 2
fi
from=$1
to=$2

# Makes the folder $2 with one link for each entry of the node_modules folder $1.
mirror() {
  local entry name
  mkdir "$2"
  for entry in "$1"/* "$1"/.[!.]*; do
    if [ ! -e "$entry" ] && [ ! -L "$entry" ]; then
      continue
    fi
    name=${entry##*/}
    # pnpm keeps the state of the task runs of a tree in this folder, and refuses a link.
    if [[ "$name" == .pnpm-task-run-state* ]]; then
      continue
    fi
    if [ -L "$entry" ]; then
      ln -s "$(readlink "$entry")" "$2/$name"
    elif [ -d "$entry" ] && [[ "$name" == @* ]]; then
      mirror "$entry" "$2/$name"
    else
      ln -s "$entry" "$2/$name"
    fi
  done
}

if [ -e "$to/node_modules" ] || [ -L "$to/node_modules" ]; then
  echo "link-modules: $to already has node_modules." >&2
  exit 2
fi
mirror "$from/node_modules" "$to/node_modules"
for modules in "$from"/packages/*/node_modules "$from"/apps/*/node_modules "$from"/tools/*/node_modules; do
  package=${modules%/node_modules}
  package=${package#"$from"/}
  if [ -d "$modules" ] && [ -d "$to/$package" ] && [ ! -e "$to/$package/node_modules" ]; then
    mirror "$modules" "$to/$package/node_modules"
  fi
done
