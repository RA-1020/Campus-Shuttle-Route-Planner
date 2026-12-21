#!/bin/sh
# Downloads the OpenFreeMap tiles that cover NUST H-12 into .cache/ (about 1 MB).
set -e
cd "$(dirname "$0")"
mkdir -p .cache/tiles
curl -sf https://tiles.openfreemap.org/planet -o .cache/tilejson.json
url=$(node -e "console.log(JSON.parse(require('fs').readFileSync('.cache/tilejson.json')).tiles[0])")
for x in 11512 11513 11514; do
  for y in 6563 6564 6565; do
    curl -sf "$(echo "$url" | sed "s/{z}/14/;s/{x}/$x/;s/{y}/$y/")" -o ".cache/tiles/14_${x}_${y}.pbf"
  done
done
echo "tiles saved in $(pwd)/.cache/tiles"
