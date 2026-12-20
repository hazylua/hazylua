// The homepage's live panels, drawn on the server as whole small HTML documents. The homepage frames them, and each
// reloads itself with <meta http-equiv="refresh">, so they stay current with JavaScript turned off.
//
// A reloading frame is empty until its new document has its styles, which reads as a flicker. So the homepage stacks
// two copies of each panel: the front one, and a back one (?back=1) that only shows while the front one reloads. The
// front copy reloads on whole multiples of the period and the back copy half a period later, by the server's clock,
// so the two are never empty at once.
import { readHeartbeats } from "./heartbeats.js";
import { isHuman, readVisits } from "./visits.js";

const SELF_WEB = "/designs/systems/self/impl/html-css-js/30.0.0";
const BEATS = 24;
const MINUTES = 60;
// A system whose last check is older than this is shown as waiting: the Cron Trigger has stopped reaching it.
const STALE_MINUTES = 5;

const escape = (text) =>
  String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const clock = (minute) => new Date(minute * 60_000).toISOString().slice(11, 16);

// Seconds until this copy's next reload: the next multiple of the period, shifted by half a period for the back copy.
// A reload due in under 2 s waits a period more, so a slow load never turns into back-to-back reloads.
function secondsToReload(now, period, back) {
  const ms = period * 1000;
  const due = (((back ? ms / 2 : 0) - now) % ms + ms) % ms;
  const seconds = Math.round(due / 1000);
  return seconds < 2 ? seconds + period : seconds;
}

function reloadUrl(path, params, back) {
  const query = new URLSearchParams(params);
  if (back) query.set("back", "1");
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}

function page(title, refreshUrl, seconds, body) {
  return `<!doctype html>
<html lang="en" data-mode="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="${seconds}; url=${escape(refreshUrl)}">
<meta name="robots" content="noindex">
<title>${escape(title)}</title>
<base target="_top">
<link rel="stylesheet" href="${SELF_WEB}/self-web.min.css">
<link rel="stylesheet" href="/home.css">
</head>
<body class="live">
${body}
</body>
</html>
`;
}

function respond(html) {
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
    },
  });
}

/* Systems */

// One system's last checks as a sparkline: a line of response times over a dot-dithered fill, the newest check as an
// ember dot and failed checks as red ticks. Plain HTML, CSS and an SVG line, so it needs no JavaScript. Positions are
// percentages of the row's beat area; the fill is clipped to the same shape, so its dots keep their pitch at any width.
function sparkline(beats) {
  const max = Math.max(50, ...beats.filter((b) => b?.up).map((b) => b.ms));
  const x = (i) => ((i / (beats.length - 1)) * 100).toFixed(2);
  const y = (b) => (b?.up ? 100 - Math.max(6, (b.ms / max) * 88) : 100).toFixed(2);
  const fill = [`0% 100%`, ...beats.map((b, i) => `${x(i)}% ${y(b)}%`), `100% 100%`].join(",");
  // The line breaks where a minute has no check and drops to the floor where a check failed.
  const runs = [];
  let run = [];
  beats.forEach((b, i) => {
    if (b) run.push(`${x(i)},${y(b)}`);
    else if (run.length) (runs.push(run), (run = []));
  });
  if (run.length) runs.push(run);
  const lines = runs.map((points) => `<polyline points="${points.join(" ")}"></polyline>`).join("");
  const downs = beats
    .map((b, i) => (b && !b.up ? `<line class="spark-down" x1="${x(i)}" y1="0" x2="${x(i)}" y2="100"></line>` : ""))
    .join("");
  const last = beats[beats.length - 1];
  const now = last?.up ? `<span class="spark-now" style="inset-inline-start:100%;inset-block-start:${y(last)}%"></span>` : "";
  const hits = beats
    .map((b) => (b ? `<span title="${clock(b.time)} UTC · ${b.up ? `${b.ms} ms` : (b.status ?? "no answer")}"></span>` : "<span></span>"))
    .join("");
  return `<span class="system-beat" aria-hidden="true"><span class="spark-fill" style="clip-path:polygon(${fill})"></span><svg viewBox="0 0 100 100" preserveAspectRatio="none">${lines}${downs}</svg>${now}<span class="spark-hits">${hits}</span></span>`;
}

const SYSTEMS_PERIOD = 60;
const VISITORS_PERIOD = 30;

export async function systemsPanel(env, request, now = Date.now()) {
  const back = new URL(request.url).searchParams.has("back");
  const systems = await readHeartbeats(env.DB, BEATS);
  const nowMinute = Math.floor(now / 60_000);
  let down = 0;
  let waiting = 0;
  const rows = systems.map(({ path, beats, last }) => {
    const state = !last || nowMinute - last.time > STALE_MINUTES ? "wait" : last.up ? "ok" : "down";
    if (state === "down") down += 1;
    if (state === "wait") waiting += 1;
    const label = { ok: "[ OK ]", down: "[DOWN]", wait: "[WAIT]" }[state];
    const ms = state === "ok" ? `${last.ms} ms` : state === "down" ? "— ms" : "… ms";
    const beat = sparkline(beats);
    return `<li class="system" data-state="${state}"><span class="system-state">${label}</span><a class="system-path" href="${escape(path)}">${escape(path)}</a>${beat}<span class="system-ms">${ms}</span></li>`;
  });
  const summary = down ? { state: "down", text: `[ ${down} DOWN ]` } : waiting ? { state: "wait", text: "[ WAITING ]" } : { state: "ok", text: "[ ALL OK ]" };
  return respond(
    page(
      "~/systems",
      reloadUrl("/live/systems", {}, back),
      secondsToReload(now, SYSTEMS_PERIOD, back),
      `<section data-scope="panel" data-part="container" class="card" aria-labelledby="systems-title">
  <div data-scope="panel" data-part="head" class="card-head">
    <h2 class="card-title" id="systems-title"><span class="card-scheme">~/</span>systems</h2>
    <span class="status-badge" data-state="${summary.state}">${summary.text}</span>
  </div>
  <div data-scope="panel" data-part="body">
    <ul class="systems">${rows.join("")}</ul>
    <div class="systems-foot"><span>checked every minute</span></div>
  </div>
</section>`,
    ),
  );
}

