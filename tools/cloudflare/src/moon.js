// Tonight's moon for the homepage, drawn on the server as an SVG of dots on the page's 6 px grid, so it shows with
// JavaScript turned off. Each dot grows and brightens with the light on that part of the disk; the shadowed side
// keeps faint dots lit by earthshine, so the whole moon is always there, dimly.
//
// It is drawn as the reader would see it from where they are (the place Cloudflare attaches to the request): the
// phase from where the sun and moon really are, the tilt from where the moon stands in their sky, and the brightness
// from both. The Tonight card's words come from the same numbers (see `moonSky`).
//
// Positions use the low-precision formulas from Astronomy Answers (https://aa.quae.nl/en/reken/hemelpositie.html),
// good to a fraction of a degree, which is far finer than a dot.

const PITCH = 6;
const DISK = 0.8; // share of the drawing the disk spans
const EARTHSHINE = 0.12;
// The lit side's brightness runs from DIMMEST (a thin crescent, or a moon below the horizon) to 1 (full and high), so a
// dim moon still stands clear of its earthshine and keeps its shape.
const DIMMEST = 0.45;

const RAD = Math.PI / 180;
const DAY = 86_400_000;
const J2000 = Date.UTC(2000, 0, 1, 12);
const OBLIQUITY = 23.4397 * RAD;
const SUN_KM = 149_598_000;
// Where the ecliptic's north pole sits on the sky. The moon's axis stays within 1.5° of it, so it stands in for the
// moon's own north when tilting the drawing.
const ECLIPTIC_POLE = { ra: 270 * RAD, dec: 66.5603 * RAD };

const days = (now) => (now - J2000) / DAY;
const equatorial = (lon, lat) => ({
  ra: Math.atan2(Math.sin(lon) * Math.cos(OBLIQUITY) - Math.tan(lat) * Math.sin(OBLIQUITY), Math.cos(lon)),
  dec: Math.asin(Math.sin(lat) * Math.cos(OBLIQUITY) + Math.cos(lat) * Math.sin(OBLIQUITY) * Math.sin(lon)),
});

function sun(d) {
  const m = (357.5291 + 0.98560028 * d) * RAD;
  const center = (1.9148 * Math.sin(m) + 0.02 * Math.sin(2 * m) + 0.0003 * Math.sin(3 * m)) * RAD;
  const lon = m + center + 102.9372 * RAD + Math.PI;
  return { lon, ...equatorial(lon, 0) };
}

function moon(d) {
  const l = (218.316 + 13.176396 * d) * RAD;
  const m = (134.963 + 13.064993 * d) * RAD;
  const f = (93.272 + 13.22935 * d) * RAD;
  const lon = l + 6.289 * RAD * Math.sin(m);
  const lat = 5.128 * RAD * Math.sin(f);
  return { lon, km: 385_001 - 20_905 * Math.cos(m), ...equatorial(lon, lat) };
}

// Position angle of `to` as seen from `from` on the sky: from celestial north, turning through east.
const positionAngle = (from, to) =>
  Math.atan2(
    Math.cos(to.dec) * Math.sin(to.ra - from.ra),
    Math.sin(to.dec) * Math.cos(from.dec) - Math.cos(to.dec) * Math.sin(from.dec) * Math.cos(to.ra - from.ra),
  );

// How far the moon has gone round from the sun, 0 at new moon and 0.5 at full.
const cycle = (d) => {
  const turn = (moon(d).lon - sun(d).lon) / (2 * Math.PI);
  return turn - Math.floor(turn);
};

// The next moment the cycle reaches `target` (0 new, 0.5 full), found hour by hour and then halved down to a minute.
function next(now, target) {
  const behind = (d) => (target - cycle(d) + 1.5) % 1 - 0.5; // how far short of the target, -0.5 to 0.5
  let a = days(now);
  for (let step = 0; step < 31 * 24 && !(behind(a) > 0 && behind(a + 1 / 24) <= 0); step++) a += 1 / 24;
  let b = a + 1 / 24;
  while (b - a > 1 / 1440) {
    const mid = (a + b) / 2;
    if (behind(mid) > 0) a = mid;
    else b = mid;
  }
  return J2000 + b * DAY;
}

const NAMES = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];

/**
 * The moon at `now` for a reader at `latitude`, `longitude` (degrees). Returns its phase and the angles the drawing
 * needs, all in radians: `phaseAngle` (sun-moon-earth, 0 at full), `limb` (the lit side's direction, from straight
 * up, turning left), `turn` (how far the moon's north is turned from straight up, turning right), `altitude`, plus
 * `brightness` (0 to 1, for the dots), `lit` (0 to 1), `name`, and `nextFull` / `nextNew` (ms).
 */
