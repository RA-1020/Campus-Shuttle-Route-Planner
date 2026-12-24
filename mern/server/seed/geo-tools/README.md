# Campus geodata tools

These scripts made `../geo.json`, which puts the stops and routes on real streets for the map view, and `../roads.json`, the road network the admin editor uses to place new stops and draw new routes. The app never runs them. Use them only to rebuild the file after OpenStreetMap changes or a stop moves.

```sh
cd server/seed/geo-tools
./download.sh                                   # OpenFreeMap tiles for H-12 into .cache/
npm i --no-save @mapbox/vector-tile pbf         # decoder, kept out of the app's dependencies
node extract.mjs                                # roads, places and buildings from the tiles
node build.mjs                                  # writes ../geo.json and ../roads.json, and prints every leg's length and speed
node build.mjs --retime                         # also sets the timetable minutes in ../network.json from those lengths
```

How `build.mjs` works:

1. Each stop is tied to its building in OpenStreetMap (`ANCHORS`). Admin Block and Exam Hall are not in OSM. A student who uses the shuttles marked those two on the map, along with several pick-ups: SEECS, SCME, Hajveri, the Ghazali–Liaquat stop and SMME & SNS.
2. Each stop is placed at its real drop-off (`SNAP_FROM`) and snapped onto the road there. Drop-offs on Indus Loop (`ON_LOOP`) stay on the loop. Departments without a drop-off of their own share the nearest one: Main Office riders use Concordia 3 or the Central Library. SEECS and Concordia 2 share the stop by Gate 16, IGIS and SADA share IESE's, and Ghazali, Beruni, Attar and Liaquat share one pick-up next to Hajveri's.
3. Each leg follows the shortest drivable path. Shuttles keep to the outer roads: Scholar Avenue is for walking only, the circle at its end is not a road, and the lanes inside Indus Loop only lead to parkings, so all three are left out. So are roads tagged `access=no`, the highway, the metro busway, footpaths and tracks. Lanes elsewhere cost more than the loop and avenues.
4. `--retime` gives each leg its length at 15 km/h plus half a minute at the stop, rounded to whole minutes and at least one.
5. The server checks the result with `checkGeo` before it uses it, and refuses it if a stop is missing, off campus, out of order, or a leg is slower than 2 km/h or faster than 45 km/h.

When stops or routes change, raise `settings.layoutVersion` in `network.json`. On its next start the server moves an existing database to the new layout once (`syncLayout` in `seed.js`), keeping users, trips, alerts and sensor history.

Road data © OpenStreetMap contributors, tiles from OpenFreeMap.
