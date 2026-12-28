# UI design

How Campus Shuttle looks and behaves, and the reasons behind it. The tokens are in
[`client/src/styles/base.css`](../client/src/styles/base.css).

## Principles

1. **Answer first.** A plan opens with a sentence such as "Catch the 8:12 am shuttle." Details come after it.
2. **One thing at a time.** Each page has one main action. Less common choices sit behind **Options** or **More**.
3. **Quiet until it matters.** Neutral surfaces and one accent colour. Stronger colour means a route, a delay or a closure.
4. **Say it plainly.** Words a student would use, with no internal terms.
5. **Made for one hand.** Riders use it while walking, so the everyday pages are within reach of a thumb.

## Screens

| Plan a trip, drawn on real roads | Follow the shuttle live |
|---|---|
| ![Plan page](screenshots/plan.png) | ![Following a trip](screenshots/follow.png) |

| Seats by hour | Route editor |
|---|---|
| ![Seats page](screenshots/seats.png) | ![Route editor](screenshots/editor.png) |

| Phone: plan | Phone: ride view | Phone: dark theme |
|---|---|---|
| <img src="screenshots/plan-mobile.png" width="240" alt="Plan page on a phone"> | <img src="screenshots/ride-mobile.png" width="240" alt="Ride view on a phone"> | <img src="screenshots/live-mobile-dark.png" width="240" alt="Live page on a phone in the dark theme"> |

## Navigation

```mermaid
%%{init: {"theme": "neutral"}}%%
flowchart LR
  plan["Plan"] -->|Follow live| live["Live"]
  plan -->|Save this trip| trips["My trips"]
  dep["Departures"] -->|Follow live| live
  trips -->|Follow live| live
  trips -->|Plan| plan
  live -->|Shuttle cancelled| dep
  signin["Sign in"] --> trips
  driver["Driver"] -->|Proposal| admin["Dashboard"]
  admin -->|Approve| alerts["Published alert"]
  alerts -->|Closure| plan
```

On a computer all pages are in the header. On a phone, a bar at the bottom holds Plan, Live, Departures, one page that depends
on the account (My trips, Driver or Dashboard), and More.

## Colour

| Token | Light | Dark | Used for |
|---|---|---|---|
| `--bg` | `#ffffff` | `#000000` | Page |
| `--surface` | `#f5f5f7` | `#161617` | Panels |
| `--ink` | `#1d1d1f` | `#f5f5f7` | Headings and main text |
| `--ink-2` | `#6e6e73` | `#a1a1a6` | Secondary text |
| `--ink-3` | `#86868b` | `#8e8e93` | Faint details |
| `--accent` | `#0071e3` | `#0a84ff` | Buttons, selection |
| `--accent-text` | `#0066cc` | `#2997ff` | Links |
| `--busy` | `#b25000` | `#ffb340` | Busy, late |
| `--error` | `#d70015` | `#ff6961` | Errors |

Each seeded route has its own colour, used the same way on both maps, badges and timetables: Ring Road `#D93A2B`, Gate 2 Link `#E07B00`,
Luqman Avenue `#0A7EA4`, West Hostels `#1F8A4C`, Lake Road `#D14D72`. The route's name is always shown with it.

The theme follows the device unless the rider picks light or dark.

### Contrast

Ratios against the page and against a panel. WCAG AA asks for 4.5 for normal text and 3 for large text.

| Colour | Light: page | Light: panel | Dark: page | Dark: panel |
|---|---|---|---|---|
| Main text | 16.8 | 15.5 | 19.3 | 16.6 |
| Secondary text | 5.1 | 4.7 | 8.2 | 7.0 |
| Links | 5.6 | 5.1 | 7.0 | 6.0 |
| Busy | 5.2 | 4.8 | 11.8 | 10.1 |
| Error | 5.4 | 4.9 | 7.4 | 6.4 |
| Faint details | **3.6** | **3.3** | 6.4 | 5.5 |

Faint grey in the light theme is below AA for small text. It is used for minor details, and changing `--ink-3` to a darker grey would
fix it everywhere. White on the dark theme's accent is 3.7, which passes for large text only.

## Type

System fonts, so text appears at once and looks native: San Francisco on Apple devices, Segoe UI on Windows, Roboto on Android.

| Use | Size |
|---|---|
| Page titles | Grow with the screen |
| Lead text, panel headings | 17 to 21 px |
| Controls and most text | 15 px |
| Notes and labels | 13 to 14 px |

Sizes are set in `rem`, so they follow the reader's own browser setting.

## Layout

| Width | Layout |
|---|---|
| Under 720 px | One column, tab bar at the bottom, full-screen ride view |
| 720 px and up | Two columns where they help, header navigation |
| 1080 px and up | On Plan, the form and results in a 400 px column, with the map beside them |

Panels have a 22 px corner radius and fields 12 px. The content margin grows from 20 to 48 px with the screen.

## Motion

| Motion | Purpose |
|---|---|
| Page turn between diagram and map | Shows these are two views of the same thing |
| Shuttles gliding along the road | Makes a five-second update readable |
| Tilted camera while following | Separates "following" from "looking around" |

When a device asks for reduced motion, the page turn is shortened, the camera stays flat, and decorative animation stops.

## Maps on a phone

- Inside a page, one finger scrolls the page and two move the map. In the full-screen ride view, one finger moves the map.
- While a finger is on the map, the camera waits. A **Re-centre** button brings it back.
- The ride sheet swipes up for the stops ahead and down to close. The back button and Escape close it too.

## States

Every list and page handles four states: loading, empty, failed and full. An empty state says what to do next. A failed one offers
**Try again** and never clears what was already on screen during a background refresh.

## Accessibility

- Landmarks, one main heading per page and a skip link.
- Real buttons, links, labels and table headings, so browsers and assistive tools understand them.
- Focus moves to the new page after navigation, and a ring shows where it is.
- Results, live status and messages are announced through `aria-live` regions.
- Seat dots, meters and the heat map have text alternatives.
- Form errors are placed with their field.

Not done yet: testing with a screen reader, and testing on a range of real phones.

## Wording

| Instead of | We write |
|---|---|
| Service unavailable | No shuttle gets you there by 9:00 am. |
| Transfer | Change |
| Occupancy 80% | Probably full · 21% |
| Invalid input | Enter a time, for example 08:00. |
| Telemetry offline | No signal |

Times use a 12-hour clock with "am" and "pm". Sentences are short, and buttons name what they do.