export function moonSky(now, latitude, longitude) {
  const d = days(now);
  const s = sun(d);
  const m = moon(d);
  const phi = latitude * RAD;

  // Phase, from the sun's and moon's separation and their distances.
  const separation = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
  const phaseAngle = Math.atan2(SUN_KM * Math.sin(separation), m.km - SUN_KM * Math.cos(separation));
  const lit = (1 + Math.cos(phaseAngle)) / 2;

  // Where the moon stands in the reader's sky. The parallactic angle is how far celestial north leans from straight up
  // there: it tilts the whole moon, and it is why the crescent lies on its back near the tropics and leans as it sets.
  const hourAngle = (280.16 + 360.9856235 * d) * RAD + longitude * RAD - m.ra;
  const altitude = Math.asin(Math.sin(phi) * Math.sin(m.dec) + Math.cos(phi) * Math.cos(m.dec) * Math.cos(hourAngle));
  const parallactic = Math.atan2(Math.sin(hourAngle), Math.tan(phi) * Math.cos(m.dec) - Math.sin(m.dec) * Math.cos(hourAngle));
  const limb = positionAngle(m, s) - parallactic;
  const turn = parallactic - positionAngle(m, ECLIPTIC_POLE);

  // Brightness as seen: the moon's magnitude by phase (Allen), per lit area, dimmed by the air near the horizon.
  // Full moon is 1; a quarter moon's lit half is about a fifth as bright. A 0.35 power squeezes that range into
  // steps the eye can follow, laid between DIMMEST and 1.
  const degrees = phaseAngle / RAD;
  const fromFull = 0.026 * degrees + 4e-9 * degrees ** 4;
  const sinAlt = Math.sin(altitude);
  const airmass = 1 / (Math.max(0, sinAlt) + 0.025 * Math.exp(-11 * Math.max(0, sinAlt)));
  const extinction = altitude > 0 ? 0.2 * (airmass - 1) : Infinity;
  const surface = 10 ** (-0.4 * (fromFull + extinction)) / Math.max(lit, 0.01);
  const brightness = DIMMEST + (1 - DIMMEST) * Math.min(1, surface) ** 0.35;

  const phase = cycle(d);
  return {
    phaseAngle,
    limb,
    turn,
    altitude,
    brightness,
    lit,
    name: NAMES[Math.floor((phase * 8 + 0.5) % 8)],
    nextFull: next(now, 0.5),
    nextNew: next(now, 0),
  };
}

// Near-side maria as soft ellipses, in disk units with north up and east to the right: x, y, rx, ry, depth.
const MARIA = [
  [-0.58, -0.02, 0.3, 0.48, 0.42], // Oceanus Procellarum
  [-0.3, -0.45, 0.27, 0.24, 0.45], // Imbrium
  [0.2, -0.42, 0.16, 0.15, 0.42], // Serenitatis
  [0.34, -0.12, 0.2, 0.17, 0.4], // Tranquillitatis
  [0.68, -0.3, 0.11, 0.13, 0.48], // Crisium
  [0.6, 0.1, 0.12, 0.16, 0.36], // Fecunditatis
  [0.4, 0.3, 0.09, 0.09, 0.36], // Nectaris
  [-0.2, 0.36, 0.17, 0.13, 0.32], // Nubium
  [-0.52, 0.33, 0.1, 0.1, 0.36], // Humorum
  [0, -0.72, 0.42, 0.07, 0.3], // Frigoris
  [0.05, -0.24, 0.09, 0.06, 0.32], // Vaporum
  [-0.05, 0.02, 0.1, 0.09, 0.25], // Sinus Medii
];
// Bright craters: x, y, radius, brightness, rays.
const CRATERS = [
  [-0.15, 0.68, 0.035, 0.45, true], // Tycho
  [-0.32, -0.2, 0.04, 0.3, true], // Copernicus
  [-0.6, -0.12, 0.025, 0.3, false], // Kepler
  [-0.75, -0.38, 0.02, 0.6, false], // Aristarchus
  [0.55, 0.62, 0.03, 0.2, false],
  [0.25, 0.75, 0.04, 0.15, false],
  [-0.4, 0.72, 0.035, 0.15, false],
  [0.75, 0.35, 0.025, 0.25, false],
];
// Fine highland texture: frequency, weight and four fixed phases.
const TEXTURE = [
  [9, 0.05, [0.538, 1.487, 5.032]],
  [19, 0.04, [0.591, 2.72, 3.008]],
  [37, 0.03, [4.613, 0.714, 2.457]],
];

