// Tonight's moon on the profile page. Plain script, no build step. The systems panel and the visitor counter are
// drawn by the gateway (tools/cloudflare/src/live.js) and need no script.
{
  const $ = (id) => document.getElementById(id);

  /* Tonight's moon, for the reader's own clock and hemisphere.
     The phase is the same everywhere at one instant; what changes with place is which side looks lit. South of the
     equator the moon is seen upside down, so a waxing moon is lit on the left. The hemisphere is guessed from the
     time zone, which needs no permission prompt. */

  const SYNODIC = 29.530588853;
  const KNOWN_NEW = Date.UTC(2000, 0, 6, 18, 14);
  const SOUTH = /^(Australia|Antarctica|America\/(Argentina|Sao_Paulo|Santiago|Montevideo|Asuncion|La_Paz|Lima|Bahia|Recife|Fortaleza|Belem|Maceio|Cuiaba|Campo_Grande|Porto_Velho|Rio_Branco|Punta_Arenas|Araguaina)|Pacific\/(Auckland|Chatham|Fiji|Tongatapu|Apia|Noumea|Efate|Port_Moresby|Tahiti|Easter|Galapagos)|Africa\/(Johannesburg|Maputo|Harare|Lusaka|Windhoek|Gaborone|Maseru|Mbabane|Blantyre|Lubumbashi|Luanda|Dar_es_Salaam|Kinshasa)|Indian\/(Mauritius|Reunion|Antananarivo|Mayotte|Comoro)|Atlantic\/(St_Helena|Stanley|South_Georgia))/;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const south = SOUTH.test(zone);

  function moonAge(date) {
    const days = (date.getTime() - KNOWN_NEW) / 86400000;
    return ((days % SYNODIC) + SYNODIC) % SYNODIC;
  }

  function phaseName(age) {
    const names = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];
    return names[Math.floor(((age / SYNODIC) * 8 + 0.5) % 8)];
  }

  // Bayer 4x4 ordered dither, the same pattern as the haze bands.
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const MARIA = [[0.3, -0.3, 0.2], [0.5, 0.15, 0.15], [0.1, 0.4, 0.13], [-0.25, -0.1, 0.16]];

  function drawMoon() {
    const canvas = $("moon");
    const context = canvas.getContext("2d");
    const size = canvas.width;
    const radius = size * 0.4;
    const age = moonAge(new Date());
    const angle = (2 * Math.PI * age) / SYNODIC;
    // Sun direction seen from the moon: behind it at new moon, in front of it at full; lit on the right while waxing.
    const sunX = Math.sin(angle) * (south ? -1 : 1);
    const sunZ = -Math.cos(angle);
    const ink = getComputedStyle(document.documentElement).getPropertyValue("--color-text").trim() || "#f0eae3";
    const image = context.createImageData(size, size);
    context.fillStyle = ink;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x + 0.5 - size / 2) / radius;
        const dy = (y + 0.5 - size / 2) / radius;
        const d2 = dx * dx + dy * dy;
        let light;
        if (d2 > 1) {
          light = 0.1 * Math.max(0, 1 - (Math.sqrt(d2) - 1) / 0.25);
        } else {
          const dz = Math.sqrt(1 - d2);
          const lit = dx * sunX + dz * sunZ;
          light = lit > 0 ? 0.55 + 0.42 * Math.min(1, lit * 2.5) : 0.07;
          // Maria stay put in the sky, so they flip with the reader's hemisphere too.
          const mx = south ? -dx : dx;
          const my = south ? -dy : dy;
          if (lit > 0 && MARIA.some(([cx, cy, cr]) => (mx - cx) ** 2 + (my - cy) ** 2 < cr * cr)) light -= 0.22;
        }
        const threshold = (BAYER[(y % 4) * 4 + (x % 4)] + 0.5) / 16;
        const i = (y * size + x) * 4;
        if (light > threshold) {
          image.data[i] = r;
          image.data[i + 1] = g;
          image.data[i + 2] = b;
          image.data[i + 3] = 255;
        }
      }
    }
    context.clearRect(0, 0, size, size);
    context.putImageData(image, 0, 0);

    const lit = Math.round(((1 - Math.cos(angle)) / 2) * 100);
    const name = phaseName(age);
    const toFull = (SYNODIC / 2 - age + SYNODIC) % SYNODIC;
    const toNew = SYNODIC - age;
    const days = (n) => (n < 1 ? "tonight" : `in ${Math.round(n)} day${Math.round(n) === 1 ? "" : "s"}`);
    $("moon-phase").textContent = `${name}, ${lit}% lit`;
    $("moon-next").textContent = toFull < toNew ? `full moon ${days(toFull)}` : `new moon ${days(toNew)}`;
    $("moon-where").textContent = `as seen from ${zone.split("/").pop().replaceAll("_", " ")}`;
    canvas.setAttribute("aria-label", `Tonight's moon: ${name.toLowerCase()}, ${lit}% lit`);
  }
  drawMoon();
  setInterval(drawMoon, 10 * 60 * 1000);
}
