process.env.TZ = 'America/New_York';
/* Run: node --test feeds-verify/webapp/river/   Every input here is invented. */
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('./words.js');

const eq = assert.equal, same = assert.deepEqual;
const at = (s) => new Date(s);                       // no offset: New York time
const WED_1AM = at('2026-03-11T01:00:00');
const MORNING = at('2026-03-11T08:41:00');           // a Wednesday
const minsAfter = (now, n) => new Date(+now + n * 6e4).toISOString();

/* ---- time words ---- */
test('until: minutes, then hours and minutes, then hours', () => {
  eq(W.until(25, MORNING), 'in 25 min');
  eq(W.until(59, MORNING), 'in 59 min');
  eq(W.until(60, MORNING), 'in 1 h');
  eq(W.until(80, MORNING), 'in 1 h 20 min');
  eq(W.until(120, MORNING), 'in 2 h');
  eq(W.until(300, MORNING), 'in 5 h');
});
test('until: days, never hours and minutes', () => {
  eq(W.until(4898, WED_1AM), 'in 3 days');
  eq(W.until(1500, WED_1AM), 'tomorrow');            // 25 h: Thursday 2 AM
  eq(W.until(1440 + 22 * 60, WED_1AM), 'tomorrow');  // Thursday 11 PM
  eq(W.until(2880, WED_1AM), 'in 2 days');
});
test('until: now and unknown', () => {
  eq(W.until(0, MORNING), 'now');
  eq(W.until(-5, MORNING), 'now');
  eq(W.until(null, MORNING), '');
  eq(W.until(undefined, MORNING), '');
  eq(W.until(NaN, MORNING), '');
});
test('dayTime: today, this week, further away, not a date', () => {
  eq(W.dayTime('2026-03-11T16:16:00-04:00', MORNING), '4:16 PM');
  eq(W.dayTime('2026-03-10T16:16:00-04:00', MORNING), 'Tue 4:16 PM');
  eq(W.dayTime('2026-03-25T16:16:00-04:00', MORNING), 'Mar 25');
  eq(W.dayTime('nonsense', MORNING), '');
});
test('clock and isoDay', () => {
  eq(W.clock(at('2026-03-11T00:05:00')), '12:05 AM');
  eq(W.clock(at('2026-03-11T12:00:00')), '12:00 PM');
  eq(W.clock(at('2026-03-11T23:52:00')), '11:52 PM');
  eq(W.isoDay(at('2026-03-01T23:59:00')), '2026-03-01');
});
test('greeting', () => {
  const g = (h) => W.greeting(at(`2026-03-11T${h}:00:00`));
  same(['03', '05', '11', '12', '16', '17', '20', '21', '23'].map(g), ['Late night', 'Good morning', 'Good morning', 'Good afternoon',
    'Good afternoon', 'Good evening', 'Good evening', 'Good night', 'Good night']);
});
test('age: said only from 3 minutes on', () => {
  eq(W.age(0), '');
  eq(W.age(179e3), '');
  eq(W.age(3 * 6e4), 'data from 3 min ago');
  eq(W.age(59 * 6e4), 'data from 59 min ago');
  eq(W.age(120 * 6e4), 'data from 2 h ago');
  eq(W.age(1440 * 6e4), 'data from 1 day ago');
  eq(W.age(2880 * 6e4), 'data from 2 days ago');
  eq(W.age(NaN), '');
});

