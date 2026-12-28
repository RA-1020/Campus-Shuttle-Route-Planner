# Database

MongoDB, through Mongoose. The schemas are in [`server/src/models`](../server/src/models). There are 11 collections.

![MongoDB schema](diagrams/database.png)

The editable version is [`diagrams/database.excalidraw`](diagrams/database.excalidraw), which opens at excalidraw.com.

**Reading the tables.** *PK* is the primary key. *→ users* is a reference to that collection. MongoDB does not
enforce references, so the API checks that the record exists before saving. `createdAt` and `updatedAt` are
added by Mongoose where listed.

## People

### users

| Field | Type | Rules |
|---|---|---|
| `_id` | ObjectId | PK |
| `name` | String | Required, up to 40 characters |
| `email` | String | Required, unique, stored in lower case, up to 120 characters |
| `passwordHash` | String | Required, bcrypt. Left out of queries unless asked for |
| `role` | String | `student` (default), `driver`, `admin` |
| `createdAt`, `updatedAt` | Date | |

### trips

| Field | Type | Rules |
|---|---|---|
| `_id` | ObjectId | PK |
| `user` | ObjectId | Required, → users, indexed |
| `label` | String | Required, 1 to 60 characters |
| `from`, `to` | String | Required, → stops, must differ |
| `days` | [String] | At least one of `mon` to `fri`, no repeats |
| `mode` | String | `arrive` or `depart` |
| `time` | String | `HH:MM` |
| `early` | Number | 0 to 30, default 5 |
| `allowChanges` | Boolean | Default true |
| `createdAt`, `updatedAt` | Date | |

The API allows 20 trips per user.

### alerts

| Field | Type | Rules |
|---|---|---|
| `_id` | ObjectId | PK |
| `title` | String | Required, up to 80 characters |
| `message` | String | Up to 400 characters |
| `severity` | String | `info`, `delay`, `closure` |
| `routes` | [String] | → routes |
| `stops` | [String] | → stops. An alert needs at least one route or stop |
| `startsAt` | Date | Required, default now |
| `endsAt` | Date | Optional, after the start |
| `createdBy` | ObjectId | Required, → users |
| `source` | String | `office` (default) or `driver` |
| `review` | String | `published` (default), `pending`, `rejected` |
| `vehicle` | String | → vehicles, for a driver's proposal |
| `reviewedBy` | ObjectId | → users |
| `reviewedAt` | Date | |
| `createdAt`, `updatedAt` | Date | |

## Network

### stops

| Field | Type | Rules |
|---|---|---|
| `_id` | String | PK, a readable id such as `seecs` |
| `name` | String | Required, unique |
| `kind` | String | `hostel`, `academic`, `facility`, `gate` |
| `x`, `y` | Number | Required. Diagram position, 0 to 1000 and 0 to 820 |
| `lng`, `lat` | Number | Street map position, optional |
| `label` | String | Required. Which side of the stop its name is drawn on |
| `mapName` | String | Shorter name for the diagram |
| `extraLabel` | Object | `{ text, side }`, a second label |
| `custom` | Boolean | Set when an admin edits it, so updates to the seed leave it alone |

### routes

| Field | Type | Rules |
|---|---|---|
| `_id` | String | PK, such as `ring` |
| `name` | String | Required, unique, up to 40 characters |
| `color` | String | Required, `#rrggbb` |
| `loop` | Boolean | Default false |
| `lapMinutes` | Number | For loops only |
| `shuttles` | Number | Required, 1 to 30 |
| `peakShuttles` | Number | Required, at least `shuttles`, up to 40 |
| `seats` | Number | Required, 1 to 60 |
| `sortOrder` | Number | Order in lists |
| `stops` | [Object] | `{ stop → stops, minutes }`, at least two |
| `path` | [Object] | Diagram line: a stop, or a point `{ x, y }` |
| `geoPath` | [Object] | Road line: a stop, or a point `{ lng, lat }` |
| `custom` | Boolean | As for stops |
| `createdAt`, `updatedAt` | Date | |

### servicedays