export async function systemsJson(env, now = Date.now()) {
  const systems = await readHeartbeats(env.DB, 1);
  const nowMinute = Math.floor(now / 60_000);
  const list = systems.map(({ path, last }) => ({
    path,
    state: !last || nowMinute - last.time > STALE_MINUTES ? "unknown" : last.up ? "up" : "down",
    status: last?.status ?? null,
    ms: last?.ms ?? null,
    checked: last ? new Date(last.time * 60_000).toISOString() : null,
  }));
  return Response.json(
    { ok: list.every((s) => s.state === "up"), systems: list },
    { headers: { "cache-control": "no-store", "access-control-allow-origin": "*" } },
  );
}

/* Visitors */

// Rolling digits: each strip starts at the digit shown before the reload (passed back in ?from=) and rolls to the
// new one, so the counter moves between reloads without JavaScript.
function odometer(value, before, digits, className) {
  const now = String(value).padStart(digits, "0");
  const then = String(Math.min(before, value)).padStart(digits, "0");
  const strips = [...now]
    .map((d, i) => `<span class="odo-digit"><span class="odo-strip" style="--from:${then[i]};--to:${d}">${"0123456789".replace(/\d/g, "<span>$&</span>")}</span></span>`)
    .join("");
  return `<span class="${className}" role="img" aria-label="${value}">${strips}</span>`;
}

function heatRow(perMinute, kind, noun) {
  const max = Math.max(1, ...perMinute.map((m) => m[kind]));
  return perMinute
    .map((m) => {
      const n = m[kind];
      return `<span style="opacity:${(0.08 + 0.92 * (n / max)).toFixed(2)}" title="${clock(m.minute)} UTC · ${n} ${noun}${n === 1 ? "" : "s"}"></span>`;
    })
    .join("");
}

export async function visitorsPanel(env, request, now = Date.now()) {
  const visits = await readVisits(env.DB, now, MINUTES);
  const url = new URL(request.url);
  const back = url.searchParams.has("back");
  const [fromHumans, fromBots] = (url.searchParams.get("from") ?? "").split(".").map((n) => Number.parseInt(n, 10));
  const { humans, bots } = visits.day;
  const digits = Math.max(5, String(humans).length, String(bots).length);
  const you = isHuman(request) ? "You look human." : "You look like a bot.";
  const lastBot = visits.lastBot ? `Last bot in: <code>${escape(visits.lastBot)}</code>` : "No bots in yet.";
  const since = visits.total.since
    ? `<span title="Counting since ${new Date(visits.total.since).toISOString().slice(0, 10)}">All time: ${visits.total.humans.toLocaleString("en")} humans, ${visits.total.bots.toLocaleString("en")} bots</span>`
    : "Nobody counted yet.";
  return respond(
    page(
      "Visitors",
      reloadUrl("/live/visitors", { from: `${humans}.${bots}` }, back),
      secondsToReload(now, VISITORS_PERIOD, back),
      `<section data-scope="panel" data-part="container" class="card" aria-labelledby="visitors-title">
  <div data-scope="panel" data-part="head">
    <div data-scope="panel" data-part="heading"><h2 data-scope="panel" data-part="title" id="visitors-title">Visitors</h2><span data-scope="panel" data-part="description">Every page on hazylua.dev, last 24 h</span></div>
  </div>
  <div data-scope="panel" data-part="body" class="visitors">
    <div class="counts">
      <div class="count"><span class="count-label">Humans</span>${odometer(humans, Number.isFinite(fromHumans) ? fromHumans : humans, digits, "odo odo-human")}</div>
      <div class="count"><span class="count-label">Bots</span>${odometer(bots, Number.isFinite(fromBots) ? fromBots : bots, digits, "odo")}</div>
    </div>
    <div class="heat" role="img" aria-label="Visitors per minute over the last hour, humans on top, bots below">
      <div class="heat-row heat-human">${heatRow(visits.perMinute, "humans", "human")}</div>
      <div class="heat-row heat-bot">${heatRow(visits.perMinute, "bots", "bot")}</div>
    </div>
    <div class="heat-key"><span>1 h ago</span><span>per minute</span><span>now</span></div>
    <div class="notes">
      <p class="last-bot"><span class="blink">●</span> ${you}</p>
      <p class="last-bot">${lastBot}</p>
      <p class="since">${since}</p>
    </div>
  </div>
</section>`,
    ),
  );
}

export async function visitorsJson(env, now = Date.now()) {
  const visits = await readVisits(env.DB, now, MINUTES);
  return Response.json(
    {
      last24h: visits.day,
      total: { ...visits.total, since: visits.total.since ? new Date(visits.total.since).toISOString() : null },
      perMinute: visits.perMinute.map((m) => ({ time: new Date(m.minute * 60_000).toISOString(), humans: m.humans, bots: m.bots })),
      lastBot: visits.lastBot,
    },
    { headers: { "cache-control": "no-store", "access-control-allow-origin": "*" } },
  );
}