/* ---- places and ways of going ---- */
test('shortPlace', () => {
  eq(W.shortPlace('200 Example St, Brooklyn, NY 11211, USA'), '200 Example St, Brooklyn');
  eq(W.shortPlace('200 Example St, Brooklyn, NY, 11211, United States'), '200 Example St, Brooklyn');
  eq(W.shortPlace('Harbor Hall, 45 Sample Av, New York, NY 10011-1234, USA'), 'Harbor Hall, 45 Sample Av');
  eq(W.shortPlace('40.7000, -73.9000'), '');
  eq(W.shortPlace('-12.5, 30.25'), '');
  eq(W.shortPlace(''), '');
  eq(W.shortPlace(null), '');
});
test('mode: a bus is not called a train', () => {
  const bus = W.mode({ key: 'train', mode: '🚆 Train', detail: 'B32 from Dock St/Mill Av 9:07 AM to Sample St' }, MORNING);
  eq(bus.kind, 'bus'); eq(bus.name, 'Bus B32');
  const l = W.mode({ key: 'train', mode: '🚆 Train', detail: 'L from Bedford Av 8:58\u202fAM to 8 Av' }, MORNING);
  eq(l.kind, 'train'); eq(l.name, 'L train'); eq(l.detail, 'L from Bedford Av 8:58 AM to 8 Av');
  eq(W.mode({ key: 'train', mode: '🚆 Train' }, MORNING).name, 'Train');
  eq(W.mode({ key: 'train', detail: '7 from Sample Sq 9:00 AM to Mill St' }, MORNING).name, '7 train');
});
test('mode: car, bike and walk names, leave-by without AM or PM', () => {
  const car = W.mode({ key: 'car', mode: '🚗 Uber', leave_by: '8:44\u202fAM', leave_in_min: 40, mins: 12, color: 'green' }, MORNING);
  same([car.kind, car.name, car.by, car.byShort, car.trip], ['car', 'Uber', '8:44 AM', '8:44', 12]);
  const bike = W.mode({ key: 'bike', mode: '🚲 e-bike' }, MORNING);
  same([bike.kind, bike.name], ['bike', 'e-bike']);
  eq(W.mode({ key: 'bike' }, MORNING).name, 'Bike');
  eq(W.mode({ key: 'walk' }, MORNING).name, 'Walk');
});
test('mode: urgency and chip come from leave_in_min', () => {
  const u = (n, color) => { const m = W.mode({ key: 'car', leave_in_min: n, color: color || 'green' }, MORNING); return [m.urgency, m.chip]; };
  same(u(-4), ['late', 'too late']);
  same(u(-3), ['now', 'leave now']);
  same(u(3), ['now', 'leave now']);
  same(u(4), ['soon', 'leave in 4 min']);
  same(u(15), ['soon', 'leave in 15 min']);
  same(u(16), ['ok', 'leave in 16 min']);
  same(u(28, 'yellow'), ['soon', 'leave in 28 min']);
  same(u(16, 'red'), ['soon', 'leave in 16 min']);
});
test('mode: without leave_in_min the color decides', () => {
  const u = (color) => W.mode({ key: 'car', color }, MORNING).urgency;
  same(['red', 'yellow', 'green'].map(u), ['now', 'soon', 'ok']);
});

const event = (mins, over) => ({ summary: 'Dentist', location: '200 Example St, Brooklyn, NY 11211, USA', when: 'Wed 9:30 AM', mins_until: mins, ...over });
const car = (n) => ({ key: 'car', mode: '🚗 Uber', leave_in_min: n, color: 'green' });
const bike = (n) => ({ key: 'bike', mode: '🚲 e-bike', leave_in_min: n, color: 'green' });
test('leaving: nodata and none', () => {
  eq(W.leaving(null, MORNING).state, 'nodata');
  eq(W.leaving({ error: 'timed out' }, MORNING).state, 'nodata');
  eq(W.leaving({ event: null, modes: [] }, MORNING).state, 'none');
});
test('leaving: an event days away is calm', () => {
  const l = W.leaving({ event: event(4898), modes: [bike(4880), car(4870)] }, WED_1AM);
  same([l.state, l.until, l.title, l.place, l.loud, l.note], ['calm', 'in 3 days', 'Dentist', '200 Example St, Brooklyn', null, '']);
  same(l.modes.map((m) => m.kind), ['bike', 'car']);  // the feed's order is kept
});
test('leaving: go from 120 minutes, sorted by leave time', () => {
  const modes = () => [bike(33), car(3), { key: 'train', mode: '🚆 Train' }];
  const l = W.leaving({ event: event(49), modes: modes() }, MORNING);
  eq(l.state, 'go');
  same(l.modes.map((m) => m.kind), ['car', 'bike', 'train']);  // no leave time goes last
  eq(l.loud.kind, 'car');
  eq(W.leaving({ event: event(120), modes: modes() }, MORNING).state, 'go');
  eq(W.leaving({ event: event(121), modes: modes() }, MORNING).state, 'calm');
  eq(W.leaving({ event: event(49), modes: modes() }, MORNING, 30).state, 'calm');
});
test('leaving: loud skips what is too late', () => {
  const l = W.leaving({ event: event(20), modes: [bike(9), car(-8)] }, MORNING);
  same(l.modes.map((m) => m.kind), ['car', 'bike']);
  eq(l.loud.kind, 'bike');
  eq(W.leaving({ event: event(2), modes: [bike(-5), car(-8)] }, MORNING).loud.kind, 'bike');  // all late: the last one
});
test('leaving: no modes, with and without a place', () => {
  const a = W.leaving({ event: event(49), modes: [] }, MORNING), b = W.leaving({ event: event(49, { location: '' }) }, MORNING);
  same([a.state, a.note, a.loud], ['calm', 'No route found for this place', null]);
  same([b.state, b.note, b.place], ['calm', 'No commute needed', '']);
});

