#!/bin/sh
set -eu
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export TZ=UTC LC_ALL=C
sources="tests/watch.c src/c/tdf.c src/c/text.c src/c/fb.c"
"${CC:-clang}" -std=c11 -Itests -Wall -O1 -g -fsanitize=address,undefined -fno-sanitize-recover=all $sources -o "$tmp/check"
"$tmp/check"
node --test tests/*.test.js
"${CC:-clang}" -std=c11 -Itests -Wall -O2 $sources -o "$tmp/watch"
node tests/parity.js "$tmp/watch"
