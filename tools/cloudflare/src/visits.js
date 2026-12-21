
const MINUTE = 60_000;
const DAY = 86_400_000;

const BOT_WORDS =
  /bot|crawl|spider|slurp|fetch|scrape|preview|monitor|uptime|headless|lighthouse|python|httpx|curl|wget|go-http|okhttp|axios|node|undici|java\/|libwww|scrapy|facebookexternalhit|embedly|whatsapp|telegram|discord|slack|claude|anthropic|gpt|openai|perplexity|bytespider|semrush|ahrefs|petal|yandex|baidu/i;

const FILE = /\.[a-z0-9]{1,8}$/i;

export function isPageView(request, url) {
  if (request.method !== "GET") return false;
  if (url.pathname.startsWith("/live/")) return false;
  const purpose = request.headers.get("sec-purpose") ?? request.headers.get("purpose") ?? "";
  if (purpose.includes("prefetch")) return false;
  const dest = request.headers.get("sec-fetch-dest");
  if (dest) return dest === "document";
  const last = url.pathname.split("/").pop();
  return !FILE.test(last) || /\.html?$/i.test(last);
}

export function isHuman(request) {
  const agent = request.headers.get("user-agent") ?? "";
  if (request.cf?.verifiedBotCategory) return false;
  return (
    agent.startsWith("Mozilla/") &&
    !BOT_WORDS.test(agent) &&
    request.headers.has("accept-language") &&
    request.headers.get("sec-fetch-mode") === "navigate"
  );
}

export function botName(agent) {
  if (!agent) return "(no user agent)";
  const named = agent.match(/[a-z][\w.-]*(?:bot|crawler|spider|fetcher|scraper)[\w.-]*/i);
  if (named) return named[0].slice(0, 40);
  const tool = agent.match(/(?:Headless\w+|python-\w+|Go-http-client|okhttp|axios|node-fetch|undici|Wget|curl|libwww-perl|Java|Scrapy)(?:\/[\d.]+)?/i);
  if (tool) return tool[0].replace(/^(\S+\/\d+\.\d+)\.[\d.]*$/, "$1").slice(0, 40);
  const compatible = agent.match(/compatible;\s*([^;/)]+)/i);
  if (compatible) return compatible[1].trim().slice(0, 40);
  return agent.split(/[\s(]/)[0].slice(0, 40) || "(no user agent)";
}

let heldSalt = { day: -1, salt: null };
async function salt(db, day) {
  if (heldSalt.day === day) return heldSalt.salt;
  const fresh = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const [, row] = await db.batch([
    db.prepare("INSERT INTO visit_salts (day, salt) VALUES (?1, ?2) ON CONFLICT DO NOTHING").bind(day, fresh),
    db.prepare("SELECT salt FROM visit_salts WHERE day = ?1").bind(day),
  ]);
  heldSalt = { day, salt: row.results[0].salt };
  return heldSalt.salt;
}

