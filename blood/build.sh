#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
for entry in tracking.step detection.detect analytics.series; do
  name=${entry%.*}
  (
    cd "$name"
    blood check
    blood test
    blood lint
    blood build "$entry" --emit cdylib --target wasm32-unknown-unknown -o "../../barra-vbt/$name.wasm"
  )
done