/* ---- the L ---- */
test('alertTouches: which stations an alert names', () => {
  eq(W.alertTouches('All [L] trains at 1 Av and 3 Av board from the other platform', 'Bedford Av'), false);
  eq(W.alertTouches('[L] trains skip Bedford Av tonight', 'Bedford Av'), true);
  eq(W.alertTouches('[L] trains skip Bedford Avenue tonight', 'Bedford Av'), true);
  eq(W.alertTouches('No [L] trains between Lorimer St and 8 Av', 'Bedford Av'), true);
  eq(W.alertTouches('No [L] trains between Halsey St and Canarsie', 'Bedford Av'), false);
  eq(W.alertTouches('[L] trains are running with delays', 'Bedford Av'), true);
  eq(W.alertTouches('[L] trains skip Bedford Av tonight'), true);
  eq(W.alertTouches('[L] trains skip Halsey St', 'No Such Stop'), true);  // unknown home station: show it
});
test('alertTouches: a direction is not a station', () => {
  eq(W.alertTouches('Canarsie-bound [L] trains are running with delays', 'Bedford Av'), true);
  eq(W.alertTouches('8 Av-bound [L] trains are running with delays', 'Bedford Av'), true);
});
test('alertTouches: a date before a word in "av" is not a station', () => {
  eq(W.alertTouches('Until Jan 3, avoid the [L] if you can', 'Bedford Av'), true);
});
test('train', () => {
  const t = W.train({ station: 'Bedford Av', manhattan: [3, 9, 16, 24, 31], alerts: ['[L] trains skip 1 Av and 3 Av', '[L] trains skip Bedford Av'] });
  same([t.state, t.station, t.next, t.rest, t.all], ['ok', 'Bedford Av', 3, [9, 16, 24], [3, 9, 16, 24]]);
  same(t.alerts, [{ text: 'L trains skip Bedford Av', mine: true }, { text: 'L trains skip 1 Av and 3 Av', mine: false }]);
  eq(W.train({ manhattan: [] }).state, 'none');
  for (const bad of [null, { error: 'timed out' }, {}]) same(W.train(bad), { state: 'nodata', alerts: [] });
});

/* ---- ferry ---- */
const boats = (...scheduled) => ({ north_williamsburg: { last_dest: { 'Wall St': '8:54pm' }, scheduled } });
const boat = (in_min, time, day, dest) => ({ in_min, time, day: day || 'today', dest: dest || 'Wall St' });
test('ferry: nodata and none', () => {
  for (const bad of [null, { error: 'timed out' }, {}, { north_williamsburg: {} }]) eq(W.ferry(bad, 'Wall St', MORNING).state, 'nodata');
  eq(W.ferry(boats(boat(8, '8:49am', 'today', 'E 34 St')), 'Wall St', MORNING).state, 'none');
});
test('ferry: tomorrow', () => {
  const f = W.ferry(boats(boat(399, '6:31am', 'tomorrow'), boat(425, '6:57am', 'tomorrow')), 'Wall St', MORNING);
  same([f.state, f.big, f.then, f.sub, f.asleep], ['tomorrow', '6:31am', '6:57am', 'First boat tomorrow', true]);
});
test('ferry: running', () => {
  const f = W.ferry(boats(boat(5, '8:46am', 'today', 'E 34 St'), boat(12, '8:53am'), boat(38, '9:19am')), 'Wall St', MORNING);
  same([f.state, f.big, f.at, f.then, f.soon, f.sub, f.asleep], ['running', '12 min', '8:53am', '9:19am', true, 'Last boat 8:54pm', false]);
  eq(W.ferry(boats(boat(13, '8:54am')), 'Wall St', MORNING).soon, false);
  eq(W.ferry(boats(boat(-1, '8:40am')), 'Wall St', MORNING).big, '0 min');
  eq(W.ferry(boats(boat(90, '10:11am')), 'Wall St', MORNING).asleep, false);
});
test('ferry: the first boat is hours away', () => {
  const f = W.ferry(boats(boat(331, '6:31am'), boat(357, '6:57am')), 'Wall St', WED_1AM);
  same([f.state, f.big, f.then, f.sub, f.asleep], ['running', '6:31am', '6:57am', 'First boat in 6 h', true]);
});

