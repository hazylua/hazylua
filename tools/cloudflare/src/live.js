import { readHeartbeats } from "./heartbeats.js";
import { isHuman, readVisitors, readVisits } from "./visits.js";
import { cachedRead } from "./cache.js";

const SELF_WEB = "/designs/systems/self/impl/html-css-js/45.1.0";
const BEATS = 24;
const MINUTES = 60;
const STALE_MINUTES = 5;
const SYSTEMS_CACHE_SECONDS = 20;
const VISITS_CACHE_SECONDS = 15;

const origin = (request) => new URL(request.url).origin;
const heartbeats = (request, env, beats, now) =>
  cachedRead(origin(request), `heartbeats-${beats}`, SYSTEMS_CACHE_SECONDS, () => readHeartbeats(env.DB, beats), now);
const visits = (request, env, now) =>
  cachedRead(origin(request), "visits", VISITS_CACHE_SECONDS, () => readVisits(env.DB, now, MINUTES), now);
const visitors = (request, env, now) =>
  cachedRead(origin(request), "visitors", VISITS_CACHE_SECONDS, () => readVisitors(env.DB, now, MINUTES), now);

const escape = (text) =>
  String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const clock = (minute) => new Date(minute * 60_000).toISOString().slice(11, 16);

export const homeCss = (env) => (env.HOME_CSS_HASH ? `/home.css?v=${env.HOME_CSS_HASH}` : "/home.css");

const STREAM_SECONDS = 30 * 60;
const REOPEN_SECONDS = 5;

function head(env, title, refresh) {
  return `<!doctype html>
<html lang="en" data-mode="system">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="${escape(refresh)}">
<meta name="robots" content="noindex">
<title>${escape(title)}</title>
<base target="_top">
<link rel="stylesheet" href="${SELF_WEB}/self-web.min.css">
<link rel="stylesheet" href="${homeCss(env)}">
<script src="/mode.js"></script>
</head>
<body class="live live-stream">
`;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const untilTick = (now, period, offset) => {
  const ms = period * 1000;
  return ms - ((((now - offset * 1000) % ms) + ms) % ms);
};

const HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store, no-transform",
  "content-encoding": "identity",
  "x-robots-tag": "noindex",
};

async function streamPanel(env, request, title, period, offset, render, now = Date.now()) {
  if (request.method === "HEAD") return new Response(null, { headers: HEADERS });
  const first = await render(now, 0, undefined);
  const encoder = new TextEncoder();
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const write = (text) => writer.write(encoder.encode(text));

  (async () => {
    try {
      await write(head(env, title, String(REOPEN_SECONDS)) + first.html + "\n");
      const end = now + STREAM_SECONDS * 1000;
      let previous = first.state;
      for (let index = 1; ; index++) {
        await sleep(untilTick(Date.now(), period, offset));
        if (Date.now() >= end) break;
        let card;
        try {
          card = await render(Date.now(), index, previous);
        } catch (error) {
          console.error("live card skipped", error);
          continue;
        }
        previous = card.state;
        await write(card.html + "\n");
      }
      await write("</body>\n</html>\n");
      await writer.close();
    } catch {
      await writer.abort().catch(() => {});
    }
  })();

  return new Response(readable, { headers: HEADERS });
}

const MIN_HANDOVER_SECONDS = 10;
async function panel(env, request, title, period, offset, render, now = Date.now()) {
  const url = new URL(request.url);
  if (url.searchParams.has("stream")) return streamPanel(env, request, title, period, offset, render, now);
  if (request.method === "HEAD") return new Response(null, { headers: HEADERS });
  const first = await render(now, 0, undefined);
  let wait = Math.ceil(untilTick(now, period, offset) / 1000);
  if (wait < MIN_HANDOVER_SECONDS) wait += period;
  const html = head(env, title, `${wait}; url=${url.pathname}?stream`) + first.html + "\n</body>\n</html>\n";
  return new Response(html, { headers: HEADERS });
}

function sparkline(beats) {
  const max = Math.max(50, ...beats.filter((b) => b?.up).map((b) => b.ms));
  const x = (i) => ((i / (beats.length - 1)) * 100).toFixed(2);
  const y = (b) => (b?.up ? 100 - Math.max(6, (b.ms / max) * 88) : 100).toFixed(2);
  const fill = [`0% 100%`, ...beats.map((b, i) => `${x(i)}% ${y(b)}%`), `100% 100%`].join(",");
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
const SYSTEMS_OFFSET = 20;
const VISITORS_PERIOD = 30;
const VISITORS_OFFSET = 0;

function systemsCard(systems, now, index) {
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
    return `<li class="system" data-state="${state}"><span class="system-state">${label}</span><a data-scope="link" data-part="container" data-tone="quiet" data-lines="one" class="system-path" href="${escape(path)}"><span data-scope="link" data-part="label">${escape(path)}</span></a>${beat}<span class="system-ms">${ms}</span></li>`;
  });
  const summary = down ? { state: "down", text: `[ ${down} DOWN ]` } : waiting ? { state: "wait", text: "[ WAITING ]" } : { state: "ok", text: "[ ALL OK ]" };
  return `<section data-scope="panel" data-part="container" class="card" aria-labelledby="systems-title-${index}">
  <div data-scope="panel" data-part="head" class="card-head">
    <h2 class="card-title" id="systems-title-${index}"><span class="card-scheme">~/</span>systems</h2>
    <span class="status-badge" data-state="${summary.state}">${summary.text}</span>
  </div>
  <div data-scope="panel" data-part="body">
    <ul class="systems">${rows.join("")}</ul>
  </div>
</section>`;
}

