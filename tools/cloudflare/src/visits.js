// Counts page views on every path the gateway serves, its own and the repositories', as humans or bots.
// A page view is a GET for a document: subresources (CSS, fonts, images), prefetches and the live panels don't count.

const MINUTE = 60_000;

// Names that only automated clients put in a user agent. Browsers never send any of these.
const BOT_WORDS =
  /bot|crawl|spider|slurp|fetch|scrape|preview|monitor|uptime|headless|lighthouse|python|httpx|curl|wget|go-http|okhttp|axios|node|undici|java\/|libwww|scrapy|facebookexternalhit|embedly|whatsapp|telegram|discord|slack|claude|anthropic|gpt|openai|perplexity|bytespider|semrush|ahrefs|petal|yandex|baidu/i;

const FILE = /\.[a-z0-9]{1,8}$/i;

export function isPageView(request, url) {
  if (request.method !== "GET") return false;
  if (url.pathname.startsWith("/live/")) return false;
  const purpose = request.headers.get("sec-purpose") ?? request.headers.get("purpose") ?? "";
  if (purpose.includes("prefetch")) return false;
  const dest = request.headers.get("sec-fetch-dest");
  // Browsers say what they're loading. Clients that don't (most bots) count when the path isn't a file.
  if (dest) return dest === "document";
  const last = url.pathname.split("/").pop();
  return !FILE.test(last) || /\.html?$/i.test(last);
}

// A human is a browser that says so in every way a browser does: a Mozilla/ user agent with no bot words, a
// preferred language, and a navigation (Sec-Fetch-Mode is sent by every current browser). Anything else is a bot.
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

// A short, readable name for the bot: the product named like a bot (Googlebot, GPTBot), else the tool (curl/8.11).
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

export async function recordVisit(db, request, now = Date.now()) {
  const human = isHuman(request);
  const kind = human ? "human" : "bot";
  const minute = Math.floor(now / MINUTE);
  const statements = [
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

// Minutes and bots older than this are dropped by the hourly prune. The totals keep counting forever.
export const VISIT_HISTORY_DAYS = 30;

export function pruneVisits(db, now = Date.now()) {
  const cutoff = now - VISIT_HISTORY_DAYS * 86_400_000;
  return [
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
