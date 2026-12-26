import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { build } from '../scripts/build_page.mjs';

const ctx = { console, Math, Date }; ctx.window = ctx; ctx.self = ctx; vm.createContext(ctx);
for (const f of ['vendor/astronomy.js', 'config.js', 'sky_data.js', 'engine.js']) vm.runInContext(readFileSync(new URL('../' + f, import.meta.url), 'utf8'), ctx);
const { E, C, S, A } = vm.runInContext('({E:Engine,C:CONFIG,S:SKY_DATA,A:Astronomy})', ctx);
const DC = { lat: 38.907, lon: -77.037 }, I = C.identify;
const sky = (t, p = DC) => E.sky(new Date(t), p, C, S, A);
const near = (a, b, t, m) => assert.ok(Math.abs(E.wrap180(a - b)) < t, `${m || ''} ${a} vs ${b}`);
const aim = (...a) => E.to_azalt(E.device_axes(...a).forward);
const REFERENCE = [["Moon", 84.365, 26.648], ["Jupiter", 76.896, 5.35], ["Saturn", 240.064, 33.037], ["Sirius", 132.559, 19.424], ["Capella", 60.499, 70.606], ["Betelgeuse", 126.773, 46.076]];
const XMAS = sky('2026-12-26T02:30:00Z'), body = (s, id) => s.bodies.find(b => b.id === id), star = (s, n) => s.stars.find(o => o.name === n);

test('phone pose maps to the right direction', () => {
  near(aim(0, 90, 0).az, 0, .01); near(aim(90, 90, 0).az, 270, .01); near(aim(0, 120, 0).alt, 30, .01); near(aim(0, 120, 0, 40).az, 40, .01);
});
test('compass learned with the phone low holds when it is raised', () => {
  for (let h = 0; h < 360; h += 15) for (const start of [0, 90, 200]) for (const beta of [20, 60]) {
    const alpha = E.wrap(360 - h + start), off = E.compass_offset({ alpha, beta, gamma: 3, heading: h }, C.sensors);
    near(aim(alpha, 130, 0, off).az, h, .01);
  }
  assert.equal(E.compass_offset({ alpha: 0, beta: 120, gamma: 0, heading: 5 }, C.sensors), null);
});
test('magnetic declination', () => { near(E.declination(38.907, -77.037, S.declination), -10.7, .4); near(E.declination(34.05, -118.24, S.declination), 11.3, .4); });
test('positions match Astropy 8.0.3', () => {
  // [name, azimuth, altitude] for DC at 2026-12-26T02:30Z, 1010 hPa, 10 C
  for (const [n, az, alt] of REFERENCE) { const o = body(XMAS, n) || star(XMAS, n); assert.ok(E.separation(o.vec, E.to_vec(az, alt)) < .03, `${n} ${o.az} ${o.alt}`); }
});
test('first answer survives a 10 degree compass error', () => {
  let n = 0, hit = 0, seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, g = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(6.283 * rnd());
  for (let d = 0; d < 360; d += 24) for (const hr of [1, 4, 8]) {
    const s = sky(Date.UTC(2027, 0, 1 + d, hr)); if (s.sun_alt > -9) continue;
    for (const o of E.bright_objects(s, I).slice(0, 5)) for (let k = 0; k < 20; k++) {
      const v = E.to_vec(o.az + g() * 10 / Math.max(.2, Math.cos(o.alt * E.D)), Math.min(89.9, o.alt + g() * 4));
      n++; if (E.identify(s, v, 12, I).ranked[0]?.id === o.id) hit++;
    }
  }
  assert.ok(hit / n >= .8, `${hit}/${n}`);
});
test('the Moon wins only when aimed at', () => {
  const j = body(XMAS, 'Jupiter');
  assert.equal(E.identify(XMAS, E.to_vec(j.az + 8, j.alt), 12, I).ranked[0].id, 'Jupiter');
  assert.equal(E.identify(XMAS, body(XMAS, 'Moon').vec, 12, I).ranked[0].id, 'Moon');
});
test('a precise aim picks faint stars', () => {
  const faint = XMAS.stars.filter(o => o.mag > 3.5 && o.mag < 4.5 && o.alt > 30);
  const hit = faint.filter(o => E.identify(XMAS, o.vec, I.aim_error_drag * 15 / C.view.fov, I).ranked[0]?.id === o.id).length;
  assert.ok(faint.length > 50 && hit / faint.length > .95, `${hit}/${faint.length}`);
});
test('no planets or stars are claimed at noon', () => assert.ok(E.bright_objects(sky('2026-12-25T17:00:00Z'), I).every(o => ['Sun', 'Moon'].includes(o.id))));
test('a patch of sky maps to its constellation', () => {
  for (const [n, c] of [['Sirius', 'CMa'], ['Betelgeuse', 'Ori'], ['Capella', 'Aur'], ['Regulus', 'Leo']]) assert.equal(E.constellation_at(XMAS, star(XMAS, n).vec, A).symbol, c);
});
test('every star, line and label belongs to a known constellation', () => {
  assert.equal(Object.keys(S.constellations).length, 88);
  for (const l of S.lines) assert.ok(S.constellations[l[0]], l[0]);
  assert.ok(S.stars.every(s => S.constellations[s[7]]));
  assert.ok(S.stars.every(s => s[6]) && S.deep.length > 50);
});
test('no two stars share a proper name', () => {
  const names = S.stars.map(s => s[5]).filter(Boolean); assert.equal(new Set(names).size, names.length);
  assert.equal(S.stars.find(s => s[5] === 'Alnair')[7], 'Gru'); assert.equal(S.stars.find(s => s[5] === 'Markab')[7], 'Peg');
});
test('lining up is limited to heights where a small miss stays small', () => {
  const [, top] = I.line_up_alt, miss = 3; assert.ok(Math.asin(Math.sin(miss * E.D) / Math.cos(top * E.D)) / E.D < 7);
});
test('known distances', () => { near(star(XMAS, 'Sirius').ly, 8.6, .1); near(star(XMAS, 'Vega').ly, 25, .5); });
test('built page carries every license notice', () => {
  const html = build(); for (const t of ['Olaf Frohn', 'Redistributions of source code', 'HYG Database by David Nash', 'by-sa/4.0', 'Don Cross', 'Permission is hereby granted']) assert.ok(html.includes(t), t);
});
test('built page is one file with no outside loads', () => {
  const html = build(); assert.ok(!/<script[^>]+src=|<link[^>]+href=|@import|url\(/i.test(html.replace(/\/\*[\s\S]*?\*\//g, '')));
});
