# Campus geodata tools

These scripts made `../geo.json`, which puts the stops and routes on real streets for the map view. The app never runs them. Use them only to rebuild the file after OpenStreetMap changes or a stop moves.

```sh
cd server/seed/geo-tools
./download.sh                                   # OpenFreeMap tiles for H-12 into .cache/
npm i --no-save @mapbox/vector-tile pbf         # decoder, kept out of the app's dependencies
node extract.mjs                                # roads, places and buildings from the tiles
node build.mjs                                  # writes ../geo.json and prints every leg's length and speed
```

How `build.mjs` works:

1. Each stop is tied to its OpenStreetMap landmark (`ANCHORS`). Admin Block, Main Office and Exam Hall have no landmark in OSM, so their spots are estimated from the diagram and need checking on the ground.
2. Each stop is snapped onto the nearest main campus road. `SNAP_FROM` moves the snap for stops whose building sits away from the road the shuttle uses.
3. Each leg follows the shortest drivable path. Lanes cost more than the loop and avenues, and the highway, metro busway, footpaths and tracks are left out. `BRIDGES` closes one gap that the tile simplification opened.
4. The server checks the result with `checkGeo` before it uses it, and refuses it if a stop is missing, off campus, out of order, or a leg is faster than 45 km/h.

Road data © OpenStreetMap contributors, tiles from OpenFreeMap.