/* ---- packages ---- */
const fresh = { ok: true, checked: minsAfter(MORNING, -2) };
const pk = (over) => ({ desk: fresh, mail: fresh, waiting: [], mail_room: [], mailbox: [], on_way: [], late: [], ...over });
test('pickup: the number never adds the front desk to what a store says it delivered', () => {
  const one = W.pickup(pk({ mail_room: [{ name: 'Bag of coffee', delivered: '2026-03-10T14:10:00-04:00' }] }), MORNING);
  same([one.state, one.count, one.sure, one.big, one.label, one.deskRead], ['ok', 1, 0, '1', 'in the mail room, not logged yet', '8:39 AM']);
  same(one.lines, ['in the mail room,', 'not logged yet']);
  same(one.groups, [{ key: 'room', label: 'Mail room', flag: true, items: [{ name: 'Bag of coffee', note: 'delivered Tue 2:10 PM' }] }]);
  const p = W.pickup(pk({ waiting: [{ name: 'Boots', since: '2026-03-11T08:05:00-04:00' }, { store: 'Bean Example' }],
    mail_room: [{ carrier: 'UPS', delivered: '2026-03-10T14:10:00-04:00' }, {}], mailbox: [{}],
    late: [{ name: 'Screw kit', days_late: 4 }], on_way: [{ name: 'Lamp' }] }), MORNING);
  same([p.count, p.sure, p.big, p.label], [5, 2, '2', 'waiting at the front desk']);      // 2, not 5
  same(p.groups.map((g) => g.key), ['desk', 'room', 'box', 'late', 'way']);
  same(p.groups.slice(0, 3).flatMap((g) => g.items.map((i) => i.name)), ['Boots', 'Bean Example package', 'UPS package', 'Package', 'Package']);
  eq(p.groups[0].items[0].note, 'since 8:05 AM');
  same(p.groups[1].items.map((i) => i.note), ['delivered Tue 2:10 PM · not logged', 'not logged']);   // the row says it when the number does not
  const box = W.pickup(pk({ mailbox: [{ name: 'Letter', delivered: '2026-03-10T13:30:00-04:00' }] }), MORNING);
  same([box.big, box.label, box.sure, box.groups[0].items[0].note], ['1', 'in your mailbox', 0, 'delivered Tue 1:30 PM']);
});
test('pickup: nothing waiting', () => {
  const p = W.pickup(pk(), MORNING);
  same([p.state, p.count, p.big, p.label, p.groups, p.notes], ['ok', 0, '0', 'nothing to pick up', [], []]);
});
test('pickup: desk unreachable', () => {
  const failed = W.pickup(pk({ desk: { ok: false, checked: minsAfter(MORNING, -5) } }), MORNING);
  same([failed.state, failed.big, failed.label, failed.deskRead], ['deskdown', '?', 'ask at the desk', '']);
  same(failed.notes, ['Front desk could not be reached since 8:36 AM']);
  const old = (n) => W.pickup(pk({ desk: { ok: true, checked: minsAfter(MORNING, -n) } }), MORNING).state;
  eq(old(91), 'deskdown'); eq(old(90), 'ok');
  same(W.pickup(pk({ desk: null, mail: null }), MORNING).notes, ['Front desk could not be reached', 'Order emails could not be read']);
  const some = W.pickup(pk({ desk: { ok: false }, mailbox: [{ name: 'Letter' }] }), MORNING);
  same([some.state, some.big, some.label], ['deskdown', '1', 'in your mailbox']);
  const room = W.pickup(pk({ desk: { ok: false }, mail_room: [{ name: 'Tea' }] }), MORNING);      // the desk's list is unknown: do not claim "not logged"
  same([room.state, room.big, room.label], ['deskdown', '1', 'delivered, ask at the desk']);
});
test('pickup: off without packages', () => {
  for (const none of [undefined, null, { error: 'x' }, {}]) same(W.pickup(none, MORNING), { state: 'off', count: 0, groups: [] });
});
test('pickup: late worst first, on the way soonest first', () => {
  const p = W.pickup(pk({ late: [{ name: 'A', days_late: 1 }, { name: 'B', days_late: 6 }, { name: 'C' }],
    on_way: [{ name: 'X', due: null }, { name: 'Y', due: '2026-03-13T23:59:00-04:00' }, { name: 'Z', due: '2026-03-12T23:59:00-04:00' }, { name: 'T', due: '2026-03-11T23:59:00-04:00' }] }), MORNING);
  same(p.groups[0].items, [{ name: 'B', note: '6 days late' }, { name: 'A', note: '1 day late' }, { name: 'C', note: 'late' }]);
  same(p.groups[1].items.map((i) => [i.name, i.note]), [['T', 'due today'], ['Z', 'due tomorrow'], ['Y', 'due Fri'], ['X', '']]);
});

