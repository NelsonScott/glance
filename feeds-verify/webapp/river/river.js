/* The river window: the page. Fetches /all once a minute, keeps the last good data, and writes each block only when its text changed.
   Test hooks, all off unless given in the address:
     ?take=1|2|3   ?data=<fixture name>   ?now=<ISO time>   ?sky=<clear-day|clear-night|overcast|rain|snow|fog|dawn|dusk>
     ?dep=one|split   ?ff=<n> (time runs n times faster, to watch a day or count refreshes)   ?cam=off   ?camstill=<image url>   ?noshift
   ?kiosk=1 is not a test hook: the launcher adds it, and Esc then closes the window. */
(() => {
  const W = RiverWords, S = RiverScene, Q = new URLSearchParams(location.search);
  const CFG = Object.assign({ take: 1, departures: 'one', goMinutes: 120, nearMinutes: 30, dimFrom: 1, dimTo: 5, dimDepth: 0.5,
    nightSkip: [], camRotateMin: 15, camZoom: 1.18, camCrop: {}, shiftPx: 7, fallFps: 10 }, window.RIVER_CONFIG || {});
  const TAKE = Math.max(1, Math.min(3, +(Q.get('take') || CFG.take) || 1));
  const THEME = TAKE === 1 ? 'river' : 'poster';
  const DEP = (Q.get('dep') || CFG.departures) === 'split' ? 'split' : 'one';
  const FF = Math.max(1, +Q.get('ff') || 1);
  const $ = (id) => document.getElementById(id);
  const stage = $('stage');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  stage.classList.add('take' + TAKE, 'dep-' + DEP);

  /* ---------- the clock the page believes ---------- */
  const t0 = Date.now(); let base = Q.get('now') ? +new Date(Q.get('now')) : null;
  const now = () => new Date((base == null ? t0 : base) + (Date.now() - t0) * FF);

  /* ---------- write only what changed ---------- */
  const seen = new Map();
  function put(id, html) { if (seen.get(id) === html) return false; seen.set(id, html); $(id).innerHTML = html; return true; }
  function cls(el, name, on) { if (el.classList.contains(name) !== !!on) el.classList.toggle(name, !!on); }

  /* ---------- scale, and the slow shift against burn-in ---------- */
  let shift = [0, 0];
  function fit() {
    const s = Math.min(innerWidth / S.W, innerHeight / S.H) * (CFG.shiftPx && !Q.has('noshift') ? 1 + 2.4 * CFG.shiftPx / S.W : 1);   // a hair larger, so the shift never shows an edge
    stage.style.transform = `translate(${shift[0]}px,${shift[1]}px) scale(${s})`;
  }
  function moveShift(n) {
    if (!CFG.shiftPx || Q.has('noshift')) return;
    const k = Math.floor(n / 240000);                                   // a new place every four minutes, on a slow figure of eight
    shift = [Math.round(CFG.shiftPx * Math.sin(k * 0.9)), Math.round(CFG.shiftPx * 0.7 * Math.sin(k * 0.53 + 1))];
    fit();
  }
  addEventListener('resize', fit); fit();
  setTimeout(() => stage.classList.add('live'), 3000);                  // the slow glide is for the burn-in shift only, not for the first fit

  /* ---------- data: last good value per feed ---------- */
  const FEEDS = ['weather', 'ltrain', 'ferry', 'nitehawk', 'citibike', 'nextevent', 'comedy', 'picks', 'packages'];
  const D = {}; let lastOk = null, fixtureCams = false;
  async function getJSON(u) { const r = await fetch(u, { cache: 'no-store', signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); }
  async function fixture(name) {
    const f = await getJSON(`river/fixtures/${encodeURIComponent(name)}.json`);
    return f._base ? Object.assign({}, await fixture(f._base), f, { _base: null }) : f;
  }
  async function refresh() {
    try {
      const d = Q.get('data') ? await fixture(Q.get('data')) : await getJSON('all');
      if (d._now && base == null) base = +new Date(d._now) - (Date.now() - t0) * FF;
      FEEDS.forEach((k) => { const v = d[k]; if (v && !v.error) D[k] = v; });
      if (d._cams) { fixtureCams = camsKnown = true; camList = d._cams.cams || []; }
      lastOk = +now();
    } catch (e) {
      console.warn('refresh failed', e.message);
      // nothing to show yet (the page opened while the feed was away): ask again soon, one retry at a time
      if (lastOk == null && !retry) retry = setTimeout(() => { retry = 0; refresh(); }, 10000);
    }
    stage.classList.remove('boot');                                     // until the first answer the blocks stay empty, not "not available"
    render();
  }
  let retry = 0; stage.classList.add('boot');

  /* ---------- the camera in the disc ---------- */
  let camList = [], camShown = null, camsKnown = false;
  async function loadCams() { if (fixtureCams || Q.get('cam') === 'off') return; try { camList = (await getJSON('cams')).cams || []; camsKnown = true; } catch (e) { /* keep what we have */ } renderCam(); }
  function renderCam() {
    const n = now(), sky = W.sky(D.weather, n, Q.get('sky')), night = sky.light < 0.3;
    const ok = Q.get('cam') === 'off' ? [] : W.cams(camList, night, CFG.nightSkip);
    const c = ok.length ? ok[Math.floor(+n / (CFG.camRotateMin * 6e4)) % ok.length] : null;
    const key = c ? c.id : 'none' + camsKnown;
    if (key === camShown) return; camShown = key;
    const fr = $('cam'), im = $('camstill'), crop = Object.assign({ x: 0.5, y: 0.5, zoom: CFG.camZoom }, c && CFG.camCrop[c.label]);
    const h = 524 * crop.zoom, w = h * 16 / 9, box = `width:${w}px;height:${h}px;left:${262 - w * crop.x}px;top:${262 - h * crop.y}px;display:block`;
    fr.style.cssText = im.style.cssText = '';
    if (!c) fr.removeAttribute('src');
    else if (Q.get('camstill')) { im.src = Q.get('camstill').replace('{id}', c.id); im.style.cssText = box; }
    else { const src = `https://www.youtube.com/embed/${c.id}?autoplay=1&mute=1&playsinline=1&rel=0&controls=0&iv_load_policy=3&disablekb=1&modestbranding=1`;
      if (fr.getAttribute('src') !== src) fr.src = src; fr.style.cssText = box; }
    const cap = c ? `${c.label} · ${c.sub}` : camList.length || !camsKnown ? '' : 'No camera live';
    put('camcap', `<svg viewBox="0 0 644 644" width="644" height="644" aria-hidden="true"><path id="caparc" d="M34 322 a288 288 0 0 1 576 0" fill="none"/>` +
      `<text style="font-size:${Math.min(27, 1060 / Math.max(1, cap.length)).toFixed(1)}px"><textPath href="#caparc" startOffset="50%" text-anchor="middle">${esc(cap.toUpperCase())}</textPath></text></svg>`);
    cls($('disc'), 'empty', !c);
  }

  /* ---------- blocks ---------- */
  const warnIcon = '<svg width="30" height="30" viewBox="0 0 30 30" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><path d="M15 4 L28 26 H2Z M15 12 v7 M15 22.5 v.5"/></svg>';
  const bolt = '<svg width="20" height="28" viewBox="0 0 20 28" fill="currentColor" aria-hidden="true"><path d="M12 0 L1 16 h7 l-2 12 L19 11 h-7Z"/></svg>';
  const star = '<svg width="26" height="26" viewBox="0 0 26 26" fill="currentColor" aria-hidden="true"><path d="M13 1 l3.6 7.6 l8.4 1.1 l-6.1 5.8 l1.5 8.3 L13 19.8 L5.6 23.8 l1.5 -8.3 L1 9.7 l8.4 -1.1Z"/></svg>';

  function drawLeft(n) {
    const t = W.clock(n).split(' ');
    const old = lastOk == null ? (+n - t0base > 90000 ? 'feed not answering' : '') : W.age(+n - lastOk);
    put('greet', esc(W.greeting(n)) + (old ? `<span class="stale"> · ${esc(old)}</span>` : ''));
    put('clock', `${t[0]}<small>${t[1]}</small>`);
    put('date', n.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }));
    const w = W.weather(D.weather, n);
    if (w.state !== 'ok') return put('wx', '<div class="quiet">Weather not available</div>');
    const days = w.days.map((d) => `<div class="fd${d.wet ? ' wet' : ''}"><div class="fw">${d.wd}</div>${S.wicon(d.code, 64)}<div class="ft">${d.max}°<span>${d.min}°</span></div>` +
      `<div class="fx">${esc(d.desc)}</div>${d.precip >= 30 ? `<div class="fp">${d.precip}%</div>` : ''}</div>`).join('');
    put('wx', `<div class="wnow"><div class="temp">${w.temp}°</div><div class="wd"><div class="desc">${esc(w.desc)}</div><div class="feels">Feels ${w.feels}°</div>` +
      `<div class="hl">High ${w.high}° · Low ${w.low}°</div></div><div class="fc">${days}</div></div><div class="fine">${esc(w.fine)}</div>`);
    fitWx();
  }
  /* long weather words ("Heavy snow") must not push the three days under the middle column */
  function fitWx() {
    const x = $('wx'), row = x.firstElementChild; if (!row) return;
    x.classList.remove('tight', 'tighter');
    for (const f of ['tight', 'tighter']) { if (row.scrollWidth <= x.clientWidth + 1) break; x.classList.add(f); }
  }
  const t0base = +now();

  function leaveRow(m, loud) {
    return `<div class="lrow u-${m.urgency}${loud ? ' loud' : ''}"><div class="lt">${esc(m.byShort)}</div><div class="lm"><div class="lmode"><span class="mi">${S.micon(m.kind, 56)}<span>${esc(m.name)}</span></span>` +
      `${m.chip ? `<span class="chip">${esc(m.chip)}</span>` : ''}</div><div class="ld">${m.trip != null ? `${m.trip} min trip` : ''}${m.detail ? ' · ' + esc(m.detail) : ''}</div></div></div>`;
  }
  /* takes 2 and 3: Poster's leave-by board, one big time per way of going */
  function board(L, near) {
    if (L.state === 'nodata' || L.state === 'none') return `<div class="board empty"><div class="bt">${L.state === 'none' ? 'Nothing scheduled' : 'Calendar not available'}</div></div>`;
    const go = L.state === 'go', rows = [...L.modes.filter((m) => m.urgency !== 'late'), ...L.modes.filter((m) => m.urgency === 'late')];
    const detail = (rows.find((m) => m.detail) || {}).detail;
    const ev = (D.nextevent || {}).event || {}, far = !go && !(ev.mins_until != null && ev.mins_until <= 18 * 60);   // days away: no route yet
    const cols = far ? '' : rows.map((m) => `<div class="bc u-${go ? m.urgency : 'ok'}${near && m === L.loud ? ' loud' : ''}"><div class="bm">${S.micon(m.kind, 44)}<span>${esc(m.name)}</span></div>` +
      `<div class="bnum">${esc(m.byShort)}</div><div class="bchip">${go && m.chip ? `<b>${esc(m.chip)}</b><u> · </u>` : ''}${m.trip} min trip</div></div>`).join('');
    return `<div class="board ${L.state}${near ? ' near' : ''}"><div class="bh"><div class="bt">${esc(L.title)}</div><div class="bw">${go ? 'starts ' : ''}${esc(L.until)}</div></div>` +
      `<div class="bs">${[L.when, L.place].filter(Boolean).map(esc).join(' · ')}</div>` +
      (cols ? `<div class="bcs">${cols}</div><div class="bf">Times to leave by${detail ? ' · ' + esc(detail) : ''}</div>` : far || !L.note ? '' : `<div class="bf">${esc(L.note)}</div>`) + '</div>';
  }
  function drawEvent(n) {
    const L = W.leaving(D.nextevent, n, CFG.goMinutes);
    const near = L.state === 'go' && L.loud && L.loud.inMin != null && L.loud.inMin <= CFG.nearMinutes && L.loud.urgency !== 'late';
    cls(stage, 'near', near); cls($('deps'), 'go', L.state === 'go');
    if (TAKE >= 2) return put('event', board(L, near));
    if (L.state === 'nodata') return put('event', '<div class="ev calm"><div class="k">Next</div><div class="quiet">Calendar not available</div></div>');
    if (L.state === 'none') return put('event', '<div class="ev calm"><div class="k">Next</div><div class="evt">Nothing scheduled</div></div>');
    const where = [L.when, L.place].filter(Boolean).map(esc).join(' · ');
    if (L.state === 'go') {
      const rows = [...L.modes.filter((m) => m.urgency !== 'late'), ...L.modes.filter((m) => m.urgency === 'late')];
      return put('event', `<div class="ev go${near ? ' near' : ''}"><div class="k">Leave by · starts ${esc(L.until)}</div><div class="evt">${esc(L.title)}</div><div class="evp">${where}</div>` +
        `<div class="lrows">${rows.map((m) => leaveRow(m, near && m === L.loud)).join('')}</div></div>`);
    }
    const soon = D.nextevent.event.mins_until != null && D.nextevent.event.mins_until <= 18 * 60;      // an event days away needs no route yet
    const ml = !soon ? '' : L.modes.length ? L.modes.map((m) => `<div class="cm">${S.micon(m.kind, 40)}<b>${esc(m.name)}</b> leave ${esc(m.by)} · ${m.trip} min</div>`).join('')
      : `<div class="cm">${esc(L.note)}</div>`;
    put('event', `<div class="ev calm"><div class="k">Next · ${esc(L.until)}</div><div class="evt">${esc(L.title)}</div><div class="evp">${where}</div>${ml}</div>`);
  }

  /* take 3: the train strip. The post is Bedford Av; a train is drawn as far from it as it is minutes away (up to 30) */
  function strip(t) {
    const a = t.alerts[0];
    const head = t.state === 'nodata' ? '<div class="sm"><div>Bedford Av to Manhattan</div><div>L times not available</div></div>'
      : t.state === 'none' ? '<div class="sm"><div>Bedford Av to Manhattan</div><div>no trains listed</div></div>'
      : `<div class="sn"><b>${t.next}</b><i>min</i></div><div class="sm"><div>${esc(t.station)} to Manhattan</div><div>${t.rest.length ? 'then ' + t.rest.join(', ') : ''}</div></div>`;
    let ticks = ''; for (let m = 5; m <= 30; m += 5) ticks += `<i class="tick" style="--m:${m}"><u>${m}</u></i>`;
    const cars = (t.all || []).filter((m) => m <= 31).map((m, i) => `<div class="car${i === 0 ? ' next' : ''}" style="--m:${m}"><b>${m}</b> min<span></span></div>`).reverse().join('');
    return `<div class="sl"><span class="bullet">L</span>${head}</div>${a ? `<div class="sa ${a.mine ? 'mine' : 'other'}">${warnIcon}<span>${esc(a.text)}</span></div>` : ''}` +
      `<div class="track"><i class="post"></i>${ticks}${cars}</div>`;
  }
  function ferryWords(n) { return ['Wall St', 'E 34 St'].map((d) => W.ferry(D.ferry, d, n)); }
  function drawDeps(n) {
    const t = W.train(D.ltrain);
    let h = '<div class="dep train"><span class="bullet">L</span><div class="tl">';
    if (t.state === 'nodata') h += '<div class="k">Bedford Av to Manhattan</div><div class="quiet">L times not available</div></div></div>';
    else {
      h += `<div class="k">${esc(t.station)} to Manhattan</div><div class="tn">` + (t.state === 'ok' ? `<span class="n">${t.next}</span><span class="u">min</span>` +
        (t.rest.length ? `<span class="then">then ${t.rest.join(' · ')}</span>` : '') : '<span class="quiet">no trains listed</span>') + '</div></div></div>';
      const a = t.alerts[0];
      if (a) h += `<div class="alert ${a.mine ? 'mine' : 'other'}">${warnIcon}<span>${esc(a.text)}</span></div>`;
    }
    const f = ferryWords(n);
    if (TAKE === 3) h = '';                                             // the bolder take: the L runs along the bottom as a strip, the ferries are written on the water
    if (TAKE === 3) put('strip', strip(t));
    const one = (x) => x.state === 'nodata' || x.state === 'none' ? '' : `<span><i>${esc(x.dest)}</i><b class="${x.soon ? 'soon' : ''}">${esc(x.big)}</b></span>`;
    const label = f.every((x) => x.state === 'nodata') ? 'Ferry times not available' : f.every((x) => x.state === 'none') ? 'No ferries listed'
      : f.every((x) => x.state === 'tomorrow') ? 'Ferry · first boats tomorrow' : f.every((x) => x.asleep) ? `Ferry · ${f[0].sub.toLowerCase()}` : 'Ferry from North Williamsburg';
    h += `<div class="dep fer"><span class="fbul">${S.micon('ferry', 72)}</span><div><div class="k${/^Ferry from/.test(label) ? ' gen' : ''}">${esc(label)}</div><div class="fl">${f.map(one).join('')}</div></div></div>`;
    put('deps', TAKE === 3 ? '' : h);
    if (DEP === 'split' || TAKE === 3) f.forEach((x, i) => put(i ? 'ferryR' : 'ferryL', `<div class="k">Ferry to ${esc(x.dest)}</div>` + (x.state === 'nodata' ? '<div class="fsub">Times not available</div>'
      : x.state === 'none' ? '<div class="fsub">No boats listed</div>' : `<div class="ftimes"><span class="fbig${x.soon ? ' soon' : ''}">${esc(x.big)}</span><span>${x.at ? esc(x.at) + ' · ' : ''}${x.then ? 'then ' + esc(x.then) : ''}</span></div><div class="fsub">${esc(x.sub)}</div>`)));
    return f;
  }

  function drawPackages(n) {
    const p = W.pickup(D.packages, n);
    cls($('pkg'), 'off', p.state === 'off');
    if (p.state === 'off') return put('pkg', '<div class="k">Packages</div><div class="quiet">No package list</div>'), p;
    const has = p.count > 0 || p.state === 'deskdown';
    put('pkg', `<div class="k">Packages${p.deskRead ? `<span>desk read ${esc(p.deskRead)}</span>` : ''}</div>` +
      `<div class="phead${has ? ' has' : ''}"><span class="pn">${esc(p.big)}</span><span class="pl">${TAKE >= 2 ? esc(p.label.replace(' downstairs', '')) : esc(p.label).replace(/ (downstairs|pick up|the desk)$/, '<br>$1')}</span></div>` +
      p.notes.map((t) => `<div class="pe warn">${esc(t)}</div>`).join('') +
      p.groups.map((g) => `<div class="ps${g.flag ? ' flag' : ''}"><div class="pk">${esc(g.label)}</div><div>${g.items.map((i) => `<div class="pi">${esc(i.name)}${i.note ? ` <i>${esc(i.note)}</i>` : ''}</div>`).join('')}</div></div>`).join('') +
      (!p.groups.length && !p.notes.length ? '<div class="pe">Nothing on the way.</div>' : ''));
    return p;
  }
  function drawBikes() {
    const b = W.bikeList(D.citibike);
    if (b.state !== 'ok') return put('bikes', '<div class="k">Citi Bike</div><div class="quiet">No station data</div>');
    put('bikes', '<div class="k">Citi Bike</div><div class="br bh"><div></div><div>bikes</div><div>e-bikes</div><div>docks</div></div>' + b.stations.map((s) =>
      `<div class="br"><div class="bn">${esc(s.name)}<i>${(+s.dist).toFixed(1)} mi${s.note ? ` · <em>${esc(s.note)}</em>` : ''}</i></div>` +
      `<div class="bv${s.flagBikes ? ' flag' : ''}">${s.bikes}</div><div class="bv eb${s.flagEbikes ? ' flag' : ''}">${bolt}${s.ebikes}</div><div class="bv${s.flagDocks ? ' flag' : ''}">${s.docks}</div></div>`).join(''));
  }
  function comedyLines(n) {
    const c = W.comedy(D.comedy, n);
    return c.tonight.slice(0, 2).map((s) => `<div class="cr"><span class="lab">Comedy tonight</span><b>${esc(s.title)}</b> <i>${esc(s.venue)}, ${esc(s.time)}</i></div>`).join('') +
      (!c.tonight.length && !c.broken.length ? '<div class="cr warn">No comedy tonight</div>' : '') +
      c.broken.map((v) => `<div class="cr warn">${esc(v)} could not be read</div>`).join('');
  }
  function drawFilms(n) {
    const f = W.films(D.nitehawk);
    const rows = f.state === 'nodata' ? '<div class="quiet">Showtimes not available</div>' : f.state === 'none' ? '<div class="quiet">No films listed</div>' : f.films.map((x) =>
      `<div class="film"><div class="ftl"><span class="fn">${esc(x.title)}</span>${x.rt != null ? `<span class="rt ${x.rt >= 60 ? 'good' : 'bad'}">${x.rt}%</span>` : ''}</div><div class="fs">` +
      (x.allSold ? '<span class="so">sold out</span>' : x.times.map((t) => t.sold ? `<span class="so"><s>${esc(t.time)}</s></span>` : `<span>${esc(t.time)}</span>`).join('')) + '</div></div>').join('');
    put('films', `<div class="marquee"><span>Nitehawk</span><em>${esc(f.label)}</em></div>${rows}${comedyLines(n)}`);
  }
  function drawPicks(n) {
    const p = W.picks(D.picks, n), all = [...p.picks, ...p.announced];
    if (TAKE === 3) {                                                   // the week as coloured tiles, a colour per day
      const ann = p.announced[0];
      return put('picks', `<div class="k">This week for you${ann ? `<span class="ann">Just announced: ${esc(ann.title)}${ann.venue ? ', ' + esc(ann.venue) : ''} · ${esc(ann.why)}</span>` : ''}</div>` +
        (p.picks.length ? `<div class="tiles n${Math.min(6, p.picks.length)}">` + p.picks.slice(0, 6).map((x, i) => `<div class="tile d-${esc(x.dayKey)} f${i % 3}${x.title.length > 44 ? ' long' : ''}">` +
          `<div class="th"><b>${esc(x.dayKey)}</b><span>${esc(x.time)}</span>${x.price ? `<em>${esc(x.price)}</em>` : ''}</div><div class="tt">${esc(x.title)}</div><div class="tv"><span>${esc(x.venue)}</span>${x.tag || x.hot ? `<em>${esc(x.tag || 'top pick')}</em>` : ''}</div></div>`).join('') + '</div>' : '<div class="quiet">No picks yet this week</div>'));
    }
    put('picks', '<div class="k">This week for you</div>' + (all.length ? all.map((x) =>
      `<div class="pick${x.hot ? ' hot' : ''}"><div class="pd"><b>${esc(x.day)}</b> ${esc(x.time)}${x.announced ? '<i>announced</i>' : ''}</div><div class="pt"><div class="p1"><span class="ptt">${x.hot ? star : ''}${esc(x.title)}</span>` +
      `<span class="pv">${esc(x.venue)}</span>${x.tag ? `<span class="tag">${esc(x.tag)}</span>` : ''}</div><div class="p2"><span>${esc(x.why)}</span>${x.price ? `<span class="pp">from ${esc(x.price)}</span>` : ''}</div></div></div>`).join('')
      : '<div class="quiet">No picks yet this week</div>'));
  }
  /* a column that is too full is set tighter until it fits: nothing is ever cut off at the bottom */
  function fitCols() {
    document.querySelectorAll('#quay .col').forEach((c) => {
      c.classList.remove('fit1', 'fit2', 'fit3', 'fit4');
      const over = () => c.scrollHeight > c.clientHeight + 1;
      for (const f of ['fit1', 'fit2', 'fit3', 'fit4']) { if (!over()) break; c.classList.add(f); }
      // still too long: the last rows give way to one line that says how many more there are
      for (let i = 0; i < 40 && over(); i++) {
        const rows = c.querySelectorAll('.pi:not(.more), .pick'), last = rows[rows.length - 1];
        if (!last || rows.length < 2) break;
        const box = last.parentNode; let m = box.querySelector(':scope > .more');
        if (!m) { m = document.createElement('div'); m.className = (last.classList.contains('pick') ? 'pick ' : 'pi ') + 'more'; m.dataset.n = 0; box.appendChild(m); }
        m.dataset.n = +m.dataset.n + 1; m.textContent = `and ${m.dataset.n} more`; last.remove();
      }
    });
  }

  /* ---------- the picture ---------- */
  let skyKey = '', foreKey = '', P = null;
  function drawScene(n, ferries, parcels) {
    const sky = W.sky(D.weather, n, Q.get('sky'));
    const k = [Math.round(sky.light * 20), sky.kind, sky.phase, sky.heavy].join('|');
    if (k !== skyKey) {
      skyKey = k; P = S.palette(sky, THEME);
      $('sky').innerHTML = S.sky(sky, THEME); S.fall($('fall'), sky, Q.has('fps') ? +Q.get('fps') : CFG.fallFps);
      const v = { ink: P.ink, dim: P.dim, faint: P.faint, shadow: P.shadow, rule: P.rule, plate: P.plate, halo: P.halo, 'halo-o': P.haloO, far: P.far,
        lensring: P.day ? 'rgba(13,18,24,.35)' : 'rgba(233,223,205,.35)', 'disc-dim': (0.3 * P.night).toFixed(2), wet: P.day ? P.ink : '#f2b450', warn: P.day ? '#7a4b00' : '#f2b450',
        soonbig: P.day ? '#9c1f16' : '#f2b450', bulletring: P.day ? '4px #0d1218' : '0 transparent', quay: P.quay, soonloud: P.day ? P.ink : '#f2b450' };
      Object.keys(v).forEach((x) => stage.style.setProperty('--' + x, v[x]));
      cls(stage, 'day', P.day); cls(stage, 'night', !P.day); cls(stage, 'twi', P.twi);
      foreKey = '';
    }
    const boats = ferries.filter((f) => f.state === 'running' || f.state === 'tomorrow').map((f) => ({ dest: f.dest, mins: f.mins, asleep: !!f.asleep }));
    const fk = JSON.stringify([boats, parcels, skyKey]);
    if (fk !== foreKey) { foreKey = fk; $('fore').innerHTML = S.fore(sky, THEME, { boats, parcels, lane: DEP === 'split' || TAKE === 3 ? 20 : 52 }); }
    // the disc drifts left to right through the day, and again through the night
    $('disc').style.transform = `translate(${(2308 + 170 * sky.frac).toFixed(1)}px,${(100 - 34 * Math.sin(Math.PI * sky.frac)).toFixed(1)}px)`;
    if (!$('disc').classList.contains('placed')) requestAnimationFrame(() => requestAnimationFrame(() => $('disc').classList.add('placed')));
    const dim = W.dim(n, CFG.dimFrom, CFG.dimTo);
    $('dim').style.opacity = (dim * CFG.dimDepth).toFixed(3);
    return sky;
  }

  function render() {
    const n = now();
    const safe = (fn, ...a) => { try { return fn(...a); } catch (e) { console.warn(fn.name + ' failed', e); } };   // one bad block must not freeze the rest
    safe(drawLeft, n); safe(drawEvent, n);
    const f = safe(drawDeps, n) || [], p = safe(drawPackages, n) || { count: 0 };
    safe(drawBikes); safe(drawFilms, n); safe(drawPicks, n); safe(fitCols);
    safe(drawScene, n, f, p.count); safe(renderCam); safe(moveShift, +n);
  }

  /* ---------- timers: one tick a second that only works when the minute turns, one fetch a minute ---------- */
  let minute = '';
  setInterval(() => { const n = now(), m = n.getHours() + ':' + n.getMinutes(); if (m !== minute) { minute = m; render(); } }, FF > 1 ? 250 : 1000);
  refresh(); setInterval(refresh, Math.max(250, 60000 / FF));
  loadCams(); setInterval(loadCams, 15 * 60000);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { try { fitCols(); fitWx(); } catch (e) { /* not drawn yet */ } });

  /* a new version of the page files on the server: load it (the screen runs for days with nobody at it) */
  let etag = null;
  setInterval(async () => { try {
    const tags = await Promise.all(['river.html', 'river/river.js', 'river/river.css', 'river/scene.js', 'river/words.js', 'river/config.js'].map(async (u) => {
      const r = await fetch(u, { method: 'HEAD', cache: 'no-store' }); return r.headers.get('etag') || r.headers.get('last-modified') || ''; }));
    const t = tags.join('|'); if (etag && t !== etag && !/^\|*$/.test(t)) location.reload(); etag = t; } catch (e) { /* server away: stay */ } }, 5 * 60000);

  /* Esc closes the window, only when a launcher opened it (?kiosk=1), as on today's dashboard (live.js). Kiosk Chrome ignores
     Esc itself; window.close() is allowed because that window has a single history entry. A normal tab is left alone. */
  if (Q.has('kiosk')) addEventListener('keydown', (e) => { if (e.key === 'Escape') window.close(); });

  window.RIVER = { now, D, render, state: () => ({ take: TAKE, lastOk, cams: camList.length, cam: camShown, sky: skyKey }) };
})();
