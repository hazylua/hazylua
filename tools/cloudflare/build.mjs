// Builds the gateway for hazylua.dev:
//   dist/              the gateway's own static files, whose root is the domain's root: the profile page and its files
//   wrangler.json      the Worker's config, with one service binding per entry in routes.json, the D1 database
//                      that holds visits and heartbeats, and the Cron Trigger that checks each system every minute
// routes.json, at the repository's root, is the whole path map: a repository name, which is also its path, and the
// deployment that serves it. It holds nothing host-specific, so another host (a reverse proxy on a server) can read the
// same file. Adding a repository to the site is one line there, once its Worker exists.
import { createHash } from "node:crypto";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bindingName } from "./src/binding.js";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..", "..");
const dist = join(here, "dist");
const routes = JSON.parse(readFileSync(join(repo, "routes.json"), "utf8"));

for (const [repository, deployment] of Object.entries(routes)) {
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(repository)) throw new Error(`routes.json: "${repository}" is not a repository name`);
  if (typeof deployment !== "string" || !deployment) throw new Error(`routes.json: "${repository}" needs a deployment name`);
}

rmSync(dist, { recursive: true, force: true });
// The profile page and the files it loads. SELF Web itself comes from /designs/, served by the designs Worker.
for (const file of ["index.html", "home.css", "home.js", "smoke.webp"]) cpSync(join(repo, file), join(dist, file));

const config = {
  $schema: "node_modules/wrangler/config-schema.json",
  name: "hazylua",
  main: "src/gateway.js",
  compatibility_date: "2026-11-20",
  // The address networks that block young domains still let through. It serves the same paths as hazylua.dev.
  workers_dev: true,
  preview_urls: false,
  routes: [{ pattern: "hazylua.dev/*", zone_name: "hazylua.dev" }],
  assets: {
    directory: "dist",
    binding: "ASSETS",
    html_handling: "auto-trailing-slash",
    // Every request reaches gateway.js first, so a file in dist/ can never shadow a repository's path.
    run_worker_first: true,
  },
  // Visits and heartbeats. The id only names the database inside the account; the deploy token grants access.
  d1_databases: [
    { binding: "DB", database_name: "hazylua-gateway", database_id: "0681af18-245b-48b9-ba97-da615b7fef34", migrations_dir: "migrations" },
  ],
  // Heartbeats: every system is checked once a minute.
  triggers: { crons: ["* * * * *"] },
  // The live panels reload every few seconds, and a stylesheet the browser has to revalidate blanks them meanwhile.
  // Linking home.css by its hash lets the gateway serve it as immutable.
  vars: { HOME_CSS_HASH: createHash("sha256").update(readFileSync(join(repo, "home.css"))).digest("hex").slice(0, 12) },
  services: Object.entries(routes).map(([repository, deployment]) => ({ binding: bindingName(repository), service: deployment })),
};
writeFileSync(join(here, "wrangler.json"), `${JSON.stringify(config, null, 2)}\n`);
console.log(`dist/ and wrangler.json ready: / plus ${Object.keys(routes).map((r) => `/${r}/`).join(", ")}`);
