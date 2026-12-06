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
# A tree of an older commit has the player at the root, and the root package.json of that tree
# names the dependencies that apps/web/ of the checkout now holds. When the tree has no apps/web/,
# the root folder of the tree also gets an absolute link to each entry of apps/web/node_modules
# that it lacks, and a relative link @pawchestra/<name> to each packages/<name> of the tree.
#
# A tree of a commit before the packages of tools/ has its scripts in tools/ itself, and the root
# package.json of that tree names the dependencies that the packages of tools/ of the checkout now
# hold. When the tree has no tools/site/package.json, the root folder of the tree also gets an
# absolute link to each entry of tools/*/node_modules that it lacks. It also gets a folder
# @pawchestra/<name> for site, measure, and rig, whose src is a link to tools/ of the tree. Thus a
# newer script that a probe copies into tools/ of the tree finds the scripts of the tree by the
# names of the packages.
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

# Adds to the node_modules folder $2 an absolute link to each entry of the folder $1 that $2 lacks.
# A scope folder of $1 merges into the scope folder of $2. The script skips @pawchestra/ and
# the entries that start with a dot, such as .bin and the cache of Vite.
merge() {
  local entry name
  for entry in "$1"/*; do
    if [ ! -e "$entry" ] && [ ! -L "$entry" ]; then
      continue
    fi
    name=${entry##*/}
    if [ "$name" = @pawchestra ]; then
      continue
    fi
    if [ -d "$entry" ] && [ ! -L "$entry" ] && [[ "$name" == @* ]]; then
      if [ ! -e "$2/$name" ]; then
        mkdir "$2/$name"
      fi
      if [ -d "$2/$name" ] && [ ! -L "$2/$name" ]; then
        merge "$entry" "$2/$name"
      fi
    elif [ ! -e "$2/$name" ] && [ ! -L "$2/$name" ]; then
      ln -s "$(cd "$entry" && pwd -P)" "$2/$name"
    fi
  done
}

if [ -d "$from/apps/web/node_modules" ] && [ ! -d "$to/apps/web" ]; then
  merge "$from/apps/web/node_modules" "$to/node_modules"
  for package in "$to"/packages/*/; do
    name=${package%/}
    name=${name##*/}
    if [ -f "$package/package.json" ] && [ ! -e "$to/node_modules/@pawchestra/$name" ] &&
      [ ! -L "$to/node_modules/@pawchestra/$name" ]; then
      mkdir -p "$to/node_modules/@pawchestra"
      ln -s "../../packages/$name" "$to/node_modules/@pawchestra/$name"
    fi
  done
fi

if [ -d "$to/tools" ] && [ ! -f "$to/tools/site/package.json" ]; then
  for modules in "$from"/tools/*/node_modules; do
    if [ -d "$modules" ]; then
      merge "$modules" "$to/node_modules"
    fi
  done
  for name in site measure rig; do
    alias="$to/node_modules/@pawchestra/$name"
    # The root of the checkout links each package of tools/, and that link finds no folder here.
    if [ -L "$alias" ] && [ ! -e "$alias" ]; then
      rm "$alias"
    fi
    if [ ! -e "$alias" ] && [ ! -L "$alias" ]; then
      mkdir -p "$alias"
      printf '{ "name": "@pawchestra/%s", "type": "module", "exports": { "./*": "./src/*" } }\n' \
        "$name" >"$alias/package.json"
      ln -s ../../../tools "$alias/src"
    fi
  done
fi
