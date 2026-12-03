# Live performance (live.html)

- `../live.html`: the **player** page. The audience opens it and picks **cosi** or **čímsi**.
  `live.html#cosi` / `#cimsi` skip the chooser (useful for QR codes).
- `../live_admin.html`: the **admin** page, linked from the Melting Giants index (`../../index.html`). Only the admin uid in `database.rules.json` can write, so the link is safe.
- `sim.js`: the phase CA from 03_phase plus the touch layer and touch map, shared by both pages.
- `net.js`: the connection between admin and players (local or Firebase).
- `config.js`: Firebase config. `null` means local mode.
- QR code for the chooser page: `assets/qr_07_live.svg` (print) and `assets/qr_07_live.png`.
  It encodes the old address `/cellular/experiments/07_live.html`, which now redirects here
  (keeping `#cosi` / `?session=`). Regenerate it if you want it to point at `live.html` directly.
  Made with `segno` (`segno.make(url, error='h')`).
- Every phone starts with random liquid plus an organic ice seed (`iceSeed()` in `sim.js`, a new
  shape each time). The admin's **ice seed** button drops another one.
- Article about the piece (Melting Giants): `articles/melting-giants/`.

## Roles

One `progress` slider drives both roles (linked):

| progress | cosi | čímsi |
|---|---|---|
| 0 | cold (frozen) | warm (liquid) |
| 1 | warm (liquid) | cold (frozen) |

Each role has its own profile (`PROFILES` in `sim.js`):

- **cosi** thaws from the frozen preset into sparse liquid (birth 4–7). On the way, `melt_nb` swings
  back and forth (`melt_swing`, 2 ↔ 5 at the warm end, every `swing_s` = 10 s on the shared clock),
  so it balances on the edge of melting instead of just melting. In the admin readout, `*` marks
  melt_nb while it is swung up. From 0.8 (`VAPOUR_AT`) it boils over into **vapour**: a fast, noisy
  "Seeds" rule (born on exactly 2, nothing survives, rate 40). Around 0.85–0.87 the last ice goes
  and the screen becomes a sparse, restless spray up to full warm.
- **čímsi** stays liquid until 15% cold (`SEED_AT`). Then one small seed appears and freezes over the
  screen. Coverage follows the phase (`ice_target`, starts tiny and picks up), not the clock, so any
  glide length works and a phone that joins late catches up in a few seconds. Going warmer again
  melts it back from the edges. While steered, noise never makes ice, and the **ice seed / freeze /
  melt** buttons only nudge it: it drifts back to the target. Set `ice_target` to `off` (far left) to
  turn steering off.

**pause** doesn't stop time dead: the simulation eases to a stop over ~3 s (and back up over ~2 s on
**run**).

## Touch: the audience layer

Touching a phone does three things on that phone:

- **Touch layer.** A second CA on top, in the role's touch colour: **cosi cyan** (cold), **čímsi amber**
  (warm). It's empty until touched. Rules: birth 3–4, surv 2–3, freeze 0.82/nb 2, melt 0.19/nb 6,
  noise 0, rate 16. It's only born where the touch map is above `need`, so it lives around fresh
  strokes. It flows while the stroke is fresh, freezes onto ice of either layer as the stroke fades
  (`fade` clears the frozen cells slowly), and dies out where the map is gone. Its cells are drawn
  faded over the base layer (`show`, opacity 0.4).
- **Touch map.** It spreads out and fades (`cool`, ~10 s half-life). It shows as a soft blurred glow
  (its own canvas, `#heat`), and it shifts the base layer's phase locally **against** the role's
  journey, by up to `span`. On cosi a touch re-freezes the thaw; on čímsi it holds back the freeze
  (the crystal melts under fingers and regrows elsewhere). `direct` also changes base cells
  outright: cold freezes liquid on cosi, warmth melts ice on čímsi.
- **Count.** Every 2 s while touching (plus a heartbeat every 10 s), the phone sends an anonymous
  8×16 touch map to `live/touch/<role>/<random id>`.

The admin page has a **touch layer + touch map** block per role (same lock / ↺ as the base
parameters, stored as `tover`). You can also touch a preview to try it out (not sent anywhere).

## Audience feedback, recording

The admin page adds up the phones' touch maps once a second. For each role it shows
players / touching / touches per minute / pressure and a small heat map. It writes to `live/crowd`
per role: the crowd map `m`, `a` (the share of that role's phones touched in the last 8 s) and the
crowd pressure `p`.

The crowd map is a fading sum of the phones' maps (~10 s half-life), scaled to the group before it
is sent (`scaleCrowd` in `sim.js`): divided by the number of the role's phones and passed through
a soft knee, so a spot fills up only when about a third of the group draws there (**full when**
slider, default 30%, `CROWD_FULL`),
one phone shows as a faint trace, and nothing is cut off flat. The admin's heat map shows the same
scaled map the phones get.

Two switches with strength sliders (`live/fb`), both off by default:

- **shared crowd map**: every phone shows both crowds' glow, so screens react together. Only the
  glow (touch map) is shared, never touch-layer cells: the azure/amber cells grow only on the
  phone's own finger map, so only the phone that made them ever sees them.
  Its own role's crowd glows in its own colour and touch direction. The other role's crowd glows in
  that role's colour and pushes the other way: amber always warms, cyan always cools, and where both
  crowds touch they tug against each other.
- **crowd nudge**: the crowd pressure pushes the role's progress the touch way (cosi colder, čímsi
  warmer), up to 0.4 × strength (`NUDGE_MAX`), on top of the progress slider. Pressure builds while
  the role's phones are being touched and leaks back when they stop (`stepPressure`): the push is
  share^curve, so a few phones count little and most of the hall a lot; with the whole group
  touching it rises by 1 ÷ build-up each second at first (with the defaults it fills in about half a
  minute), and it leaks back with the leak time constant. A crowd that keeps
  touching settles at share^curve × leak ÷ build-up (capped at 1). Sliders under the nudge switch:
  **build-up** (default 20 s), **leak back** (30 s), **crowd curve** (1.5). It only builds while the
  nudge is on and not in IDLE, so switching it on starts from calm.

