import { createHash } from "node:crypto";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildMyWork } from "../../me/build.mjs";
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
for (const file of ["index.html", "home.css", "mode.js", "smoke.webp", "smoke-light.webp", "icon.svg", "favicon.ico", "apple-touch-icon.png"]) cpSync(join(repo, file), join(dist, file));
await buildMyWork(join(dist, "me"), { shared: "../" });

const config = {
  $schema: "node_modules/wrangler/config-schema.json",
  name: "hazylua",
  main: "src/gateway.js",
  compatibility_date: "2026-11-20",
  workers_dev: true,
  preview_urls: false,
  routes: [{ pattern: "hazylua.dev/*", zone_name: "hazylua.dev" }],
  assets: {
    directory: "dist",
    binding: "ASSETS",
    html_handling: "auto-trailing-slash",
    run_worker_first: true,
  },
  d1_databases: [
    { binding: "DB", database_name: "hazylua-gateway", database_id: "0681af18-245b-48b9-ba97-da615b7fef34", migrations_dir: "migrations" },
  ],
  triggers: { crons: ["* * * * *"] },
  vars: { HOME_CSS_HASH: createHash("sha256").update(readFileSync(join(repo, "home.css"))).digest("hex").slice(0, 12) },
  services: Object.entries(routes).map(([repository, deployment]) => ({ binding: bindingName(repository), service: deployment })),
};
writeFileSync(join(here, "wrangler.json"), `${JSON.stringify(config, null, 2)}\n`);
console.log(`dist/ and wrangler.json ready: / plus ${Object.keys(routes).map((r) => `/${r}/`).join(", ")}`);
