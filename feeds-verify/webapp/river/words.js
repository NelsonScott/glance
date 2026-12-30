/* The river window: the words. Pure functions from feed data to what the screen says.
   No DOM, no clock of their own (every function takes `now`), so they run under `node --test`. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.RiverWords = make();
})(this, function () {
  const pad = (n) => String(n).padStart(2, '0');
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const noon = (d) => new Date(d).setHours(12, 0, 0, 0);
  const dayGap = (d, now) => Math.round((noon(d) - noon(now)) / 864e5);
  const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const clock = (d) => { d = new Date(d); return `${(d.getHours() % 12) || 12}:${pad(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`; };
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /* "in 3 days", never "in 81h 38m" */
  function until(mins, now) {
    if (mins == null || isNaN(mins)) return '';
    mins = Math.round(mins);
    if (mins <= 0) return 'now';
    if (mins < 60) return `in ${mins} min`;
    if (mins < 120) return mins === 60 ? 'in 1 h' : `in 1 h ${mins - 60} min`;
    if (mins < 1440) return `in ${Math.round(mins / 60)} h`;
    const days = dayGap(new Date(+new Date(now) + mins * 6e4), now);
    return days <= 1 ? 'tomorrow' : `in ${days} days`;
  }

  /* 4:16 PM · Tue 4:16 PM · Dec 6 */
  function dayTime(iso, now) {
    const d = new Date(iso), g = dayGap(d, now);
    if (isNaN(d)) return '';
    return g === 0 ? clock(d) : Math.abs(g) < 7 ? `${WD[d.getDay()]} ${clock(d)}` : `${MON[d.getMonth()]} ${d.getDate()}`;
  }
  const dueDay = (iso, now) => { const d = new Date(iso), g = dayGap(d, now);
    return g === 0 ? 'today' : g === 1 ? 'tomorrow' : Math.abs(g) < 7 ? WD[d.getDay()] : `${MON[d.getMonth()]} ${d.getDate()}`; };

  /* "200 Example St, Brooklyn, NY 11211, USA" -> "200 Example St, Brooklyn" */
  function shortPlace(loc) {
    if (!loc || /^\s*-?\d+[°.]\d*\s*,/.test(loc)) return '';          // raw coordinates are noise
    const parts = String(loc).split(',').map((p) => p.trim()).filter((p) =>
      p && !/^(usa|united states( of america)?)$/i.test(p) && !/^[A-Z]{2}(\s+\d{5}(-\d{4})?)?$/.test(p) && !/^\d{5}(-\d{4})?$/.test(p));
    return parts.slice(0, 2).join(', ');
  }

  /* a way of going: the feed calls every transit trip "Train", also when it is the B32 bus */
  function mode(m, now) {
    const detail = (m.detail || '').replace(/[\u202f\u00a0]/g, ' ').trim();
    const route = (detail.match(/^([A-Za-z]{0,3}\d{0,3}[A-Za-z]?)\s+from\b/) || [])[1] || '';
    let kind = m.key === 'car' ? 'car' : m.key === 'bike' ? 'bike' : m.key === 'walk' ? 'walk' : 'train', name;
    if (kind === 'train') {
      if (/^(b|bx|bm|m|q|qm|s|sim|x)\d+[a-z]?$/i.test(route)) { kind = 'bus'; name = `Bus ${route.toUpperCase()}`; }
      else name = route ? `${route.toUpperCase()} train` : 'Train';
    } else name = String(m.mode || '').replace(/[^A-Za-z -]/g, '').trim() || { car: 'Car', bike: 'Bike', walk: 'Walk' }[kind];
    const inMin = m.leave_in_min;
    let urgency = m.color === 'red' ? 'now' : m.color === 'yellow' ? 'soon' : 'ok';
    if (inMin != null) urgency = inMin < -3 ? 'late' : inMin <= 3 ? 'now' : inMin <= 15 ? 'soon' : urgency === 'now' ? 'soon' : urgency;
    const by = String(m.leave_by || '').replace(/[\u202f\u00a0]/g, ' ');
    const chip = urgency === 'late' ? 'too late' : urgency === 'now' ? 'leave now' : inMin != null ? `leave ${until(inMin, now)}` : '';
    return { kind, name, detail, by, byShort: by.replace(/\s*[AP]M$/i, ''), inMin, trip: m.mins, urgency, chip };
  }

  /* the leaving block: none | nodata | calm | go (an event with a route, under goMin minutes away) */
  function leaving(ne, now, goMin) {
    if (!ne || ne.error) return { state: 'nodata' };
    const e = ne.event;
    if (!e) return { state: 'none' };
    const modes = (ne.modes || []).map((m) => mode(m, now));
    const go = modes.length > 0 && e.mins_until != null && e.mins_until <= (goMin || 120);
    if (go) modes.sort((a, b) => (a.inMin == null ? 1e9 : a.inMin) - (b.inMin == null ? 1e9 : b.inMin));
    const place = shortPlace(e.location);
    const loud = go ? (modes.find((m) => m.urgency !== 'late') || modes[modes.length - 1]) : null;
    return { state: go ? 'go' : 'calm', title: e.summary || '', when: e.when || '', place, until: until(e.mins_until, now),
      modes, loud, note: modes.length ? '' : place ? 'No route found for this place' : 'No commute needed' };
  }

  /* L alerts: does it touch my station or my direction? */
  const L_STOPS = ['8 Av', '6 Av', 'Union Sq', '3 Av', '1 Av', 'Bedford Av', 'Lorimer St', 'Graham Av', 'Grand St', 'Montrose Av', 'Morgan Av',
    'Jefferson St', 'DeKalb Av', 'Myrtle-Wyckoff Avs', 'Halsey St', 'Wilson Av', 'Bushwick Av', 'Broadway Junction', 'Atlantic Av', 'Sutter Av',
    'Livonia Av', 'New Lots Av', 'East 105 St', 'Canarsie'];
  const stopRe = (s) => new RegExp('(^|[^a-z0-9])' + s.toLowerCase().replace(/[-\s]+/g, '[-\\s]*').replace(/avs?$/, 'av(e|enue|s)?').replace(/st$/, 'st(reet)?').replace(/sq$/, 'sq(uare)?') + '(?![a-z0-9])', 'i');
  function alertTouches(text, station) {
    const t = String(text || '').replace(/(\b\d+\s)?\b[\w.]+(\s(av|avs|st|sq|pkwy))?-bound/gi, ' '), mine = L_STOPS.indexOf(station || 'Bedford Av');   // "Canarsie-bound" is a direction, not a place
    if (mine < 0 || stopRe(L_STOPS[mine]).test(t)) return true;
    const idx = L_STOPS.map((s, i) => (stopRe(s).test(t) ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) return true;                                       // names no station: the whole line
    if (/between/i.test(t) && idx.length >= 2) return Math.min(...idx) <= mine && mine <= Math.max(...idx);   // "between Lorimer St and 8 Av" covers what lies between
    return false;
  }
  function train(lt) {
    if (!lt || lt.error || !Array.isArray(lt.manhattan)) return { state: 'nodata', alerts: [] };
    const alerts = (lt.alerts || []).map((a) => ({ text: String(a).replace(/\[([A-Z0-9])\]/g, '$1').trim(), mine: alertTouches(a, lt.station) }))
      .sort((a, b) => b.mine - a.mine);
    const m = lt.manhattan;
    return { state: m.length ? 'ok' : 'none', station: lt.station || 'Bedford Av', next: m[0], rest: m.slice(1, 4), all: m.slice(0, 4), alerts };
  }

  /* one direction from the North Williamsburg landing */
  function ferry(fe, dest, now) {
    const f = fe && !fe.error && fe.north_williamsburg;
    if (!f || !Array.isArray(f.scheduled)) return { state: 'nodata', dest };
    const deps = f.scheduled.filter((s) => s.dest === dest).slice(0, 2), last = (f.last_dest || {})[dest] || '';
    if (!deps.length) return { state: 'none', dest, last };
    const a = deps[0], b = deps[1];
    if (a.day !== 'today') return { state: 'tomorrow', dest, big: a.time, then: b ? b.time : '', sub: 'First boat tomorrow', last, asleep: true };
    if (a.in_min > 90) return { state: 'running', dest, big: a.time, then: b ? b.time : '', sub: `First boat ${until(a.in_min, now)}`, last, asleep: true };
    return { state: 'running', dest, big: `${Math.max(0, a.in_min)} min`, mins: a.in_min, at: a.time, then: b ? b.time : '', soon: a.in_min <= 12,
      sub: last ? `Last boat ${last}` : '', last, asleep: false };
  }

  /* packages: ONE number first, and it never adds up two kinds of knowing (the phone's rule, 2026-12-30). What the
     front desk's own list holds comes first. Only when that is empty does the number speak of the mail room (a store
     says it delivered, the desk has not logged it) and says so; then the mailbox. `count` stays everything that may be
     downstairs: the parcel in the picture. */
  const pkName = (p) => p.name || `${p.store || p.carrier || ''} package`.trim().replace(/^p/, 'P');
  function pickup(pk, now, staleMin) {
    if (!pk || pk.error || !Array.isArray(pk.waiting)) return { state: 'off', count: 0, groups: [] };
    const stale = (s) => !s || !s.ok || !s.checked || +new Date(now) - +new Date(s.checked) > (staleMin || 90) * 6e4;
    const deskDown = stale(pk.desk), mailDown = stale(pk.mail);
    const room = pk.mail_room || [], box = pk.mailbox || [], late = pk.late || [], way = pk.on_way || [];
    const nDesk = pk.waiting.length, count = nDesk + room.length + box.length;
    const head = nDesk ? [nDesk, 'waiting at the', 'front desk']
      : room.length ? [room.length, ...(deskDown ? ['delivered,', 'ask at the desk'] : ['in the mail room,', 'not logged yet'])]
      : box.length ? [box.length, 'in your', 'mailbox']
      : deskDown ? ['?', 'ask at', 'the desk'] : [0, 'nothing to', 'pick up'];
    const groups = [];
    const add = (key, label, flag, items) => { if (items.length) groups.push({ key, label, flag, items }); };
    add('desk', 'Front desk', true, pk.waiting.map((p) => ({ name: pkName(p), note: p.since ? `since ${dayTime(p.since, now)}` : '' })));
    const unsure = nDesk ? 'not logged' : '';       // under a front desk number the row itself must say it
    add('room', 'Mail room', true, room.map((p) => ({ name: pkName(p), note: [p.delivered ? `delivered ${dayTime(p.delivered, now)}` : '', unsure].filter(Boolean).join(' · ') })));
    add('box', 'Mailbox', true, box.map((p) => ({ name: pkName(p), note: p.delivered ? `delivered ${dayTime(p.delivered, now)}` : '' })));
    add('late', 'Late', false, [...late].sort((a, b) => (b.days_late || 0) - (a.days_late || 0))
      .map((p) => ({ name: pkName(p), note: p.days_late ? `${plural(p.days_late, 'day')} late` : 'late' })));
    add('way', 'On the way', false, [...way].sort((a, b) => (a.due || '9').localeCompare(b.due || '9'))
      .map((p) => ({ name: pkName(p), note: p.due ? `due ${dueDay(p.due, now)}` : '' })));
    const notes = [];
    if (deskDown) notes.push(pk.desk && pk.desk.checked ? `Front desk could not be reached since ${dayTime(pk.desk.checked, now)}` : 'Front desk could not be reached');
    if (mailDown) notes.push('Order emails could not be read');
    return { state: deskDown ? 'deskdown' : 'ok', count, sure: nDesk, groups, notes, deskRead: !deskDown ? clock(pk.desk.checked) : '',
      label: head.slice(1).join(' '), lines: head.slice(1), big: String(head[0]) };
  }

  /* Citi Bike: flag 2 or fewer bikes, 2 or fewer e-bikes, a full or nearly full dock */
  function bikes(s) {
    const fb = s.bikes <= 2, fe = s.ebikes <= 2, fd = s.docks <= 5, note = [];
    if (s.docks === 0) note.push('dock full'); else if (fd) note.push('few docks');
    if (s.bikes === 0) note.push('no bikes'); else if (fb) note.push(plural(s.bikes, 'bike'));
    if (s.ebikes === 0 && s.bikes > 0) note.push('no e-bikes'); else if (fe && !fb) note.push(plural(s.ebikes, 'e-bike'));
    return { name: s.name, dist: s.dist, bikes: s.bikes, ebikes: s.ebikes, docks: s.docks, flagBikes: fb, flagEbikes: fe, flagDocks: fd, note: note.join(', ') };
  }
  function bikeList(cb) {
    if (!cb || cb.error || !Array.isArray(cb.stations) || !cb.stations.length) return { state: 'nodata', stations: [] };
    return { state: 'ok', stations: cb.stations.slice(0, 3).map(bikes) };
  }

  function films(nh) {
    if (!nh || nh.error || !Array.isArray(nh.films)) return { state: 'nodata', films: [], label: '' };
    const list = nh.films.slice(0, 3).map((f) => { const times = (f.showtimes || []).map((s) => ({ time: s.time, sold: s.status === 'sold_out' }));
      return { title: f.title || '', rt: f.rt == null ? null : f.rt, times, allSold: times.length > 0 && times.every((t) => t.sold) }; });
    return { state: list.length ? 'ok' : 'none', films: list, label: nh.label || '' };
  }

  /* comedy: only what is on TODAY; a venue whose page could not be read is said, not hidden */
  function comedy(cm, now) {
    const today = isoDay(new Date(now)), tonight = [], broken = [];
    ((cm && cm.venues) || []).forEach((v) => {
      const shows = v.shows || [];
      if (!shows.length && /error|could not|fail/i.test(v.note || '')) broken.push(v.venue);
      shows.filter((s) => s.date === today).forEach((s) => tonight.push({ venue: v.venue, title: s.title, time: s.time }));
    });
    return { tonight, broken };
  }

  function picks(pk, now) {
    if (!pk || pk.error) return { picks: [], announced: [] };
    const today = WD[new Date(now).getDay()].toUpperCase();
    const one = (p) => ({ day: p.day || '', dayKey: /tonight|today/i.test(p.day || '') ? today : String(p.day || '').slice(0, 3).toUpperCase(),
      time: p.time || '', title: p.title || '', venue: p.venue || p.room || '', why: p.why || p.dates || '', hot: !!p.hot, tag: p.tag || '',
      price: p.price_from != null ? `$${p.price_from}` : '', category: p.category || '' });
    return { picks: (pk.picks || []).map(one), announced: (pk.announced || []).slice(0, 2).map((a) => Object.assign(one(a), { announced: true, tag: a.tag || 'tickets' })) };
  }

  /* weather: the words, and at most one quiet line of fine print */
  const isSnow = (c) => (c >= 71 && c <= 77) || c === 85 || c === 86;
  const isRain = (c) => (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95;
  const t12 = (hhmm) => { const [h, m] = String(hhmm || '0:0').split(':').map(Number); return `${(h % 12) || 12}:${pad(m)}`; };
  function weather(wx, now) {
    if (!wx || wx.error || wx.temp == null) return { state: 'nodata' };
    const today = isoDay(new Date(now)), fc = wx.forecast || [], t = fc.find((d) => d.date === today);
    const days = fc.filter((d) => d.date > today).slice(0, 3).map((d) => ({ wd: WD[new Date(d.date + 'T12:00:00').getDay()], code: d.code, max: d.max, min: d.min,
      desc: d.desc, precip: d.precip, wet: d.precip >= 50 }));
    const fine = [];
    if (t && t.precip >= 20) fine.push(`${t.precip}% chance of ${isSnow(t.code) ? 'snow' : 'rain'} today`);
    if (wx.wind != null) fine.push(`Wind ${wx.wind} mph${wx.wind_dir ? ' ' + wx.wind_dir : ''}`);
    if (wx.sunrise && wx.sunset) fine.push(`Sun ${t12(wx.sunrise)} to ${t12(wx.sunset)}`);
    return { state: 'ok', temp: wx.temp, desc: wx.desc || '', feels: wx.feels, high: wx.high, low: wx.low, code: wx.code, days, fine: fine.join(' · ') };
  }

  /* the sky: light (0 night .. 1 day), phase, what falls. `force` is a test name such as "snow", "clear-night", "dawn" */
  function sky(wx, now, force) {
    const hm = (s, dflt) => { const m = /^(\d+):(\d+)/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : dflt; };
    const d = new Date(now), mins = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
    const rise = hm(wx && wx.sunrise, 420), set = hm(wx && wx.sunset, 1080);
    const ramp = (x, a, b) => Math.max(0, Math.min(1, (x - a) / (b - a)));
    let light = Math.min(ramp(mins, rise - 40, rise + 25), 1 - ramp(mins, set - 25, set + 40));
    let phase = light <= 0 ? 'night' : light >= 1 ? 'day' : mins < 720 ? 'dawn' : 'dusk';
    let code = wx && wx.code != null ? wx.code : 0;
    const f = String(force || '').toLowerCase();
    if (f) {
      const kinds = { clear: 0, partly: 2, overcast: 3, fog: 45, rain: 63, drizzle: 51, snow: 75, storm: 95 };
      const k = Object.keys(kinds).find((x) => f.includes(x));
      if (k) code = kinds[k]; else if (/dawn|dusk/.test(f)) code = 1;
      if (f.includes('dawn')) { phase = 'dawn'; light = 0.42; } else if (f.includes('dusk')) { phase = 'dusk'; light = 0.42; }
      else if (f.includes('night')) { phase = 'night'; light = 0; } else if (f.includes('day')) { phase = 'day'; light = 1; }
    }
    const kind = isSnow(code) ? 'snow' : isRain(code) ? 'rain' : code === 45 || code === 48 ? 'fog' : code === 3 ? 'overcast' : code === 2 ? 'partly' : 'clear';
    const heavy = [55, 65, 67, 75, 82, 86, 95, 96, 99].includes(code) ? 1 : [51, 56, 61, 66, 71, 77, 80, 85].includes(code) ? 0.4 : 0.7;
    const isDay = light >= 0.5;
    // where the camera disc hangs: 0 at sunrise (or sunset) .. 1 at sunset (or sunrise)
    const frac = mins >= rise && mins < set ? (mins - rise) / Math.max(1, set - rise) : (((mins - set) % 1440) + 1440) % 1440 / Math.max(1, (((rise - set) % 1440) + 1440) % 1440);
    return { phase, light: Math.round(light * 100) / 100, isDay, kind, falls: kind === 'snow' || kind === 'rain' ? kind : '', heavy, cloud: kind === 'clear' ? 0 : kind === 'partly' ? 0.5 : 1,
      frac: Math.max(0, Math.min(1, frac)) };
  }

  /* 1 AM to 5 AM the whole screen goes dimmer; 0..1 with a 20 minute ramp at each end */
  function dim(now, from, to) {
    from = from == null ? 1 : from; to = to == null ? 5 : to;
    const d = new Date(now), h = d.getHours() + d.getMinutes() / 60, r = 1 / 3;
    if (h < from || h >= to) return 0;
    return Math.round(Math.min(1, (h - from) / r, (to - h) / r) * 100) / 100;
  }

  /* cameras: at night leave the glaring ones out (if that leaves none, the page shows a plain moon) */
  function cams(list, night, skip) {
    const all = Array.isArray(list) ? list : [];
    if (!night || !skip || !skip.length) return all;
    const re = new RegExp(skip.join('|'), 'i');
    return all.filter((c) => !re.test(`${c.label} ${c.sub}`));
  }

  /* how old the data is, said only when it matters */
  function age(ms) {
    const m = Math.floor(ms / 6e4);
    if (!(m >= 3)) return '';
    return m < 60 ? `data from ${m} min ago` : m < 1440 ? `data from ${Math.round(m / 60)} h ago` : `data from ${plural(Math.round(m / 1440), 'day')} ago`;
  }

  const greeting = (now) => { const h = new Date(now).getHours(); return h < 5 ? 'Late night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : h < 21 ? 'Good evening' : 'Good night'; };

  return { until, dayTime, shortPlace, mode, leaving, alertTouches, train, ferry, pickup, bikes, bikeList, films, comedy, picks, weather, sky, dim, cams, age, greeting,
    isSnow, isRain, clock, isoDay };
});
