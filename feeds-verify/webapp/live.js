/* Glance dashboard — live data layer for the Claude Design shell.
   Fetches /all from the feed service and renders each tile using the
   design's existing CSS classes. Also owns scaling, clock, and intro. */
(() => {
  const qs = (s) => document.querySelector(s);
  const pad = (n) => String(n).padStart(2, '0');
  const cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : s;

  /* ---------- scale stage to fit any screen ---------- */
  const stage = qs('#stage');
  function fit() {
    const w = innerWidth, h = innerHeight;
    if (!w || !h) return requestAnimationFrame(fit);
    stage.style.transform = `translate(-50%,-50%) scale(${Math.min(w / 1920, h / 1080)})`;
  }
  addEventListener('resize', fit); addEventListener('load', fit); fit();

  /* ---------- intro animation ---------- */
  const grid = qs('.grid');
  function intro() {
    if (grid.dataset.done) return; grid.dataset.done = '1';
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    grid.querySelectorAll('.tile').forEach(t => t.classList.add('intro'));
    requestAnimationFrame(() => requestAnimationFrame(() => grid.classList.add('ready')));
  }
  intro();

  /* ---------- clock / date / greeting ---------- */
  function tickClock() {
    const now = new Date();
    const t = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    const [time, ap] = t.split(' ');
    qs('#clk-time').textContent = time;
    qs('#clk-ap').textContent = ap || '';
    const hr = now.getHours();
    qs('#greet').textContent = hr < 5 ? 'Late night' : hr < 12 ? 'Good morning'
      : hr < 17 ? 'Good afternoon' : hr < 21 ? 'Good evening' : 'Good night';
    qs('#date').textContent = now.toLocaleDateString('en-US', { weekday: 'long' }) + ' · ' +
      now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  }
  tickClock(); setInterval(tickClock, 1000);

  /* ---------- live cam: rotation + clickable dots ---------- */
  let CAMS = [];                         // filled from /cams: only streams that are live right now
  const CAM_ROTATE_MS = 15 * 60 * 1000;  // every 15 min
  const CAM_CHECK_MS = 15 * 60 * 1000;   // re-ask which cams are up
  let camIdx = 0, camTimer = null;
  function showCam(i) {
    const frame = qs('#cam-frame');
    if (!CAMS.length) {                  // nothing live: a calm tile, not a YouTube error
      frame.removeAttribute('src'); frame.style.display = 'none';
      qs('#cam-place').innerHTML = 'Cams offline<small>checking again in 15 min</small>';
      qs('.live-badge').style.visibility = 'hidden';
      return;
    }
    frame.style.display = ''; qs('.live-badge').style.visibility = '';
    camIdx = (i + CAMS.length) % CAMS.length;
    const c = CAMS[camIdx];
    const src = `https://www.youtube.com/embed/${c.id}?autoplay=1&mute=1&playsinline=1&rel=0&controls=0&iv_load_policy=3`;
    if (frame.getAttribute('src') !== src) frame.src = src;
    qs('#cam-place').innerHTML = `${esc(c.label)}<small>${esc(c.sub)}</small>`;
    document.querySelectorAll('#rotor-dots i').forEach((d, n) => d.classList.toggle('on', n === camIdx));
  }
  function resetCamTimer() { clearInterval(camTimer); camTimer = setInterval(() => showCam(camIdx + 1), CAM_ROTATE_MS); }
  async function loadCams() {
    let next = CAMS;
    try { next = (await (await fetch('/cams', { cache: 'no-store' })).json()).cams || []; } catch (e) { /* keep what we have */ }
    const current = CAMS[camIdx] && CAMS[camIdx].id;
    CAMS = next;
    qs('#rotor-dots').innerHTML = CAMS.map((c, n) =>
      `<i data-i="${n}" title="${c.label}" style="width:11px;height:11px;margin-left:7px;cursor:pointer"></i>`).join('');
    qs('#rotor-dots').querySelectorAll('i').forEach(d =>
      d.addEventListener('click', () => { showCam(+d.dataset.i); resetCamTimer(); }));
    const keep = CAMS.findIndex(c => c.id === current);   // stay on the same cam if it is still up
    showCam(keep >= 0 ? keep : 0);
  }
  loadCams().then(resetCamTimer); setInterval(loadCams, CAM_CHECK_MS);

  /* ---------- helpers ---------- */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const quiet = (text) => `<div class="quiet">${text}</div>`;   // one calm line for an empty tile
  const fmtT = (hhmm) => { const [h, m] = (hhmm || '0:0').split(':').map(Number);
    return `${(h % 12) || 12}:${pad(m)}${h < 12 ? 'a' : 'p'}`; };
  const dayName = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' });
  const splitAP = (s) => { const m = (s || '').match(/(\d+:\d+)\s*(am|pm|a|p)?/i);
    return m ? { n: m[1], ap: (m[2] || '').replace(/m$/i, '') } : { n: s || '', ap: '' }; };
  function wxIcon(c) {
    if (c <= 1) return { id: 'i-sun', color: 'var(--c-amber)' };
    if (c === 2) return { id: 'i-partly', color: 'var(--ink-dim)' };
    if (c === 3 || c === 45 || c === 48) return { id: 'i-cloud', color: 'var(--ink-dim)' };
    if (c >= 71 && c <= 77) return { id: 'i-cloud', color: 'var(--c-cyan)' };
    return { id: 'i-rain', color: 'var(--c-cyan)' };
  }
  const svg = (id) => `<svg class="icon" viewBox="0 0 24 24"><use href="#${id}"/></svg>`;

  /* ---------- renderers ---------- */
  function renderWeather(wx, aq) {
    if (!wx || wx.error || wx.temp == null) {             // keep the last good reading; say so only if there never was one
      if (!qs('.wthr').dataset.live) qs('.wthr .wx-main').innerHTML = quiet('Weather unavailable');
      return;
    }
    qs('.wthr').dataset.live = '1';
    const ic = wxIcon(wx.code);
    const stat = (icon, v, k) => `<div class="wx-stat">${svg(icon)}<div><div class="v">${v}</div><div class="k">${k}</div></div></div>`;
    const fc = (wx.forecast || []).slice(1, 4).map(   // today is already the big number; show the next three
      d => `<div class="fc"><span class="d">${dayName(d.date)}</span>` +
      `<svg class="icon" viewBox="0 0 24 24" style="color:${wxIcon(d.code).color}"><use href="#${wxIcon(d.code).id}"/></svg>` +
      `<div class="t"><span class="hi">${d.max}°</span><span class="lo">${d.min}°</span></div></div>`).join('');
    const aqi = aq ? aq.aqi : '–', aqcat = aq ? aq.category : '';
    qs('.wthr .wx-main').innerHTML = `
      <div class="wx-now">
        <div class="wx-cond"><svg class="icon" viewBox="0 0 24 24" style="color:${ic.color}"><use href="#${ic.id}"/></svg>
          <div class="wx-temp">${wx.temp}<span class="deg">°F</span></div></div>
        <div class="wx-desc">${wx.desc}</div>
        <div class="wx-feels">Feels like ${wx.feels}° · High ${wx.high}° / Low ${wx.low}°</div>
      </div>
      <div class="wx-fc">${fc}</div>`;
  }

  function renderNext(ne) {
    if (!ne) return;
    const e = ne.event;
    if (!e) { qs('#nu-when').textContent = ''; qs('.next .nu-title').textContent = 'Nothing scheduled';
      qs('.next .nu-meta').textContent = ''; qs('#nu-modes').innerHTML = ''; qs('#nu-eta').textContent = ''; return; }
    qs('#nu-when').textContent = e.when || '';
    qs('.next .nu-title').textContent = e.summary || '';
    qs('.next .nu-meta').textContent = /^\s*-?\d+[°.]/.test(e.location || '') ? '' : (e.location || '');   // raw coordinates are noise
    const mu = e.mins_until;
    qs('#nu-eta').textContent = mu == null ? '' : mu >= 60 ? `in ${Math.floor(mu / 60)}h ${mu % 60}m` : `in ${mu}m`;
    const modes = ne.modes || [];
    if (!modes.length) {
      qs('#nu-modes').innerHTML = `<div class="nu-meta" style="opacity:.6">${e.location ? 'no route found for this place' : 'no commute needed'}</div>`;
      return;
    }
    qs('#nu-modes').innerHTML = modes.map(m => {
      const cls = m.color === 'green' ? 'ok' : m.color === 'yellow' ? 'warn' : 'late';
      const icon = /train/i.test(m.mode) ? 'i-train' : /uber|car/i.test(m.mode) ? 'i-car' : /walk/i.test(m.mode) ? 'i-walk' : 'i-bike';
      const name = m.mode.replace(/[^A-Za-z -]/g, '').trim();
      const lk = cls === 'ok' ? 'comfortable' : cls === 'warn' ? 'leave soon' : 'leave now';
      return `<div class="mode ${cls}">${svg(icon).replace('class="icon"', 'class="icon mi"')}` +
        `<span class="mname">${name}</span><span class="mride">${m.mins} min ${m.key === 'walk' ? 'walk' : 'ride'}</span>` +
        `<span class="mleave"><span class="lv">leave ${m.leave_by}</span><span class="lk">${lk}</span></span></div>`;
    }).join('');
  }

  function renderL(lt) {
    if (!lt) return;
    const mins = lt.manhattan || [];
    qs('#l-next').textContent = mins[0] != null ? mins[0] : '–';
    qs('#l-rest').innerHTML = mins.length ? mins.slice(1, 4).map(m => `<span class="pill">${m}<small> min</small></span>`).join('')
      : '<span class="quiet">no trains listed</span>';
  }

  function renderFerry(fe) {
    const fn = (fe && fe.north_williamsburg) || {};
    const sched = fn.scheduled || [], lastDest = fn.last_dest || {};
    const pick = (d) => sched.filter(s => s.dest === d).slice(0, 2).map(s => s.time).join('  ·  ');
    const row = (arrow, dest, times, last) => times
      ? `<div style="display:flex;align-items:baseline;gap:12px;padding:4px 0">
           <span style="min-width:96px;color:var(--c-cyan);font-weight:700;font-size:16px">${arrow} ${dest}</span>
           <span style="font-family:'JetBrains Mono',monospace;font-size:19px;font-weight:600;font-variant-numeric:tabular-nums">${times}</span>
           ${last ? `<span style="margin-left:auto;font-family:'JetBrains Mono',monospace;font-size:11px;letter-spacing:0.06em;text-transform:uppercase;color:var(--ink-faint)">last <span style="font-size:14px;font-weight:700;color:var(--c-cyan)">${last}</span></span>` : ''}</div>`
      : '';
    if (!pick('Wall St') && !pick('E 34 St')) { qs('.ferr .fr-body').innerHTML = quiet('No more ferries today'); return; }
    qs('.ferr .fr-body').innerHTML =
      `<div style="display:flex;flex-direction:column;justify-content:center;flex:1">
         ${row('↓', 'Wall St', pick('Wall St'), lastDest['Wall St'])}
         ${row('↑', 'E 34 St', pick('E 34 St'), lastDest['E 34 St'])}
       </div>`;
  }

  function renderBike(cb) {
    const sts = (cb && cb.stations) || [];
    qs('.bike .head .sub').textContent = sts.length ? `${sts.length} stations` : '';
    if (!sts.length) { qs('.bike .cb-row').innerHTML = quiet('No station data'); return; }
    qs('.bike .cb-row').innerHTML = sts.map(s =>
      `<div class="cb-st"><div class="cb-name">${esc(s.name)}<small>${s.dist} mi</small></div>
        <div class="cb-counts">
          <div class="cb-c ${s.bikes <= 2 ? 'low' : ''}"><span class="n">${s.bikes}</span><span class="l">Bikes</span></div>
          <div class="cb-c ebk"><span class="n">${svg('i-bolt')}${s.ebikes}</span><span class="l">E-bikes</span></div>
          <div class="cb-c ${s.docks <= 5 ? 'low' : ''}"><span class="n">${s.docks}</span><span class="l">Docks</span></div>
        </div></div>`).join('');
  }

  function renderNitehawk(nh) {
    const films = ((nh && nh.films) || []).slice(0, 3);
    qs('.nite .rows').innerHTML = films.length ? films.map(f =>
      `<div class="row"><div class="title">${esc(f.title)}${f.rt != null ? `<span class="rt ${f.rt >= 60 ? 'fresh' : 'rotten'}" title="Rotten Tomatoes">${f.rt}%</span>` : ''}</div><div class="times">` +
      (f.showtimes || []).map(s => `<span${s.status === 'sold_out' ? ' style="opacity:.4;text-decoration:line-through"' : ''}>${esc(s.time)}</span>`).join('') +
      `</div></div>`).join('') : '<div class="row"><div class="title">No showtimes left today</div></div>';
  }

  function renderComedy(cm) {
    const rows = [];
    ((cm && cm.venues) || []).forEach(v => (v.shows || []).forEach(s => rows.push({ title: s.title, venue: v.venue, time: s.time })));
    qs('.cmdy .rows').innerHTML = rows.length ? rows.slice(0, 4).map(r =>
      `<div class="row"><div class="title">${esc(r.title)}<small>${esc(r.venue)}</small></div><div class="times"><span>${esc(r.time)}</span></div></div>`).join('')
      : '<div class="row"><div class="title">No shows tonight</div></div>';
  }

  const CAT = { game: '--c-blue', comedy: '--c-yellow', music: '--c-pink', theatre: '--c-violet', film: '--c-indigo', seasonal: '--c-green' };
  const STICKER = { game: '🏀', music: '🪩', comedy: '🎤', theatre: '🎭', film: '🎬', seasonal: '⛸️' };
  function renderWeek(wk) {
    const oneCol = grid.classList.contains('has-pk');       // beside the packages tile: one column, five rows in all
    const soon = ((wk && wk.announced) || []).slice(0, 2);
    const picks = ((wk && wk.picks) || []).slice(0, oneCol ? 5 - soon.length : undefined);
    qs('#wk-list').innerHTML = picks.length ? picks.map(p =>
      `<div class="wk${p.hot ? ' hot' : ''}" style="--cat:var(${CAT[p.category] || '--c-amber'})">` +
      (p.hot ? `<span class="wk-sticker" aria-hidden="true">${STICKER[p.category] || '⭐'}</span>` : '') +
      `<div class="wk-when"><b>${esc(p.day)}</b><span>${esc(p.time)}</span></div>` +
      `<div class="wk-body"><div class="wk-title">${esc(p.title)}</div><div class="wk-sub"><b>${esc(p.venue)}</b> · ${esc(p.why)}</div></div>` +
      `<div class="wk-side">${p.price_from != null ? `<span class="wk-price">$${esc(p.price_from)}+</span>` : ''}` +
      `${p.tag ? `<span class="wk-tag">${esc(p.tag)}</span>` : ''}</div></div>`).join('')
      : '<div class="wk-empty">No picks yet this week</div>';
    // specials announced further out ("coming up"): one quiet row at the bottom, picks keep the rest
    const ann = soon;
    const list = qs('#wk-list');
    list.style.gridTemplateRows = ann.length && !oneCol ? `repeat(${Math.max(1, Math.ceil(picks.length / 2))}, minmax(0,1fr)) auto` : '';
    list.insertAdjacentHTML('beforeend', ann.map(a =>
      `<div class="wk soon"><div class="wk-when"><b>${esc(a.day)}</b><span>${esc(a.time)}</span></div>` +
      `<div class="wk-body"><div class="wk-title">${esc(a.title)}</div><div class="wk-sub">${a.room ? `<b>${esc(a.room)}</b> · ` : ''}${esc(a.dates)}</div></div>` +
      `<div class="wk-side"><span class="wk-tag">${esc(a.tag || 'tickets')}</span></div></div>`).join(''));
  }

  /* ---------- packages (optional tile, see /packages) ---------- */
  const STALE_MIN = 90;      // the writer runs at least hourly; older than this is not "now"
  const pkCheck = (w) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#5BE39C"/><path d="M6.5 12.5l3.8 3.7 7.2-7.6" fill="none" stroke="#06301A" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const dayGap = (d) => Math.round((new Date(d).setHours(12, 0, 0, 0) - new Date().setHours(12, 0, 0, 0)) / 864e5);
  const pkDate = (d) => new Date(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '');
  const pkTime = (d) => {    // 4:16 PM · Thu 4:16 PM · Sun Dec 6
    const t = new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }), g = dayGap(d);
    return g === 0 ? t : g > -7 ? `${new Date(d).toLocaleDateString('en-US', { weekday: 'short' })} ${t}` : pkDate(d); };
  const pkAge = (d) => { const m = Math.max(1, Math.round((Date.now() - new Date(d)) / 6e4));
    return m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  const pkName = (p) => p.name || `${p.store || p.carrier || ''} package`.trim().replace(/^p/, 'P');
  const pkNum = (n) => `<div class="pk-n${n > 9 ? ' d2' : ''}">${n > 99 ? '99' : n}</div>`;
  const pkDue = (p) => { if (!p.due) return p.shipped ? `sent ${pkDate(p.shipped)}` : ''; const g = dayGap(p.due);
    return g === 0 ? 'due today' : g === 1 ? 'due tomorrow' : `due ${pkDate(p.due)}`; };
  function pkNames(list) {   // unnamed ones are counted together: "2 Amazon packages"
    const seen = new Map();
    list.forEach(p => { const k = pkName(p); seen.set(k, (seen.get(k) || 0) + 1); });
    return [...seen].map(([k, n]) => ({ n, t: n === 1 ? k : seen.size === 1 && k.endsWith('ackage') ? `${k}s` : k.endsWith('ackage') ? `${n} ${k}s` : `${k} ×${n}` }));
  }
  function renderPackages(pk) {
    const on = !!(pk && Array.isArray(pk.waiting));
    if (on) pkDraw(pk);
    if (on && !qs('#pk-fonts')) document.head.insertAdjacentHTML('beforeend', '<link id="pk-fonts" rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Sora:wght@600;700&display=swap">');
    grid.classList.toggle('has-pk', on);
  }
  function pkDraw(pk) {
    const { waiting, mail_room: room, late } = pk;
    const stale = (s) => !s || !s.ok || !s.checked || Date.now() - new Date(s.checked) > STALE_MIN * 6e4;
    const deskOld = stale(pk.desk), seen = pk.desk && pk.desk.checked;
    const way = [...pk.on_way].sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));     // next to arrive first
    const worst = [...late].sort((a, b) => b.days_late - a.days_late);
    const box = pk.mailbox || [];      // the carrier put it in your own mailbox: the desk never sees it
    const cells = box.length + way.length + late.length;
    const hm = seen ? pkTime(seen).replace(/ ([AP])M$/, (_, c) => c.toLowerCase()) : '';
    const out = [`<div class="head"><span class="dot"></span><span class="lbl">Packages</span><span class="sub${deskOld ? ' old' : ''}">` +
      `${!deskOld ? `front desk list · ${hm}` : seen ? `desk not reachable · list from ${pkAge(seen)}` : 'desk not reachable'}</span></div>`];

    if (waiting.length) {
      const names = pkNames(waiting), first = names[0].t, n = waiting.length, rest = names.slice(1), p = waiting[0];
      const size = first.length > 26 ? ' l' : first.length > 14 ? ' m' : '';
      const from = p.name && (p.store || p.carrier);
      const sub = n === 1 ? `${from ? `${esc(from)} · here` : 'Here'} since ${pkTime(p.since)}`
        : `${rest.length ? `<span class="pk-two">+ ${esc(rest.slice(0, 2).map(x => x.t).join(', '))}${rest.length > 2 ? ` and ${rest.slice(2).reduce((a, x) => a + x.n, 0)} more` : ''}</span>` : ''}Oldest here since ${pkTime(p.since)}`;
      out.push(`<div class="pk pk-desk${!room.length ? ' tall' : stale(pk.mail) ? ' tight' : ''}">${pkNum(n)}<div class="pk-txt"><div class="pk-lbl">At the front desk · collect</div>` +
        `<div class="pk-name pk-two${size}">${esc(first)}</div><div class="pk-sub${rest.length || sub.length > 45 ? ' long' : ''}">${sub}</div></div></div>`);
    } else if (deskOld) {    // an old or missing list never reads as "nothing there"
      out.push(`<div class="pk pk-down${room.length || cells ? '' : ' all'}">Front desk not reachable<small>${seen ? `Nothing was waiting ${pkAge(seen)}` : 'No list yet'}</small></div>`);
    } else if (!room.length && !cells) {
      out.push(`<div class="pk pk-ok all">${pkCheck(72)}Nothing at the front desk<small>No packages on the way</small></div>`);
    } else out.push(`<div class="pk pk-ok">${pkCheck(28)}Nothing at the front desk</div>`);

    if (room.length) {
      const big = !waiting.length, t = room.map(p => p.delivered).filter(Boolean).sort((a, b) => new Date(a) - new Date(b)).map(pkTime);
      const last = t[t.length - 1];
      out.push(`<div class="pk pk-room${big ? ' tall' : ''}">${pkNum(room.length)}<div class="pk-txt"><div class="pk-lbl">Mail room · desk hasn't logged ${room.length > 1 ? 'them' : 'it'}</div>` +
        `<div class="pk-name ${big ? 'pk-two' : 'pk-one'}">${esc(pkNames(room).map(x => x.t).join(' · '))}</div>` +
        `${t.length ? `<div class="pk-sub">Delivered ${t[0] === last ? last : `${t[0]} to ${last}`}</div>` : ''}</div></div>`);
    }

    if (cells) {
      const tall = !waiting.length && !room.length, days = (n) => `${n} day${n === 1 ? '' : 's'}`;
      const cell = (cls, lbl, name, sub) => `<div class="pk pk-cell${cls}"><div class="pk-lbl">${lbl}</div><div class="pk-name pk-two">${esc(name)}</div><div class="pk-sub pk-one">${esc(sub)}</div></div>`;
      const lateOne = (p) => cell(' late', `Late · ${days(p.days_late)}`, pkName(p), `Was due ${pkDate(p.due)}`);
      const boxCell = (p, more) => cell(' box', 'In your mailbox', pkName(p), more ? `+ ${more} more` : [p.carrier || p.store, p.delivered && pkTime(p.delivered)].filter(Boolean).join(' · '));
      let h;
      if (cells <= 3) {
        h = box.map(p => boxCell(p)).join('') + way.map(p => cell('', 'On the way', pkName(p), [p.carrier || p.store, pkDue(p)].filter(Boolean).join(' · '))).join('') + worst.map(lateOne).join('');
      } else {               // more than fit: the count and the most urgent
        const fit = tall ? 5 : 3, show = way.slice(0, way.length > fit ? fit - 1 : fit);
        h = (box.length ? boxCell(box[0], box.length - 1) : '') + (way.length ? `<div class="pk pk-cell sum">${pkNum(way.length)}<div class="pk-txt"><div class="pk-lbl">On the way</div>` +
          show.map(p => `<div class="pk-item"><span class="pk-one">${esc(pkName(p))}</span><small>${esc(pkDue(p))}</small></div>`).join('') +
          `${way.length > show.length ? `<div class="pk-item">+ ${way.length - show.length} more</div>` : ''}</div></div>` : '');
        if (worst.length === 1) h += lateOne(worst[0]);
        else if (worst.length) h += cell(' late', `${worst.length} late`, pkName(worst[0]), `${days(worst[0].days_late)} · + ${worst.length - 1} more`);
      }
      out.push(`<div class="pk-cells${tall ? ' tall' : ''}">${h}</div>`);
    }
    if (stale(pk.mail)) out.push(`<div class="pk-note">Order emails ${pk.mail && pk.mail.checked ? `last read ${pkAge(pk.mail.checked)}` : 'not read yet'}</div>`);
    qs('#pack').innerHTML = out.join('');
  }

  /* ---------- fetch loop ---------- */
  let BUILD = null;   // version of the page files this tab loaded
  async function refresh() {
    try {
      const d = await (await fetch('/all', { cache: 'no-store' })).json();
      if (d.build) { if (BUILD && d.build !== BUILD) { location.reload(); return; } BUILD = d.build; }
      const safe = (fn, ...a) => { try { fn(...a); } catch (e) { console.warn(fn.name + ' failed', e); } };   // one bad tile must not freeze the rest
      safe(renderWeather, d.weather, d.airquality);
      safe(renderNext, d.nextevent);
      safe(renderL, d.ltrain);
      safe(renderFerry, d.ferry);
      safe(renderBike, d.citibike);
      safe(renderNitehawk, d.nitehawk);
      safe(renderComedy, d.comedy);
      safe(renderPackages, d.packages);     // before the week list: it decides that list's layout
      safe(renderWeek, d.picks);
    } catch (e) { console.warn('refresh failed', e); }
  }
  refresh();
  setInterval(refresh, 60000);

  /* ---------- Esc closes the window, only when the Vicinae launcher opened us (?kiosk=1) ---------- */
  // Kiosk Chrome ignores Esc/F11. window.close() is allowed here because the kiosk window
  // has a single history entry; a normal browser tab without ?kiosk=1 is left alone.
  if (new URLSearchParams(location.search).has('kiosk')) {
    addEventListener('keydown', (e) => { if (e.key === 'Escape') window.close(); });
  }
})();