function albedo(x, y) {
  let a = 0.92;
  for (const [cx, cy, rx, ry, depth] of MARIA) {
    const e = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
    a -= depth * Math.max(0, Math.min(1, 1.25 - e)) ** 0.6 * 1.15;
  }
  for (const [f, w, [p0, p1, p2]] of TEXTURE) a += w * Math.sin(x * f + p0) * Math.sin(y * f * 1.1 + p1) + w * Math.sin((x + y) * f * 0.8 + p2);
  for (const [cx, cy, r, bright, rays] of CRATERS) {
    const d = Math.hypot(x - cx, y - cy);
    a += bright * Math.exp(-((d / r) ** 2));
    a -= 0.12 * Math.exp(-(((d - r * 1.6) / (r * 0.5)) ** 2));
    if (rays && d > r * 1.5) a += 0.18 * Math.cos(Math.atan2(y - cy, x - cx) * 9 + cx * 7) ** 12 * Math.exp(-d / 0.45);
  }
  return Math.min(1.25, Math.max(0.25, a));
}

// Light reaching one point of the disk (x, y in disk units, straight up is -y), 0 to about 1. `sun` is the sun's
// direction from the moon in the same frame (z towards the reader); `turn` rotates the map of maria and craters.
function light(x, y, sun, turn) {
  const d2 = x * x + y * y;
  if (d2 > 1) return 0;
  const z = Math.sqrt(1 - d2);
  const lit = x * sun.x + y * sun.y + z * sun.z;
  // Back onto the map, which has the moon's north up: undo the turn.
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const a = albedo(x * c + y * s, -x * s + y * c);
  const terminator = Math.min(1, Math.max(0, lit * 6 + 0.5));
  const day = terminator > 0 ? a * (0.12 + 0.88 * terminator) * (0.62 + 0.38 * Math.max(0, lit) ** 0.3) : 0;
  return { day, night: a * EARTHSHINE };
}

/** The moon `sky` (from `moonSky`) as an SVG of `cells` x `cells` dots on a 6 px pitch, dot centres at (6i + 1, 6j + 1)
 *  like the page's ground. */
export function moonSvg(sky, cells = 81) {
  // The sun seen from the moon: behind it at new moon (z = -1), in front at full, off to the lit side between.
  const sunDir = {
    x: -Math.sin(sky.limb) * Math.sin(sky.phaseAngle),
    y: -Math.cos(sky.limb) * Math.sin(sky.phaseAngle),
    z: Math.cos(sky.phaseAngle),
  };
  const size = cells * PITCH;
  const dots = [];
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const x = (((i + 0.5) / cells) * 2 - 1) / DISK;
      const y = (((j + 0.5) / cells) * 2 - 1) / DISK;
      const point = light(x, y, sunDir, sky.turn);
      if (!point) continue;
      const b = Math.min(1, Math.max(point.day * sky.brightness, point.night));
      if (b <= 0.02) continue;
      const r = (0.7 + 1.8 * b).toFixed(2);
      const opacity = (0.1 + 0.9 * b).toFixed(2);
      dots.push(`<circle cx="${i * PITCH + 1}" cy="${j * PITCH + 1}" r="${r}" fill-opacity="${opacity}"/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="#f0eae3">${dots.join("")}</svg>`;
}

// The reader's place, from Cloudflare. Without one (local development) the moon is drawn as seen from Greenwich.
export function readerPlace(request) {
  const cf = request.cf ?? {};
  const latitude = Number(cf.latitude);
  const longitude = Number(cf.longitude);
  const known = Number.isFinite(latitude) && Number.isFinite(longitude) && cf.latitude !== undefined;
  return {
    latitude: known ? latitude : 51.48,
    longitude: known ? longitude : 0,
    name: known ? cf.city || cf.country || "where you are" : "Greenwich",
  };
}

/** The Tonight card's three lines for `sky` (from `moonSky`) at `now`, seen from `place` (from `readerPlace`). */
export function moonWords(sky, place, now) {
  const toFull = (sky.nextFull - now) / DAY;
  const toNew = (sky.nextNew - now) / DAY;
  const days = (n) => (n < 1 ? "tonight" : `in ${Math.round(n)} day${Math.round(n) === 1 ? "" : "s"}`);
  const height = sky.altitude > 0 ? `${Math.round(sky.altitude / RAD)}° up` : "below the horizon";
  const lit = Math.round(sky.lit * 100);
  return {
    phase: `${sky.name}, ${lit}% lit`,
    next: toFull < toNew ? `full moon ${days(toFull)}` : `new moon ${days(toNew)}`,
    where: `as seen from ${place.name}, ${height}`,
    alt: `Tonight's moon: ${sky.name.toLowerCase()}, ${lit}% lit`,
  };
}

export function moonResponse(request, now = Date.now()) {
  const url = new URL(request.url);
  // A smaller grid on phones, so the drawing keeps the ground's pitch at its smaller size.
  const cells = url.searchParams.get("cells") === "57" ? 57 : 81;
  const { latitude, longitude } = readerPlace(request);
  return new Response(moonSvg(moonSky(now, latitude, longitude), cells), {
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      // Per reader (their place), and the moon turns slowly across the sky: ten minutes is plenty fresh.
      "cache-control": "private, max-age=600",
      "x-robots-tag": "noindex",
    },
  });
}
