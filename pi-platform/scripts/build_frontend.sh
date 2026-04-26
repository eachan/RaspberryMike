#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/frontend"
if ! command -v npm >/dev/null 2>&1; then
  echo "npm is required to build the Morgan UI" >&2
  exit 1
fi
npm install
npm run build
mkdir -p "$ROOT/app/static"
rm -rf "$ROOT/app/static"/*
cp -r dist/* "$ROOT/app/static/"