Both only work while the admin page is **open and signed in**: it is the one doing the adding
up. It resends the crowd map every 5 s (a worker timer keeps this going when the tab is in the
background), and the header shows `✓ shared glow: sending…` or the reason it isn't. Phones
ignore a crowd map older than 15 s, so closing the admin fades the shared glow out instead of
freezing it.

**● record** saves a snapshot every 10 s to `/log/<session>` (admin-only: progress, players,
activity, pressure, touches/min, crowd maps). **download log** exports it as JSON. The crowd maps
are logged as the phones get them, scaled to the group. Logs from before 2026-11-25 (the two
concerts) hold the raw sum × 35 cut off at 35, so their maps are not comparable cell for cell.

## IDLE (between performances)

The **IDLE** switch in the audience panel (`live/fb.idle`) is for before and after the piece. On
every phone the water melts away and dies out within about 5 s, nothing new grows, and the screen
stays mostly blank. Over ~3 s the cells also fade from the standard look (square tiles, slightly soft,
`ROUND` in `sim.js`) into a smooth, organic one: the grid is interpolated between cell centres, so
lit cells blur softly into the dark and into each other, while the border between two colours
(liquid blue, ice white, touch layer) stays hard. Switching IDLE off fades back.
Around the shapes a dispersion glow reaches deep into the dark: their light is blurred and split
like in a prism, each spectral colour shifted by its own amount (violet least, red most), so the
edges fan out into rainbow fringes; the direction slowly turns. Some in standard, full in IDLE
(`GLOW`, `GLOW_R`, `DISPERSION`, `GLOW_SAT` in `sim.js`).
**Prisms**: where a liquid and an ice cell sit side by side, light crossing from water into ice
now and then splits: a small rainbow lights up on their shared edge, one cell big, half over each,
the full spectrum running across it in straight bands (violet on the liquid side, red on the ice
side). It swells and fades over a second or two. Rare in
standard, more in IDLE (`PRISM_RATE`, `PRISM`, `PRISM_S`). They're drawn on their own canvas
at full screen resolution, blurred, with a larger halo behind each and a slight twinkle
(`PRISM_BLUR`, `PRISM_GLOW`, `PRISM_TWINKLE`). The audience just draws: their own touch layer and glow work as usual, and the
shared glow of both crowds is always on in IDLE (at the shared-map strength, 0.5 if unset).
Progress, pause and crowd nudge don't apply. Phones joining during IDLE start blank and show a
short "kresli · draw" hint. Switching IDLE off starts every screen fresh at the current progress.

## More than 100 phones

The free Firebase plan allows 100 live connections. Phones use a live connection while fewer than
`WS_CAP` = 80 are live (the admin page publishes the count in `live/net`). Beyond that they poll
the state over HTTPS every ~4 s (short requests, no slot held), and they react up to ~4 s later.
Phones move between the two on their own as the room fills and empties. A phone that can't get a
live slot within 10 s polls too. The admin header shows `live n/80 · light m`.

Untick **linked** to steer the two roles separately. **glide** sets how long phones take to
reach a new value. Every phone follows the same clock, so a 10-minute glide stays in sync and
latecomers join mid-glide.

## Rehearse locally (no setup)

With `config.js` left as `null`, open the admin page and a few player tabs **in the same browser**.
A local server is fine, e.g. `python -m http.server` in the repo root, then
`http://localhost:8000/melting-giants/experiments/live_admin.html`.
Adding `?local` to both URLs forces local mode even after Firebase is configured.

## Real phones: Firebase (about 10 minutes, free tier is plenty)

1. https://console.firebase.google.com → **Add project** (Analytics not needed).
2. **Build → Realtime Database → Create database** (pick the `europe-west1` location, start in *locked mode*).
3. **Build → Authentication → Get started → Sign-in method → Google → Enable**.
   Then **Settings → Authorized domains → Add** `pjotrgerman.xyz`.
4. **Project settings (gear) → Your apps → Web `</>`** → register → copy the `firebaseConfig`
   object into `config.js` (it must include `databaseURL`). These keys are not secret. The
   rules below protect the data.
5. Open the admin page on pjotrgerman.xyz → **sign in** → copy the `uid` it shows.
6. **Realtime Database → Rules**: paste `database.rules.json` with your uid in place of
   `PASTE_ADMIN_UID` → **Publish**.

After that, only your Google account can change anything. Players can only read, plus register
themselves in the player count and write their own anonymous touch summary (size-checked).
**Whenever `database.rules.json` changes, paste it into the console again → Publish.**

The same project also holds `releases/`: entries added from the hidden page `/admin/releases.html`
(public read, admin write). The site merges them with `assets/releases.json`
(`js/releases-source.js`). The admin page's **merge** button commits them into the file on GitHub
(`js/releases-merge.js`, needs a fine-grained GitHub token saved in that browser) and removes them
from the database once the deploy is live.
