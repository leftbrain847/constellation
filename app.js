// Screen, sensors and drawing. The maths is in engine.js, the settings in config.js.
{
const E = Engine, C = CONFIG, $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('constellation_' + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('constellation_' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const in_range = p => p && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && typeof p.lat === 'number' && typeof p.lon === 'number' && typeof p.name === 'string';
const guess = C.zone_place[zone] || C.default_place;
const saved = in_range(store.get('place')) ? store.get('place') : null;
const state = {
  mode: 'drag',                 // drag | sensors
  need_place: !saved && !C.zone_place[zone],   // no idea where they are: ask before showing answers
  place: saved || { name: guess, lat: C.places[guess][0], lon: C.places[guess][1], guessed: true },
  sky: null, axes: E.look_axes(180, 30), look: { az: 180, alt: 30 }, slew: null,
  fov: C.view.fov, con: null, tapped: null,
  target: null, result: null, answer: null, moving: null, screen: 'intro', message: '',
  sensor: { raw: null, offset: null, accuracy: null, absolute: false, locked: false, last: 0, events: 0, error: '' },
};

/* ---------- sky ---------- */
const decl = () => C.sensors.apply_declination ? E.declination(state.place.lat, state.place.lon, SKY_DATA.declination) : 0;
function refresh_sky() {
  state.sky = E.sky(new Date(), state.place, C, SKY_DATA, Astronomy);
  if (state.target) state.target = find(state.target.id) || null;
  $('place_btn').textContent = state.place.name + (state.place.guessed ? ' (guess)' : '');
}
const find = id => ['bodies', 'stars', 'deep', 'constellations'].reduce((hit, k) => hit || state.sky[k].find(o => o.id === id), null);
const up_now = () => E.bright_objects(state.sky, C.identify).filter(o => o.kind !== 'sun');

/* ---------- sensors ---------- */
const sensor_type = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
let frame_perms = null;
if (window.claude?.use) Promise.resolve(window.claude.use('permissions')).then(p => { frame_perms = p; }).catch(() => {});

async function frame_state() { try { return await frame_perms.state('motion'); } catch { return null; } }

function on_orientation(ev) {
  if (ev.alpha === null || ev.beta === null) return;
  const s = state.sensor, heading = ev.webkitCompassHeading, acc = ev.webkitCompassAccuracy;
  const ios = Number.isFinite(heading);
  s.raw = { alpha: ev.alpha, beta: ev.beta, gamma: ev.gamma, heading: ios ? heading : null };
  s.absolute = !ios && (ev.absolute || ev.type === 'deviceorientationabsolute');
  s.last = performance.now(); s.events++;
  if (s.absolute) { if (!s.locked) s.offset = decl(); }
  else if (ios && !(acc < 0)) {
    s.accuracy = acc;
    const o = E.compass_offset(s.raw, C.sensors);
    if (o !== null && !s.locked) {
      const next = o + decl();
      s.offset = s.offset === null ? next : s.offset + E.wrap180(next - s.offset) * C.sensors.compass_smoothing;
    }
  }
  const t = E.device_axes(ev.alpha, ev.beta, ev.gamma, s.offset || 0, screen.orientation?.angle ?? window.orientation ?? 0);
  if (state.mode !== 'sensors') return;
  const k = C.sensors.smoothing * E.clamp(state.fov / C.view.fov, 0.35, 1), mix = (a, b) => E.unit(a.map((v, i) => v + (b[i] - v) * k));
  const near = E.dot(state.axes.forward, t.forward) > 0.3 && E.dot(state.axes.up, t.up) > 0.3;
  if (!near) { state.axes = t; return; }
  const f = mix(state.axes.forward, t.forward), r = E.unit(E.cross(f, mix(state.axes.up, t.up)));
  state.axes = { forward: f, right: r, up: E.cross(r, f) };
}

function no_sensors(why) {
  window.removeEventListener(sensor_type, on_orientation);
  state.mode = 'drag'; state.sensor.error = why;
  go('blocked');
}

// The phone may measure direction from a new zero after a restart, so any earlier alignment is void.
const reset_alignment = () => Object.assign(state.sensor, { offset: null, locked: false, raw: null });
const enter = () => go(state.need_place ? 'place' : 'live');
document.addEventListener('visibilitychange', () => { if (!document.hidden && state.mode === 'sensors') reset_alignment(); });

function listen() {
  reset_alignment(); state.sensor.events = 0;
  window.addEventListener(sensor_type, on_orientation);
  state.mode = 'sensors'; enter();
  setTimeout(() => { if (state.mode === 'sensors' && !state.sensor.events) no_sensors('No sensor readings arrived.'); }, C.sensors.silence_ms);
}

// iOS only shows its prompt straight from a tap, so ask it first and only then the page frame.
async function start_sensors() {
  const ask = window.DeviceOrientationEvent?.requestPermission;
  let answer = 'granted', failure = '';
  if (ask) { try { answer = await DeviceOrientationEvent.requestPermission(); } catch (e) { answer = 'error'; failure = String(e?.message || e); } }
  if (answer === 'error' && !frame_perms && window.claude?.use) {  // the viewer may still be loading
    await Promise.race([window.claude.use('permissions').then(p => { frame_perms = p; }).catch(() => {}), new Promise(r => setTimeout(r, 4000))]);
  }
  if (answer === 'granted' && !frame_perms) return listen();
  if (answer === 'denied') return no_sensors('Motion access was declined. Close this tab, reopen it and choose Allow.');
  if (frame_perms) {
    const now = await frame_state();
    if (now === 'granted' && answer === 'granted') return listen();
    if (now !== 'unavailable' && now !== 'granted') {
      store.set('resume', true);               // allowing reloads the page
      try { await frame_perms.request(['motion']); } catch (e) { failure = String(e?.message || e); }
      if (await frame_state() === 'granted' && !ask) return listen();
    }
  }
  no_sensors(failure || 'This screen can\u2019t read the phone\u2019s movement.');
}

const aim_error = () => {
  const i = C.identify, s = state.sensor;
  if (state.mode === 'drag') return i.aim_error_drag * state.fov / C.view.fov;
  if (s.locked) return i.aim_error_calibrated;
  return E.clamp(s.accuracy > 0 ? s.accuracy : i.aim_error_default, i.aim_error_min, i.aim_error_max);
};
const has_north = () => state.mode === 'drag' || state.sensor.offset !== null;

const can_line_up = o => state.mode === 'sensors' && state.sensor.raw && o.kind !== 'sun' && o.kind !== 'constellation' && o.mag <= C.identify.line_up_max_mag && o.alt >= C.identify.line_up_alt[0] && o.alt <= C.identify.line_up_alt[1];
function line_up(id) {
  const o = find(id), s = state.sensor;
  if (!can_line_up(o)) return go('live');
  const aim = E.to_azalt(state.axes.forward);
  s.offset = (s.offset || 0) + E.wrap180(o.az - aim.az); s.locked = true;
  state.axes = E.device_axes(s.raw.alpha, s.raw.beta, s.raw.gamma, s.offset, screen.orientation?.angle ?? window.orientation ?? 0);
  state.message = `Lined up on ${o.name === o.short ? o.name : o.name.replace('The', 'the')}`; go('live');
  setTimeout(() => { state.message = ''; }, 3000);
}

/* ---------- drawing ---------- */
const cv = $('sky'), g = cv.getContext('2d');
let W = 0, H = 0, F = 1, CX = 0, CY = 0;
function resize() {
  const r = Math.min(devicePixelRatio || 1, 2.5);
  W = innerWidth; H = innerHeight; cv.width = W * r; cv.height = H * r; g.setTransform(r, 0, 0, r, 0, 0);
  CX = W / 2; CY = H * 0.36; set_fov(state.fov);
}
function set_fov(fov) { state.fov = E.clamp(fov, C.view.fov_min, C.view.fov_max); F = Math.max(W, H) / 2 / Math.tan(state.fov * E.D / 2); }
const project = v => {
  const a = state.axes, z = E.dot(v, a.forward);
  return z < 0.12 ? null : [CX + F * E.dot(v, a.right) / z, CY - F * E.dot(v, a.up) / z];
};
const on_screen = (p, m = 30) => p && p[0] > -m && p[0] < W + m && p[1] > -m && p[1] < H + m;
const mix_hex = (a, b, t) => 'rgb(' + [1, 3, 5].map(i => Math.round(parseInt(a.substr(i, 2), 16) * (1 - t) + parseInt(b.substr(i, 2), 16) * t)).join() + ')';
const palette = (day, dusk, night) => {
  const s = state.sky.sun_alt;
  return s > 0 ? mix_hex(dusk, day, E.clamp(s / 8, 0, 1)) : mix_hex(night, dusk, E.clamp((s + 16) / 16, 0, 1));
};
const hill = az => 2.4 + 1.3 * Math.sin(az * 3 * E.D) + 0.8 * Math.sin(az * 7 * E.D + 1) + 0.4 * Math.sin(az * 19 * E.D);

function draw_ground_and_air() {
  const a = state.axes, dx = a.right[2], dy = a.up[2], n = Math.hypot(dx, dy), K = C.colors;
  const c = [0, 1, 2].map(i => palette(K.sky_day[i], K.sky_dusk[i], K.sky_night[i]));
  const here = E.to_azalt(a.forward).alt;
  if (n < 0.15) g.fillStyle = here > 0 ? c[2] : K.ground_night;
  else {
    const at = alt => { const t = F * Math.tan(E.clamp(alt - here, -80, 80) * E.D); return [CX + dx / n * t, CY - dy / n * t]; };
    const lo = at(0), hi = at(75), gr = g.createLinearGradient(...lo, ...hi);
    gr.addColorStop(0, c[0]); gr.addColorStop(0.3, c[1]); gr.addColorStop(1, c[2]); g.fillStyle = gr;
  }
  g.fillRect(0, 0, W, H);
  return () => {
    const night = E.clamp((state.sky.sun_alt + 12) / 14, 0, 1);
    g.fillStyle = mix_hex(K.ground_night, K.ground_day, night);
    // half-plane below the horizon
    const side = (x, y) => (x - CX) * dx - (y - CY) * dy + F * a.forward[2], box = [[0, 0], [W, 0], [W, H], [0, H]], out = [];
    box.forEach((p, i) => {
      const q = box[(i + 1) % 4], s = side(...p), t = side(...q);
      if (s <= 0) out.push(p);
      if (s * t < 0) { const k = s / (s - t); out.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]); }
    });
    if (out.length > 2) { g.beginPath(); out.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...p)); g.fill(); }
    g.beginPath();
    for (let z = 0; z < 360; z += 2) {
      const q = [[z, -0.4], [z, hill(z)], [z + 2.1, hill(z + 2.1)], [z + 2.1, -0.4]].map(([A, h]) => project(E.to_vec(A, h)));
      if (q.every(Boolean) && q.some(p => on_screen(p, 200))) { q.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...p)); g.closePath(); }
    }
    g.fill();
    ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].forEach((t, i) => {
      const p = project(E.to_vec(i * 45, -2.5));
      if (on_screen(p)) text(t, p[0], p[1], i % 2 ? '#8d99c4' : '#e8ecff', i % 2 ? 14 : 18, 'center', 700);
    });
  };
}
function text(t, x, y, color, size = 14, align = 'left', weight = 500) {
  g.font = `${weight} ${size}px -apple-system,system-ui,sans-serif`; g.textAlign = align; g.textBaseline = 'middle';
  g.lineWidth = 3; g.strokeStyle = '#050818a0'; g.strokeText(t, x, y); g.fillStyle = color; g.fillText(t, x, y);
}
function glow(x, y, r, color, reach = 4) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r * reach);
  gr.addColorStop(0, color); gr.addColorStop(0.25, color + '66'); gr.addColorStop(1, color + '00');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r * reach, 0, 7); g.fill();
}
function draw_moon(o, x, y) {
  const r = 14, sun = state.sky.bodies.find(b => b.id === 'Sun').vec, k = E.dot(sun, o.vec), d = sun.map((v, i) => v - k * o.vec[i]);
  const ang = Math.atan2(-E.dot(d, state.axes.up), E.dot(d, state.axes.right));
  glow(x, y, r, '#f4f1e6', 3);
  g.save(); g.translate(x, y); g.rotate(ang);
  g.fillStyle = '#39415f'; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
  g.fillStyle = '#f4f1e6'; g.beginPath(); g.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
  g.ellipse(0, 0, Math.abs(1 - 2 * o.lit) * r, r, 0, Math.PI / 2, -Math.PI / 2, o.lit < 0.5); g.fill(); g.restore();
}
// Labels wait in a queue, then place in priority order so they never overlap.
let drawn = [], labels = [];
const label = (o, x, y, color, size, weight, pri, align = 'left') => labels.push({ o, x, y, color, size, weight, pri, align });
function place_labels() {
  const boxes = [];
  for (const l of labels.sort((a, b) => a.pri - b.pri)) {
    g.font = `${l.weight} ${l.size}px -apple-system,system-ui,sans-serif`;
    const w = g.measureText(l.o.short).width, x0 = l.align === 'center' ? l.x - w / 2 : l.x, b = [x0 - 4, l.y - l.size * 0.7, x0 + w + 4, l.y + l.size * 0.7];
    if (boxes.some(c => b[0] < c[2] && b[2] > c[0] && b[1] < c[3] && b[3] > c[1])) continue;
    boxes.push(b); text(l.o.short, l.x, l.y, l.color, l.size, l.align, l.weight);
    if (l.o.kind === 'constellation') drawn.push({ o: l.o, box: b });
  }
}
const at_zoom = table => E.interp(table, state.fov);
function draw() {
  drawn = []; labels = [];
  const s = state.sky, finish = draw_ground_and_air(), limit = Math.min(s.limit, at_zoom(C.view.star_max_mag)), name_mag = at_zoom(C.view.label_max_mag);
  if (s.sun_alt < -6) {
    for (const on of [false, true]) {
      g.strokeStyle = on ? C.colors.accent : `rgba(160,180,255,${C.view.line_alpha})`; g.lineWidth = on ? 2 : 1; g.beginPath();
      for (const { con, pts } of s.lines) if ((con === state.con) === on) for (let i = 1; i < pts.length; i++) {
        const p = project(pts[i - 1]), q = project(pts[i]);
        if (p && q && (on_screen(p, W) || on_screen(q, W))) { g.moveTo(...p); g.lineTo(...q); }
      }
      g.stroke();
    }
    for (const o of s.constellations) {
      const p = o.alt > 3 && project(o.vec);
      if (on_screen(p, 0)) label(o, p[0], p[1], o.id === state.con ? C.colors.accent : C.colors.constellation, 14, 500, 50, 'center');
    }
    for (const o of s.deep) {
      if (o.alt < 0 || o.mag > at_zoom(C.view.deep_max_mag)) continue;
      const p = project(o.vec); if (!on_screen(p)) continue;
      g.strokeStyle = C.colors.deep; g.lineWidth = 1.2; g.setLineDash([2.5, 2.5]); g.beginPath(); g.arc(p[0], p[1], 8, 0, 7); g.stroke(); g.setLineDash([]);
      drawn.push({ o, p }); label(o, p[0] + 13, p[1], C.colors.deep, 13, 500, 10 + o.mag);
    }
  }
  for (const o of s.stars) {
    if (o.mag > limit) break;
    if (o.alt < 0) continue;
    const p = project(o.vec); if (!on_screen(p)) continue;
    const r = E.clamp(3.4 - o.mag * 0.62, 0.7, 4.4) * E.clamp(1.25 - state.fov / 250, 1, 1.25), color = E.star_color(o.bv);
    if (o.mag < 1.6) glow(p[0], p[1], r, color);
    g.fillStyle = color; g.globalAlpha = E.clamp(1.15 - o.mag * 0.14, 0.4, 1); g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fill(); g.globalAlpha = 1;
    drawn.push({ o, p });
    if (o.mag <= name_mag && (o.proper || state.fov < 25)) label(o, p[0] + r + 7, p[1], '#c5cff0', 14, 500, 5 + o.mag);
  }
  for (const o of s.bodies) {
    const p = project(o.vec); if (!on_screen(p, 60) || o.alt < 0 || (o.kind === 'planet' && o.mag > Math.min(s.limit, at_zoom(C.view.planet_max_mag)))) continue;
    const color = C.colors.bodies[o.id];
    if (o.id === 'Moon') draw_moon(o, ...p);
    else { const r = o.id === 'Sun' ? 18 : E.clamp(4 - o.mag * 0.7, o.mag > 4 ? 1.8 : 3.2, 7); glow(p[0], p[1], r, color, 4.5); g.fillStyle = color; g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fill(); }
    drawn.push({ o, p }); label(o, p[0] + 20, p[1], C.colors.accent, 16, 700, 0);
  }
  place_labels(); finish();
  if (state.screen !== 'intro') draw_aim();
}
function draw_aim() {
  const t = state.target, acc = C.colors.accent;
  g.lineWidth = 2; g.strokeStyle = '#ffffffd0'; g.beginPath(); g.arc(CX, CY, 34, 0, 7); g.stroke();
  g.fillStyle = '#ffffffd0'; g.beginPath(); g.arc(CX, CY, 1.8, 0, 7); g.fill();
  if (!t || t.kind === 'constellation' && E.separation(t.vec, state.axes.forward) < state.fov / 3) return;
  const p = project(t.vec), inside = p && Math.hypot(p[0] - CX, p[1] - CY) < Math.min(W * 0.42, H * 0.24);
  g.strokeStyle = acc; g.lineWidth = 3;
  if (inside) { g.beginPath(); g.arc(p[0], p[1], 24, 0, 7); g.stroke(); return; }
  const a = Math.atan2(-E.dot(t.vec, state.axes.up), E.dot(t.vec, state.axes.right)), R = 62;
  g.save(); g.translate(CX + Math.cos(a) * R, CY + Math.sin(a) * R); g.rotate(a);
  g.fillStyle = acc; g.beginPath(); g.moveTo(16, 0); g.lineTo(-6, -11); g.lineTo(-6, 11); g.fill(); g.restore();
  text(`${t.short} is ${Math.round(E.separation(t.vec, state.axes.forward))}\u00b0 this way`, CX, CY + 98, acc, 15, 'center', 650);
}

