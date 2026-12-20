// Tonight's moon for the homepage, drawn on the server as an SVG of dots on the page's 6 px grid, so it shows with
// JavaScript turned off. Each dot grows and brightens with the light on that part of the disk; the shadowed side
// keeps faint dots lit by earthshine, so the whole moon is always there, dimly.
//
// The phase is the same everywhere at one instant; what changes with place is which side looks lit. South of the
// equator the moon is seen upside down, so the drawing turns half a turn there. The reader's hemisphere comes from the
// latitude Cloudflare attaches to the request.

export const SYNODIC = 29.530588853;
const KNOWN_NEW = Date.UTC(2000, 0, 6, 18, 14);
const PITCH = 6;
const DISK = 0.8; // share of the drawing the disk spans
const EARTHSHINE = 0.12;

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

export function moonAge(now) {
  const days = (now - KNOWN_NEW) / 86_400_000;
  return ((days % SYNODIC) + SYNODIC) % SYNODIC;
}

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

// Light reaching one point of the disk (x, y in disk units, north up as seen from this hemisphere), 0 to about 1.
function light(x, y, sunX, sunZ, south) {
  const d2 = x * x + y * y;
  if (d2 > 1) return 0;
  const z = Math.sqrt(1 - d2);
  const lit = x * sunX + z * sunZ;
  // Maria stay put on the moon, so they turn with the reader's view too.
  const a = south ? albedo(-x, -y) : albedo(x, y);
  const terminator = Math.min(1, Math.max(0, lit * 6 + 0.5));
  const day = terminator > 0 ? a * (0.12 + 0.88 * terminator) * (0.62 + 0.38 * Math.max(0, lit) ** 0.3) : 0;
  return Math.max(day, a * EARTHSHINE);
}

/** The moon at `now` as an SVG of `cells` x `cells` dots on a 6 px pitch, dot centres at (6i + 1, 6j + 1) like the
 *  page's ground. `south` turns it for the southern hemisphere. */
export function moonSvg(now, south, cells = 40) {
  const angle = (2 * Math.PI * moonAge(now)) / SYNODIC;
  // Sun direction seen from the moon: behind it at new moon, in front of it at full; lit on the right while waxing.
  const sunX = Math.sin(angle) * (south ? -1 : 1);
  const sunZ = -Math.cos(angle);
  const size = cells * PITCH;
  const dots = [];
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const x = (((i + 0.5) / cells) * 2 - 1) / DISK;
      const y = (((j + 0.5) / cells) * 2 - 1) / DISK;
      const b = Math.min(1, light(x, y, sunX, sunZ, south));
      if (b <= 0.02) continue;
      const r = (0.7 + 1.8 * b).toFixed(2);
      const opacity = (0.1 + 0.9 * b).toFixed(2);
      dots.push(`<circle cx="${i * PITCH + 1}" cy="${j * PITCH + 1}" r="${r}" fill-opacity="${opacity}"/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="#f0eae3">${dots.join("")}</svg>`;
}

export function moonResponse(request, now = Date.now()) {
  const url = new URL(request.url);
  const cells = url.searchParams.get("cells") === "28" ? 28 : 40;
  const south = Number(request.cf?.latitude) < 0;
  return new Response(moonSvg(now, south, cells), {
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      // Per reader (their hemisphere) and the phase moves slowly: ten minutes is plenty fresh.
      "cache-control": "private, max-age=600",
      "x-robots-tag": "noindex",
    },
  });
}
