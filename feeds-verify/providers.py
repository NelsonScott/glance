#!/usr/bin/env python3
"""Extra data providers for the glance dashboard:
   Citi Bike · Air Quality · Knicks · Local events (Gmail) · MTA L alerts.
   Each returns a plain dict; failures degrade gracefully.
"""
from zoneinfo import ZoneInfo
import json, math, subprocess, os, re, time, html as ihtml, datetime as dt
import xml.etree.ElementTree as ET
import requests
from google.transit import gtfs_realtime_pb2

LAT, LON = 40.7222, -73.9573          # general North Williamsburg (weather/AQI)
# Personal bits live in local_config.py, which is git-ignored (see local_config.example.py):
# the point distances and commutes are measured from, the pinned Citi Bike station, and
# which calendars feed Next Up.
try:
    import local_config as _lc
except ImportError:
    _lc = None
HOME_LAT, HOME_LON = getattr(_lc, "HOME_LAT", LAT), getattr(_lc, "HOME_LON", LON)
PREFERRED_STATION = getattr(_lc, "PREFERRED_STATION", None)   # pinned first in the Citi Bike list
TZ = ZoneInfo("America/New_York")  # real zone, so EST/EDT switch on their own
UA = {"User-Agent": "Mozilla/5.0"}
def _now(): return dt.datetime.now(TZ).strftime("%H:%M")

# --------------------------------------------------------------- Citi Bike
_cb_info = {"ts": 0, "stations": None}  # station list is ~static; cache it 1h, only poll live status
def citibike(n=3):
    now = time.time()
    if _cb_info["stations"] is None or now - _cb_info["ts"] > 3600:
        _cb_info["stations"] = requests.get(
            "https://gbfs.citibikenyc.com/gbfs/en/station_information.json", timeout=10).json()["data"]["stations"]
        _cb_info["ts"] = now
    info = _cb_info["stations"]
    status = {s["station_id"]: s for s in requests.get(
        "https://gbfs.citibikenyc.com/gbfs/en/station_status.json", timeout=10).json()["data"]["stations"]}
    def dist(s): return math.hypot(s["lat"] - HOME_LAT, (s["lon"] - HOME_LON) * 0.76)
    pref = next((s for s in info if s["name"] == PREFERRED_STATION), None)
    others = sorted((s for s in info if s is not pref), key=dist)
    near = (([pref] if pref else []) + others)[:n]
    out = []
    for s in near:
        st = status.get(s["station_id"], {})
        miles = math.hypot((s["lat"] - HOME_LAT) * 69, (s["lon"] - HOME_LON) * 52.3)
        out.append({"name": s["name"].replace(" Ave", " Av"),
                    "dist": round(miles, 1),
                    "bikes": st.get("num_bikes_available", 0),
                    "ebikes": st.get("num_ebikes_available", 0),
                    "docks": st.get("num_docks_available", 0)})
    return {"stations": out, "updated": _now()}

# ------------------------------------------------------------- Air Quality
_AQI = [(50, "Good"), (100, "Moderate"), (150, "Unhealthy (sensitive)"),
        (200, "Unhealthy"), (300, "Very Unhealthy"), (9999, "Hazardous")]
def airquality():
    j = requests.get("https://air-quality-api.open-meteo.com/v1/air-quality"
                     "?latitude=%s&longitude=%s&current=us_aqi,pm2_5&timezone=America/New_York"
                     % (LAT, LON), timeout=12).json()["current"]
    aqi = round(j["us_aqi"])
    cat = next(label for cap, label in _AQI if aqi <= cap)
    return {"aqi": aqi, "pm25": round(j["pm2_5"], 1), "category": cat, "updated": _now()}

# ------------------------------------------------------------------ Knicks
def _knicks_game(e):
    comp = e["competitions"][0]; cs = comp["competitors"]
    home = next(c for c in cs if c["homeAway"] == "home")
    away = next(c for c in cs if c["homeAway"] == "away")
    stt = (e.get("status") or comp["status"])["type"]  # scoreboard: top-level; schedule: under comp
    return {"matchup": f'{away["team"]["abbreviation"]} @ {home["team"]["abbreviation"]}',
            "detail": stt["detail"], "state": stt["state"],
            "score": (f'{away["team"]["abbreviation"]} {away.get("score","")} - '
                      f'{home["team"]["abbreviation"]} {home.get("score","")}'
                      if stt["state"] != "pre" else None)}

def knicks(n=2):
    try:
        games, seen = [], set()
        # live / today first
        sb = requests.get("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",
                          timeout=12).json()
        for e in sb.get("events", []):
            if any("Knick" in c["team"]["displayName"] for c in e["competitions"][0]["competitors"]):
                if e["status"]["type"]["state"] in ("in", "pre"):
                    g = _knicks_game(e); games.append(g); seen.add(e["id"])
        # then upcoming from team schedule
        sch = requests.get("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/ny/schedule",
                           timeout=12).json()
        for ev in sch.get("events", []):
            if ev["id"] in seen:
                continue
            if ev["competitions"][0]["status"]["type"]["state"] == "pre":
                games.append(_knicks_game(ev))
        games = games[:n]
        return {"games": games, "updated": _now()} if games else \
               {"games": [], "detail": "No upcoming game", "updated": _now()}
    except Exception as e:
        return {"games": [], "error": str(e)[:80], "updated": _now()}

# ------------------------------------------------------------ Local events
# Sender allowlist = real event signal (keyword search is too noisy with retail sales).
EVENT_SENDERS = ("ticketmaster.com", "email.livenation.com", "eventbrite.com",
                 "dice.fm", "ra.co", "seatgeek.com", "mail.stubhub.com",
                 "bandsintown.com", "songkick.com", "movies.fandango.com",
                 "othership.us", "nitehawkcinema.com", "brooklynvegan.com")