/* ---------- touch: drag, pinch, tap ---------- */
const fingers = new Map();
let gesture = null;
const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
cv.addEventListener('pointerdown', e => {
  fingers.set(e.pointerId, [e.clientX, e.clientY]); cv.setPointerCapture(e.pointerId); state.slew = null;
  gesture = fingers.size === 2 ? { pinch: spread(), fov: state.fov } : fingers.size === 1 ? { start: [e.clientX, e.clientY], tap: true } : gesture;
});
cv.addEventListener('pointermove', e => {
  const was = fingers.get(e.pointerId); if (!was) return;
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (gesture.pinch) { if (fingers.size === 2) set_fov(gesture.fov * gesture.pinch / Math.max(20, spread())); return; }
  if (!gesture.start) return;
  if (Math.hypot(e.clientX - gesture.start[0], e.clientY - gesture.start[1]) > C.tap.move_px) gesture.tap = false;
  if (state.mode !== 'drag' || gesture.tap) return;
  const k = 1 / F / E.D, l = state.look;
  l.az = E.wrap(l.az - (e.clientX - was[0]) * k / Math.max(0.25, Math.cos(l.alt * E.D)));
  l.alt = E.clamp(l.alt + (e.clientY - was[1]) * k, -10, 89);
  state.axes = E.look_axes(l.az, l.alt);
});
cv.addEventListener('pointerup', e => {
  const tap = fingers.size === 1 && gesture?.tap; fingers.delete(e.pointerId);
  if (tap) tap_sky(e.clientX, e.clientY);
  if (!fingers.size) gesture = null; else gesture = {};
});
cv.addEventListener('pointercancel', e => { fingers.delete(e.pointerId); gesture = fingers.size ? {} : null; });
cv.addEventListener('wheel', e => { e.preventDefault(); set_fov(state.fov * Math.exp(e.deltaY * 0.002)); }, { passive: false });

