#!/bin/sh
set -eu
cd "$(dirname "$0")/../../.."
node tools/launch/mainnet/plan.mjs --check
node tools/launch/prove.mjs --mainnet --check
: "${SBF_BIN:?Set SBF_BIN to Anza platform-tools v1.59 LLVM bin}"
mkdir -p .native/launch
"$SBF_BIN/clang" -target sbf -mcpu=v3 -DMAINNET -O2 -Wall -Werror -fno-builtin -ffreestanding -c tools/launch/guard.c -o .native/launch/mainnet.o
"$SBF_BIN/ld.lld" -z max-page-size=8 -T tools/launch/sbf.ld -static --strip-all --entry entrypoint -o .native/launch/mainnet.so .native/launch/mainnet.o
node --input-type=module - "$@" <<'JS'
import fs from 'node:fs';
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
const code=fs.readFileSync(".native/launch/mainnet.so");
const value=JSON.stringify({hash:createHash("sha256").update(code).digest("hex"),bytes:code.length,elf:code.toString("base64")},null,2)+"\n";
const path="src/lib/lab/launch/guard-image.json";
if(process.argv.includes("--check"))assert.equal(fs.readFileSync(path,"utf8"),value);
else fs.writeFileSync(path,value);
console.log("Verified mainnet guard",code.length,"bytes",JSON.parse(value).hash)
JS