# domain substring -> (emoji, short "what it is" tag) so each entry explains itself
EVENT_KIND = {
    "ticketmaster": ("🎟️", "Tickets"), "stubhub": ("🎟️", "Resale tickets"),
    "seatgeek": ("🎟️", "Tickets"), "livenation": ("🎤", "Concert"),
    "eventbrite": ("🎉", "Local event"), "dice.fm": ("🎶", "Gig / nightlife"),
    "ra.co": ("🔊", "Club / dance"), "bandsintown": ("🎸", "Live music"),
    "songkick": ("🎸", "Live music"), "fandango": ("🎬", "Movie tickets"),
    "othership": ("🧖", "Sauna social · Wburg"), "nitehawk": ("🍿", "Nitehawk cinema"),
    "brooklynvegan": ("📰", "BK music news"),
}
def _kind(frm):
    f = frm.lower()
    for key, val in EVENT_KIND.items():
        if key in f:
            return val
    return ("📌", "Event")

def _gmail_access_token():
    r = requests.post("https://oauth2.googleapis.com/token", timeout=12, data={
        "client_id": os.environ["GMAIL_CLIENT_ID"],
        "client_secret": os.environ["GMAIL_CLIENT_SECRET"],
        "refresh_token": os.environ["GMAIL_REFRESH_TOKEN"],
        "grant_type": "refresh_token"})
    r.raise_for_status()
    return r.json()["access_token"]

def _gmail_search(q, max_results=20, want=12):
    """Gmail API equivalent of `gog gmail search` -> [{from, subject, date}].
       Used in the HA add-on (GMAIL_* env set from add-on options); one thread per row."""
    at = _gmail_access_token()
    h = {"Authorization": f"Bearer {at}"}
    base = "https://gmail.googleapis.com/gmail/v1/users/me"
    lst = requests.get(f"{base}/messages", headers=h,
                       params={"q": q, "maxResults": max_results}, timeout=15).json()
    out, seen = [], set()
    for m in lst.get("messages", []):
        tid = m.get("threadId")
        if tid in seen:
            continue
        seen.add(tid)
        msg = requests.get(f"{base}/messages/{m['id']}", headers=h, timeout=12,
                           params={"format": "metadata",
                                   "metadataHeaders": ["From", "Subject", "Date"]}).json()
        hdrs = {d["name"].lower(): d["value"] for d in msg.get("payload", {}).get("headers", [])}
        ms = msg.get("internalDate")
        date = dt.datetime.fromtimestamp(int(ms) / 1000, TZ).strftime("%Y-%m-%d") if ms else ""
        out.append({"from": hdrs.get("from", ""), "subject": hdrs.get("subject", ""), "date": date})
        if len(out) >= want:
            break
    return out

def events(n=6):
    items, seen = [], set()

    # --- curated Around Town events (around_town.json, filtered to upcoming) ---
    try:
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "around_town.json")
        with open(path) as f:
            curated = json.load(f)
        today = dt.datetime.now(TZ).date()
        upcoming = []
        for ev in curated:
            try:
                d = dt.date.fromisoformat(ev.get("date", "")[:10])
            except Exception:
                continue
            if d >= today:
                upcoming.append((d, ev))
        upcoming.sort(key=lambda x: x[0])
        for _, ev in upcoming:
            key = (ev.get("subject", "").lower()[:40])
            if key in seen:
                continue
            seen.add(key)
            items.append({"emoji": ev.get("emoji", ""), "kind": ev.get("kind", ""),
                          "subject": ev.get("subject", ""), "source": ev.get("source", "")})
    except Exception:
        pass  # curated list missing/broken — fall through to Gmail only

    # --- Gmail-discovered events, appended after curated (never crash on dead token) ---
    try:
        q = "newer_than:12d from:(%s)" % " OR ".join(EVENT_SENDERS)
        if os.environ.get("GMAIL_REFRESH_TOKEN"):     # HA add-on: read-only Gmail API
            threads = _gmail_search(q, 20)
        else:                                          # Mac/dev fallback: gog CLI
            out = subprocess.run(["gog", "gmail", "search", q, "--max", "20", "--json"],
                                 capture_output=True, text=True, timeout=25)
            threads = json.loads(out.stdout).get("threads", [])
        for t in threads:
            if len(items) >= n:
                break
            frm = t.get("from", "")
            src = frm.split("<")[0].strip().strip('"') or frm
            subj = t.get("subject", "").strip()
            key = subj.lower()[:40]
            if not subj or key in seen:
                continue
            seen.add(key)
            emoji, kind = _kind(frm)
            items.append({"source": src, "subject": subj, "emoji": emoji, "kind": kind})
    except Exception:
        pass  # dead Gmail token / no gog CLI — curated list is enough

    return {"items": items[:n], "updated": _now()}

# --------------------------------------------------------------- L alerts
def l_alerts():
    try:
        feed = gtfs_realtime_pb2.FeedMessage()
        feed.ParseFromString(requests.get(
            "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Fsubway-alerts",
            timeout=15).content)
        msgs = []
        for e in feed.entity:
            if not e.HasField("alert"):
                continue
            a = e.alert
            if not any(ie.route_id == "L" for ie in a.informed_entity):
                continue
            # Only what is in effect now or starts within 2 hours. The feed also lists planned
            # work for later in the week, which read as if the L were broken right now.
            now = time.time()
            if a.active_period and not any(p.start <= now + 7200 and (not p.end or now < p.end)
                                           for p in a.active_period):
                continue
            hdr = (a.header_text.translation[0].text if a.header_text.translation else "").strip()
            if hdr and hdr not in msgs:
                msgs.append(hdr)
        return {"count": len(msgs), "alerts": msgs[:3], "updated": _now()}
    except Exception as e:
        return {"count": 0, "alerts": [], "error": str(e)[:80], "updated": _now()}