const sky_dir = (x, y) => { const a = state.axes; return E.unit(a.forward.map((f, i) => f * F + a.right[i] * (x - CX) - a.up[i] * (y - CY))); };
function hit_test(x, y) {
  let best = null;
  for (const { o, p, box } of drawn) {
    if (box) continue;
    const d = Math.hypot(p[0] - x, p[1] - y), score = d + C.tap.mag_px * Math.max(o.mag, -2);
    if (d <= C.tap.radius_px && (!best || score < best.score)) best = { o, score };
  }
  return best?.o || drawn.find(({ box: b }) => b && x > b[0] - 8 && x < b[2] + 8 && y > b[1] - 12 && y < b[3] + 12)?.o || null;
}
function tap_sky(x, y) {
  if (['intro', 'resume', 'blocked'].includes(state.screen)) return;
  state.used_tap = true;
  const o = hit_test(x, y), dir = sky_dir(x, y);
  if (o) return select(o);
  if (dir[2] < 0.03) return;
  const c = E.constellation_at(state.sky, dir, Astronomy);
  select(null, state.sky.constellations.find(k => k.id === c.symbol));
}
// Show the card for one object, or for an empty patch of a constellation.
function select(o, patch = null) {
  state.tapped = { o, patch }; state.target = o; state.con = o ? (o.kind === 'constellation' ? o.id : o.con_id || null) : patch?.id || null;
  go('tapped');
}
function look_at(o) {
  state.target = o;
  state.con = o.kind === 'constellation' ? o.id : null;
  if (o.alt < 0) return;
  if (state.mode === 'drag') state.slew = { from: { ...state.look }, to: { az: o.az, alt: o.alt }, t0: performance.now() };
}

