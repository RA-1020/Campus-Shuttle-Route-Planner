# Software Requirements Specification

**Project:** Campus Shuttle Route Planner (idea 02)
**Course:** CS344 Web Engineering, NUST SEECS
**Team:** Rohaan Ahmad, Muhammad Hashim Mughal, Muhammad Saad Bilal
**Version:** 1.0, 28 December 2026
**Covers:** the React, Express and MongoDB application in `mern/`

## Contents

1. [Introduction](#1-introduction)
2. [Overall description](#2-overall-description)
3. [Use cases](#3-use-cases)
4. [Functional requirements](#4-functional-requirements)
5. [Business rules](#5-business-rules)
6. [External interfaces](#6-external-interfaces)
7. [Quality requirements](#7-quality-requirements)
8. [Data requirements](#8-data-requirements)
9. [Out of scope and future work](#9-out-of-scope-and-future-work)
10. [Acceptance](#10-acceptance)

## 1. Introduction

### 1.1 Purpose

This document says what Campus Shuttle must do and how well it must do it. How it is built is in the
[design document](SDS.md). The [test plan](TEST-PLAN.md) links every requirement here to the test or
manual check that covers it.

### 1.2 The problem

A student leaving a hostel for a 9:00 class has three questions: which shuttle, where is it now, and
will there be room. A printed timetable answers only the first. Two other groups depend on the same
information. Drivers are the first to know when something goes wrong, and the shuttle office runs the
fleet.

### 1.3 Scope

Campus Shuttle is a web application for the shuttles at NUST H-12. It plans trips, shows every shuttle
live, estimates the chance of a seat, lets drivers report problems, and lets the office manage alerts,
stops, routes and shuttles.

The network is sample data and this is not an official NUST service. Positions and seat counts come
from a simulator that uses the same readings a real sensor box would send.

### 1.4 Terms

| Term | Meaning |
|---|---|
| Stop | A place where shuttles pick up and drop off. There are 24 in the seeded network |
| Route | An ordered list of stops. One route is a loop; the other four run end to end |
| Direction | One way along a route. Every route runs both ways |
| Run | One shuttle's trip along one direction at one departure time, or one lap of a loop |
| Leg | One ride on one shuttle within a journey |
| Journey | One to three legs that take a rider from start to destination |
| Zone | One seat-width section of a bench, sensed separately |
| Stop event | What the sensors recorded at one stop: riders on arrival, off, on, and on departure |
| Peak | A period when more shuttles run and most riders travel the same way |
| Reading | One message from a shuttle's sensor box |
| SSE | Server-sent events, a one-way stream from server to browser |

### 1.5 How requirements are written

Each requirement has an id such as `FR-PLAN-3`. **Must** means the project is incomplete without it.
**Should** means it adds clear value but the core still works without it. All requirements in sections 4
and 7 are built unless a note says otherwise.

## 2. Overall description

### 2.1 Product setting

One Node.js service serves the web app, the REST API and the live stream. It stores data in MongoDB and
receives readings from shuttles. The browser also loads map tiles from OpenFreeMap when a rider opens
the street map.

![System architecture](diagrams/architecture.png)

### 2.2 Users

| User | Who they are | What they need | Account |
|---|---|---|---|
| Rider | Anyone on campus, usually on a phone, often walking | An answer in seconds, without signing in | None |
| Student | A rider who takes the same trips every week | Saved trips and the next shuttle for each | `student` |
| Driver | Drives one shuttle per shift | To report a problem in one tap, only while stopped | `driver` |
| Admin | Staff in the shuttle office | To approve reports and keep the network and fleet correct | `admin` |
| Sensor box | A device on each shuttle | To send readings that cannot be forged by riders | Device key |

### 2.3 Operating environment

- **Browser:** a current version of Chrome, Edge, Firefox or Safari with JavaScript on. The street map also needs WebGL; without it the route diagram is used.
- **Server:** Node.js 20 or newer. The screen tests need Node.js 22.12 or newer.
- **Database:** MongoDB, either local or on Atlas.
- **Hosting:** one web service on Render's free plan, which sleeps when nobody uses it.

### 2.4 Constraints

- The course requires React, Express and MongoDB, with server-side validation, sign-in, roles and ownership checks.
- Idea 02 was assigned. No additional rule was assigned.
- Shuttles stay on the campus's outer roads. Scholar Avenue is for walking only, and no shuttle drives inside Indus Loop.
- Secrets may not be committed to the repository.
- The project has no budget, so hosting, database and map tiles must be free.

### 2.5 Assumptions and dependencies

- Shuttles run Monday to Friday. The timetable is worked out from the number of shuttles on each route.
- Riders walk at about 80 metres a minute, and a real path is about 30% longer than a straight line.
- Map tiles depend on OpenFreeMap and road data on OpenStreetMap.
- No sensor box has been built. The [hardware design](HARDWARE.md) describes the one the software expects.

## 3. Use cases

```mermaid
%%{init: {"theme": "neutral"}}%%
flowchart LR
  rider(["Rider"])
  student(["Student"])
  driver(["Driver"])
  admin(["Admin"])
  box(["Sensor box"])

  subgraph app["Campus Shuttle"]
    u1["UC-1 Plan a trip"]
    u2["UC-2 Follow a trip live"]
    u3["UC-3 Check departures and seats"]
    u4["UC-4 Save a regular trip"]
    u5["UC-5 Run a shift and report status"]
    u6["UC-6 Propose an alert"]
    u7["UC-7 Review a proposal"]
    u8["UC-8 Edit stops and routes"]
    u9["UC-9 Manage shuttles, keys and people"]
    u10["UC-10 Send a reading"]
  end

  rider --> u1 & u2 & u3
  student --> u1 & u2 & u3 & u4
  driver --> u5 & u6
  admin --> u7 & u8 & u9
  box --> u10
```

Drivers and admins can also use everything a rider can.

### UC-1 Plan a trip

| | |
|---|---|
| Actor | Rider |
| Starts when | The rider opens the Plan page |
| Main steps | 1. Pick a start and a destination, from the lists or by tapping two stops on the map. 2. Pick a day, and either a time to arrive by or a time to leave after. 3. The app shows up to three journeys with times, changes and how busy each is. 4. Pick one and see it drawn on the map |
| Other paths | Nothing arrives in time: the earliest late option is shown. No route without a change: the app says so. Walking saves at least five minutes: a tip says so. A closure is active: the plan avoids it and says why |
| Ends with | A plan whose address can be shared |

### UC-2 Follow a trip live

| | |
|---|---|
| Actor | Rider |
| Needs | A journey that boards within the next 60 minutes today |
| Main steps | 1. Press **Follow live**. 2. The app finds the exact shuttle driving that run. 3. The map keeps the shuttle and the rider's stop in view and counts down. 4. After boarding, it counts the stops left and says when to get off. 5. If there is a change, one button follows the next shuttle |
| Other paths | The shuttle is cancelled: the app says so and links to the next departures. The signal is lost: a **No signal** tag appears. The link is for a run that does not exist today: the rider is asked to plan again |

### UC-3 Check departures and seats

| | |
|---|---|
| Actor | Rider |
| Main steps | 1. Open Departures and pick a stop, or return to the last one used. 2. See the next shuttles with minutes to go, delay, and the chance of a seat. 3. Open Seats to see when each route fills up |
| Other paths | Outside service hours: the app says when the first shuttle leaves |

### UC-4 Save a regular trip

| | |
|---|---|
| Actor | Student |
| Needs | An account |
| Main steps | 1. Press **Save this trip** on a plan, or fill in the form on My trips. 2. Name it and pick its days. 3. See the next shuttle for it each time the page opens |
| Other paths | Not signed in: the trip is kept while the rider signs in. 20 trips already saved: the app asks them to delete one first |

### UC-5 Run a shift and report status

| | |
|---|---|
| Actor | Driver |
| Main steps | 1. Pick a free shuttle to start a shift. 2. While stopped, set the status to running late, broken down or out of service, with an optional note. 3. Riders see it at once. 4. End the shift |
| Other paths | Another driver has the shuttle: refused. The shuttle is moving: the controls are locked and the server refuses the change. Status forgotten: it clears after 45 minutes |

### UC-6 and UC-7 Propose and review an alert

| | |
|---|---|
| Actors | Driver, then admin |
| Main steps | 1. A driver on shift reports a road problem. 2. It waits, hidden from riders. 3. An admin approves or rejects it. 4. If approved, riders see it, and a closure changes planning straight away |
| Other paths | Already reviewed by someone else, or its end time has passed: approval is refused |

### UC-8 Edit stops and routes

| | |
|---|---|
| Actor | Admin |
| Main steps | 1. Add or edit a stop, with or without map coordinates. 2. The server puts it on the nearest campus road. 3. Add it to a route with its minutes. 4. The server draws the route along the roads, and every timetable updates |
| Other paths | Position more than 250 m from a campus road: refused. Stop still used by a route, saved trip or current alert: cannot be deleted. Driver on one of the route's shuttles: the route cannot be deleted |

### UC-9 Manage shuttles, keys and people

| | |
|---|---|
| Actor | Admin |
| Main steps | Change how many shuttles a route has, switch a shuttle on or off, issue a new device key, or change someone's role |
| Other paths | An admin tries to change their own role: refused |

### UC-10 Send a reading

| | |
|---|---|
| Actor | Sensor box |
| Main steps | 1. Every five seconds, send position and occupied zones with the device key. 2. On leaving a stop, include who got off and on. 3. The server works out the delay, updates riders and trains the seat model |
| Other paths | Wrong key, another shuttle's id, or numbers that do not add up: refused, and nothing is stored |

## 4. Functional requirements

### 4.1 Trip planning

| Id | Requirement | Priority |
|---|---|---|
| FR-PLAN-1 | The app must plan a trip between any two different stops for a chosen weekday, either arriving by a time or leaving after one | Must |
| FR-PLAN-2 | It must show up to three journeys, each with boarding and arrival times, routes, direction and changes, and leave out any journey that is worse than another in every way | Must |
| FR-PLAN-3 | It must find journeys with up to two changes, and let the rider ask for direct shuttles only | Must |
| FR-PLAN-4 | For "arrive by", the rider must be able to ask to be 0 to 30 minutes early | Must |
| FR-PLAN-5 | If nothing arrives in time, it must show the earliest late option and say it is late | Must |
| FR-PLAN-6 | It must plan no trips at the weekend or during the Friday prayer break | Must |
| FR-PLAN-7 | Active closures must be left out of every plan, and the rider told that closures were avoided | Must |
| FR-PLAN-8 | It should warn when a ride is likely to be busy or full because of peak travel | Should |
| FR-PLAN-9 | It should say so when walking the whole way, or a short walk to a nearby stop, saves at least five minutes | Should |
| FR-PLAN-10 | The whole form must be kept in the page address, so a plan can be shared, reopened or reached with the back button | Must |
| FR-PLAN-11 | The rider should be able to choose both stops by tapping the map | Should |

### 4.2 Live shuttles and maps

| Id | Requirement | Priority |
|---|---|---|
| FR-LIVE-1 | The app must show every shuttle on the road with its route, direction, position, free seats and delay | Must |
| FR-LIVE-2 | Open pages must receive new positions every five seconds without reloading, and say when the connection is lost | Must |
| FR-LIVE-3 | Riders must be able to switch between a clear route diagram and a real street map, and each device must remember the choice | Must |
| FR-LIVE-4 | On the street map, shuttles must move along campus roads | Must |
| FR-LIVE-5 | A shuttle that has been silent for 90 seconds must be marked **No signal** | Must |
| FR-LIVE-6 | A shuttle three or more minutes behind its run must be marked late, without anyone reporting it | Must |
| FR-LIVE-7 | A rider must be able to follow one shuttle, move the map freely while doing so, and re-centre it | Must |
| FR-LIVE-8 | If the street map cannot be drawn, the diagram must take over | Must |

### 4.3 Following a planned trip

| Id | Requirement | Priority |
|---|---|---|
| FR-FOLLOW-1 | A journey that boards within 60 minutes today must offer **Follow live**, from a plan, a departure or a saved trip | Must |
| FR-FOLLOW-2 | The app must follow the exact shuttle assigned to that run, not simply the nearest one | Must |
| FR-FOLLOW-3 | It must tell the rider, in words, how far away the shuttle is, when to get on, how many stops are left, when to get off and where to change | Must |
| FR-FOLLOW-4 | The followed trip must be kept in the page address, and a link that no longer matches the timetable must be refused with an explanation | Must |
| FR-FOLLOW-5 | A phone that supports it should buzz when it is time to get on or off | Should |

### 4.4 Departures and seats

| Id | Requirement | Priority |
|---|---|---|
| FR-SEAT-1 | Departures must list the next shuttles at a stop within an hour, with minutes to go, delay, and whether the time is live or scheduled | Must |
| FR-SEAT-2 | Each arrival must show the chance that at least one seat is free, between 1% and 99%, and the expected number of free seats | Must |
| FR-SEAT-3 | Seat numbers must come only from sensor readings. No rider, driver or admin can edit them | Must |
| FR-SEAT-4 | The estimate must learn from past stop events and must do better than the timetable guess alone | Must |
| FR-SEAT-5 | The Seats page must show how full each route is by hour over 1, 7 or 30 days, and how accurate the estimate has been | Must |
| FR-SEAT-6 | Shuttles that are broken down or out of service must be shown as cancelled | Must |

### 4.5 Accounts and saved trips

| Id | Requirement | Priority |
|---|---|---|
| FR-ACC-1 | Anyone must be able to register with a name, email and a password of 8 to 72 characters, and at most 72 bytes. New accounts are always students | Must |
| FR-ACC-2 | Users must be able to sign in and out. A failed sign-in must not reveal whether the email exists | Must |
| FR-ACC-3 | A signed-in user must be able to create, view, edit and delete their own trips, up to 20 | Must |
| FR-ACC-4 | Nobody may view, edit or delete another user's trips | Must |
| FR-ACC-5 | Trips must be searchable by name or stop, and filterable by day | Must |
| FR-ACC-6 | Each saved trip should show its next shuttle that has not left yet, today or on its next day | Should |

### 4.6 Alerts

| Id | Requirement | Priority |
|---|---|---|
| FR-ALERT-1 | Anyone must be able to read published alerts that are active, upcoming or past, with closures first | Must |
| FR-ALERT-2 | Admins must be able to post, edit and remove notices, delays and closures for routes and stops, with start and end times | Must |
| FR-ALERT-3 | A driver's alert must stay hidden from riders until an admin approves it, and can be reviewed only once. One whose end has passed can no longer be approved | Must |
| FR-ALERT-4 | An active delay or closure must appear in a banner on every page | Must |

### 4.7 Drivers

| Id | Requirement | Priority |
|---|---|---|
| FR-DRV-1 | A driver must be able to start a shift on a free shuttle and end it. One shuttle has one driver at a time. The shift must also end if the shuttle is switched off or the person stops being a driver | Must |
| FR-DRV-2 | A driver on shift must be able to set the shuttle's status with a note of up to 140 characters. It must clear by itself after 45 minutes | Must |
| FR-DRV-3 | Status changes must be refused while the shuttle is moving | Must |
| FR-DRV-4 | A driver must be on shift to set a status or propose an alert | Must |

### 4.8 Administration

| Id | Requirement | Priority |
|---|---|---|
| FR-ADM-1 | The dashboard must show shuttles on the road, waiting approvals, stops served, seat model error, and the most common origins, destinations and days | Must |
| FR-ADM-2 | Admins must be able to add, edit and delete stops and routes, and planning, timetables and the live view must follow at once | Must |
| FR-ADM-3 | New stops must be placed on a campus road, and new or reordered routes drawn along the roads | Must |
| FR-ADM-4 | A stop or route that is still needed must not be deletable, and the reason must be given | Must |
| FR-ADM-5 | Admins must be able to change how many shuttles each route has, and switch single shuttles on or off | Must |
| FR-ADM-6 | Admins must be able to issue a new device key, which is shown once and stops the old key working | Must |
| FR-ADM-7 | Admins must be able to search people and change their role, but not their own | Must |

### 4.9 Sensor readings

| Id | Requirement | Priority |
|---|---|---|
| FR-SENS-1 | A reading must be accepted only with a valid device key, and only for that key's shuttle | Must |
| FR-SENS-2 | A reading that does not fit the shuttle's route, seats or stops, or whose rider counts do not add up, must be refused | Must |
| FR-SENS-3 | When a load reading shows too little weight for the zones pressed, the weight must be used and the shuttle marked **Check seats** | Should |
| FR-SENS-4 | A repeated stop event must be stored only once | Must |
| FR-SENS-5 | A built-in simulator must be able to stand in for sensor boxes, and be switched off when real readings arrive | Must |

### 4.10 Installed and offline use

| Id | Requirement | Priority |
|---|---|---|
| FR-OFF-1 | The app should be installable on a home screen, in browsers that support it | Should |
| FR-OFF-2 | After one visit, it should open without a connection and plan trips from the last timetable, and say that it is offline | Should |
| FR-OFF-3 | Accounts, saved trips and live positions must never be kept for offline use | Must |

## 5. Business rules

| Id | Rule |
|---|---|
| BR-1 | Service runs Monday to Friday. The first shuttles leave at 7:30 am and the last at 5:00 pm |
| BR-2 | On Friday no shuttle starts between 1:00 pm and 2:00 pm, for Jummah prayer |
| BR-3 | Peak times are 8:00 to 9:00 am, 1:00 to 1:30 pm, 1:30 to 2:00 pm and 4:30 to 5:15 pm. On Friday they are 8:00 to 9:00 am and 4:30 to 5:15 pm |
| BR-4 | The gap between shuttles is the round trip or lap time divided by the shuttles on the route, rounded up. On a loop, half go each way |
| BR-5 | A change needs at least 2 minutes. A change that means waiting more than 20 minutes is not offered |
| BR-6 | Planning times must fall between 6:00 am and 11:00 pm |
| BR-7 | Shuttles use only the outer campus roads |
| BR-8 | All times are campus time (`Asia/Karachi`), wherever the server runs |
| BR-9 | The last route cannot be deleted |
| BR-10 | A route has 1 to 30 shuttles, and at peak at least that many, up to 40. A shuttle has 1 to 60 seats |

BR-1 to BR-5 are stored as data, not written into the code.

## 6. External interfaces

### 6.1 User interface

| Page | Address | Who |
|---|---|---|
| Plan | `/` | Everyone |
| Live | `/live` | Everyone |
| Departures | `/departures` | Everyone |
| Routes | `/routes` | Everyone |
| Seats | `/seats` | Everyone |
| Alerts | `/alerts` | Everyone reads, admins edit |
| My trips | `/trips` | Signed-in users |
| Driver | `/driver` | Drivers |
| Dashboard | `/admin` | Admins |
| Sign in, register | `/signin`, `/register` | Everyone |

The [UI design](UI-DESIGN.md) covers layout, colour, type and wording.

### 6.2 Software interfaces

| Interface | Direction | Form |
|---|---|---|
| REST API | Browser to server | JSON over HTTPS, under `/api`. Reference: [API.md](API.md) |
| Live stream | Server to browser | Server-sent events, a snapshot every 5 seconds |
| Telemetry | Sensor box to server | `POST /api/telemetry` with a device key. Reference: [HARDWARE.md](HARDWARE.md) |
| Database | Server to MongoDB | Mongoose over the MongoDB driver |
| Map tiles | Browser to OpenFreeMap | HTTPS, only when the street map is opened |

### 6.3 Hardware interfaces

None are required to run the software. The sensor box in [HARDWARE.md](HARDWARE.md) is a design and has
not been built.

## 7. Quality requirements

| Id | Requirement | How it is met or checked |
|---|---|---|
| NFR-PERF-1 | Planning must feel immediate: a plan should take under 100 ms in the browser, with no request to the server | The planner runs in the browser. It averaged 0.2 ms over 1,104 plans on a development machine |
| NFR-PERF-2 | The first load should stay small: under 150 KB of compressed script and style, with the street map loaded separately | Build output: 119 KB. The map is a separate 301 KB, fetched when the browser is idle or the map is opened |
| NFR-PERF-3 | A position change must reach open pages within 5 seconds of the server receiving it | The hub sends a snapshot every 5 seconds |
| NFR-SEC-1 | Passwords must be stored only as bcrypt hashes, and device keys only as SHA-256 hashes | Models never return either by default |
| NFR-SEC-2 | Sessions must be unreadable by scripts, and every change must carry a CSRF token | HttpOnly cookie, `Secure` in production, and a double-submit token |
| NFR-SEC-3 | Every permission must be checked on the server, whatever the page shows | Role and ownership checks in the API |
| NFR-SEC-4 | Sign-in must be limited to 20 attempts per 15 minutes per address, and telemetry to 120 readings a minute per key | `express-rate-limit` |
| NFR-SEC-5 | All input must be validated on the server. Bodies over 20 KB must be refused | Zod, then Mongoose, and the JSON body limit |
| NFR-SEC-6 | The browser may load code only from the app, and may contact only one outside host, for map tiles | Content Security Policy |
| NFR-SEC-7 | No secret may be in the repository, and the server must refuse to start in production without a strong session secret | `.gitignore`, `.env.example` and a startup check |
| NFR-REL-1 | A lost connection must be shown and recovered from without a reload | The stream reconnects by itself, and failed loads offer a retry |
| NFR-REL-2 | Restarting the server must lose no accounts, trips, alerts or stop events, and at most 30 seconds of what the seat model learned | Everything but live positions is in MongoDB. Model statistics are saved every 30 seconds and on a normal shutdown |
| NFR-REL-3 | Bad map data must never replace good map data | Checked at startup and refused as a whole |
| NFR-USE-1 | Every page must work from 320 px wide, with no sideways scrolling | Checked at 320, 360 and 390 px in Chrome |
| NFR-USE-2 | Main touch controls should be at least 40 px tall | Set in the stylesheet, mostly 44 px or more |
| NFR-USE-3 | Every error must say what went wrong in plain words, and form errors must sit next to their field | One error format across the API |
| NFR-ACC-1 | Everything must work with a keyboard, with a visible focus ring, labelled fields and announced updates | Semantic HTML, skip link, `aria-live` regions. Not audited with a screen reader |
| NFR-ACC-2 | Body text must reach a contrast ratio of 4.5:1 in light and dark themes | Primary, secondary and link colours do. The faintest grey does not in the light theme, see [UI-DESIGN.md](UI-DESIGN.md#contrast) |
| NFR-ACC-3 | Colour must never be the only signal, and reduced motion must be respected | Route names and words sit beside colours. Animations shorten or stop |
| NFR-MNT-1 | Planning rules must exist in one place | `shared/planner.js`, used by browser and server |
| NFR-MNT-2 | Server behaviour and main screens must have automated tests | 97 server tests and 38 screen tests, run on every pull request |
| NFR-PORT-1 | The app must run on any host with Node.js and MongoDB, set up only through environment variables | [DEPLOYMENT.md](DEPLOYMENT.md) |

There is no target for the number of simultaneous users because no load test has been run.

## 8. Data requirements

The full data dictionary is in [DATABASE.md](DATABASE.md).

| Data | Kept for |
|---|---|
| Accounts, saved trips, alerts, shifts | Until deleted |
| Network: stops, routes, service days, settings | Until an admin changes it |
| Stop events | 30 days, then deleted by the database |
| Seat model statistics | Indefinitely. They hold averages, not individual riders |
| Live positions | In memory only, dropped from the live view after 15 minutes of silence |

Personal data is limited to name, email and saved trips. Sensors count occupied bench zones. They do not
identify anyone, and no camera is used.

## 9. Out of scope and future work

Not part of this version:

- password reset, email verification, and deleting your own account;
- payments or bookings, since the shuttles have no tickets or reserved seats;
- weekend service;
- a native mobile app;
- counting people waiting at a stop;
- built sensor hardware.

Possible next steps, none of them built:

| Idea | What it needs |
|---|---|
| Real positions from the driver's phone | Location sharing while the driver's page is open |
| A QR code at each stop | Printed codes that link to Departures for that stop |
| "Time to leave" notifications | Web push, and a server that does not sleep |
| Search by place name | A list of campus places and their nearest stops |

## 10. Acceptance

The project is accepted when:

1. every **Must** requirement passes its test or manual check in the [test plan](TEST-PLAN.md);
2. `npm test` and `npm run test:client` pass, and `npm run build` succeeds;
3. the deployed app answers `GET /api/health`, and each demo role can sign in and complete its use cases;
4. the repository contains no secrets.