/* ---- bikes ---- */
test('bikes: flags and notes', () => {
  const b = (bikes, ebikes, docks) => { const s = W.bikes({ name: 'Dock St & Water Av', dist: 0.1, bikes, ebikes, docks }); return [s.flagBikes, s.flagEbikes, s.flagDocks, s.note]; };
  same(b(20, 8, 12), [false, false, false, '']);
  same(b(3, 3, 6), [false, false, false, '']);
  same(b(2, 6, 12), [true, false, false, '2 bikes']);
  same(b(1, 1, 12), [true, true, false, '1 bike']);
  same(b(20, 2, 12), [false, true, false, '2 e-bikes']);
  same(b(20, 0, 12), [false, true, false, 'no e-bikes']);
  same(b(0, 0, 12), [true, true, false, 'no bikes']);
  same(b(20, 8, 5), [false, false, true, 'few docks']);
  same(b(20, 8, 0), [false, false, true, 'dock full']);
});
test('bikeList: at most three, nodata', () => {
  const s = { name: 'Dock St & Water Av', bikes: 9, ebikes: 4, docks: 9 };
  const l = W.bikeList({ stations: [s, s, s, s] });
  same([l.state, l.stations.length], ['ok', 3]);
  for (const bad of [null, { error: 'x' }, {}, { stations: [] }]) eq(W.bikeList(bad).state, 'nodata');
});

