#!/bin/bash
# All transactions go to the local VM. RPC is restricted to reads.
set -euo pipefail
cd "$(dirname "$0")/../../.."
mkdir -p .native/launch/vm
./node_modules/.bin/esbuild src/lib/lab/launch/{net,policy,chain,wallet,install,stress}.ts \
  --platform=node --format=esm --packages=external --bundle \
  --outdir=.native/launch/vm --out-extension:.js=.mjs
node tools/launch/mainnet/rehearse.mjs