/* ---------- panels ---------- */
const where = o => `${E.height_word(o.alt)} in the ${E.compass_word(o.az)}`;
const cap = s => s[0].toUpperCase() + s.slice(1);
const mid = o => o.name.replace(/^The /, 'the ');
const motion_row = () => `<h2>What is it doing?</h2><div class="pair">${[['still', 'Staying put'], ['twinkle', 'Flashing colors'], ['glide', 'Gliding steadily'], ['blink', 'Blinking, moving']].map(([k, t]) => `<button data-do="motion" data-k="${k}" aria-pressed="${state.moving === k}">${t}</button>`).join('')}</div>`;
const motion_text = name => state.moving ? `<p style="margin-top:10px" role="status">${esc(C.motion_answers[state.moving].replace('{name}', name))}</p>` : '';

const where_now = o => o.alt < 0 ? 'Below the horizon right now.' : cap(where(o)) + '.';
const line_up_row = o => can_line_up(o) ? `<h2>Is the map off?</h2><p class="soft">Put the real ${esc(mid(o).replace(/^the /, ''))} inside the white circle, then line up.</p><button data-do="lineup" data-id="${esc(o.id)}" style="width:100%">Line up on ${esc(mid(o))}</button>` : '';
const MILES_PER_AU = 92955807;
function card(o) {
  const inside = o.con ? ` in ${o.con}` : '', facts = [];
  const kind = { planet: `Planet${inside}`, star: `${E.color_word(o.bv || 0)} star${inside}`, moon: `${Math.round(o.lit * 100)}% lit`, sun: 'Our star', deep: C.deep_types[o.type] || 'Deep-sky object' }[o.kind];
  if (o.kind === 'star' && o.ly) facts.push(`About ${E.round_2(o.ly).toLocaleString('en-US')} light-years away${o.ly < 400 ? `, so you\u2019re seeing light that left around ${Math.round(new Date().getFullYear() - o.ly)}` : ''}.`);
  if (o.kind === 'planet') facts.push(`About ${Math.round(o.au * MILES_PER_AU / 1e6).toLocaleString('en-US')} million miles away right now.`);
  if (['star', 'planet', 'deep'].includes(o.kind)) facts.push(`${o.alt > 0 ? C.visibility.find(([m]) => E.seen_mag(o, C.identify) + (o.kind === 'deep' ? C.identify.deep_penalty : 0) <= m)[1] : ''} Magnitude ${o.mag.toFixed(1)}${o.proper || (o.kind === 'deep' && o.catalog !== o.name) ? `, also called ${o.catalog}` : ''}.`);
  const note = o.kind === 'deep' ? o.note : C.notes[o.short];
  return `<h1>${esc(o.name)}</h1><p>${esc(kind)}. ${esc(where_now(o))}</p>${note ? `<p>${esc(note)}</p>` : ''}${facts.length ? `<p class="soft">${esc(facts.join(' '))}</p>` : ''}`;
}