/* ---- going out ---- */
test('films', () => {
  const show = (time, status) => ({ time, status: status || 'available' });
  const f = W.films({ label: 'Today', films: [{ title: 'The Long Tide', rt: 92, showtimes: [show('7:00pm', 'sold_out'), show('9:40pm')] },
    { title: 'Paper Lanterns', showtimes: [show('6:30pm', 'sold_out')] }, { title: 'Third', rt: 0 }, { title: 'Fourth' }] });
  same([f.state, f.label, f.films.length], ['ok', 'Today', 3]);
  same(f.films[0], { title: 'The Long Tide', rt: 92, times: [{ time: '7:00pm', sold: true }, { time: '9:40pm', sold: false }], allSold: false });
  same([f.films[1].rt, f.films[1].allSold], [null, true]);
  same([f.films[2].rt, f.films[2].allSold], [0, false]);
  eq(W.films({ films: [] }).state, 'none');
  for (const bad of [null, { error: 'x' }, {}]) eq(W.films(bad).state, 'nodata');
});
test('comedy: tonight means today, a broken page is said', () => {
  const c = W.comedy({ venues: [
    { venue: 'Basement Laughs', shows: [{ date: '2026-03-11', time: '8:00pm', title: 'Try-Outs' }, { date: '2026-03-14', time: '9:00pm', title: 'Later' }] },
    { venue: 'Flop House', shows: [], note: 'scrape error: could not find the page' },
    { venue: 'Quiet Room', shows: [], note: 'no shows listed' }] }, at('2026-03-11T23:30:00'));
  same(c, { tonight: [{ venue: 'Basement Laughs', title: 'Try-Outs', time: '8:00pm' }], broken: ['Flop House'] });
  same(W.comedy(null, MORNING), { tonight: [], broken: [] });
});
test('picks: day keys, price, announced', () => {
  const p = W.picks({ picks: [{ day: 'TONIGHT', time: '7:30p', title: 'Radio Play', venue: 'Little Pier Theatre', why: 'Live sound', price_from: 35, hot: true, tag: 'going fast', category: 'theatre' },
    { day: 'TODAY', title: 'Fair' }, { day: 'FRI', title: 'Game', price_from: 0, tag: null }],
  announced: [{ day: 'MAR 28', time: '7:00p', title: 'Unfinished Songs', room: 'The Lantern Room', dates: 'Sat Mar 28' }, { title: 'B', tag: 'soon' }, { title: 'C' }] }, MORNING);
  same(p.picks[0], { day: 'TONIGHT', dayKey: 'WED', time: '7:30p', title: 'Radio Play', venue: 'Little Pier Theatre', why: 'Live sound', hot: true, tag: 'going fast', price: '$35', category: 'theatre' });
  same(p.picks.map((x) => x.dayKey), ['WED', 'WED', 'FRI']);
  same(p.picks.map((x) => x.price), ['$35', '', '$0']);
  eq(p.announced.length, 2);
  const a = p.announced[0];
  same([a.dayKey, a.venue, a.why, a.tag, a.announced], ['MAR', 'The Lantern Room', 'Sat Mar 28', 'tickets', true]);
  eq(p.announced[1].tag, 'soon');
  for (const bad of [null, { error: 'x' }, {}]) same(W.picks(bad, MORNING), { picks: [], announced: [] });
});

/* ---- weather and sky ---- */
const wx = (over) => ({ temp: 29, feels: 19, high: 33, low: 26, code: 75, desc: 'Heavy snow', wind: 14, wind_dir: 'NE', sunrise: '07:12', sunset: '18:58',
  forecast: [{ date: '2026-03-11', code: 75, max: 33, min: 26, precip: 80 }, { date: '2026-03-12', code: 63, max: 40, min: 30, precip: 50 },
    { date: '2026-03-13', code: 3, max: 41, min: 31, precip: 49 }, { date: '2026-03-14', code: 0, max: 45, min: 33, precip: 0 }, { date: '2026-03-15', code: 0, max: 46, min: 33, precip: 0 }], ...over });