export function systemsPanel(env, request, now = Date.now()) {
  return panel(env, request, "~/systems", SYSTEMS_PERIOD, SYSTEMS_OFFSET, async (at, index) => ({
    html: systemsCard(await heartbeats(request, env, BEATS, at), at, index),
  }), now);
}

export async function systemsJson(env, request, now = Date.now()) {
  const systems = await heartbeats(request, env, 1, now);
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

const day = (ms) => new Date(ms).toISOString().slice(0, 10);
const plural = (n, noun) => `${n.toLocaleString("en")} ${noun}${n === 1 ? "" : "s"}`;

function counterCard({ name, title, description, counts, noun, heatLabel, notes }, index, from) {
  const { humans, bots } = counts.day;
  const digits = Math.max(5, String(humans).length, String(bots).length);
  return `<section data-scope="panel" data-part="container" class="card" aria-labelledby="${name}-title-${index}">
  <div data-scope="panel" data-part="head">
    <div data-scope="panel" data-part="heading"><h2 data-scope="panel" data-part="title" id="${name}-title-${index}">${title}</h2><span data-scope="panel" data-part="description">${description}</span></div>
  </div>
  <div data-scope="panel" data-part="body" class="visitors">
    <div class="counts">
      <div class="count"><span class="count-label">Humans</span>${odometer(humans, from?.humans ?? humans, digits, "odo odo-human")}</div>
      <div class="count"><span class="count-label">Bots</span>${odometer(bots, from?.bots ?? bots, digits, "odo")}</div>
    </div>
    <div class="heat" role="img" aria-label="${heatLabel}, humans on top, bots below">
      <div class="heat-row heat-human">${heatRow(counts.perMinute, "humans", `human ${noun}`)}</div>
      <div class="heat-row heat-bot">${heatRow(counts.perMinute, "bots", `bot ${noun}`)}</div>
    </div>
    <div class="heat-key"><span>1 h ago</span><span>per minute</span><span>now</span></div>
    <div class="notes">
      ${notes.map(([className, html]) => `<p class="${className}">${html}</p>`).join("\n      ")}
    </div>
  </div>
</section>`;
}

function visitorsCard(counts, request, index, from) {
  const you = isHuman(request) ? "You look human." : "You look like a bot.";
  const yesterday = counts.yesterday
    ? `Yesterday: ${plural(counts.yesterday.humans, "human")}, ${plural(counts.yesterday.bots, "bot")}`
    : counts.since
      ? `Counting since ${day(counts.since)}`
      : "No visitors yet";
  return counterCard(
    {
      name: "visitors",
      title: "Visitors",
      description: "Last 24 h",
      counts,
      noun: "newcomer",
      heatLabel: "New visitors per minute over the last hour",
      notes: [
        ["last-bot", `<span class="blink">●</span> ${you}`],
        ["last-bot", yesterday],
        ["since", "Your IP isn't stored."],
      ],
    },
    index,
    from,
  );
}

function hitsCard(counts, index, from) {
  const lastBot = counts.lastBot ? `Last bot: <code>${escape(counts.lastBot)}</code>` : "No bots yet";
  const since = counts.total.since
    ? `<span title="Counting since ${day(counts.total.since)}">All time: ${plural(counts.total.humans, "human hit")}, ${plural(counts.total.bots, "bot hit")}</span>`
    : "No hits yet";
  return counterCard(
    {
      name: "hits",
      title: "Hits",
      description: "Last 24 h",
      counts,
      noun: "hit",
      heatLabel: "Page views per minute over the last hour",
      notes: [
        ["last-bot", lastBot],
        ["since", since],
      ],
    },
    index,
    from,
  );
}

export function visitorsPanel(env, request, now = Date.now()) {
  return panel(env, request, "Visitors", VISITORS_PERIOD, VISITORS_OFFSET, async (at, index, from) => {
    const counts = await visitors(request, env, at);
    return { html: visitorsCard(counts, request, index, from), state: counts.day };
  }, now);
}

export function hitsPanel(env, request, now = Date.now()) {
  return panel(env, request, "Hits", VISITORS_PERIOD, VISITORS_OFFSET, async (at, index, from) => {
    const counts = await visits(request, env, at);
    return { html: hitsCard(counts, index, from), state: counts.day };
  }, now);
}

const perMinuteJson = (perMinute) =>
  perMinute.map((m) => ({ time: new Date(m.minute * 60_000).toISOString(), humans: m.humans, bots: m.bots }));
const JSON_HEADERS = { "cache-control": "no-store", "access-control-allow-origin": "*" };

export async function visitorsJson(env, request, now = Date.now()) {
  const counts = await visitors(request, env, now);
  return Response.json(
    {
      last24h: counts.day,
      yesterday: counts.yesterday,
      since: counts.since ? new Date(counts.since).toISOString() : null,
      newPerMinute: perMinuteJson(counts.perMinute),
    },
    { headers: JSON_HEADERS },
  );
}

export async function hitsJson(env, request, now = Date.now()) {
  const counts = await visits(request, env, now);
  return Response.json(
    {
      last24h: counts.day,
      total: { ...counts.total, since: counts.total.since ? new Date(counts.total.since).toISOString() : null },
      perMinute: perMinuteJson(counts.perMinute),
      lastBot: counts.lastBot,
    },
    { headers: JSON_HEADERS },
  );
}