# ----------------------------------------------------- NY sports (Y/M/R)
def _espn_next(slug, label):
    try:
        d = requests.get(f"https://site.api.espn.com/apis/site/v2/sports/{slug}/schedule",
                         timeout=12).json()
        for ev in d.get("events", []):
            comp = ev["competitions"][0]
            stt = (ev.get("status") or comp["status"])["type"]
            if stt["state"] in ("in", "pre"):
                cs = comp["competitors"]
                a = next(c for c in cs if c["homeAway"] == "away")
                h = next(c for c in cs if c["homeAway"] == "home")
                sa, sh = str(a.get("score", "")), str(h.get("score", ""))
                score = (f'{a["team"]["abbreviation"]} {sa}–{sh} {h["team"]["abbreviation"]}'
                         if stt["state"] == "in" and sa and sh else None)
                detail = stt["detail"]
                if stt["state"] == "pre" and ev.get("date"):  # schedule detail is just "Scheduled" — use the time
                    try:
                        detail = (dt.datetime.fromisoformat(ev["date"].replace("Z", "+00:00"))
                                  .astimezone(TZ).strftime("%a %-I:%M %p"))
                    except Exception:
                        pass
                return {"team": label, "matchup": ev.get("shortName", ""),
                        "detail": detail, "state": stt["state"], "score": score}
        return {"team": label, "matchup": None, "detail": "Offseason / no game", "state": "off", "score": None}
    except Exception as e:
        return {"team": label, "matchup": None, "detail": "n/a", "state": "off", "score": None, "error": str(e)[:60]}

def sports():
    return {"teams": [_espn_next("baseball/mlb/teams/nyy", "Yankees"),
                      _espn_next("baseball/mlb/teams/nym", "Mets"),
                      _espn_next("hockey/nhl/teams/nyr",   "Rangers"),
                      _espn_next("basketball/nba/teams/ny", "Knicks")],
            "updated": _now()}

# ----------------------------------------------------- word of the day
# Curated interesting words; one per day (by day-of-year), defined via keyless dictionary API.
# Curated words paired with concise definitions. The free dictionary API lacks many of
# these coined/obscure words (sonder, vellichor, limerence, …), so definitions are bundled
# here as the source of truth; the API is queried only for optional pronunciation/part-of-
# speech. Insertion order is the rotation order (one word per day-of-year) — keep it stable.
WORD_DEFS = {
    "petrichor": "the earthy scent produced when rain falls on dry soil",
    "sonorous": "deep, full, and resonant in sound",
    "ephemeral": "lasting for a very short time; fleeting",
    "serendipity": "the occurrence of happy or beneficial discoveries by chance",
    "defenestration": "the act of throwing someone or something out of a window",
    "limerence": "the involuntary state of intense romantic infatuation and longing for another person",
    "sonder": "the realization that each passerby is living a life as vivid and complex as your own",
    "susurrus": "a soft, whispering or rustling sound",
    "mellifluous": "sweet and smooth to the ear; pleasingly flowing",
    "halcyon": "denoting a past time that was idyllically happy and peaceful",
    "ineffable": "too great or beautiful to be expressed in words",
    "vellichor": "the wistful, melancholy atmosphere of a used bookstore",
    "saudade": "a deep, bittersweet longing for something or someone absent",
    "apricity": "the warmth of the sun in winter",
    "gloaming": "the soft light of twilight; dusk",
    "numinous": "having a strong spiritual or otherworldly, awe-inspiring quality",
    "eunoia": "beautiful thinking; a well or healthy mind",
    "psithurism": "the sound of wind whispering through the trees",
    "clinomania": "an excessive desire to stay in bed",
    "nyctophilia": "a love of night or darkness",
    "sempiternal": "everlasting and unchanging; eternal",
    "luminescence": "a soft emission of light not caused by heat",
    "effervescent": "bubbly and vivacious; full of lively high spirits",
    "quintessence": "the most perfect or typical example of a quality or class",
    "epiphany": "a sudden, striking moment of realization or insight",
    "labyrinthine": "intricate and confusing, like a maze",
    "nebulous": "vague, hazy, or ill-defined",
    "ethereal": "delicate and light, seeming almost too perfect for this world",
    "incandescent": "glowing with intense heat or light; brilliantly radiant",
    "perspicacious": "having keen insight and sharp understanding",
    "sanguine": "cheerfully optimistic, especially in a difficult situation",
    "ebullient": "cheerful and bubbling over with energy",
    "mercurial": "prone to sudden, unpredictable changes of mood",
    "lugubrious": "looking or sounding mournful and dismal",
    "obstreperous": "noisy and difficult to control",
    "fastidious": "meticulous, very attentive to detail, and hard to please",
    "querulous": "complaining in a petulant or whining manner",
    "taciturn": "reserved and saying little; uncommunicative",
    "verdant": "lush and green with vegetation",
    "wanderlust": "a strong desire to travel and explore the world",
    "zephyr": "a soft, gentle breeze",
    "aurora": "a natural light display in the sky; also, the dawn",
    "solitude": "the peaceful state of being alone",
    "reverie": "a state of pleasant, dreamy musing",
    "cascade": "a small waterfall; something that happens in a chain of stages",
    "evanescent": "quickly fading from sight or memory; fleeting",
    "tessellate": "to cover a surface with repeated shapes leaving no gaps",
    "umbra": "the fully shaded inner region of a shadow",
    "vesper": "an evening prayer or song; also, the evening star",
    "wistful": "full of vague, regretful longing",
}
WORDS = list(WORD_DEFS)  # rotation order = insertion order
WORD_OVERRIDE = {"2026-06-04": "halcyon"}  # one-off manual picks by date; auto-reverts the next day
def word_of_day():
    today = dt.datetime.now(TZ).date().isoformat()
    word = WORD_OVERRIDE.get(today) or WORDS[dt.datetime.now(TZ).timetuple().tm_yday % len(WORDS)]
    pos = ipa = ""
    try:  # best-effort pronunciation/part-of-speech; never let the API fail the tile
        d = requests.get(f"https://api.dictionaryapi.dev/api/v2/entries/en/{word}", timeout=8).json()
        if isinstance(d, list) and d:
            m = d[0]["meanings"][0]
            pos = m.get("partOfSpeech", "")
            ipa = d[0].get("phonetic") or next((p.get("text") for p in d[0].get("phonetics", []) if p.get("text")), "")
    except Exception:
        pass
    return {"word": word, "pos": pos, "ipa": ipa,
            "definition": WORD_DEFS.get(word, "(definition unavailable)"), "updated": _now()}

