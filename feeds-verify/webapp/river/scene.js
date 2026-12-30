/* The river window: the picture. The view west over the East River to Manhattan, drawn as SVG strings.
   sky()  : sky, clouds, stars, far shore, water. Heavy (cloud filters), so it is redrawn only when the light or weather changes.
   fore() : boats, pier, lamps, rail, bikes, parcels, the quay. Cheap, redrawn when a boat moves.
   fall() : snow or rain as tiled layers moved by CSS transforms only (the compositor does the work, no script per frame). */
(function (root) {
  const W = 3072, H = 1728, HZ = 884, QY = 1112, PIER = 1536;

  function rng(seed) { let a = seed >>> 0; const f = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    f.u = (lo, hi) => lo + (hi - lo) * f(); f.i = (lo, hi) => Math.floor(f.u(lo, hi + 1)); f.pick = (arr) => arr[Math.floor(f() * arr.length)]; return f; }
  const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
  const lerp = (a, b, t) => a + (b - a) * t;

  /* colour keyframes along `light`: 0 night, .45 deep twilight, .7 pale twilight, 1 day */
  const AT = [0, 0.45, 0.7, 1];
  const KEYS = {
    river: {
      clear: [
        { sky: ['#04060f', '#0a1024', '#15203c', '#2a3350'], hi: '#3a4566', lo: '#05070f', far: '#141a2c', near: '#090b14', riv: ['#1a2238', '#0e121f'] },
        { sky: ['#141a38', '#2e2c52', '#7a4f66', '#e09a6c'], hi: '#e8a07a', lo: '#1a1c36', far: '#3a3050', near: '#17152a', riv: ['#7a5a68', '#2a2740'] },
        { sky: ['#6f8fc0', '#a5b0d0', '#ecc4a8', '#fbe3b8'], hi: '#fff0dc', lo: '#7f88ad', far: '#8f93b0', near: '#5a607e', riv: ['#c9b2a8', '#6f7896'] },
        { sky: ['#3f79b8', '#6b9fd0', '#a9c8e2', '#dfe6e6'], hi: '#ffffff', lo: '#8fa9c4', far: '#8fa3b8', near: '#5c6f84', riv: ['#8fb0cc', '#4f6f8e'] }],
      overcast: [
        { sky: ['#070a14', '#10121f', '#211b2a', '#3d2932'], hi: '#6e4a4a', lo: '#05070f', far: '#1a1722', near: '#0b0c14', riv: ['#2a2029', '#16141d'] },
        { sky: ['#1c1e2c', '#33303f', '#5b4a52', '#8f6a5e'], hi: '#a07a6c', lo: '#14151f', far: '#2e2a36', near: '#15141d', riv: ['#54464c', '#25232d'] },
        { sky: ['#6c7582', '#8a909b', '#b0a9a8', '#cdbfb4'], hi: '#e0d8d2', lo: '#5c6570', far: '#858c96', near: '#59616c', riv: ['#8f9197', '#5a626c'] },
        { sky: ['#77828f', '#8e98a4', '#aab1b9', '#c2c6ca'], hi: '#d9dcde', lo: '#636d79', far: '#8d96a0', near: '#5f6975', riv: ['#8c959d', '#5d6771'] }],
    },
    /* Poster's colours: flat navy nights with mustard windows, pale blue-grey days with slate towers and a blue river */
    poster: {
      clear: [
        { sky: ['#141a2e', '#171e36', '#1b2440', '#222d4d'], hi: '#2b3658', lo: '#10152a', far: '#232c49', near: '#0f1424', riv: ['#1c2a47', '#141d33'] },
        { sky: ['#1f2647', '#3b3560', '#8a5a66', '#e6a25e'], hi: '#f0b47a', lo: '#1b2040', far: '#3f3a5c', near: '#191a33', riv: ['#6d5870', '#27294a'] },
        { sky: ['#8fb0d0', '#b5c6da', '#ecd2b4', '#f8e6c0'], hi: '#fff4dd', lo: '#8fa3be', far: '#8f9fb8', near: '#55688a', riv: ['#a9b9c9', '#52708f'] },
        { sky: ['#9cc0de', '#b4d0e6', '#cfe0ec', '#e4edf1'], hi: '#ffffff', lo: '#9db5cb', far: '#8ea3b8', near: '#5b7390', riv: ['#5d86ab', '#3d6388'] }],
      overcast: [
        { sky: ['#151a2c', '#1a2036', '#20273f', '#293049'], hi: '#343c58', lo: '#10142a', far: '#252d47', near: '#0f1424', riv: ['#1d2944', '#141c31'] },
        { sky: ['#222840', '#34364e', '#5a4e5c', '#94705e'], hi: '#a88670', lo: '#191d33', far: '#353650', near: '#181a30', riv: ['#544e62', '#262944'] },
        { sky: ['#9aa9b8', '#aebbc7', '#c8ccd0', '#dcd6cc'], hi: '#eef0f0', lo: '#8292a3', far: '#8998aa', near: '#566a84', riv: ['#8fa3b5', '#4f6a86'] },
        { sky: ['#a9bccb', '#b9c9d6', '#c9d6df', '#d8e1e6'], hi: '#f4f6f5', lo: '#93a7b9', far: '#8ea0b3', near: '#5a718c', riv: ['#6c8ca8', '#456886'] }],
    },
  };
  function keyed(list, light, fn) {
    let i = 0; while (i < AT.length - 2 && light > AT[i + 1]) i++;
    const t = Math.max(0, Math.min(1, (light - AT[i]) / (AT[i + 1] - AT[i])));
    return fn(list[i], list[i + 1], t);
  }
  /* every colour the picture and the type need for one sky state (see words.js sky()) */
  function palette(s, theme) {
    const set = KEYS[theme] || KEYS.river, L = s.light;
    const blend = (list) => keyed(list, L, (a, b, t) => ({ sky: a.sky.map((c, i) => mix(c, b.sky[i], t)), hi: mix(a.hi, b.hi, t), lo: mix(a.lo, b.lo, t),
      far: mix(a.far, b.far, t), near: mix(a.near, b.near, t), riv: a.riv.map((c, i) => mix(c, b.riv[i], t)) }));
    const c = blend(set.clear), o = blend(set.overcast), k = s.cloud >= 1 ? 1 : s.cloud * 0.35;
    const p = { sky: c.sky.map((x, i) => mix(x, o.sky[i], k)), hi: mix(c.hi, o.hi, k), lo: mix(c.lo, o.lo, k), far: mix(c.far, o.far, k), near: mix(c.near, o.near, k),
      riv: c.riv.map((x, i) => mix(x, o.riv[i], k)) };
    if (s.phase === 'dawn' && s.cloud < 1) { p.sky[2] = mix(p.sky[2], '#b9a3c4', 0.55); p.sky[3] = mix(p.sky[3], '#f0c9c4', 0.6); p.hi = mix(p.hi, '#f4d3d8', 0.5); p.riv[0] = mix(p.riv[0], '#a99ab8', 0.5); }   // the sun comes up behind us: the west is pink, not orange
    if (s.kind === 'rain') { const d = L > 0.5 ? '#2a3038' : '#05060a', a = 0.22; p.sky = p.sky.map((x) => mix(x, d, a)); p.riv = p.riv.map((x) => mix(x, d, a)); p.far = mix(p.far, d, a); }
    if (s.kind === 'fog') { const g = mix('#16181e', '#b9bcbf', L), a = 0.62; p.sky = p.sky.map((x) => mix(x, g, a)); p.riv = p.riv.map((x) => mix(x, g, a * 0.8)); p.far = mix(p.far, g, 0.8); p.near = mix(p.near, g, 0.45); }
    const day = L >= 0.6, night = 1 - Math.min(1, L / 0.5), twi = L > 0.25 && L < 0.85;   // twilight: the sky is neither dark nor light, so the type gets a stronger halo            // night: 1 in the dark, 0 from half light on
    return Object.assign(p, { day, night, light: L, kind: s.kind, theme: KEYS[theme] ? theme : 'river',
      farO: s.kind === 'snow' ? 0.6 : s.kind === 'fog' ? 0.5 : 1, nearO: s.kind === 'snow' ? 0.8 : s.kind === 'fog' ? 0.7 : 1,
      quay: mix('#06070c', '#161b22', L), quay2: mix('#0b0d14', '#1d232c', L), rail: mix('#040508', '#12161c', L),
      win: theme === 'poster' ? '#f0b04a' : '#f3c877', winO: 0.75 * night, refl: lerp(0.10, 0.55, night),
      ink: day ? '#0d1218' : '#e9dfcd', dim: day ? '#27303a' : twi ? '#d6ccba' : '#aaa091', faint: day ? '#3c4651' : '#7d766c', twi,
      shadow: day ? (twi ? 'rgba(255,250,240,.75)' : 'rgba(255,255,255,.4)') : twi ? 'rgba(12,10,26,.9)' : 'rgba(0,0,0,.6)', rule: day ? 'rgba(13,18,24,.22)' : 'rgba(233,223,205,.16)',
      plate: day ? 'rgba(190,196,202,.82)' : 'rgba(14,15,26,.72)', halo: day ? '#ffffff' : '#d9c7b0', haloO: day ? 0.55 : 0.2 },
      theme !== 'poster' ? {} : { quay: mix('#0d111f', '#161c2c', L), quay2: mix('#121729', '#1d2436', L), rail: mix('#080b16', '#141a28', L),
        ink: day ? '#1b2530' : '#e0d3b8', dim: day ? '#3a4856' : twi ? '#d2c8b4' : '#a79f90', faint: day ? '#56636f' : '#7b7568', haloO: day ? 0.45 : 0.12 });
  }

  /* ---------- the far shore: Manhattan from the Williamsburg waterfront ---------- */
  function skyline(P) {
    const R = rng(5), far = [], near = [], wins = [], s = [];
    const env = (x) => x < 150 ? 26 : x < 700 ? 32 + 8 * Math.sin(x / 50) : x < 1350 ? 30 + 10 * Math.sin(x / 70) + 30 * Math.exp(-(((x - 1010) / 110) ** 2))
      : x < 2060 ? 30 + 22 * (x - 1350) / 710 : 105 + 70 * Math.exp(-(((x - 2500) / 330) ** 2));
    for (let x = -10; x < W + 10;) { const w = R.i(26, 64); far.push([x, w, env(x) * R.u(0.55, 1.25)]); x += w - R.i(0, 8); }
    for (let x = -10; x < W + 10;) { const w = R.i(34, 86), h = env(x) * R.u(0.3, 0.8); near.push([x, w, h]);
      for (let n = Math.floor(w * h / 420); n > 0; n--) wins.push([x + R.u(4, w - 6), HZ - R.u(4, Math.max(5, h - 5)), R.pick([2, 2, 3]), R.u(0.25, 1)]);
      x += w - R.i(0, 6); }
    const box = ([x, w, h]) => `<rect x="${x.toFixed(0)}" y="${(HZ - h).toFixed(0)}" width="${w}" height="${(h + 2).toFixed(0)}"/>`;
    s.push(`<g fill="${P.far}" opacity="${P.farO}">${far.map(box).join('')}`);
    s.push(`<path d="M996 ${HZ} L1000 ${HZ - 78} L1008 ${HZ - 92} L1010 ${HZ - 112} L1012 ${HZ - 92} L1020 ${HZ - 78} L1024 ${HZ}Z"/>`);            // One World Trade, far south
    [1236, 1262, 1288].forEach((cx) => s.push(`<rect x="${cx}" y="${HZ - 112}" width="9" height="112"/>`));                                      // Con Ed stacks at 14 St
    s.push(`<rect x="1220" y="${HZ - 52}" width="96" height="52"/><rect x="2872" y="${HZ - 262}" width="20" height="262"/>`);
    s.push(`<path d="M2580 ${HZ} L2586 ${HZ - 190} L2600 ${HZ - 262} L2604 ${HZ - 286} L2608 ${HZ - 262} L2622 ${HZ - 190} L2628 ${HZ}Z"/></g>`);
    const e = 2330, c = 2690;
    s.push(`<g fill="${P.near}" opacity="${P.nearO}">${near.map(box).join('')}`);
    s.push(`<path d="M${e - 40} ${HZ} V${HZ - 150} H${e - 30} V${HZ - 205} H${e - 22} V${HZ - 232} H${e - 13} V${HZ - 252} H${e - 6} V${HZ - 268} H${e - 2} V${HZ - 306} H${e + 2} V${HZ - 268} H${e + 6} V${HZ - 252} H${e + 13} V${HZ - 232} H${e + 22} V${HZ - 205} H${e + 30} V${HZ - 150} H${e + 40} V${HZ}Z"/>`);
    s.push(`<path d="M${c - 24} ${HZ} V${HZ - 165} L${c - 18} ${HZ - 186} L${c - 11} ${HZ - 206} L${c - 5} ${HZ - 226} L${c - 1} ${HZ - 262} L${c + 1} ${HZ - 262} L${c + 5} ${HZ - 226} L${c + 11} ${HZ - 206} L${c + 18} ${HZ - 186} L${c + 24} ${HZ - 165} V${HZ}Z"/>`);
    s.push(`<rect x="2772" y="${HZ - 124}" width="58" height="124"/></g>`);
    if (P.winO > 0.02) {
      s.push(`<g fill="${P.win}">${wins.map(([x, y, w, o]) => `<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${w}" height="${w}" opacity="${(o * P.winO).toFixed(2)}"/>`).join('')}`);
      for (let dy = 160; dy < 250; dy += 12) s.push(`<rect x="${e - 18}" y="${HZ - dy}" width="36" height="2" opacity="${(0.37 * P.winO).toFixed(2)}"/>`);
      s.push(`<rect x="${e - 1.5}" y="${HZ - 304}" width="3" height="34" opacity="${P.winO}"/><path d="M${c - 9} ${HZ - 204} L${c} ${HZ - 256} L${c + 9} ${HZ - 204}Z" opacity="${(0.45 * P.winO).toFixed(2)}"/>`);
      s.push(`<circle cx="1010" cy="${HZ - 111}" r="2.5" fill="#ff5a4a" opacity="${P.winO}"/></g>`);
    }
    s.push(`<g stroke="${P.near}" fill="none" opacity="${P.nearO}"><path d="M-20 ${HZ - 50} L620 ${HZ - 34}" stroke-width="8"/>` +                  // Williamsburg Bridge, off to the south
      `<path d="M-20 ${HZ - 96} Q-10 ${HZ - 60} 66 ${HZ - 104} Q150 ${HZ - 34} 640 ${HZ - 32}" stroke-width="3"/><path d="M58 ${HZ} V${HZ - 108} M74 ${HZ} V${HZ - 108}" stroke-width="7"/></g>`);
    return s.join('');
  }

  function sky(s, theme) {
    const P = palette(s, theme), R = rng(77), flat = P.theme === 'poster';
    const amt = s.cloud >= 1 ? [2.2, -0.72] : s.cloud > 0 ? [1.8, -0.8] : [1.5, -0.95];           // how much of the noise becomes cloud
    const stars = P.night > 0.4 && s.cloud < 1 ? Array.from({ length: 170 }, () => `<circle cx="${R.u(0, W).toFixed(0)}" cy="${(R() * R() * 700).toFixed(0)}" r="${R.pick([1.2, 1.5, 1.5, 2, 2.6])}" opacity="${(R.u(0.25, 0.9) * P.night).toFixed(2)}"/>`).join('') : '';
    const refl = Array.from({ length: 90 }, () => `<rect x="${R.u(0, W).toFixed(0)}" y="${HZ + 2}" width="${R.u(6, 26).toFixed(0)}" height="${R.u(40, 170).toFixed(0)}" opacity="${R.u(0.15, 0.6).toFixed(2)}"/>`).join('');
    const ripples = Array.from({ length: 120 }, () => `<path d="M${R.u(0, W).toFixed(0)} ${R.u(HZ + 14, QY - 30).toFixed(0)} h${R.u(30, 150).toFixed(0)}"/>`).join('');
    const reflC = P.night > 0.3 ? P.win : mix(P.near, '#20262e', 0.4);
    const warm = s.phase === 'dawn' || s.phase === 'dusk';
    return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true"><defs>
<linearGradient id="gsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${P.sky[0]}"/><stop offset=".42" stop-color="${P.sky[1]}"/><stop offset=".78" stop-color="${P.sky[2]}"/><stop offset="1" stop-color="${P.sky[3]}"/></linearGradient>
<linearGradient id="griv" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${P.riv[0]}"/><stop offset="1" stop-color="${P.riv[1]}"/></linearGradient>
<radialGradient id="gglow" cx=".78" cy="1" r=".75" gradientTransform="scale(1 .55) translate(0 .8)"><stop offset="0" stop-color="${warm ? '#ffb070' : '#b0694a'}" stop-opacity=".55"/><stop offset="1" stop-color="#b0694a" stop-opacity="0"/></radialGradient>
<linearGradient id="gfog" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${P.sky[2]}" stop-opacity="0"/><stop offset=".55" stop-color="${P.sky[3]}" stop-opacity=".9"/><stop offset="1" stop-color="${P.sky[3]}" stop-opacity=".55"/></linearGradient>
<filter id="fb14" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="10 22"/></filter>
<filter id="fcl1" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="0.0011 0.0042" numOctaves="5" seed="11"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  ${amt[0]} 0 0 0 ${amt[1]}"/></filter>
<filter id="fcl2" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="0.0018 0.0075" numOctaves="4" seed="4"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  ${amt[0]} 0 0 0 ${amt[1] - 0.08}"/></filter>
<linearGradient id="gmLo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000"/><stop offset=".45" stop-color="#555"/><stop offset="1" stop-color="#fff"/></linearGradient>
<linearGradient id="gmHi" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".7" stop-color="#333"/><stop offset="1" stop-color="#000"/></linearGradient>
<mask id="mLo"><rect width="${W}" height="${HZ}" fill="url(#gmLo)"/></mask><mask id="mHi"><rect width="${W}" height="${HZ}" fill="url(#gmHi)"/></mask>
<mask id="mc1"><rect width="${W}" height="${HZ}" filter="url(#fcl1)"/></mask><mask id="mc2"><rect width="${W}" height="${HZ}" filter="url(#fcl2)"/></mask>
</defs>
<rect width="${W}" height="${HZ + 2}" fill="url(#gsky)"/>
${P.night > 0.05 && !flat ? `<rect width="${W}" height="${HZ}" fill="url(#gglow)" opacity="${(P.night * (s.cloud >= 1 ? 1 : 0.45)).toFixed(2)}"/>` : ''}
<g fill="#fff">${stars}</g>
<g mask="url(#mHi)"><rect width="${W}" height="${HZ}" fill="${P.lo}" mask="url(#mc1)" opacity="${(flat ? 0.5 : lerp(0.6, 0.9, P.night)).toFixed(2)}"/></g>
<g mask="url(#mLo)"><rect width="${W}" height="${HZ}" fill="${P.hi}" mask="url(#mc2)" opacity="${flat ? 0.55 : 0.8}"/></g>
${skyline(P)}
<rect y="${HZ}" width="${W}" height="${QY - HZ + 40}" fill="url(#griv)"/>
<g filter="url(#fb14)" opacity="${P.refl.toFixed(2)}" fill="${reflC}">${refl}<rect x="2290" y="${HZ}" width="80" height="210" opacity=".5"/></g>
<g stroke="${P.day ? '#ffffff' : '#8d7f86'}" stroke-width="1.5" opacity="${P.day ? 0.28 : 0.16}">${ripples}</g>
${s.kind === 'fog' ? `<rect y="${HZ - 420}" width="${W}" height="${QY - HZ + 440}" fill="url(#gfog)"/>` : ''}
</svg>`;
  }

  /* ---------- the near things ---------- */
  function boat(P, x, y, flip, asleep) {
    const hull = P.day ? P.near : '#05060a', cab = P.day ? '#e9edf0' : mix('#2c2b38', '#e9edf0', P.light), wo = P.night * (asleep ? 0.35 : 0.95);
    let w = ''; for (let i = 0; i < 7; i++) w += `<rect x="${-44 + i * 13}" y="-27" width="8" height="6" fill="${P.night > 0.3 ? P.win : '#39424d'}" opacity="${P.night > 0.3 ? wo.toFixed(2) : 0.8}"/>`;
    const wake = asleep ? '' : `<path d="M-78 2 q-40 3 -120 1" stroke="${P.day ? '#dfe5ea' : '#6b6470'}" stroke-width="2.5" fill="none" opacity=".6"/>`;
    return `<g transform="translate(${x.toFixed(0)} ${y})${flip ? ' scale(-1 1)' : ''}">${wake}<path d="M-76 0 L-70 -14 H58 L80 -4 L70 4 H-70Z" fill="${hull}"/>` +
      `<path d="M-56 -14 V-34 H36 L50 -14Z" fill="${cab}"/><path d="M-40 -34 V-44 H14 L22 -34Z" fill="${cab}"/>${w}<rect x="-18" y="-56" width="2" height="12" fill="${hull}"/>` +
      `<circle cx="-17" cy="-58" r="2.6" fill="#ff5a4a" opacity="${(0.9 * P.night).toFixed(2)}"/></g>`;
  }
  const bikeShape = (x, c) => `<g transform="translate(${x} ${QY})" stroke="${c}" stroke-width="3" fill="none" stroke-linecap="round"><circle cx="-17" cy="-13" r="13"/><circle cx="19" cy="-13" r="13"/>` +
    `<path d="M-17 -13 L-6 -34 L13 -34 L19 -13 M-6 -34 L3 -13 L13 -34 M-10 -38 h9 M13 -34 l-3 -8 h8"/></g>`;
  const parcel = (x, P) => `<g transform="translate(${x} ${QY})"><rect x="-30" y="-46" width="60" height="46" fill="${P.day ? '#b98647' : '#c9995c'}"/><rect x="-5" y="-46" width="10" height="46" fill="#8d6433"/>` +
    `<rect x="-30" y="-46" width="60" height="5" fill="#dcb47c" opacity=".7"/></g>`;
  function lamp(x, P) {
    const g = P.night > 0.05 ? `<g opacity="${P.night.toFixed(2)}"><circle cx="${x}" cy="${QY - 186}" r="150" fill="url(#glamp)"/><ellipse cx="${x}" cy="${QY + 6}" rx="330" ry="46" fill="url(#gpool)"/></g>` : '';
    return `${g}<rect x="${x - 3}" y="${QY - 180}" width="6" height="186" fill="${P.rail}"/><path d="M${x - 17} ${QY - 180} h34 l-7 -15 h-20Z" fill="${P.rail}"/>` +
      `<rect x="${x - 11}" y="${QY - 180}" width="22" height="5" fill="${mix('#cfd4d8', '#ffd99a', P.night)}"/>`;
  }
  /* o: { boats: [{ dest:'Wall St'|'E 34 St', mins, asleep }], parcels: n, bikes: n (0..5 drawn), quayTop: y } */
  function fore(s, theme, o) {
    const P = palette(s, theme), R = rng(9), parts = [];
    (o.boats || []).forEach((b) => {
      const south = b.dest === 'Wall St';                              // to Wall St the boat comes down from the north (right) and leaves to the left
      if (b.asleep) parts.push(boat(P, PIER + (south ? -120 : 124), QY - 46, south, true));
      else if (b.mins != null && b.mins <= 24) parts.push(boat(P, PIER + (south ? 1 : -1) * (140 + Math.max(0, b.mins) * (o.lane || 52)), HZ + (south ? 86 : 64) + Math.max(0, 12 - b.mins) * 3, south, false));
    });
    let posts = ''; for (let x = 20; x < W; x += 118) if (Math.abs(x - PIER) > 110) posts += `<rect x="${x}" y="${QY - 34}" width="4" height="38"/>`;
    let cap = ''; if (s.kind === 'snow') { cap = `<path d="M0 ${QY + 3} `; for (let x = 0; x < W + 40; x += 36) cap += `L${x} ${(QY - R.u(3, 9)).toFixed(0)} `; cap += `L${W} ${QY + 3}Z" fill="#f3f5f6"/>`; }
    const n = Math.min(o.parcels || 0, 6), nb = o.bikes == null ? 5 : Math.min(5, o.bikes);
    return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true"><defs>
<radialGradient id="glamp"><stop offset="0" stop-color="#ffcf8a" stop-opacity=".42"/><stop offset=".25" stop-color="#ffb866" stop-opacity=".12"/><stop offset="1" stop-color="#ffb866" stop-opacity="0"/></radialGradient>
<radialGradient id="gpool"><stop offset="0" stop-color="#ffbf73" stop-opacity=".13"/><stop offset="1" stop-color="#ffbf73" stop-opacity="0"/></radialGradient>
<linearGradient id="gquay" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${P.quay2}"/><stop offset=".25" stop-color="${P.quay}"/><stop offset="1" stop-color="${P.quay}"/></linearGradient></defs>
${parts.join('')}
<g fill="${P.rail}"><path d="M${PIER - 70} ${QY + 4} V${QY - 34} H${PIER + 70} V${QY + 4}Z"/><path d="M${PIER - 92} ${QY - 34} h184 l-14 -16 h-156Z"/></g>
${P.night > 0.3 ? `<rect x="${PIER - 52}" y="${QY - 28}" width="104" height="7" fill="${P.win}" opacity="${(0.55 * P.night).toFixed(2)}"/>` : s.kind === 'snow' ? `<path d="M${PIER - 92} ${QY - 39} h184 l-14 -16 h-156Z" fill="#f2f4f5"/>` : ''}
${[40, 1010, 2290, 3014].map((x) => lamp(x, P)).join('')}
<g fill="${P.rail}">${posts}<rect x="0" y="${QY - 36}" width="${PIER - 92}" height="4"/><rect x="${PIER + 92}" y="${QY - 36}" width="${W}" height="4"/></g>
${[700, 762, 824, 886, 948].slice(0, nb).map((x) => bikeShape(x, P.day ? P.rail : '#05060a')).join('')}
${Array.from({ length: n }, (_, i) => parcel(152 + i * 70, P)).join('')}
<rect y="${o.quayTop || QY}" width="${W}" height="${H - (o.quayTop || QY)}" fill="url(#gquay)"/>${cap}
</svg>`;
  }

  /* ---------- what falls ---------- */
  function tile(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); return c.toDataURL('image/png'); }
  let fallKey = '';
  function fall(el, s, fps) {
    const key = s.falls ? `${s.falls}-${s.heavy}-${s.light >= 0.6}-${fps}` : '';
    if (key === fallKey) return; fallKey = key;
    el.innerHTML = ''; if (!s.falls) { clearInterval(fallTimer); return; }
    const R = rng(21), day = s.light >= 0.6, layers = [];
    if (s.falls === 'snow') {
      const flakes = (n, sizes, a0, a1, soft) => (g) => { for (let i = 0; i < n; i++) { const r = R.pick(sizes); g.globalAlpha = R.u(a0, a1); g.fillStyle = '#fff';
        if (soft) { g.shadowColor = '#fff'; g.shadowBlur = 6; } g.beginPath(); g.arc(R.u(r, g.canvas.width - r), R.u(r, g.canvas.height - r), r, 0, 7); g.fill(); } };
      const k = 0.5 + s.heavy * 0.5;
      layers.push([768, 768, flakes(Math.round(70 * k), [1.6, 2, 2, 2.6], 0.4, 0.9), 0, 31]);        // small and slow, straight down
      layers.push([512, 1024, flakes(Math.round(46 * k), [2, 2.6, 3.2, 4.2], 0.5, 0.95), -512, 19]);  // nearer, blown south
      layers.push([1024, 1024, flakes(Math.round(7 * k), [7, 9, 11], 0.18, 0.34, true), -1024, 11]);  // a few big soft ones close to the glass
    } else {
      const streaks = (n, len, a) => (g) => { g.strokeStyle = day ? '#e6edf4' : '#cfd8e3'; g.lineWidth = 1.6; g.lineCap = 'round';
        for (let i = 0; i < n; i++) { const x = R.u(10, g.canvas.width), y = R.u(0, g.canvas.height - len); g.globalAlpha = R.u(a * 0.5, a); g.beginPath(); g.moveTo(x, y); g.lineTo(x - len * 0.25, y + len); g.stroke(); } };
      const k = 0.45 + s.heavy * 0.55;
      layers.push([512, 1024, streaks(Math.round(60 * k), 30, 0.5), -256, 1.15]);
      layers.push([512, 1024, streaks(Math.round(34 * k), 44, 0.6), -256, 0.8]);
    }
    const moving = [];
    layers.forEach(([w, h, draw, dx, secs], i) => {
      const d = document.createElement('div');
      d.style.cssText = `position:absolute;left:0;top:${-h}px;width:${W - dx}px;height:${QY + h}px;background:url(${tile(w, h, draw)}) 0 0/${w}px ${h}px;will-change:transform;`;
      if (!(fps > 0)) {                                                 // every frame, by the compositor: smoothest, and on a software renderer a whole core
        d.style.animation = `rv-fall-${i} ${secs}s linear infinite`;
        const st = document.createElement('style'); st.textContent = `@keyframes rv-fall-${i}{to{transform:translate3d(${dx}px,${h}px,0)}}`; el.appendChild(st);
      } else moving.push({ d, dx, h, secs });
      el.appendChild(d);
    });
    clearInterval(fallTimer);
    if (moving.length) {                                                // a few steps a second: weather does not need more, and the screen is only redrawn that often
      const step = () => { if (document.hidden) return; const t = performance.now() / 1000;
        moving.forEach((m) => { const f = (t / m.secs) % 1; m.d.style.transform = `translate3d(${(m.dx * f).toFixed(1)}px,${(m.h * f).toFixed(1)}px,0)`; }); };
      step(); fallTimer = setInterval(step, 1000 / fps);
    }
  }
  let fallTimer = 0;

  /* small drawn symbols for the text blocks */
  function wicon(c, size) {
    const cloud = '<path d="M14 40 a11 11 0 0 1 2 -21.8 a15 15 0 0 1 28.5 3.3 a9.5 9.5 0 0 1 -1.5 18.5Z"/>', low = cloud.replace('40', '34');
    let b = cloud;
    if (c <= 1) { b = '<circle cx="30" cy="30" r="12"/>'; for (let a = 0; a < 360; a += 45) b += `<path d="M30 6 v7" transform="rotate(${a} 30 30)"/>`; }
    else if (c === 2) b = '<circle cx="40" cy="20" r="9"/>' + cloud;
    else if (c === 45 || c === 48) b = '<path d="M8 22 h44 M8 32 h44 M8 42 h44"/>';
    else if ((c >= 71 && c <= 77) || c === 85 || c === 86) b = low + '<g stroke-width="0" fill="currentColor"><circle cx="18" cy="46" r="3"/><circle cx="30" cy="52" r="3"/><circle cx="42" cy="46" r="3"/><circle cx="24" cy="58" r="2.4"/><circle cx="37" cy="59" r="2.4"/></g>';
    else if (c >= 51) b = low + '<path d="M19 43 l-4 11 M31 43 l-4 11 M43 43 l-4 11"/>';
    return `<svg width="${size}" height="${size}" viewBox="0 0 60 64" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${b}</svg>`;
  }
  const MODE = {
    train: '<rect x="12" y="6" width="36" height="40" rx="8"/><path d="M12 30 h36 M21 54 l5 -8 M39 54 l-5 -8"/><circle cx="21" cy="38" r="1.6"/><circle cx="39" cy="38" r="1.6"/><path d="M20 15 h20 v8 h-20Z"/>',
    bus: '<rect x="9" y="8" width="42" height="38" rx="6"/><path d="M9 30 h42 M9 16 h42 M30 16 v14"/><circle cx="19" cy="38" r="1.6"/><circle cx="41" cy="38" r="1.6"/><path d="M17 46 v6 M43 46 v6"/>',
    car: '<path d="M6 40 v-9 l6 -3 l6 -12 h24 l6 12 l6 3 v9Z M14 28 h32"/><circle cx="18" cy="42" r="5"/><circle cx="42" cy="42" r="5"/>',
    bike: '<circle cx="14" cy="40" r="11"/><circle cx="46" cy="40" r="11"/><path d="M14 40 l10 -20 h16 l6 20 M24 20 l8 20 l8 -20 M20 16 h8 M40 20 l-2 -8 h7"/>',
    walk: '<circle cx="32" cy="10" r="5"/><path d="M32 16 v18 l-8 18 M32 34 l9 18 M20 26 l12 -6 l10 8"/>',
    ferry: '<path d="M8 38 h44 l-6 12 h-32Z M16 38 v-12 h28 v12 M24 26 v-10 h12 v10 M4 56 q6 -5 12 0 t12 0 t12 0 t12 0"/>',
  };
  const micon = (kind, size) => `<svg width="${size}" height="${size}" viewBox="0 0 60 60" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${MODE[kind] || MODE.walk}</svg>`;

  root.RiverScene = { W, H, HZ, QY, PIER, palette, sky, fore, fall, wicon, micon, mix };
})(this);
