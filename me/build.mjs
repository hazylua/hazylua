import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderPage } from "./page.mjs";
import { readFact } from "./versions.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const read = (file) => readFileSync(join(here, file), "utf8");

export async function buildMyWork(target, { site = "", shared }) {
  const content = JSON.parse(read("content.json"));
  const version = read("../DESIGN_SYSTEM_VERSION").trim();
  const entries = content.sections.flatMap((section) => section.groups).flatMap((group) => group.entries);
  await Promise.all(entries.filter((entry) => entry.facts).map(async (entry) => {
    const facts = await Promise.all(entry.facts.map(async ([label, value]) => [label, await readFact(value, version)]));
    entry.facts = facts.filter(([, value]) => value !== undefined);
  }));
  const icons = Object.fromEntries(readdirSync(join(here, "icons")).map((file) => [file.replace(/\.svg$/, ""), read(join("icons", file))]));
  const page = renderPage(content, {
    icons,
    wordmark: read("wordmark.svg").trim(),
    self: `${site}/designs/systems/self/impl/html-css-js/${version}/`,
    home: `${site}/`,
    shared,
  });
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, "index.html"), page);
  for (const file of ["me.css", "me.js"]) cpSync(join(here, file), join(target, file));
}
