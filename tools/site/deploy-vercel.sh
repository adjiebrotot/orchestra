#!/usr/bin/env bash
# Usage: tools/site/deploy-vercel.sh [--preview] [--accounts]
#
# Builds the site at the base path `/`, and deploys it to the Vercel project `pawchestra` (design
# 9.2). Only this build counts the page views with Vercel Web Analytics (`PAWCHESTRA_ANALYTICS=1`,
# design 2.7). The script copies the files into a temporary folder that has the name of the
# project, so that Vercel runs no build. The Vercel CLI must be logged in. VERCEL_SCOPE selects a
# team.
#
# Without --accounts, the deploy is the static site: `dist/` with the routes of `vercel.json`.
# With --accounts, the build has the account controls (`PAWCHESTRA_ACCOUNTS=1`), and
# tools/site/src/vercel-output.ts writes the Build Output with the function of the server (design 10.11).
# The script then deploys it with `vercel deploy --prebuilt`. The Vercel project needs the
# PostgreSQL database and the variables of design 10.11 first, and
# `pnpm --filter @pawchestra/server db:migrate` with its DATABASE_URL must run before the deploy.
#
# Without --preview, the deploy goes to production. With --preview, the script then points the
# stable alias pawchestra-preview.vercel.app to the new deploy (team VERCEL_SCOPE, default algoart),
# because each deploy has a new URL. It prints the deploy URL and the alias URL.
set -euo pipefail

preview_alias=pawchestra-preview.vercel.app

root="$(cd "$(dirname "$0")/../.." && pwd)"
target=(--prod)
accounts=0
for arg in "$@"; do
  case "$arg" in
    --preview) target=() ;;
    --accounts) accounts=1 ;;
    *)
      echo "Usage: tools/site/deploy-vercel.sh [--preview] [--accounts]" >&2
      exit 2
      ;;
  esac
done
scope=()
if [[ -n "${VERCEL_SCOPE:-}" ]]; then
  scope=(--scope "$VERCEL_SCOPE")
fi

cd "$root"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/pawchestra"
prebuilt=()
if [[ "$accounts" == 1 ]]; then
  PAWCHESTRA_BASE=/ PAWCHESTRA_ANALYTICS=1 PAWCHESTRA_ACCOUNTS=1 pnpm build
  node tools/site/src/vercel-output.ts
  mkdir "$stage/pawchestra/.vercel"
  cp -R .vercel/output "$stage/pawchestra/.vercel/"
  prebuilt=(--prebuilt)
else
  PAWCHESTRA_BASE=/ PAWCHESTRA_ANALYTICS=1 pnpm build
  cp -R dist/. "$stage/pawchestra/"
  cp vercel.json "$stage/pawchestra/"
fi

cd "$stage/pawchestra"
# The `+` form keeps an empty array valid under `set -u` in bash 3.2 of macOS. The CLI writes the
# deploy URL to stdout, and its progress to stderr.
vercel deploy --yes ${prebuilt[@]+"${prebuilt[@]}"} ${target[@]+"${target[@]}"} \
  ${scope[@]+"${scope[@]}"} >"$stage/deploy.out"
cat "$stage/deploy.out"
if [[ ${#target[@]} -gt 0 ]]; then
  exit 0
fi

url="$(grep -Eo 'https://[A-Za-z0-9.-]+\.vercel\.app' "$stage/deploy.out" | tail -1 || true)"
if [[ -z "$url" ]]; then
  echo "No deploy URL in the output of vercel deploy, so the alias $preview_alias stays." >&2
  exit 1
fi
vercel alias set "$url" "$preview_alias" --scope "${VERCEL_SCOPE:-algoart}"
echo "Deploy: $url"
echo "Preview: https://$preview_alias"