# ----------------------------------------------------- on this day (history)
def on_this_day():
    try:
        now = dt.datetime.now(TZ)
        d = requests.get(f"https://en.wikipedia.org/api/rest_v1/feed/onthisday/selected/"
                         f"{now.month:02d}/{now.day:02d}", timeout=12,
                         headers={"User-Agent": "glance-dashboard/1.0 (personal)"}).json()
        evs = [e for e in d.get("selected", []) if e.get("text")]
        if not evs:
            return {"text": None, "updated": _now()}
        # vary by day-of-year so it's not always the same one
        e = evs[now.timetuple().tm_yday % len(evs)]
        return {"year": e.get("year"), "text": e["text"][:240],
                "date": now.strftime("%b %-d"), "updated": _now()}
    except Exception as e:
        return {"text": None, "error": str(e)[:60], "updated": _now()}

# ----------------------------------------------------- next cal event + commute
def _gmaps_key():
    k = os.environ.get("GOOGLE_MAPS_KEY")
    if k:
        return k
    try:  # macOS Keychain
        return subprocess.run(["security", "find-generic-password", "-s", "google-maps-key", "-w"],
                              capture_output=True, text=True, timeout=5).stdout.strip() or None
    except Exception:
        return None

# Which HA calendars Next Up should consider (entity_ids). Empty set = all calendars.
# Kept to the ones with real plans-you'd-go-to; excludes birthdays/holidays (also all-day,
# so already skipped), trash/workouts/miami/family.
NEXT_EVENT_CALENDARS = set(getattr(_lc, "NEXT_EVENT_CALENDARS", ()))   # HA entity ids; empty = all

# Direct Google Calendar equivalent of NEXT_EVENT_CALENDARS above (same two calendars,
# addressed by their real Google Calendar IDs instead of HA entity_ids). Partiful shows
# up as an ordinary imported secondary calendar in the same Google account, not a
# separate integration, so both are reachable with one OAuth grant.
NEXT_EVENT_GCAL_IDS = list(getattr(_lc, "NEXT_EVENT_GCAL_IDS", ["primary"]))

def _gcal_access_token():
    r = requests.post("https://oauth2.googleapis.com/token", timeout=12, data={
        "client_id": os.environ["GMAIL_CLIENT_ID"],
        "client_secret": os.environ["GMAIL_CLIENT_SECRET"],
        "refresh_token": os.environ["GCAL_REFRESH_TOKEN"],
        "grant_type": "refresh_token"})
    r.raise_for_status()
    return r.json()["access_token"]

def _gcal_events(time_min, time_max, max_results=10):
    """Timed events between two moments on the allowlisted Google calendars, soonest first.
       Skips all-day events, cancelled ones and ones you declined."""
    at = _gcal_access_token()
    h = {"Authorization": f"Bearer {at}"}
    params = {"timeMin": time_min.isoformat(), "timeMax": time_max.isoformat(),
              "singleEvents": "true", "orderBy": "startTime", "maxResults": max_results}
    out = []
    for cal_id in NEXT_EVENT_GCAL_IDS:
        try:
            url = f"https://www.googleapis.com/calendar/v3/calendars/{requests.utils.quote(cal_id, safe='')}/events"
            evs = requests.get(url, headers=h, params=params, timeout=12).json().get("items", [])
        except Exception:
            continue
        for e in evs:
            s = (e.get("start") or {}).get("dateTime")
            if not s or e.get("status") == "cancelled":   # all-day events have only a date
                continue
            if any(a.get("self") and a.get("responseStatus") == "declined" for a in e.get("attendees", [])):
                continue
            out.append({"id": e.get("id", ""), "summary": e.get("summary", "(busy)"),
                        "start": dt.datetime.fromisoformat(s), "location": e.get("location", "") or ""})
    out.sort(key=lambda e: e["start"])
    return out

def _next_cal_event_google():
    """Soonest upcoming timed event, straight from the Google Calendar API —
       no Home Assistant involved. Same OAuth client as the Gmail tile, just with
       calendar.readonly added; GCAL_REFRESH_TOKEN is its own grant (separate from
       GMAIL_REFRESH_TOKEN, same client_id/secret)."""
    now = dt.datetime.now(TZ)
    for e in _gcal_events(now, now + dt.timedelta(days=14)):
        if e["start"] > now:
            return e
    return None

def upcoming_events(hours=4):
    """Timed events that start in the next `hours` hours (for a script that sends time-to-leave alerts)."""
    now = dt.datetime.now(TZ)
    evs = [e for e in _gcal_events(now, now + dt.timedelta(hours=hours), 20) if e["start"] > now]
    return {"events": [{"id": e["id"], "summary": e["summary"], "location": e["location"],
                        "start": e["start"].isoformat(),
                        "mins_until": round((e["start"] - now).total_seconds() / 60)} for e in evs],
            "updated": _now()}

