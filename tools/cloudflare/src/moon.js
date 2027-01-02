import messages from "./messages.json";
import { SIZE, TONES } from "./moon-map.js";

// Positions use the low-precision formulas from Astronomy Answers, good to a fraction of a degree:
// https://aa.quae.nl/en/reken/hemelpositie.html

const PITCH = 6;
const DISK_SHARE = 0.8;
const SUNSHINE = 1.15;
const EARTHSHINE = 0.17;
const DIMMEST = 0.45;

const RAD = Math.PI / 180;
const DAY = 86_400_000;
const J2000 = Date.UTC(2000, 0, 1, 12);
const OBLIQUITY = 23.4397 * RAD;
const SUN_KM = 149_598_000;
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

const positionAngle = (from, to) =>
  Math.atan2(
    Math.cos(to.dec) * Math.sin(to.ra - from.ra),
    Math.sin(to.dec) * Math.cos(from.dec) - Math.cos(to.dec) * Math.sin(from.dec) * Math.cos(to.ra - from.ra),
  );

const cycle = (d) => {
  const turn = (moon(d).lon - sun(d).lon) / (2 * Math.PI);
  return turn - Math.floor(turn);
};

function next(now, target) {
  const behind = (d) => (target - cycle(d) + 1.5) % 1 - 0.5;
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

export function moonSky(now, latitude, longitude) {
  const d = days(now);
  const s = sun(d);
  const m = moon(d);
  const phi = latitude * RAD;

  const separation = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
  const phaseAngle = Math.atan2(SUN_KM * Math.sin(separation), m.km - SUN_KM * Math.cos(separation));
  const lit = (1 + Math.cos(phaseAngle)) / 2;

  const hourAngle = (280.16 + 360.9856235 * d) * RAD + longitude * RAD - m.ra;
  const altitude = Math.asin(Math.sin(phi) * Math.sin(m.dec) + Math.cos(phi) * Math.cos(m.dec) * Math.cos(hourAngle));
  const parallactic = Math.atan2(Math.sin(hourAngle), Math.tan(phi) * Math.cos(m.dec) - Math.sin(m.dec) * Math.cos(hourAngle));
  const limb = positionAngle(m, s) - parallactic;
  const turn = parallactic - positionAngle(m, ECLIPTIC_POLE);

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

function tone(x, y) {
  const u = Math.min(SIZE - 1.001, Math.max(0, ((x + 1) / 2) * SIZE - 0.5));
  const v = Math.min(SIZE - 1.001, Math.max(0, ((y + 1) / 2) * SIZE - 0.5));
  const i = Math.floor(u);
  const j = Math.floor(v);
  const at = (di, dj) => TONES[(j + dj) * SIZE + i + di];
  const top = at(0, 0) * (1 - u + i) + at(1, 0) * (u - i);
  const bottom = at(0, 1) * (1 - u + i) + at(1, 1) * (u - i);
  return (top * (1 - v + j) + bottom * (v - j)) / 255;
}

function light(x, y, sun, turn) {
  const d2 = x * x + y * y;
  if (d2 > 1) return 0;
  const z = Math.sqrt(1 - d2);
  const lit = x * sun.x + y * sun.y + z * sun.z;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const surface = tone(x * c + y * s, -x * s + y * c);
  const dusk = Math.min(1, Math.max(0, (lit + 0.1) / 0.32));
  const terminator = dusk * dusk * (3 - 2 * dusk);
  const day = surface * terminator * (0.62 + 0.38 * Math.max(0, lit) ** 0.3) * SUNSHINE;
  return { day, night: surface * EARTHSHINE };
}

export function moonSvg(sky, cells = 81) {
  const sunDir = {
    x: -Math.sin(sky.limb) * Math.sin(sky.phaseAngle),
    y: -Math.cos(sky.limb) * Math.sin(sky.phaseAngle),
    z: Math.cos(sky.phaseAngle),
  };
  const size = cells * PITCH;
  const dots = [];
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const x = (((i + 0.5) / cells) * 2 - 1) / DISK_SHARE;
      const y = (((j + 0.5) / cells) * 2 - 1) / DISK_SHARE;
      const point = light(x, y, sunDir, sky.turn);
      if (!point) continue;
      const b = Math.min(1, Math.max(point.day * sky.brightness, point.night));
      if (b <= 0.02) continue;
      const r = (0.7 + 1.8 * b).toFixed(2);
      const opacity = (0.1 + 0.9 * b).toFixed(2);
      dots.push(`<circle cx="${i * PITCH + 1}" cy="${j * PITCH + 1}" r="${r}" fill-opacity="${opacity}"/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="#ebe3e6">${dots.join("")}</svg>`;
}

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

const message = (key, values) => messages[key].replace(/\{(\w+)\}/g, (_, name) => values[name]);

export function moonWords(sky, place, now) {
  const toFull = (sky.nextFull - now) / DAY;
  const toNew = (sky.nextNew - now) / DAY;
  const days = (n) => (n < 1 ? "tonight" : `in ${Math.round(n)} day${Math.round(n) === 1 ? "" : "s"}`);
  const height = sky.altitude > 0 ? `${Math.round(sky.altitude / RAD)}° up` : "below the horizon";
  const lit = Math.round(sky.lit * 100);
  return {
    phase: `${sky.name}, ${lit}% lit`,
    next: toFull < toNew ? message("tonight.fullMoon", { when: days(toFull) }) : message("tonight.newMoon", { when: days(toNew) }),
    where: message("tonight.place", { place: place.name, height }),
    alt: `Tonight's moon: ${sky.name.toLowerCase()}, ${lit}% lit`,
  };
}

export function moonResponse(request, now = Date.now()) {
  const url = new URL(request.url);
  const cells = url.searchParams.get("cells") === "57" ? 57 : 81;
  const { latitude, longitude } = readerPlace(request);
  return new Response(moonSvg(moonSky(now, latitude, longitude), cells), {
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "private, max-age=600",
      "x-robots-tag": "noindex",
    },
  });
}