const panels = {
  intro: () => `<h1>What\u2019s that bright spot?</h1><p>Point your phone at it and find out. Your browser will ask to use motion sensors.</p>
    <button class="main" data-do="start">Use my phone\u2019s sensors</button><button data-do="drag" style="width:100%">Look around by dragging</button>`,
  resume: () => `<h1>One more tap</h1><p>Motion is allowed for this page. Tap to turn the sensors on.</p><button class="main" data-do="start">Turn on sensors</button><button data-do="drag" style="width:100%">Look around by dragging</button>`,
  blocked: () => `<h1>No motion sensors here</h1><p>${esc(state.sensor.error)} On a phone, open this page in Safari or Chrome instead of inside an app.</p>
    <button class="main" data-do="drag">Look around by dragging</button><button data-do="start" style="width:100%">Try sensors again</button>`,
  live: () => `<button class="main" data-do="identify" id="ask">What\u2019s that?</button><button data-do="list" style="width:100%">Brightest things up now</button>`,
  answer: () => {
    const r = state.result, o = state.answer, i = C.identify;
    if (!o) {
      const n = r.nearest;
      return `<h1>Nothing bright there</h1><p>${n ? `The nearest bright thing is ${esc(mid(n))}, ${Math.round(n.sep)}\u00b0 away.` : 'It\u2019s too light out to see stars or planets.'} If you can see a light, it\u2019s probably an aircraft or a satellite.</p>
        <button class="main" data-do="live">Try again</button>${n ? `<button data-do="find" data-id="${esc(n.id)}" style="width:100%">Show me ${esc(mid(n))}</button>` : ''}`;
    }
    const first = o.id === r.ranked[0].id, others = r.ranked.filter(x => x.id !== o.id && (x.share >= i.runner_min || !first)).slice(0, i.runners_up);
    const sure = !first ? 'Another possibility' : o.share >= i.sure ? 'Very likely' : o.share >= i.likely ? 'Probably' : 'Best guess, but it\u2019s close';
    return `<p class="soft" style="margin:0">${sure}</p>${card(o)}
      <button class="main" data-do="live">Point at something else</button>
      ${others.length ? `<h2>Could also be</h2><div class="row">${others.map(x => `<button data-do="swap" data-id="${esc(x.id)}">${esc(x.short)}</button>`).join('')}</div>` : ''}
      ${motion_row()}${motion_text(mid(o))}${line_up_row(o)}`;
  },
  tapped: () => {
    const { o, patch } = state.tapped;
    if (!o && state.sky.limit < 0) return `<h1>Too light out</h1><p>Stars and most planets show up after sunset.</p><button class="main" data-do="live">Close</button>`;
    if (!o) return `<h1>Empty patch of sky</h1><p>No star here on the map.${patch ? ` It\u2019s part of ${esc(patch.name)}.` : ''} Zoom in to show fainter ones.</p>
      <button class="main" data-do="live">Close</button>${patch ? `<button data-do="open" data-id="${esc(patch.id)}" style="width:100%">About ${esc(patch.name)}</button>` : ''}`;
    if (o.kind === 'constellation') {
      const top = state.sky.stars.filter(x => x.con_id === o.id).slice(0, 5);
      return `<h1>${esc(o.name)}</h1><p>Constellation${o.meaning ? `, the ${esc(o.meaning)}` : ''}. ${where_now(o)}</p><button class="main" data-do="live">Close</button>
        <h2>Brightest stars</h2><div class="row">${top.map(x => `<button data-do="open" data-id="${esc(x.id)}">${esc(x.short)}</button>`).join('')}</div>`;
    }
    const con = state.sky.constellations.find(c => c.id === o.con_id);
    return `${card(o)}<button class="main" data-do="live">Close</button>${con ? `<button data-do="open" data-id="${esc(con.id)}" style="width:100%">About ${esc(con.name)}</button>` : ''}${line_up_row(o)}`;
  },
  list: () => {
    const row = o => `<li><button data-do="find" data-id="${esc(o.id)}"><b>${esc(o.short)}</b><span class="soft">${esc(cap(where(o)))}</span></button></li>`;
    const l = up_now().filter(o => o.kind !== 'deep').slice(0, 10), deep = state.sky.sun_alt < -12 ? state.sky.deep.filter(o => o.alt > 20 && o.mag < 4.6).slice(0).sort((a, b) => a.mag - b.mag).slice(0, 6) : [];
    return `<h2 style="margin-top:0">Brightest things up now</h2>${l.length ? `<ul class="list">${l.map(row).join('')}</ul>` : '<p>Nothing is bright enough to see right now.</p>'}${deep.length ? `<h2>Clusters, nebulas and galaxies</h2><ul class="list">${deep.map(row).join('')}</ul>` : ''}<button class="main" data-do="live">Done</button>`;
  },
  place: () => `<h2 style="margin-top:0">Where are you?</h2><label>City<select id="city">${Object.keys(C.places).map(n => `<option${n === state.place.name ? ' selected' : ''}>${esc(n)}</option>`).join('')}<option value=""${C.places[state.place.name] ? '' : ' selected'}>Custom coordinates</option></select></label>
    <div class="pair"><label>Latitude<input id="lat" inputmode="text" value="${state.place.lat}"></label><label>Longitude<input id="lon" inputmode="text" value="${state.place.lon}"></label></div>
    <p id="place_error" role="alert" class="soft">The nearest city is close enough. West and south are negative.</p>
    <button class="main" data-do="save_place">Save</button><button data-do="locate" style="width:100%">Use my exact location</button>`,
  settings: () => `<h2 style="margin-top:0">Sensor readings</h2><div id="readings"></div><div class="row"><button data-do="copy" id="copy_btn">Copy readings</button><button data-do="reset">Reset alignment</button>${state.mode === 'drag' ? '<button data-do="start">Use sensors</button>' : '<button data-do="drag">Drag instead</button>'}</div>
    <p class="soft" style="margin:14px 0">Planes and satellites aren\u2019t identified in this version. Tap any star, planet or constellation name to see what it is. Data: <a href="https://github.com/ofrohn/d3-celestial">d3-celestial</a>, <a href="https://github.com/cosinekitty/astronomy">Astronomy Engine</a> and distances adapted from the <a href="https://github.com/astronexus/HYG-Database">HYG Database</a> (<a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>).</p><button class="main" data-do="live">Done</button>`,
};
function go(name) {
  state.screen = name; const p = $('panel');
  p.className = name === 'live' ? 'bare' : ''; p.innerHTML = panels[name](); p.scrollTop = 0; $('zoom').hidden = ['intro', 'resume', 'blocked'].includes(name); tick_text();
}
function readings() {
  const s = state.sensor, r = s.raw, a = E.to_azalt(state.axes.forward), f = x => Number.isFinite(x) ? x.toFixed(1) : 'none';
  return [`mode ${state.mode}, events ${s.events}, type ${sensor_type}`, `alpha ${f(r?.alpha)}  beta ${f(r?.beta)}  gamma ${f(r?.gamma)}`, `compass ${f(r?.heading)}  accuracy ${f(s.accuracy)}`,
    `offset ${f(s.offset)}  declination ${f(decl())}  lined up ${s.locked}`, `aim: azimuth ${f(a.az)}  altitude ${f(a.alt)}`, `place ${state.place.lat}, ${state.place.lon}`, `time ${new Date().toISOString()}`, s.error && `error: ${s.error}`].filter(Boolean).join('\n');
}
function tick_text() {
  const north = has_north(), ask = $('ask'), sun = state.sky.bodies.find(b => b.id === 'Sun');
  if (ask) { ask.disabled = !north; ask.textContent = north ? 'What\u2019s that?' : 'Finding north\u2026'; }
  if ($('readings')) $('readings').textContent = readings();
  const danger = state.mode === 'sensors' && sun.alt > 0 && E.separation(sun.vec, state.axes.forward) < 15;
  const s = ['intro', 'resume', 'blocked'].includes(state.screen) ? '' : danger ? 'That\u2019s near the Sun. Don\u2019t look straight at it.' : state.message ? state.message
    : !north ? 'Hold the phone flat in front of you, then slowly raise it to the sky.'
    : state.mode === 'sensors' && !state.sensor.locked && state.sensor.accuracy > C.identify.aim_error_max ? 'Compass is weak here. Move away from metal, or wave the phone in a figure eight.' : state.screen === 'live' && !state.used_tap ? 'Tap anything to see what it is. Pinch to zoom.' : '';
  if ($('status').textContent !== s) $('status').textContent = s;
}

