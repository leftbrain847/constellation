// Every tunable lives here. Angles are degrees, magnitudes are astronomical (lower = brighter).
const CONFIG = {
  view: {
    fov: 62, fov_min: 8, fov_max: 80, zoom_step: 1.6,
    line_alpha: 0.2, recompute_ms: 5000, slew_ms: 700,
    // field of view -> faintest magnitude: zooming in reveals more
    star_max_mag: [[8, 6], [30, 6], [45, 5.6], [62, 5], [80, 4.6]],
    deep_max_mag: [[8, 7.5], [25, 6.6], [45, 5], [62, 4], [80, 3.2]],
    label_max_mag: [[8, 6], [14, 4.6], [25, 3.4], [40, 2.4], [62, 1.7], [80, 1.2]],
    planet_max_mag: [[8, 8], [35, 6], [62, 5]],
  },

  // tapping the sky: nearest thing wins, with a nudge toward brighter ones
  tap: { radius_px: 30, mag_px: 2.2, move_px: 9 },

  sensors: {
    smoothing: 0.18,            // 0..1, higher = snappier and shakier
    compass_beta: [10, 75],     // only trust the compass between nearly flat and nearly upright
    compass_max_roll: 25,
    compass_smoothing: 0.08,
    apply_declination: true,    // iPhone and Android headings are magnetic north
    silence_ms: 2500,           // no readings for this long = sensors unavailable
  },

  identify: {
    list_max_mag: 2.6,          // faintest thing in "Brightest things up now"
    aim_error_min: 7,           // assumed aiming error even with a perfect compass
    aim_error_max: 22,
    aim_error_default: 12,
    aim_error_calibrated: 4,
    line_up_alt: [3, 60],       // only line up on things this high: near overhead, a small miss swings the whole map
    line_up_max_mag: 3,
    aim_error_drag: 1.5,        // at the default zoom; shrinks as you zoom in
    // the better the aim, the fainter it looks and the less brightness counts: [aim error, faintest magnitude, brightness weight]
    precision: [[0.2, 6, 0.25], [1.5, 5, 0.4], [4, 4, 0.75], [7, 3, 1.1], [22, 2.6, 1.1]],
    deep_penalty: 0.4,          // clusters and galaxies look fainter than their magnitude
    familiar_mag: { Moon: -1, Sun: -1 }, // everyone knows these, so they pull no harder than a bright planet
    max_sigma: 2.6,             // beyond this many aim errors away, it isn't a match
    min_altitude: 0.5,
    extinction_per_airmass: 0.22,
    sure: 0.8, likely: 0.5,     // confidence cut-offs for the wording
    runners_up: 5, runner_min: 0.02,
  },

  // sun altitude -> faintest magnitude an eye can pick out
  daylight: [[-90, 9], [-18, 9], [-12, 4], [-8, 2.2], [-6, 1], [-3, -1], [0, -3.8], [6, -6], [90, -6]],

  bodies: ['Moon', 'Venus', 'Jupiter', 'Mars', 'Saturn', 'Mercury', 'Uranus', 'Neptune', 'Sun'],

  colors: {
    accent: '#ffd98a',
    sky_day: ['#8fc1e8', '#2f6fb0', '#16467e'],      // horizon, middle, overhead
    sky_dusk: ['#e79a6c', '#4d4f8c', '#141b4a'],
    sky_night: ['#25335f', '#0d1534', '#050818'],
    ground_day: '#27402f', ground_night: '#03050c',
    bodies: { Sun: '#fff3c4', Moon: '#f4f1e6', Mercury: '#d9cbb8', Venus: '#fffbe8', Mars: '#ff9a66', Jupiter: '#ffe6bd', Saturn: '#f3d58f', Uranus: '#b9ecec', Neptune: '#9db8ff' },
    deep: '#a9c6ff', constellation: '#8ea2dd',
  },

  // how to recognise each one; {con} is filled with the constellation it sits in now
  notes: {
    Sun: 'Never look at it directly.',
    Moon: 'Our only natural satellite, about 239,000 miles away.',
    Mercury: 'Only ever seen low, soon after sunset or before sunrise.',
    Venus: 'The brightest planet. A steady white light, seen in the evening or morning, never in the middle of the night.',
    Mars: 'Look for a steady orange tint. Its brightness changes a lot over two years.',
    Jupiter: 'A steady cream-white light. Binoculars can show up to four of its moons beside it.',
    Saturn: 'A steady pale-gold light. A small telescope shows the rings.',
    Uranus: 'Just at the limit of the naked eye. Binoculars show a tiny blue-green dot.',
    Neptune: 'Too faint for the naked eye. You need binoculars or a telescope.',
    Sirius: 'The brightest star in the night sky. When low, it flashes red, blue and white, so it is often mistaken for an aircraft.',
    Canopus: 'The second-brightest star in the night sky.',
    Arcturus: 'An orange giant. Follow the curve of the Big Dipper\u2019s handle to reach it.',
    Vega: 'Blue-white, and one corner of the Summer Triangle.',
    Capella: 'Yellowish and high in northern winter. When low, it flashes colors.',
    Rigel: 'The blue-white foot of Orion.',
    Betelgeuse: 'The orange shoulder of Orion, a red supergiant.',
    Procyon: 'One corner of the Winter Triangle, with Sirius and Betelgeuse.',
    Aldebaran: 'The orange eye of Taurus, the bull.',
    Altair: 'One corner of the Summer Triangle.',
    Deneb: 'The tail of Cygnus, the swan, and one corner of the Summer Triangle.',
    Antares: 'The red heart of Scorpius. Often mistaken for Mars.',
    Spica: 'Blue-white. Follow the Big Dipper\u2019s handle to Arcturus, then on to Spica.',
    Polaris: 'The North Star. It barely moves all night. Not especially bright.',
    Pollux: 'The brighter of the two Gemini twins, beside Castor.',
    Castor: 'One of the two Gemini twins, beside Pollux.',
    Regulus: 'The heart of Leo, the lion.',
    Fomalhaut: 'Often called the loneliest star, with few bright neighbours.',
  },

  // catalog id -> [name, note]
  deep_names: {
    M31: ['Andromeda Galaxy', 'About 2.5 million light-years away: the farthest thing most people can see without a telescope. Looks like a faint smudge.'],
    M33: ['Triangulum Galaxy', 'A neighboring spiral galaxy. Hard to see without binoculars.'],
    M42: ['Orion Nebula', 'A cloud where stars are forming, in Orion\u2019s sword. Looks like a fuzzy star.'],
    M44: ['Beehive Cluster', 'A swarm of stars in Cancer. Lovely in binoculars.'],
    M45: ['Pleiades', 'Also called the Seven Sisters. Looks like a tiny, misty dipper.'],
    'Mel 25': ['Hyades', 'The V-shaped face of Taurus, the bull.'],
    'Mel 20': ['Alpha Persei Cluster', 'A loose group of stars around Mirfak.'],
    'Mel 111': ['Coma Star Cluster', 'A wide, faint scatter of stars.'],
    'h Per': ['Double Cluster', 'Two star clusters side by side, between Perseus and Cassiopeia.'],
    'Cr 399': ['Coathanger', 'A group shaped like an upside-down coat hanger in binoculars.'],
    'IC 2602': ['Southern Pleiades', ''], 'LMC': ['Large Magellanic Cloud', 'A small galaxy that orbits ours. Looks like a torn-off piece of the Milky Way.'], 'SMC': ['Small Magellanic Cloud', 'A small galaxy that orbits ours.'],
    '47 Tuc': ['47 Tucanae', 'One of the brightest globular clusters.'], '\u03c9 Cen': ['Omega Centauri', 'The brightest globular cluster in the sky.'], '\u03b7 Car': ['Carina Nebula', 'A huge cloud where stars are forming.'],
    M13: ['Great Hercules Cluster', 'A ball of several hundred thousand stars.'], M24: ['Sagittarius Star Cloud', 'A bright patch of the Milky Way.'],
  },
  deep_types: { oc: 'Star cluster', gc: 'Globular cluster', sfr: 'Nebula', en: 'Nebula', s: 'Galaxy', sd: 'Galaxy', i: 'Galaxy', pn: 'Planetary nebula', snr: 'Supernova remnant', pos: 'Star cloud' },

  // magnitude as seen now, after dimming near the horizon -> what it takes
  visibility: [[1.5, 'Easy to see, even from a city.'], [3, 'Visible from most suburbs.'], [4.8, 'Needs a fairly dark sky.'], [6.2, 'Needs a very dark sky, or binoculars.'], [99, 'Needs binoculars or a telescope.']],

  motion_answers: {
    still: 'Then this answer stands. Planets shine steadily; stars twinkle.',
    twinkle: 'If it isn\u2019t moving, that\u2019s twinkling: the air is bending its light. Bright things low in the sky flash the most.',
    glide: 'Then it\u2019s not {name}. A steady light that crosses the sky in a few minutes is a satellite, possibly the Space Station. This version can\u2019t say which one.',
    blink: 'Then it\u2019s not {name}. Blinking or red and green lights that move mean an aircraft. This version can\u2019t say which flight.',
  },

  default_place: 'Washington, DC',
  // first-run guess from the phone's time zone; the person can change it
  zone_place: { 'America/New_York': 'Washington, DC', 'America/Los_Angeles': 'Los Angeles', 'America/Chicago': 'Chicago', 'America/Denver': 'Denver', 'America/Phoenix': 'Phoenix', 'America/Guayaquil': 'Quito', 'America/Lima': 'Lima', 'America/Bogota': 'Bogotá', 'America/Mexico_City': 'Mexico City', 'Europe/London': 'London', 'Europe/Madrid': 'Madrid' },
  places: {
    'Washington, DC': [38.907, -77.037], 'New York': [40.713, -74.006], 'Boston': [42.360, -71.059], 'Philadelphia': [39.953, -75.165], 'Atlanta': [33.749, -84.388], 'Miami': [25.762, -80.192], 'Chicago': [41.878, -87.630], 'Dallas': [32.777, -96.797], 'Houston': [29.760, -95.370], 'Denver': [39.739, -104.990], 'Phoenix': [33.448, -112.074], 'Las Vegas': [36.170, -115.140], 'Los Angeles': [34.052, -118.244], 'San Francisco': [37.775, -122.419], 'Portland': [45.515, -122.678], 'Seattle': [47.606, -122.332], 'Mexico City': [19.433, -99.133], 'Bogotá': [4.711, -74.072], 'Quito': [-0.181, -78.468], 'Lima': [-12.046, -77.043], 'London': [51.507, -0.128], 'Madrid': [40.417, -3.704],
  },
};
