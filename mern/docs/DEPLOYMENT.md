# Deployment and operations

The app is one Node.js service and one MongoDB database. The live version runs on Render with MongoDB Atlas at
https://campus-shuttle-snud.onrender.com.

## What you need

- A GitHub repository with this code
- A MongoDB Atlas account. The free cluster is enough
- A Render account, or any host that runs Node.js 20 or newer

## 1. Database

1. In Atlas, create a free cluster.
2. Under **Database Access**, add a user with read and write access and a long random password.
3. Under **Network Access**, allow the addresses your host uses. Render lists a service's outbound ranges under **Connect → Outbound**, once the service exists. Allowing `0.0.0.0/0` also works, but then the password is the main protection.
4. Copy the connection string and add a database name, such as `/campus-shuttle`, before the `?`.

## 2. Web service

**With the blueprint.** On Render choose **New → Blueprint** and pick the repository. If Render asks for the file, it is
`mern/render.yaml`. Fill in the values it asks for. The session secret is generated for you.

**By hand.** Create a web service with these settings:

| Setting | Value |
|---|---|
| Root directory | `mern` |
| Build command | `npm ci --include=dev && npm run build` |
| Start command | `npm start` |
| Health check path | `/api/health` |

## 3. Environment variables

| Name | Production value |
|---|---|
| `NODE_ENV` | `production` |
| `MONGODB_URI` | The Atlas connection string |
| `JWT_SECRET` | At least 32 random characters. The server will not start in production without it |
| `SEED_ADMIN_PASSWORD`, `SEED_DRIVER_PASSWORD`, `SEED_STUDENT_PASSWORD` | Your own. The defaults are public |
| `TIMEZONE` | `Asia/Karachi` |
| `SIMULATOR` | `on`, or `off` when real sensor boxes send readings |
| `DEMO_CLOCK` | `off`. Set to `on` only for a demo outside service hours |

Render sets `PORT` itself. Never commit real values. `.env` is ignored by Git, and `.env.example` holds placeholders only.

The seed passwords are used only when the database is first filled. Changing them later does not change existing accounts.

## 4. First start

The first start fills an empty database: 24 stops, 5 routes, 22 shuttles, demo accounts, and eight past service days of simulated
sensor history to train the seat model.

Check that it worked:

1. `GET /api/health` returns `{"ok":true}`.
2. The Plan page finds a trip.
3. Between 7:30 am and 5 pm on a weekday, the Live page shows shuttles.
4. The admin account opens the dashboard.

For real use, sign in as admin, make your own account an admin, and remove the demo accounts in Atlas. The seed also creates one more
driver and six students whose passwords cannot be set with variables.

## Updating

1. Open a pull request. GitHub runs both test suites and the build ([`tests.yml`](../../.github/workflows/tests.yml)).
2. When they pass, merge it into `main`.
3. Start a deploy on Render, or turn on automatic deploys.
4. Check the four points above again.

Accounts, trips and alerts are kept. If the seeded network has a newer layout number, the database moves to it once at startup.
Stops and routes edited in the dashboard are left as they are.

**Going back.** In Render, open **Events** and roll back to an earlier deploy. A rollback does not undo changes to the database.

## Backups

Free Atlas clusters are not backed up unless you turn on a paid option, which is not offered to every account. To keep a copy yourself:

```bash
mongodump --uri "$MONGODB_URI" --out backup
mongorestore --uri "$MONGODB_URI" --drop backup
```

`--drop` replaces the current collections, so check the address first. `npm run seed` also **deletes everything** and loads demo data
again. Never run it against a database you want to keep.

## Real sensor boxes

1. Set `SIMULATOR=off`.
2. In the dashboard, press **New key** for each shuttle and copy the key into its box. It is shown once.
3. Send readings as described in [HARDWARE.md](HARDWARE.md).

If a key leaks, issue a new one. The old key stops working at once.

## Problems

| What you see | Likely cause |
|---|---|
| The first visit takes up to a minute | The free server was asleep |
| "JWT_SECRET must be set…" in the log | The secret is missing or shorter than 32 characters |
| The server stops after about 8 seconds | It cannot reach MongoDB. Check the address, password and network access |
| Sign-in works, then every change says the session has expired | Cookies are blocked, or the site is not on HTTPS in production |
| The Live page is empty | It is outside service hours, or `SIMULATOR` is `off` with no boxes sending |
| "Street map geodata skipped" in the log | `seed/geo.json` failed its checks. The stored map is still used |
| "Too many attempts" | More than 20 sign-in attempts in 15 minutes from one address |

Render's **Logs** page shows server errors. Passwords and keys are not written to the log.

## Growing beyond one server

Live positions and streams are held in one process, so running two copies would show different shuttles to different riders. Before adding
a second copy, move positions to a shared store such as Redis and run the simulator in one place only.