const actions = {
  start: () => start_sensors(),
  drag: () => { window.removeEventListener(sensor_type, on_orientation); state.mode = 'drag'; const a = E.to_azalt(state.axes.forward); state.look = { az: a.az, alt: E.clamp(a.alt, -10, 89) }; state.axes = E.look_axes(state.look.az, state.look.alt); enter(); },
  live: () => { state.target = null; state.con = null; go('live'); },
  open: d => { const o = find(d.id); look_at(o); select(o); },
  zoom: d => set_fov(state.fov * (d.k === 'in' ? 1 / C.view.zoom_step : C.view.zoom_step)),
  identify: () => {
    state.slew = null; refresh_sky();
    state.result = E.identify(state.sky, state.axes.forward, aim_error(), C.identify);
    state.answer = state.result.ranked[0] || null; state.target = state.answer; state.con = null; state.moving = null; go('answer');
  },
  swap: d => { state.answer = state.result.ranked.find(o => o.id === d.id); state.target = state.answer; state.moving = null; go('answer'); },
  motion: d => { const y = $('panel').scrollTop; state.moving = d.k; go('answer'); $('panel').scrollTop = y; },
  list: () => go('list'),
  find: d => { look_at(find(d.id)); go('live'); },
  lineup: d => line_up(d.id),
  reset: () => { reset_alignment(); go('live'); },
  copy: async () => { try { await navigator.clipboard.writeText(readings()); $('copy_btn').textContent = 'Copied'; } catch { $('copy_btn').textContent = 'Select the text above to copy'; } },
  save_place: () => {
    const num = id => Number($(id).value.trim().replace(',', '.').replace('\u2212', '-')), lat = num('lat'), lon = num('lon');
    if (!$('lat').value.trim() || !$('lon').value.trim() || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) { $('place_error').textContent = 'Latitude must be between -90 and 90, longitude between -180 and 180.'; return; }
    const city = $('city').value; set_place({ name: city || 'Custom location', lat, lon });
  },
  locate: () => {
    const say = t => { if ($('place_error')) $('place_error').textContent = t; };
    if (!navigator.geolocation) return say('Location isn\u2019t available here. Pick the nearest city.');
    say('Finding you\u2026');
    navigator.geolocation.getCurrentPosition(p => set_place({ name: 'My location', lat: +p.coords.latitude.toFixed(3), lon: +p.coords.longitude.toFixed(3) }), () => say('Location isn\u2019t available here. Pick the nearest city.'), { timeout: 10000, maximumAge: 6e5 });
  },
};
function set_place(p) {
  if (!state.sensor.locked && !state.sensor.absolute) state.sensor.offset = null;
  state.need_place = false; state.place = p; store.set('place', p); refresh_sky(); go('live');
}
$('panel').addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (b) actions[b.dataset.do](b.dataset); });
$('panel').addEventListener('change', e => { if (e.target.id === 'city' && C.places[e.target.value]) [$('lat').value, $('lon').value] = C.places[e.target.value]; });
$('panel').addEventListener('input', e => { if (['lat', 'lon'].includes(e.target.id)) $('city').value = ''; });
$('zoom').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) actions.zoom(b.dataset); });
$('place_btn').onclick = () => go('place');
$('settings_btn').onclick = () => go('settings');

