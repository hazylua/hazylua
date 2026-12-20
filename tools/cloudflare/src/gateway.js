// The gateway for hazylua.dev: `/` and anything no repository owns come from this Worker's static files (the profile
// page), and `/<repository>` or `/<repository>/...` goes, unchanged, to that repository's Worker. Repository Workers
// have no routes of their own, so this Worker and its workers.dev address answer the same paths.
//
// It also keeps the site's pulse in D1: every page view on any path is counted as a human or a bot, and a Cron
// Trigger checks each system once a minute. /live/ serves both, as the homepage's framed panels and as JSON, and
// draws tonight's moon.
import routes from "../../../routes.json";
import { bindingName } from "./binding.js";
import { beat, pruneHeartbeats, systems } from "./heartbeats.js";
import { homeCss, systemsJson, systemsPanel, visitorsJson, visitorsPanel } from "./live.js";
import { moonResponse } from "./moon.js";
import { isPageView, pruneVisits, recordVisit } from "./visits.js";

const live = {
  "/live/systems": (request, env) => systemsPanel(env, request),
  "/live/systems.json": (request, env) => systemsJson(env, request),
  "/live/visitors": (request, env) => visitorsPanel(env, request),
  "/live/visitors.json": (request, env) => visitorsJson(env, request),
  "/live/moon.svg": (request) => moonResponse(request),
};

// The homepage sizes the systems frame by its number of rows, which follows routes.json, and links home.css by its
// hash, the same URL the framed panels use, so the browser fetches it once and keeps it.
const rewriteHomepage = (response, env) =>
  new HTMLRewriter()
    .on('link[href="home.css"]', {
      element(element) {
        element.setAttribute("href", homeCss(env));
      },
    })
    .on("iframe.live-systems", {
      element(element) {
        element.setAttribute("style", `--rows: ${systems.length}`);
      },
    })
    .transform(response);

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (isPageView(request, url)) {
      // Counting never holds up or breaks the page: it runs after the response and its errors are only logged.
      ctx.waitUntil(recordVisit(env.DB, request).catch((error) => console.error("visit not counted", error)));
    }

    const repository = url.pathname.split("/")[1];
    if (Object.hasOwn(routes, repository)) return env[bindingName(repository)].fetch(request);

    if (Object.hasOwn(live, url.pathname)) {
      if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
      return live[url.pathname](request, env);
    }

    const response = await env.ASSETS.fetch(request);
    if (url.pathname === "/" && response.headers.get("content-type")?.startsWith("text/html")) return rewriteHomepage(response, env);
    if (url.pathname === "/home.css" && env.HOME_CSS_HASH && url.searchParams.get("v") === env.HOME_CSS_HASH && response.ok) {
      const cached = new Response(response.body, response);
      cached.headers.set("cache-control", "public, max-age=31536000, immutable");
      return cached;
    }
    return response;
  },

  async scheduled(controller, env, ctx) {
    const statements = await beat(env, controller.scheduledTime);
    // Old rows go once an hour, in the same batch as that minute's heartbeats.
    if (Math.floor(controller.scheduledTime / 60_000) % 60 === 0) {
      statements.push(...pruneHeartbeats(env.DB, controller.scheduledTime), ...pruneVisits(env.DB, controller.scheduledTime));
    }
    await env.DB.batch(statements);
  },
};
