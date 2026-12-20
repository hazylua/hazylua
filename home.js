// The profile page's live parts: the systems panel, the visitor counter, and tonight's moon.
// Plain script, no build step. Everything that moves stops while the reader asks for reduced motion.
{
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const $ = (id) => document.getElementById(id);

  /* Systems: each path on the site, pinged from the reader's browser. The beat is the last 24 response times. */

  const systems = [
    { path: "/", note: "this page and the gateway" },
    { path: "/designs/", note: "design systems and tools" },
    { path: "/agents/", note: "instructions for coding agents" },
    { path: "/finances/", note: "my ledger, behind a sign-in" },
    { path: "/violentmonkey-scripts/", note: "userscripts" },
    { path: "/logs/", note: "browsing logger" },
  ];
  const BEATS = 24;
  const list = $("systems-list");

  for (const system of systems) {
    const row = document.createElement("li");
    row.className = "system";
    row.dataset.state = "wait";
    row.innerHTML = '<span class="system-state">[WAIT]</span><a class="system-path"></a><span class="system-note"></span>'
      + '<span class="system-beat" aria-hidden="true"></span><span class="system-ms">… ms</span>';
    row.querySelector(".system-path").href = system.path;
    row.querySelector(".system-path").textContent = system.path;
    row.querySelector(".system-note").textContent = system.note;
    const beat = row.querySelector(".system-beat");
    for (let i = 0; i < BEATS; i++) beat.append(document.createElement("span"));
    list.append(row);
    system.row = row;
    system.times = [];
  }

  async function ping(system) {
    const started = performance.now();
    let up = false;
    try {
      // Any answer below 500 means the Worker for that path is running, even a sign-in redirect or a 404.
      const response = await fetch(system.path, { method: "HEAD", cache: "no-store", redirect: "manual" });
      up = response.type === "opaqueredirect" || response.status < 500;
    } catch {
      up = false;
    }
    const ms = Math.round(performance.now() - started);
    system.times = system.times.concat(up ? ms : 0).slice(-BEATS);
    const { row } = system;
    row.dataset.state = up ? "ok" : "down";
    row.querySelector(".system-state").textContent = up ? "[ OK ]" : "[DOWN]";
    row.querySelector(".system-ms").textContent = up ? `${ms} ms` : "— ms";
    const max = Math.max(50, ...system.times);
    const bars = row.querySelectorAll(".system-beat span");
    const offset = BEATS - system.times.length;
    bars.forEach((bar, i) => {
      const t = system.times[i - offset];
      bar.style.blockSize = t === undefined ? "2px" : `${Math.max(6, Math.round((t / max) * 100))}%`;
    });
    return up;
  }

  async function pingAll() {
    const results = await Promise.all(systems.map(ping));
    const down = results.filter((up) => !up).length;
    $("systems-summary").textContent = down ? `${down} down` : "All OK";
    $("systems-chip").dataset.tone = down ? "danger" : "success";
  }
  pingAll();
  setInterval(pingAll, 5000);

  $("uptime").textContent = `${new Date().getFullYear() - 2021}y`;

  /* Visitors: rolling digits, a share bar and a tally of the last 160 arrivals.
     The gateway doesn't count visits yet, so sampleArrival() stands in for its feed. */

  const TALLY = 160;
  const DIGITS = 5;
  const bots = ["ClaudeBot", "Googlebot", "GPTBot", "bingbot", "curl/8.11"];
  const visitors = { humans: 1284, bots: 3971, lastBot: bots[0], tally: [] };
  for (let i = 0; i < TALLY; i++) visitors.tally.push(Math.random() < 0.3);

  function sampleArrival() {
    const human = Math.random() < 0.3;
    return { human, agent: human ? null : bots[Math.floor(Math.random() * bots.length)] };
  }

  function buildOdometer(element) {
    for (let i = 0; i < DIGITS; i++) {
      const digit = document.createElement("span");
      digit.className = "odo-digit";
      const strip = document.createElement("span");
      strip.className = "odo-strip";
      for (let d = 0; d < 10; d++) {
        const n = document.createElement("span");
        n.textContent = d;
        strip.append(n);
      }
      digit.append(strip);
      element.append(digit);
    }
  }
  function setOdometer(element, value) {
    const digits = String(value).padStart(DIGITS, "0").slice(-DIGITS);
    element.querySelectorAll(".odo-strip").forEach((strip, i) => {
      strip.style.transform = `translateY(-${digits[i]}em)`;
    });
    element.setAttribute("aria-label", String(value));
  }
  buildOdometer($("humans"));
  buildOdometer($("bots"));

  const tally = $("tally");
  function drawTally(animateFirst) {
    tally.replaceChildren(...visitors.tally.map((human, i) => {
      const cell = document.createElement("span");
      if (human) cell.className = "human";
      if (i === 0 && animateFirst) cell.classList.add("new");
      return cell;
    }));
    const humans = visitors.tally.filter(Boolean).length;
    $("tally-humans").textContent = humans;
    $("tally-bots").textContent = TALLY - humans;
  }

  function drawVisitors(animateFirst) {
    setOdometer($("humans"), visitors.humans);
    setOdometer($("bots"), visitors.bots);
    $("share").style.inlineSize = `${Math.round((visitors.humans / (visitors.humans + visitors.bots)) * 100)}%`;
    $("last-bot").textContent = visitors.lastBot;
    drawTally(animateFirst);
  }

  function arrive() {
    const { human, agent } = sampleArrival();
    if (human) visitors.humans += 1;
    else {
      visitors.bots += 1;
      visitors.lastBot = agent;
    }
    visitors.tally = [human].concat(visitors.tally.slice(0, TALLY - 1));
    drawVisitors(true);
  }

  let arrivals = null;
  function runArrivals() {
    clearInterval(arrivals);
    arrivals = reduceMotion.matches ? null : setInterval(arrive, 1400);
  }
  drawVisitors(false);
  runArrivals();
  reduceMotion.addEventListener("change", runArrivals);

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