def _next_cal_event_ha(token, base=None):
    """Soonest upcoming timed event across the allowlisted Home Assistant calendars.
       HA owns the Google OAuth; we just read calendar.* over HA's core REST API.
       base defaults to the supervisor-proxied path (HA add-on mode); pass a real
       HA URL + long-lived token (HA_URL/HA_TOKEN) when running as a standalone service."""
    base = base or "http://supervisor/core/api"
    h = {"Authorization": f"Bearer {token}"}
    now = dt.datetime.now(TZ)
    cals = requests.get(f"{base}/calendars", headers=h, timeout=12).json()
    params = {"start": now.isoformat(), "end": (now + dt.timedelta(days=14)).isoformat()}
    best = None
    for c in cals:
        eid = c.get("entity_id")
        if not eid or (NEXT_EVENT_CALENDARS and eid not in NEXT_EVENT_CALENDARS):
            continue
        try:
            evs = requests.get(f"{base}/calendars/{eid}", headers=h, params=params, timeout=12).json()
        except Exception:
            continue
        for e in evs if isinstance(evs, list) else []:
            s = e.get("start")
            if isinstance(s, dict):
                s = s.get("dateTime") or s.get("date")
            if not s or "T" not in s:   # skip all-day (holidays/birthdays)
                continue
            try:
                start = dt.datetime.fromisoformat(s)
            except ValueError:
                continue
            if start.tzinfo is None:
                start = start.replace(tzinfo=TZ)
            if start > now and (best is None or start < best["start"]):
                best = {"summary": e.get("summary", "(busy)"), "start": start,
                        "location": e.get("location", "") or ""}
    return best

def _next_cal_event():
    if os.environ.get("GCAL_REFRESH_TOKEN"):   # preferred: direct Google Calendar API, no HA needed
        return _next_cal_event_google()
    token = os.environ.get("SUPERVISOR_TOKEN")
    if token:   # running inside Home Assistant — read HA's calendars via the supervisor proxy
        return _next_cal_event_ha(token)
    ha_token = os.environ.get("HA_TOKEN")
    if ha_token:   # standalone service (e.g. PC systemd unit) — talk to HA's real REST API
        base = os.environ.get("HA_URL", "http://homeassistant.local:8123").rstrip("/") + "/api"
        return _next_cal_event_ha(ha_token, base=base)
    # Mac/dev fallback: the gog CLI
    out = subprocess.run(["gog", "calendar", "events", "--max", "8", "--json"],
                         capture_output=True, text=True, timeout=25)
    now = dt.datetime.now(TZ)
    for e in json.loads(out.stdout).get("events", []):
        s = (e.get("start") or {}).get("dateTime") or (e.get("start") or {}).get("date")
        if not s:
            continue
        start = dt.datetime.fromisoformat(s) if "T" in s else None
        if start and start > now:
            return {"summary": e.get("summary", "(busy)"), "start": start,
                    "location": e.get("location", "")}
    return None

def _geocode(addr, key):
    if key:
        r = requests.get("https://maps.googleapis.com/maps/api/geocode/json",
                         params={"address": addr, "key": key}, timeout=12).json()
        if r.get("results"):
            loc = r["results"][0]["geometry"]["location"]; return loc["lat"], loc["lng"]
    r = requests.get("https://nominatim.openstreetmap.org/search",
                     params={"q": addr, "format": "json", "limit": 1},
                     headers={"User-Agent": "glance-dashboard/1.0"}, timeout=12).json()
    return (float(r[0]["lat"]), float(r[0]["lon"])) if r else None

def _osrm_min(profile, o, d):
    host = ("router.project-osrm.org/route/v1/driving" if profile == "car"
            else "routing.openstreetmap.de/routed-bike/route/v1/driving")
    r = requests.get(f"https://{host}/{o[1]},{o[0]};{d[1]},{d[0]}?overview=false", timeout=12).json()
    return round(r["routes"][0]["duration"] / 60) if r.get("routes") else None

# (google mode, key, label, buffer minutes). The buffer covers shoes-on / waiting for the car.
TRAVEL_MODES = [("transit", "train", "🚆 Train", 2), ("driving", "car", "🚗 Uber", 5),
                ("bicycling", "bike", "🚲 e-bike", 0), ("walking", "walk", "🚶 Walk", 0)]

WALK_MAX_MIN = 20   # Next Up shows Walk instead of Train at or under this

def _clock(t): return t.astimezone(TZ).strftime("%-I:%M %p")

def _transit_detail(leg):
    """'L from Bedford Av 5:58 PM, then A to 59 St-Columbus Circle' from a Directions transit leg."""
    rides = [s["transit_details"] for s in leg.get("steps", []) if s.get("transit_details")]
    if not rides:
        return ""
    def name(t): return t["line"].get("short_name") or t["line"].get("name") or "train"
    first = rides[0]
    out = f'{name(first)} from {first["departure_stop"]["name"]} {first["departure_time"]["text"]}'
    for t in rides[1:]:
        out += f", then {name(t)}"
    return out + f' to {rides[-1]["arrival_stop"]["name"]}'

_DMS = re.compile(r"""(\d+)\s*°\s*(\d+)\s*['′]\s*([\d.]+)\s*["″]?\s*([NSEW])""", re.I)
def _clean_dest(dest):
    """A pin dropped in a calendar event arrives as 40°44'54.4"N 73°59'08.4"W, which the
       directions lookup cannot read. Turn that into plain 'lat,lon'."""
    # Booking sites write "80 Wythe Avenue, (Between N 12th St and N 11th St), Brooklyn": the
    # cross streets send Google to W 12th St in Gravesend. Drop any (...) aside.
    dest = re.sub(r"\s*\([^)]*\)", "", dest or "")
    dest = re.sub(r"\s*,(\s*,)+", ",", dest).strip(" ,")
    parts = _DMS.findall(dest)
    if len(parts) != 2:
        return dest
    vals = {}
    for d, m, sec, h in parts:
        v = int(d) + int(m) / 60 + float(sec) / 3600
        vals["lat" if h.upper() in "NS" else "lon"] = -v if h.upper() in "SW" else v
    return f'{vals["lat"]:.6f},{vals["lon"]:.6f}' if len(vals) == 2 else dest

