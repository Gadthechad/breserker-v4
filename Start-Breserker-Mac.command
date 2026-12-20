#!/bin/bash
# Double-click to start BRESERKER. Right-click > Open the first time.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo
  echo "  Node.js is not installed yet."
  echo
  echo "  1. Go to https://nodejs.org and install the LTS version."
  echo "  2. Then double-click this file again."
  echo
  read -r -p "Press return to close."
  exit 1
fi
echo "Starting BRESERKER. Leave this window open while you play."
echo
node server.js
echo
read -r -p "The server stopped. Press return to close."