| Field | Type | Rules |
|---|---|---|
| `_id` | String | PK, `weekday` or `friday` |
| `label` | String | Required |
| `first`, `last` | String | `HH:MM`, first and last departure |
| `windows` | [Object] | `{ kind, starts, ends, flow }`. `kind` is `peak` or `pause`. `flow` is `class` or `hostel` |

### settings

Two documents share this collection.

| `_id` | Fields |
|---|---|
| `planner` | `transferMinutes`, `maxWaitMinutes`, `layoverMinutes`, `walkMinutesPerUnit`, `lookBackMinutes`, `maxOptions`, `serviceStart`, `serviceEnd`, `layoutVersion` |
| `model` | `score`: how many forecasts were checked and their errors |

## Shuttles

### vehicles

| Field | Type | Rules |
|---|---|---|
| `_id` | String | PK, two letters and a number, such as `RR-1` |
| `route` | String | Required, → routes |
| `benches` | [Object] | `{ label, zones }`, at least one bench, 1 to 8 zones each |
| `active` | Boolean | Default true |
| `keyHash` | String | SHA-256 of the device key. Left out of queries unless asked for |
| `keyHint` | String | Last four characters of the key |
| `driver` | ObjectId | → users, or null |
| `status` | Object | `{ state, note, since, until }`. `state` is `ok`, `delayed`, `breakdown` or `out-of-service` |
| `lastSeen` | Date | Reserved. Live positions are kept in memory instead |
| `createdAt`, `updatedAt` | Date | |

The number of seats is not stored. It is the sum of the zones.

### shifts

| Field | Type | Rules |
|---|---|---|
| `_id` | ObjectId | PK |
| `driver` | ObjectId | Required, → users, indexed |
| `vehicle` | String | Required, → vehicles |
| `startedAt` | Date | Default now |
| `endedAt` | Date | Null while the shift is running |

## Seat history

### stopevents

| Field | Type | Rules |
|---|---|---|
| `_id` | String | PK, made of shuttle, date, run and stop number, so a repeated event is stored once |
| `vehicle`, `route`, `stop` | String | Required, → vehicles, routes, stops |
| `dir` | Number | 0 or 1 |
| `stopIndex` | Number | Position along the run |
| `dayKey` | String | `weekday` or `friday` |
| `minutes` | Number | Timetabled minute of the day |
| `seats` | Number | Seats on the shuttle |
| `arrived`, `alighted`, `boarded`, `departed` | Number | Riders on arrival, off, on, and on departure |
| `delay` | Number | Minutes late |
| `at` | Date | When it happened. Deleted after 30 days |

### stopstats

| Field | Type | Rules |
|---|---|---|
| `_id` | String | PK, `route:direction:stopIndex:dayKey:slot`, where a slot is half an hour |
| `alightShare` | Object | `{ n, mean, m2 }`, the share of riders who get off |
| `boarded` | Object | `{ n, mean, m2 }`, riders who get on |
| `updatedAt` | Date | |

`n` is the number of observations and `m2` is used to work out the spread without keeping every value.

## Indexes

Besides the primary keys:

| Collection | Index | Used for |
|---|---|---|
| users | `email`, unique | Sign-in, and no duplicate accounts |
| stops, routes | `name`, unique | No duplicate names |
| trips | `user` | A user's trips |
| alerts | `review`, `startsAt`, `endsAt` | Current published alerts |
| shifts | `driver` | A driver's running shift |
| shifts | `vehicle`, `endedAt` | Who is on a shuttle |
| stopevents | `at`, expires after 30 days | Automatic deletion |
| stopevents | `route`, `at` descending | Seat history |

## What happens when something is deleted

| Deleted | Effect |
|---|---|
| Stop | Refused while a route, a saved trip, or a current or upcoming alert uses it |
| Route | Refused for the last route, or while a driver is on one of its shuttles. Otherwise its shuttles, stop events and seat statistics go too, and alerts stop naming it |
| Shuttle switched off | It is kept, but leaves the live view, its driver's shift ends, and its device key is refused |
| Trip or alert | Removed on its own |
| A person's driver role | Their shift ends and the shuttle is free |

Deleting a route takes several steps without a transaction. The route itself goes near the end, so if the server
stopped partway, an admin would usually still see it and could delete it again.