def travel(dest, arrive, origin=None, keys=None):
    """How long it takes to reach `dest` by `arrive` (aware datetime), per mode, and when to leave.
       origin is (lat, lon), default home. Train times come from the real timetable: the leave-by
       is when you must walk out to catch the last train that still arrives on time, not just
       arrival minus ride length. Needs GOOGLE_MAPS_KEY; without it, a rough OSRM estimate."""
    origin = origin or (HOME_LAT, HOME_LON)
    dest = _clean_dest(dest)
    now = dt.datetime.now(TZ)
    key = _gmaps_key()
    modes, end = [], None
    if key:  # Google Directions accepts the address string directly — no Geocoding API needed
        for gmode, mkey, label, buf in TRAVEL_MODES:
            if keys and mkey not in keys:
                continue
            try:
                r = requests.get("https://maps.googleapis.com/maps/api/directions/json",
                                 params={"origin": f"{origin[0]},{origin[1]}", "destination": dest,
                                         "mode": gmode, "arrival_time": int(arrive.timestamp()),
                                         "key": key}, timeout=12).json()
                leg = r["routes"][0]["legs"][0]
            except Exception:
                continue
            end = end or leg.get("end_location")
            ride = round(leg["duration"]["value"] / 60)
            if gmode == "bicycling":
                ride = round(ride * 0.75)  # e-bike faster than pedal
            m = {"mode": label, "key": mkey, "mins": ride + buf,
                 "meters": leg.get("distance", {}).get("value")}
            dep = (leg.get("departure_time") or {}).get("value")
            if gmode == "transit" and dep:   # timetable: leave for THAT train
                m["leave_at"] = dt.datetime.fromtimestamp(dep, TZ) - dt.timedelta(minutes=buf)
                m["detail"] = _transit_detail(leg)
            else:
                m["leave_at"] = arrive - dt.timedelta(minutes=m["mins"])
            modes.append(m)
    else:  # keyless fallback: Nominatim geocode + OSRM
        d = _geocode(dest, None)
        if d:
            end = {"lat": d[0], "lng": d[1]}
            car = _osrm_min("car", origin, d); bike = _osrm_min("bike", origin, d)
            if car: modes.append({"mode": "🚗 Uber", "key": "car", "mins": car + 5})
            if bike: modes.append({"mode": "🚲 e-bike", "key": "bike", "mins": round(bike * 0.75)})
            if car: modes.append({"mode": "🚆 Train*", "key": "train", "mins": round(car * 1.6)})  # rough est (no key)
            for m in modes:
                m["leave_at"] = arrive - dt.timedelta(minutes=m["mins"])
            if keys:
                modes = [m for m in modes if m["key"] in keys]
    # leave-by + urgency color per mode
    for m in modes:
        leave_in = round((m["leave_at"] - now).total_seconds() / 60)
        m["leave_by"] = _clock(m["leave_at"])
        m["leave_at"] = m["leave_at"].isoformat()
        m["leave_in_min"] = leave_in
        m["color"] = "green" if leave_in > 30 else "yellow" if leave_in > 10 else "red"
    return {"dest": dest, "arrive": arrive.isoformat(), "modes": modes,
            "dest_lat": end and end.get("lat"), "dest_lon": end and end.get("lng"), "updated": _now()}

def next_event():
    try:
        ev = _next_cal_event()
    except Exception as e:
        return {"event": None, "error": str(e)[:60], "updated": _now()}
    if not ev:
        return {"event": None, "updated": _now()}
    now = dt.datetime.now(TZ)
    start = ev["start"]
    res = {"event": {"summary": ev["summary"], "location": ev["location"],
                     "when": start.astimezone(TZ).strftime("%a %-I:%M %p"),
                     "mins_until": round((start - now).total_seconds() / 60)},
           "modes": [], "updated": _now()}
    if not ev["location"]:
        return res
    # The tile has three rows. A short walk beats waiting for a train, so it takes the train's row
    # (for a nearby place Google's "transit" answer is only a walk anyway).
    modes = {m["key"]: m for m in travel(ev["location"], start, keys=("train", "car", "bike", "walk"))["modes"]}
    first = modes.get("walk") if modes.get("walk", {}).get("mins", 99) <= WALK_MAX_MIN else modes.get("train")
    res["modes"] = [m for m in (first, modes.get("car"), modes.get("bike")) if m]
    return res

# ------------------------------------------------------- film review scores
# Rotten Tomatoes has no open API, so read the score off its search page: the first film whose
# title matches exactly (newest if several share a title). Results are kept on disk for a week
# (a miss for a day), so each film costs one request a week.
RT_CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "rt-cache.json")
def _strip_format(t):
    """'Paprika on 35mm' or 'Alien (40th Anniversary)' -> the film's own title."""
    return re.sub(r"\s*[(\[].*?[)\]]|\s+(on|in)\s+(35|16|70)\s*mm.*$|\s*:\s*\d+(th|st|nd|rd)\s+anniversary.*$", "", t or "", flags=re.I).strip()
def _norm_title(t):
    return re.sub(r"[^a-z0-9]+", " ", _strip_format(t).lower()).strip()

def rt_score(title):
    """Tomatometer percent for a film title, or None when there is no confident match."""
    key = _norm_title(title)
    if not key:
        return None
    try:
        with open(RT_CACHE) as f:
            cache = json.load(f)
    except Exception:
        cache = {}
    hit = cache.get(key)
    if hit and time.time() - hit["ts"] < (7 * 86400 if hit["score"] is not None else 86400):
        return hit["score"]
    score = None
    try:
        page = requests.get("https://www.rottentomatoes.com/search", params={"search": _strip_format(title)},
                            headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126 Safari/537.36"},
                            timeout=8).text
        found = []
        for attrs, body in re.findall(r"<search-page-media-row(.*?)>(.*?)</search-page-media-row>", page, re.S):
            a = dict(re.findall(r'([a-z-]+)="([^"]*)"', attrs))
            name = re.search(r'slot="title"[^>]*>\s*([^<]+)', body)
            href = re.search(r'href="([^"]+)"', body)
            if not name or not href or "/m/" not in href.group(1):          # films only, not TV
                continue
            if _norm_title(ihtml.unescape(name.group(1))) == key and (a.get("tomatometer-score") or "").isdigit():
                found.append((int(a.get("release-year") or 0), int(a["tomatometer-score"])))
        if found:
            score = max(found)[1]
    except Exception:
        return hit["score"] if hit else None      # network trouble: keep what we had, do not cache a miss
    cache[key] = {"score": score, "ts": time.time()}
    cache = {k: v for k, v in cache.items() if time.time() - v["ts"] < 30 * 86400}
    try:
        with open(RT_CACHE, "w") as f:
            json.dump(cache, f)
    except Exception:
        pass
    return score