test('weather: words, next three days, at most three parts of fine print', () => {
  const w = W.weather(wx(), MORNING);
  same([w.state, w.temp, w.desc, w.feels, w.high, w.low], ['ok', 29, 'Heavy snow', 19, 33, 26]);
  eq(w.fine, '80% chance of snow today · Wind 14 mph NE · Sun 7:12 to 6:58');
  eq(w.fine.split(' · ').length, 3);
  same(w.days.map((d) => [d.wd, d.wet]), [['Thu', true], ['Fri', false], ['Sat', false]]);
});
test('weather: rain word, dry day, nodata', () => {
  const one = (code, precip) => W.weather(wx({ forecast: [{ date: '2026-03-11', code, precip }] }), MORNING).fine;
  assert.match(one(63, 40), /^40% chance of rain today/);
  assert.match(one(3, 19), /^Wind/);
  eq(W.weather({ temp: 0 }, MORNING).state, 'ok');
  eq(W.weather({ temp: 0 }, MORNING).fine, '');
  for (const bad of [null, { error: 'x' }, {}]) eq(W.weather(bad, MORNING).state, 'nodata');
});
test('isSnow and isRain', () => {
  same([71, 75, 77, 85, 86].map(W.isSnow), Array(5).fill(true));
  same([51, 65, 80, 82, 95].map(W.isRain), Array(5).fill(true));
  same([0, 3, 45].map((c) => W.isSnow(c) || W.isRain(c)), [false, false, false]);
  eq(W.isRain(75), false); eq(W.isSnow(63), false);
});
test('sky: phase from sunrise and sunset', () => {
  const s = (t, over) => W.sky(wx({ code: 0, ...over }), at(`2026-03-11T${t}:00`));
  same(['03:00', '07:05', '13:00', '19:10', '23:52'].map((t) => s(t).phase), ['night', 'dawn', 'day', 'dusk', 'night']);
  same([s('03:00').light, s('13:00').light], [0, 1]);
  same([s('03:00').isDay, s('13:00').isDay], [false, true]);
  assert.ok(s('07:05').light > 0 && s('07:05').light < 1);
  eq(s('13:00').kind, 'clear');
});
test('sky: what falls and how much cloud', () => {
  const s = (code) => { const k = W.sky(wx({ code }), MORNING); return [k.kind, k.falls, k.cloud]; };
  same([0, 2, 3, 45, 63, 75].map(s), [['clear', '', 0], ['partly', '', 0.5], ['overcast', '', 1], ['fog', '', 1], ['rain', 'rain', 1], ['snow', 'snow', 1]]);
  same([71, 73, 75].map((code) => W.sky(wx({ code }), MORNING).heavy), [0.4, 0.7, 1]);
});
test('sky: forced names', () => {
  const noon = at('2026-03-11T12:00:00'), clear = wx({ code: 0 }), s = (f) => W.sky(clear, noon, f);
  same([s('snow').kind, s('snow').falls, s('snow').phase], ['snow', 'snow', 'day']);
  const night = W.sky(wx(), noon, 'clear-night');
  same([night.kind, night.phase, night.light, night.isDay], ['clear', 'night', 0, false]);
  eq(s('dawn').phase, 'dawn'); eq(s('dusk').phase, 'dusk');
  eq(s('fog').kind, 'fog');
  same([W.sky(clear, WED_1AM, 'rain-day').phase, W.sky(clear, WED_1AM, 'rain-day').kind], ['day', 'rain']);
});
test('sky: frac runs 0 to 1 by day and again by night', () => {
  for (let h = 0; h < 24; h++) for (const m of [0, 12, 58]) {
    const { frac } = W.sky(wx(), new Date(2026, 2, 11, h, m));
    assert.ok(frac >= 0 && frac <= 1, `${h}:${m} gives ${frac}`);
  }
  const f = (t) => W.sky(wx(), at(`2026-03-11T${t}:00`)).frac;
  eq(f('07:12'), 0); eq(f('18:58'), 0);
  assert.ok(Math.abs(f('13:05') - 0.5) < 0.001);
  assert.ok(Math.abs(f('01:05') - 0.5) < 0.001);
  const bare = W.sky(null, MORNING);                 // no weather at all still gives a sky
  same([bare.phase, bare.kind], ['day', 'clear']);
});
test('dim: only 1 AM to 5 AM, with ramps', () => {
  const d = (t, ...a) => W.dim(at(`2026-03-11T${t}:00`), ...a);
  eq(d('12:00'), 0); eq(d('00:59'), 0); eq(d('05:00'), 0);
  eq(d('02:30'), 1);
  eq(d('01:10'), 0.5); eq(d('04:50'), 0.5);
  eq(d('02:30', 3, 6), 0); eq(d('04:00', 3, 6), 1);
});

/* ---- cameras ---- */
const CAMS = [{ id: 'a', label: 'Shibuya', sub: 'Scramble Crossing · Tokyo' }, { id: 'b', label: 'Forest clearing', sub: 'Wildlife cam · Denmark' }];
test('cams: the skip list counts only at night', () => {
  same(W.cams(CAMS, true, ['shibuya']).map((c) => c.id), ['b']);
  same(W.cams(CAMS, true, ['tokyo']).map((c) => c.id), ['b']);  // the second line counts too
  same(W.cams(CAMS, false, ['shibuya']), CAMS);
  same(W.cams(CAMS, true, []), CAMS);
  same(W.cams(CAMS, true), CAMS);
  same(W.cams(null, true, ['shibuya']), []);
});
test('cams: a skip list that leaves none gives none (the page then shows a plain moon)', () => {
  same(W.cams(CAMS.slice(0, 1), true, ['shibuya']), []);
});

test('alertTouches: a direction phrase does not swallow the stations named before it', () => {
  eq(W.alertTouches('In Manhattan, all [L] trains at 1 Av and 3 Av board from the Brooklyn-bound platform', 'Bedford Av'), false);
  eq(W.alertTouches('All [L] trains at Bedford Av board from the Canarsie-bound platform', 'Bedford Av'), true);
});