/* ---------- run ---------- */
let sky_at = 0, text_at = 0;
function frame(t) {
  requestAnimationFrame(frame);
  if (t - sky_at > C.view.recompute_ms) { sky_at = t; refresh_sky(); }
  if (state.slew) {
    const s = state.slew, still = matchMedia('(prefers-reduced-motion:reduce)').matches, k = still ? 1 : E.clamp((t - s.t0) / C.view.slew_ms, 0, 1), q = k * k * (3 - 2 * k);
    state.look = { az: E.wrap(s.from.az + E.wrap180(s.to.az - s.from.az) * q), alt: s.from.alt + (s.to.alt - s.from.alt) * q };
    state.axes = E.look_axes(state.look.az, state.look.alt); if (k === 1) state.slew = null;
  }
  if (t - text_at > 200) { text_at = t; tick_text(); }
  draw();
}
addEventListener('resize', resize); resize(); refresh_sky();
{ const o = up_now()[0]; if (o) { state.look = { az: o.az, alt: E.clamp(o.alt - 6, 8, 80) }; state.axes = E.look_axes(state.look.az, state.look.alt); } }
const resume = store.get('resume'); store.set('resume', false);
go(resume ? 'resume' : 'intro');
requestAnimationFrame(frame);
window.constellation = { state, actions, readings, drawn: () => drawn };
}