# -------------------------------------------------------------- live cams
# YouTube live streams end and get new ids without warning, so the page asks which of
# these are live right now and rotates through only those.
# Nature cams come first. Each has a time zone and the local hours it is worth watching
# (a meadow at 3 am is a black rectangle; an aurora cam at noon is a grey one), so the
# rotation follows daylight around the world. hours=(start, end) local, end exclusive;
# start > end wraps past midnight; None = any time.
CAMS = [
    {"id": "gxcQJ8pJF0c", "label": "Mount Fuji", "sub": "Fumotoppara meadow · Japan", "tz": "Asia/Tokyo", "hours": (6, 17)},
    {"id": "Iv2VUE_UhRQ", "label": "Kamikochi", "sub": "Kappa Bridge · Japanese Alps", "tz": "Asia/Tokyo", "hours": (6, 17)},
    {"id": "F0GOOP82094", "label": "Forest clearing", "sub": "Wildlife cam · Denmark", "tz": "Europe/Copenhagen", "hours": (7, 17)},
    {"id": "enYFXf8u7Lc", "label": "Swiss Alps", "sub": "Mountain panoramas · Switzerland", "tz": "Europe/Zurich", "hours": (8, 16)},
    {"id": "XyPU5-pNg5E", "label": "Amboseli", "sub": "Waterhole under Kilimanjaro · Kenya", "tz": "Africa/Nairobi", "hours": (6, 19)},
    {"id": "AeMUdOPFcXI", "label": "Etosha waterhole", "sub": "Okaukuejo · Namibia", "tz": "Africa/Windhoek", "hours": None},
    {"id": "o4fKtgPVpoU", "label": "Grand Teton", "sub": "Teton Range · Wyoming", "tz": "America/Denver", "hours": (7, 17)},
    {"id": "jJI5w_RVGtQ", "label": "Mendenhall Glacier", "sub": "Juneau · Alaska", "tz": "America/Juneau", "hours": (8, 16)},
    {"id": "uLgdUiT9WZQ", "label": "Dumpling Mountain", "sub": "Katmai · Alaska", "tz": "America/Anchorage", "hours": (9, 16)},
    {"id": "Fp7l8XASb9Y", "label": "Banzai Pipeline", "sub": "North Shore · Hawaii", "tz": "Pacific/Honolulu", "hours": (7, 18)},
    {"id": "bdUbACCWmoY", "label": "Mount Fuji", "sub": "Lake Kawaguchiko · Japan", "tz": "Asia/Tokyo", "hours": (6, 17)},
    {"id": "a0i1Kg6fROg", "label": "Northern lights", "sub": "Churchill · Manitoba", "tz": "America/Winnipeg", "hours": (19, 6)},
    {"id": "4BrvMGznLTo", "label": "Forest waterfall", "sub": "Recorded loop", "tz": "UTC", "hours": None, "filler": True},
    # city cams, shown after the nature ones
    {"id": "l7b5RFAkKhY", "label": "NYC Harbor", "sub": "Brooklyn · New York", "city": True},
    {"id": "DjdUEyjx8GM", "label": "Shinjuku", "sub": "Kabukichō · Tokyo", "city": True},
    {"id": "dfVK7ld38Ys", "label": "Shibuya", "sub": "Scramble Crossing · Tokyo", "city": True},
]
NATURE_SLOTS = 3
def _cam_live(vid):
    """True/False from the watch page, or None when the check itself failed."""
    try:
        html = requests.get(f"https://www.youtube.com/watch?v={vid}", timeout=12,
                            headers={**UA, "Accept-Language": "en-US"}).text
    except Exception:
        return None
    if '"isLiveNow":' not in html:
        return None                      # consent wall or layout change: unknown, not dead
    return '"isLiveNow":true' in html and '"playableInEmbed":false' not in html

CAM_BLANK_BYTES = 5000
def _cam_blank(vid):
    """True when YouTube's still of the live stream is an almost empty picture: a black night is under 2 KB as a
       480x360 JPEG, a real picture 20 to 30 KB (measured Dec 30 2026). None when the still could not be read."""
    try:
        r = requests.get(f"https://i.ytimg.com/vi/{vid}/hqdefault_live.jpg", timeout=8, headers=UA)
    except Exception:
        return None
    if r.status_code != 200 or not r.content.startswith(b"\xff\xd8"):
        return None                      # no live still (a recorded loop has none): unknown, not blank
    return len(r.content) < CAM_BLANK_BYTES

def _cam_in_hours(cam, now=None):
    if not cam.get("hours"):
        return True
    start, end = cam["hours"]
    h = (now or dt.datetime.now(dt.timezone.utc)).astimezone(ZoneInfo(cam["tz"])).hour
    return start <= h < end if start < end else (h >= start or h < end)

def cams(now=None):
    """Up to NATURE_SLOTS nature cams worth watching at this hour, then the city cams;
       only streams that are live and show something. The starting nature cam moves on each day for variety.
       A nature cam outside its hours is never shown, and neither is a live one whose picture is almost empty
       (Kamikochi at 2 AM was a black circle on the screen, Dec 30 2026): fewer cameras beat a black one."""
    now = now or dt.datetime.now(dt.timezone.utc)
    nature = [c for c in CAMS if not c.get("city")]
    k = now.astimezone(TZ).timetuple().tm_yday % len(nature)
    nature = nature[k:] + nature[:k]
    good = [c for c in nature if _cam_in_hours(c, now) and not c.get("filler")]
    ordered = good + [c for c in nature if c.get("filler")]
    picked, down, dark, unknown = [], [], [], 0
    def take(pool, limit):
        nonlocal unknown
        got = []
        for c in pool:
            if len(got) >= limit:
                break
            ok = _cam_live(c["id"])
            if ok is None:
                unknown += 1
            if ok or ok is None:          # could not check: assume it is up rather than blank the tile
                if not c.get("filler") and _cam_blank(c["id"]):
                    dark.append(c["label"])
                    continue
                got.append(c)
            else:
                down.append(c["label"])
        return got
    picked += take(ordered, NATURE_SLOTS)
    picked += take([c for c in CAMS if c.get("city")], 99)
    return {"cams": [{"id": c["id"], "label": c["label"], "sub": c["sub"]} for c in picked],
            "down": down, "dark": dark, "updated": _now()}

