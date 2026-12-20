// Heartbeats: once a minute the Cron Trigger asks every system on the site for its front page and stores whether it
// answered and how fast. A system is the gateway's own page (/) plus each repository in routes.json, reached the
// same way visitors reach it, through its service binding.
import routes from "../../../routes.json";
import { bindingName } from "./binding.js";

const TIMEOUT_MS = 10_000;
export const HEARTBEAT_HISTORY_DAYS = 30;

export const systems = [{ path: "/", binding: "ASSETS" }].concat(
  Object.keys(routes).map((repository) => ({ path: `/${repository}/`, binding: bindingName(repository) })),
);

async function check(env, system) {
  const started = Date.now();
  try {
    const response = await env[system.binding].fetch(
      new Request(`https://hazylua.dev${system.path}`, {
        method: "HEAD",
        redirect: "manual",
        headers: { "user-agent": "hazylua-heartbeat" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }),
    );
    // Any answer below 500 means the Worker for that path is running, even a sign-in redirect or a 404.
    return { up: response.status < 500, status: response.status, ms: Date.now() - started };
  } catch {
    return { up: false, status: null, ms: Date.now() - started };
  }
}

export async function beat(env, scheduledTime) {
  const minute = Math.floor(scheduledTime / 60_000);
  const results = await Promise.all(systems.map((system) => check(env, system)));
  const insert = env.DB.prepare("INSERT OR REPLACE INTO heartbeats (system, time, up, status, ms) VALUES (?1, ?2, ?3, ?4, ?5)");
  return results.map((r, i) => insert.bind(systems[i].path, minute, r.up ? 1 : 0, r.status, r.ms));
}

export function pruneHeartbeats(db, now = Date.now()) {
  return [db.prepare("DELETE FROM heartbeats WHERE time < ?1").bind(Math.floor(now / 60_000) - HEARTBEAT_HISTORY_DAYS * 1440)];
}

// The last `beats` checks of each system, oldest first, with gaps left as null where a check is missing.
export async function readHeartbeats(db, beats = 24) {
  const { results } = await db
    .prepare("SELECT system, time, up, status, ms FROM heartbeats WHERE time > (SELECT MAX(time) FROM heartbeats) - ?1 ORDER BY time")
    .bind(beats)
    .all();
  const latest = results.length ? results[results.length - 1].time : null;
  return systems.map(({ path }) => {
    const slots = Array.from({ length: beats }, () => null);
    for (const row of results) {
      if (row.system !== path) continue;
      slots[beats - 1 - (latest - row.time)] = { time: row.time, up: row.up === 1, status: row.status, ms: row.ms };
    }
    return { path, beats: slots, last: slots[beats - 1] };
  });
}
