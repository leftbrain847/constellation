// Pure sky and sensor maths. No page access, so it can be tested in Node.
// World frame is [east, north, up]. Azimuth is degrees clockwise from true north.
const Engine = (() => {
  const D = Math.PI / 180;
  const wrap = d => ((d % 360) + 360) % 360;
  const wrap180 = d => wrap(d + 180) - 180;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = v => { const n = Math.hypot(...v) || 1; return v.map(x => x / n); };
  const to_vec = (az, alt) => [Math.sin(az * D) * Math.cos(alt * D), Math.cos(az * D) * Math.cos(alt * D), Math.sin(alt * D)];
  const to_azalt = v => ({ az: wrap(Math.atan2(v[0], v[1]) / D), alt: Math.asin(clamp(v[2], -1, 1)) / D });
  const separation = (a, b) => Math.acos(clamp(dot(a, b), -1, 1)) / D;
  const interp = (table, x) => {
    for (let i = 1; i < table.length; i++) if (x <= table[i][0]) {
      const [x0, y0] = table[i - 1], [x1, y1] = table[i];
      return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
    }
    return table[table.length - 1][1];
  };

  function declination(lat, lon, data) {
    const g = data.grid, y = clamp((lat - data.lat_min) / data.lat_step, 0, g.length - 1.001);
    const x = clamp((wrap180(lon) - data.lon_min) / data.lon_step, 0, g[0].length - 1.001);
    const i = Math.floor(y), j = Math.floor(x), fy = y - i, fx = x - j;
    const mix = (a, b, t) => a + wrap180(b - a) * t;
    return wrap180(mix(mix(g[i][j], g[i][j + 1], fx), mix(g[i + 1][j], g[i + 1][j + 1], fx), fy));
  }

  // Phone axes in the world frame, from W3C angles (Z-X'-Y''). yaw_offset turns the result clockwise.
  function device_axes(alpha, beta, gamma, yaw_offset = 0, screen_angle = 0) {
    const a = (alpha - yaw_offset) * D, b = beta * D, g = gamma * D;
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
    const x = [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg, -cb * sg];
    const y = [-sa * cb, ca * cb, sb];
    const z = [ca * sg + sa * sb * cg, sa * sg - ca * sb * cg, cb * cg];
    const s = screen_angle * D, c = Math.cos(s), n = Math.sin(s);
    return { right: x.map((v, i) => v * c - y[i] * n), up: x.map((v, i) => v * n + y[i] * c), forward: z.map(v => -v) };
  }

  function look_axes(az, alt) {
    const forward = to_vec(az, alt), right = [Math.cos(az * D), -Math.sin(az * D), 0];
    return { right, up: cross(right, forward), forward };
  }

  // How far the page's alpha is from the compass. Null when the pose makes the compass unreliable.
  function compass_offset(e, cfg) {
    const { alpha, beta, gamma, heading } = e;
    if (!Number.isFinite(heading) || beta < cfg.compass_beta[0] || beta > cfg.compass_beta[1] || Math.abs(gamma) > cfg.compass_max_roll) return null;
    return wrap180(heading - (360 - alpha));
  }

  function sky(date, place, cfg, data, A) {
    const obs = new A.Observer(place.lat, place.lon, 0), time = A.MakeTime(date);
    const rot = A.Rotation_EQJ_HOR(time, obs).rot;
    // library horizon frame is [north, west, up]
    const turn = (ra, dec) => {
      const c = Math.cos(dec * D), v = [c * Math.cos(ra * D), c * Math.sin(ra * D), Math.sin(dec * D)];
      const h = [0, 1, 2].map(k => rot[0][k] * v[0] + rot[1][k] * v[1] + rot[2][k] * v[2]);
      const p = to_azalt([-h[1], h[0], h[2]]);
      const alt = p.alt + A.Refraction('normal', p.alt);
      return { az: p.az, alt, vec: to_vec(p.az, alt) };
    };
    const bodies = cfg.bodies.map(id => {
      const eq = A.Equator(id, time, obs, true, true), h = A.Horizon(time, obs, eq.ra, eq.dec, 'normal');
      const ill = A.Illumination(id, time), con_ = A.Constellation(...(e => [e.ra, e.dec])(A.Equator(id, time, obs, false, true)));
      return { id, name: id === 'Moon' || id === 'Sun' ? 'The ' + id : id, short: id, kind: id === 'Moon' ? 'moon' : id === 'Sun' ? 'sun' : 'planet', mag: ill.mag, au: ill.geo_dist, con: con_.name, con_id: con_.symbol, az: h.azimuth, alt: h.altitude, vec: to_vec(h.azimuth, h.altitude), lit: ill.phase_fraction };
    });
    const stars = data.stars.map(([hip, ra, dec, mag, bv, proper, catalog, c, ly]) => {
      const name = proper || catalog;
      return { id: 'hip' + hip, name, short: name, proper: !!proper, catalog, kind: 'star', mag, bv, con_id: c, con: data.constellations[c]?.[0] || '', ly, ...turn(ra, dec) };
    });
    const deep = data.deep.map(([id, ra, dec, mag, type, nick]) => {
      const [name, note] = cfg.deep_names[id] || [nick || id, ''];
      return { id, name, short: name, kind: 'deep', type, mag, note, catalog: id, ...turn(ra, dec) };
    });
    const lines = data.lines.map(([con, l]) => ({ con, pts: l.map(([ra, dec]) => turn(ra, dec).vec) }));
    const constellations = Object.entries(data.constellations).map(([id, [name, meaning, , ra, dec]]) => ({ id, name, short: name, meaning, kind: 'constellation', ...turn(ra, dec) }));
    const sun_alt = bodies.find(b => b.id === 'Sun').alt;
    return { date, bodies, stars, deep, constellations, lines, rot, sun_alt, limit: interp(cfg.daylight, sun_alt) };
  }

  const airmass = alt => 1 / (Math.sin(Math.max(alt, 0) * D) + 0.50572 * Math.pow(Math.max(alt, 0) + 6.07995, -1.6364));
  const seen_mag = (o, cfg) => o.mag + cfg.extinction_per_airmass * (airmass(o.alt) - 1);

  // Which constellation's patch of sky a direction falls in.
  function constellation_at(s, vec, A) {
    const h = [vec[1], -vec[0], vec[2]], v = [0, 1, 2].map(j => dot(s.rot[j], h));
    return A.Constellation(wrap(Math.atan2(v[1], v[0]) / D) / 15, Math.asin(clamp(v[2], -1, 1)) / D);
  }

  const bright_objects = (s, cfg, max_mag = cfg.list_max_mag) => [...s.bodies, ...s.stars, ...s.deep.map(o => ({ ...o, dim: cfg.deep_penalty }))]
    .filter(o => o.mag + (o.dim || 0) <= max_mag && o.alt >= cfg.min_altitude).map(o => ({ ...o, seen: seen_mag(o, cfg) + (o.dim || 0) }))
    .filter(o => o.kind === 'sun' || o.seen <= Math.min(s.limit, max_mag + 1.5)).sort((a, b) => a.seen - b.seen);

  // Rank by closeness to the aim point and by brightness, then normalise into shares.
  function identify(s, aim, aim_error, cfg) {
    const p = cfg.precision, max_mag = interp(p, clamp(aim_error, p[0][0], 99)), weight = interp(p.map(r => [r[0], r[2]]), clamp(aim_error, p[0][0], 99));
    const all = bright_objects(s, cfg, max_mag).map(o => ({ ...o, sep: separation(aim, o.vec) }));
    const hits = all.filter(o => o.sep <= aim_error * cfg.max_sigma);
    const score = o => -0.5 * (o.sep / aim_error) ** 2 - weight * (cfg.familiar_mag[o.id] ?? o.seen);
    const top = Math.max(...hits.map(score)), w = hits.map(o => Math.exp(score(o) - top)), sum = w.reduce((a, b) => a + b, 0);
    const ranked = hits.map((o, i) => ({ ...o, share: w[i] / sum })).sort((a, b) => b.share - a.share);
    const nearest = [...all].sort((a, b) => a.sep - b.sep)[0] || null;
    return { ranked, nearest };
  }

  const compass_word = az => ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round(wrap(az) / 45) % 8];
  const height_word = alt => alt < 15 ? 'very low' : alt < 30 ? 'low' : alt < 55 ? 'halfway up' : alt < 75 ? 'high' : 'nearly overhead';
  const color_word = bv => bv < -0.02 ? 'Blue-white' : bv < 0.3 ? 'White' : bv < 0.6 ? 'Yellow-white' : bv < 1 ? 'Yellow' : bv < 1.4 ? 'Orange' : 'Red-orange';
  const round_2 = x => x < 20 ? +x.toFixed(1) : x < 100 ? Math.round(x) : +x.toPrecision(2);
  const star_color = bv => bv < -0.02 ? '#bcd0ff' : bv < 0.3 ? '#eef2ff' : bv < 0.6 ? '#fffbee' : bv < 1 ? '#fff0c9' : bv < 1.4 ? '#ffd9a0' : '#ffb98a';

  return { D, wrap, wrap180, clamp, dot, cross, unit, to_vec, to_azalt, separation, interp, declination, device_axes, look_axes, compass_offset, sky, bright_objects, identify, compass_word, height_word, star_color, color_word, round_2, constellation_at, seen_mag };
})();
if (typeof module !== 'undefined') module.exports = Engine;
