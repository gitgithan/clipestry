#!/usr/bin/env bash
# Prints the one-time link that marks THIS browser as the developer (your parses are then logged as "developer" and do not use visitors' limits).
# The token comes from DEV_TOKEN in your git-ignored .env. Open the link once per browser, then it is removed from the address bar.
set -euo pipefail
cd "$(dirname "$0")/.."
T="$(grep -E '^DEV_TOKEN=.+' .env | head -1 | cut -d= -f2- | tr -d '\r\n')"
[ -n "$T" ] || { echo "DEV_TOKEN is not in .env" >&2; exit 1; }
echo "${1:-https://clipestry-324539552127.asia-southeast1.run.app}/#dev=$T"
