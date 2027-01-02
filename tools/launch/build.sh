#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
node tools/launch/prove.mjs --check
: "${SBF_BIN:?Set SBF_BIN to the bin folder of Anza platform-tools LLVM v1.59}"
mkdir -p .native/launch
"$SBF_BIN/clang" -target sbf -mcpu=v3 -O2 -Wall -Werror -fno-builtin -ffreestanding -c tools/launch/guard.c -o .native/launch/guard.o
"$SBF_BIN/ld.lld" -z max-page-size=8 -T tools/launch/sbf.ld -static --strip-all --entry entrypoint -o .native/launch/guard.so .native/launch/guard.o
sha256sum .native/launch/guard.so