# ------------------------------------------------------ this week for you
# picks.json is written by a separate job (it is personal and git-ignored). Shape:
# {"picks": [{"title", "when_iso", "venue", "why", "price_from", "tag", "category", "score"}],
#  "announced": [{"title", "dates_iso": [...], "venue", "room", "url", "all_day"?}]}   (optional: specials announced ahead)
PICKS_FILE = os.environ.get("PICKS_FILE") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "picks.json")
def picks(n=6):
    """The n best-scored things in the next 7 days that have not started. Score decides what
       makes the cut; the tile lists them in time order and marks the standouts `hot`."""
    try:
        with open(PICKS_FILE) as f:
            data = json.load(f)
    except Exception:
        return {"picks": [], "announced": [], "updated": _now()}
    now = dt.datetime.now(TZ)
    live = []
    for p in data.get("picks", []):
        try:
            when = dt.datetime.fromisoformat(p["when_iso"])
        except (KeyError, ValueError, TypeError):
            continue
        if when.tzinfo is None:
            when = when.replace(tzinfo=TZ)
        if now < when <= now + dt.timedelta(days=7):
            live.append((when.astimezone(TZ), p))
    top = sorted(sorted(live, key=lambda x: -(x[1].get("score") or 0))[:n], key=lambda x: x[0])
    out = []
    for when, p in top:
        day = ("TONIGHT" if when.hour >= 17 else "TODAY") if when.date() == now.date() else when.strftime("%a").upper()
        out.append({"day": day, "time": when.strftime("%-I:%M") + ("a" if when.hour < 12 else "p"),
                    "title": p.get("title", ""), "venue": p.get("venue", ""), "why": p.get("why", ""),
                    "price_from": p.get("price_from"), "tag": p.get("tag"), "category": p.get("category"),
                    # stands out on the tile: a top score, or about to be gone
                    "hot": (p.get("score") or 0) >= 90 or (p.get("tag") or "").startswith(("closes", "last"))})
    return {"picks": out, "announced": _announced(data.get("announced"), now),
            "generated": data.get("generated"), "updated": _now()}

_WEEKDAYS = {"Mon": "Mondays", "Tue": "Tuesdays", "Wed": "Wednesdays", "Thu": "Thursdays",
             "Fri": "Fridays", "Sat": "Saturdays", "Sun": "Sundays"}
def _dates_label(ds):
    """[Dec 6, Dec 13, Dec 20] -> "Sundays Dec 6, 13, 20"; mixed weekdays -> "Sun Dec 6, Wed Dec 9"."""
    wd = [d.strftime("%a") for d in ds]
    if len(ds) > 1 and len(set(wd)) == 1:
        return _WEEKDAYS[wd[0]] + " " + ", ".join(
            (d.strftime("%b ") if i == 0 or d.month != ds[i - 1].month else "") + str(d.day) for i, d in enumerate(ds))
    return ", ".join(d.strftime("%a %b ") + str(d.day) for d in ds)

def _announced(rows, now, n=2):
    """Specials the Comedy Cellar homepage announced for comics on the list ("announced" in picks.json).
       Only ones whose next date is more than 7 days out: inside 7 days the lineup pick takes over."""
    out = []
    for a in rows if isinstance(rows, list) else []:
        try:
            ds = sorted(dt.datetime.fromisoformat(x).astimezone(TZ) for x in a.get("dates_iso") or [])
        except (ValueError, TypeError, AttributeError):
            continue
        ds = [d for d in ds if d > now]
        if not ds or ds[0] <= now + dt.timedelta(days=7):
            continue
        out.append((ds, a))
    out.sort(key=lambda x: x[0][0])
    return [{"day": ds[0].strftime("%b").upper() + " " + str(ds[0].day),
             "time": "" if a.get("all_day") else ds[0].strftime("%-I:%M") + ("a" if ds[0].hour < 12 else "p"),
             "title": a.get("title", ""), "room": a.get("room") or a.get("venue") or "",
             "dates": _dates_label(ds), "tag": "tickets"} for ds, a in out[:n]]

# ------------------------------------------------------ packages
# Optional tile. A separate job writes one JSON file (path in PACKAGES_FILE, in the environment or local_config.py;
# shape in packages.example.json). Not configured, missing or unreadable: no tile, the page stays as it is without it.
PACKAGES_FILE = os.environ.get("PACKAGES_FILE") or getattr(_lc, "PACKAGES_FILE", None)
def packages():
    if not PACKAGES_FILE:
        return None
    try:
        with open(os.path.expanduser(PACKAGES_FILE)) as f:
            data = json.load(f)
    except Exception:
        return None
    lists = ("waiting", "mail_room", "on_way", "late")
    if not isinstance(data, dict) or data.get("v") != 1 or not all(isinstance(data.get(k), list) for k in lists):
        return None
    box = data.get("mailbox")      # optional: what the carrier put in your own mailbox
    return {**{k: data.get(k) for k in (*lists, "desk", "mail", "updated")}, "mailbox": box if isinstance(box, list) else []}

if __name__ == "__main__":
    for fn in (citibike, airquality, knicks, events, l_alerts,
               sports, word_of_day, on_this_day, next_event):
        print(f"\n=== {fn.__name__} ===")
        print(json.dumps(fn(), indent=1, default=str))
