import { cpSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildMyWork } from "./build.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const target = process.argv[2];
if (!target) throw new Error("usage: node me/pages.mjs <folder>");

await buildMyWork(target, { site: "https://hazylua.dev", shared: "" });
for (const file of ["mode.js", "icon.svg", "favicon.ico", "apple-touch-icon.png"]) cpSync(join(repo, file), join(target, file));