export async function visitorId(db, request, now = Date.now()) {
  const day = Math.floor(now / DAY);
  const address = request.headers.get("cf-connecting-ip") ?? "";
  const agent = request.headers.get("user-agent") ?? "";
  const bytes = new TextEncoder().encode(`${await salt(db, day)}\n${address}\n${agent}`);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return { day, id: [...hash.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("") };
}

export async function recordVisit(db, request, now = Date.now()) {
  const human = isHuman(request);
  const kind = human ? "human" : "bot";
  const minute = Math.floor(now / MINUTE);
  const visitor = await visitorId(db, request, now);
  const statements = [
    db
      .prepare("INSERT INTO visitors (day, id, kind, first_seen, last_seen) VALUES (?1, ?2, ?3, ?4, ?4) ON CONFLICT DO UPDATE SET last_seen = ?4")
      .bind(visitor.day, visitor.id, kind, now),
    db
      .prepare("INSERT INTO visit_minutes (minute, kind, count) VALUES (?1, ?2, 1) ON CONFLICT DO UPDATE SET count = count + 1")
      .bind(minute, kind),
    db
      .prepare("INSERT INTO visit_totals (kind, count, since) VALUES (?1, 1, ?2) ON CONFLICT DO UPDATE SET count = count + 1")
      .bind(kind, now),
  ];
  if (!human) {
    statements.push(
      db
        .prepare("INSERT INTO bots (agent, visits, last_seen) VALUES (?1, 1, ?2) ON CONFLICT DO UPDATE SET visits = visits + 1, last_seen = ?2")
        .bind(botName(request.headers.get("user-agent")), now),
    );
  }
  await db.batch(statements);
}

export const VISIT_HISTORY_DAYS = 30;

export function pruneVisits(db, now = Date.now()) {
  const cutoff = now - VISIT_HISTORY_DAYS * DAY;
  const today = Math.floor(now / DAY);
  return [
    db.prepare("DELETE FROM visit_salts WHERE day < ?1").bind(today),
    db.prepare("DELETE FROM visitors WHERE day < ?1").bind(today - 1),
    db.prepare("DELETE FROM visit_minutes WHERE minute < ?1").bind(Math.floor(cutoff / MINUTE)),
    db.prepare("DELETE FROM bots WHERE last_seen < ?1").bind(cutoff),
  ];
}

export async function readVisits(db, now = Date.now(), minutes = 60) {
  const minute = Math.floor(now / MINUTE);
  const [recent, day, totals, lastBot] = await db.batch([
    db.prepare("SELECT minute, kind, count FROM visit_minutes WHERE minute > ?1").bind(minute - minutes),
    db.prepare("SELECT kind, SUM(count) AS count FROM visit_minutes WHERE minute > ?1 GROUP BY kind").bind(minute - 1440),
    db.prepare("SELECT kind, count, since FROM visit_totals"),
    db.prepare("SELECT agent FROM bots ORDER BY last_seen DESC LIMIT 1"),
  ]);
  const perMinute = Array.from({ length: minutes }, (_, i) => ({ minute: minute - minutes + 1 + i, humans: 0, bots: 0 }));
  for (const row of recent.results) {
    const slot = perMinute[row.minute - (minute - minutes + 1)];
    if (slot) slot[row.kind === "human" ? "humans" : "bots"] = row.count;
  }
  const sum = (rows, kind) => rows.find((r) => r.kind === kind)?.count ?? 0;
  const since = totals.results.length ? Math.min(...totals.results.map((r) => r.since)) : null;
  return {
    day: { humans: sum(day.results, "human"), bots: sum(day.results, "bot") },
    total: { humans: sum(totals.results, "human"), bots: sum(totals.results, "bot"), since },
    perMinute,
    lastBot: lastBot.results[0]?.agent ?? null,
  };
}

export async function readVisitors(db, now = Date.now(), minutes = 60) {
  const minute = Math.floor(now / MINUTE);
  const today = Math.floor(now / DAY);
  const [recent, day, yesterday, since] = await db.batch([
    db
      .prepare("SELECT first_seen / 60000 AS minute, kind, COUNT(*) AS count FROM visitors WHERE first_seen >= ?1 GROUP BY minute, kind")
      .bind((minute - minutes + 1) * MINUTE),
    db.prepare("SELECT kind, COUNT(*) AS count FROM visitors WHERE last_seen > ?1 GROUP BY kind").bind(now - DAY),
    db.prepare("SELECT kind, COUNT(*) AS count FROM visitors WHERE day = ?1 GROUP BY kind").bind(today - 1),
    db.prepare("SELECT MIN(first_seen) AS since FROM visitors"),
  ]);
  const perMinute = Array.from({ length: minutes }, (_, i) => ({ minute: minute - minutes + 1 + i, humans: 0, bots: 0 }));
  for (const row of recent.results) {
    const slot = perMinute[row.minute - (minute - minutes + 1)];
    if (slot) slot[row.kind === "human" ? "humans" : "bots"] = row.count;
  }
  const sum = (rows, kind) => rows.find((r) => r.kind === kind)?.count ?? 0;
  return {
    day: { humans: sum(day.results, "human"), bots: sum(day.results, "bot") },
    yesterday: yesterday.results.length ? { humans: sum(yesterday.results, "human"), bots: sum(yesterday.results, "bot") } : null,
    since: since.results[0]?.since ?? null,
    perMinute,
  };
}
