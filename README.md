# Glance

A personal at-a-glance "life dashboard" for Williamsburg, Brooklyn — weather, transit,
neighborhood, and personal info on one full-screen view. Runs as a Mac app and serves to
any device on the LAN.

The iPhone widgets that go with it: https://github.com/NelsonScott/glance-widgets

![status](https://img.shields.io/badge/status-live-brightgreen)

## Quick start

The feed service runs on an always-on machine as a systemd user unit (`glance-feed.service`). Other devices only run a viewer pointed at it.

```bash
# on a viewer machine
open http://<glance-host>:8090/           # any browser, or…
open /Applications/Glance.app            # the packaged Mac app

# local dev server instead:
cd feeds-verify && ./.venv/bin/python feed_server.py   # serves http://localhost:8090
GLANCE_URL=http://localhost:8090/ open /Applications/Glance.app
```

LAN access from a phone / TV browser: `http://<glance-host>:8090/`

### Python environment

Made with [uv](https://docs.astral.sh/uv/), on the Python named in `feeds-verify/.python-version`:

```bash
cd feeds-verify
uv venv --managed-python --python "$(cat .python-version)" .venv
uv pip install --python .venv/bin/python -r requirements-lite.txt   # what the service needs
```

Not on the system Python: a Fedora release upgrade replaces it and kills every environment built on it (Dec 29 2026,
ten services down).

Exception: `pc-screensaver/glance-idle.py` (unit `glance-idle.service`) runs on Fedora's `/usr/bin/python3`, because it
needs `gi` (the `python3-gobject` package) and nothing else outside the standard library. Check before a release
upgrade: `/usr/bin/python3 -c "from gi.repository import Gio, GLib"`. Checked on Python 3.15.3.

## Architecture

Three layers:

1. **Feed service** — `feeds-verify/feed_server.py` (Flask, port 8090). Normalizes every
   source into one JSON payload at `/all`; also serves the web app and the rotating-cam
   page (`/citycam`). A startup `_warm()` thread pre-caches the slow scrapers.
2. **Web frontend** — `feeds-verify/webapp/` (`index.html` + `live.js`). Shell generated in
   Claude Design; `live.js` fetches `/all` every 60s and renders each tile. Aurora gradient
   + glass tiles, auto-scales 1920×1080 to any screen.
3. **Electron wrapper** — `electron/` → packaged to `/Applications/Glance.app`.
   Fullscreen, menu-bar tray, `Ctrl+Cmd+D` toggle, `Esc`/`Cmd+W` hide, `Cmd+Q` quit,
   and **auto-popup after 5 min idle** (hides when you return).

```
feed_server.py ──/all──► live.js ──renders──► tiles
       ├── /citycam (rotating YouTube cams, iframed by the cam tile)
       └── serves webapp/index.html + live.js
```

## Project layout

| path | what |
|---|---|
| `feeds-verify/feed_server.py` | Flask service: `/all`, per-feed endpoints, web app, `/citycam` |
| `feeds-verify/providers.py`   | Citi Bike · AQI · Knicks · NY sports · word · history · events · next-event/commute |
| `/upcoming` · `/travel`       | calendar for the next hours and travel time per mode (`/travel?dest=&arrive=ISO[&origin=lat,lon]`); meant for a script that sends "time to leave" alerts |
| `/picks`                      | "This week for you": the best-scored upcoming items from `feeds-verify/picks.json`, a git-ignored file written by a separate job (shape in `providers.py`) |
| `/packages`                   | optional packages tile: what waits at the front desk, was delivered but not logged, is in your own mailbox (optional list), is on the way or late. Reads the JSON file named by `PACKAGES_FILE` (environment or `local_config.py`, shape in `packages.example.json`), written by a separate job. Not set, missing or unreadable: the page is as it was without the tile. Accent colour: `--pk-accent` in `webapp/index.html` |
| `/cams`                       | which of the configured YouTube live cams are live right now; the page rotates through only those |
| `feeds-verify/nitehawk.py` · `comedy.py` | Playwright/HTTP scrapers for showtimes |
| `feeds-verify/webapp/`        | the dashboard UI (`index.html`, `live.js`) |
| `feeds-verify/verify_feeds.py` | one-off feed test helper |
| `feeds-verify/test_cams.py` | which cameras `/cams` hands out, no network: `feeds-verify/.venv/bin/python -m unittest feeds-verify/test_cams.py` |
| `feeds-verify/shoot_ha.py`     | vestigial — screenshot helper for the old HA Lovelace "Glance" dashboard, which this app replaced; not part of the active pipeline |
| `electron/`                   | Electron app + `Glance.command` launcher; packaged into `dist/` |
| `feeds-verify/requirements-lite.txt` | Python deps of the service (setup: "Python environment" above) |
| `requirements.txt`            | the same plus Playwright, only for `comedy.py`, `explore_nitehawk.py` and `shoot_ha.py` |

## Tiles & data sources

Weather/AQI/UV (Open-Meteo) · L train (MTA GTFS-RT) · NYC Ferry (NYC Ferry GTFS) ·
Citi Bike (GBFS) · live city cams (YouTube) · Knicks / Yankees / Mets / Rangers (ESPN) ·
Nitehawk + comedy showtimes (scrape) · Word of the Day (dictionary API) ·
Around Town · Next Up with train/Uber/e-bike "leave by" times.

## Notes

- Only launch `/Applications/Glance.app` — running `npm start` shows a duplicate "Electron" app.
- Electron catches `SIGTERM`; use `pkill -9` to kill stray instances.

## The river window (a second page, beside the dashboard)

`http://<glance-host>:8090/river.html` is another way to show the same feed: one drawn view over the river whose sky follows
the real weather and sun times (light by day, dark at night, dawn and dusk between, falling snow or rain), with the live
camera hung in it as the moon or the sun. The dashboard at `/` is untouched.

| path | what |
|---|---|
| `feeds-verify/webapp/river.html` | the page shell |
| `feeds-verify/webapp/river/config.js` | settings: which take, one departures block or ferries on the water, dim hours, cameras to skip at night |
| `feeds-verify/webapp/river/words.js` | what the screen says, as pure functions (time until, short address, pick-up count, flags, which L alert counts) |
| `feeds-verify/webapp/river/words.test.js` | their tests: `node --test feeds-verify/webapp/river/words.test.js` |
| `feeds-verify/webapp/river/scene.js` | the picture: sky, far shore, water, boats, snow and rain |
| `feeds-verify/webapp/river/river.js` · `river.css` | fetch loop, blocks, layout; three takes of the look |
| `feeds-verify/webapp/river/fixtures/` | invented data for every state of the page |
| `feeds-verify/webapp/river/fonts/` | Fraunces, Instrument Sans, Overpass, Alfa Slab One, Anton, Abril Fatface (SIL Open Font License, texts beside them) |

Three takes, chosen by `take` in `config.js` or `?take=1|2|3`: 1 the river window, 2 the same with Poster colours, a
leave-by board and a pick-up block, 3 bolder (slab clock, film marquee, the week as coloured tiles, a train strip).

Test hooks, off unless given in the address: `?data=<fixture>` (a file in `fixtures/`), `?now=<ISO time>`,
`?sky=clear-day|clear-night|overcast|rain|snow|fog|dawn|dusk`, `?dep=one|split`, `?ff=<n>` (time runs n times faster),
`?cam=off`, `?noshift`.

The page keeps the last good data when a fetch fails and says quietly how old it is. It reloads itself when its files change.
