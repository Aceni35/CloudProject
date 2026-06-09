#!/usr/bin/env bash
# Build a Lambda deployment zip containing sharp's LINUX binaries.
#
# sharp ships a platform-specific native module. Installing on macOS/Windows
# (even with --os/--cpu flags) does NOT reliably fetch the Linux build, so we
# install inside a linux/amd64 Node container — that always produces the correct
# @img/sharp-linux-x64 binary for the Lambda x86_64 runtime.
#
# For an arm64 (Graviton) Lambda, change --platform to linux/arm64 and create
# the function with --architectures arm64.
set -euo pipefail
cd "$(dirname "$0")"

rm -rf node_modules dist function.zip

docker run --rm --platform linux/amd64 -v "$PWD":/var/task -w /var/task node:20 \
  npm install --omit=dev --include=optional

zip -qr function.zip index.mjs package.json node_modules
echo "✅ Built $(pwd)/function.zip ($(du -h function.zip | cut -f1))"
