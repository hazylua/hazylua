import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const site = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const stylesheet = join(site, "home.css");
const page = join(site, "index.html");

const designs = process.argv[2];
if (!designs) throw new Error("usage: node tools/typing/gen.mjs <path to a designs checkout>");
const drawing = JSON.parse(readFileSync(resolve(designs, "systems/self/brand/wordmark.json"), "utf8"));

const SHOWN_WITHOUT_ANIMATION = "home";
const WORDS_IN_ORDER = ["home", "about", "systems", "me", "home", "systems", "me", "about"];
const SEED = 20261222;
const ROW = 125;

const MS = {
  keystroke: [85, 230],
  hesitation: [160, 380],
  backspace: [40, 115],
  stuckBackspace: [140, 260],
  read: [2400, 3600],
  emptyLine: [320, 720],
  caretBlink: 550,
};
const TUBES = {
  hazy: { seed: 7, seconds: 31 },
  z: { seed: 29, seconds: 19 },
  scheme: { seed: 11, seconds: 23 },
  "scheme-end": { seed: 5, seconds: 17 },
};
const CHANCE = { hesitation: 0.18, stuckBackspace: 0.1 };

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function timeline(words, random) {
  const between = ([low, high]) => Math.round(low + random() * (high - low));
  const keystroke = () => between(MS.keystroke) + (random() < CHANCE.hesitation ? between(MS.hesitation) : 0);
  const backspace = () => (random() < CHANCE.stuckBackspace ? between(MS.stuckBackspace) : between(MS.backspace));
  const prefixes = (word) => Array.from({ length: word.length }, (_, index) => word.slice(0, index + 1));

  return words.flatMap((word, index) => {
    const next = words[(index + 1) % words.length];
    return [
      { text: word, ms: between(MS.read), idle: true },
      ...prefixes(word).reverse().slice(1).map((text) => ({ text, ms: backspace(), idle: false })),
      { text: "", ms: backspace() + between(MS.emptyLine), idle: true },
      ...prefixes(next).slice(0, -1).map((text) => ({ text, ms: keystroke(), idle: false })),
    ];
  });
}

function withStartTimes(steps) {
  let elapsed = 0;
  return steps.map((step) => {
    const start = elapsed;
    elapsed += step.ms;
    return { ...step, start };
  });
}

const percent = (ms, total) => `${+((ms / total) * 100).toFixed(3)}%`;

const em = (units) => `${+(units / 100).toFixed(4)}em`;

function lettersOf(word) {
  let x = 0;
  const letters = [...word].map((letter, index) => {
    x += drawing.kerning[word[index - 1] + letter] ?? 0;
    const placed = { x, d: drawing.glyphs[letter].d };
    x += drawing.glyphs[letter].advance;
    return placed;
  });
  return { letters, width: x };
}
const widthOf = (word) => lettersOf(word).width;

const rows = [...new Set(WORDS_IN_ORDER)];
const rowOf = (text) => rows.findIndex((word) => word.startsWith(text));
const widest = Math.max(...rows.map(widthOf));
const roomForCaret = drawing.caret.before + drawing.caret.advance;

function widthKeyframes(steps, total) {
  return `@keyframes typed { ${steps.map(({ text, start }) => `${percent(start, total)} { inline-size: ${em(widthOf(text))}; }`).join(" ")} }`;
}

function rowKeyframes(steps, total) {
  const changes = steps.filter(({ text }, index) => text && rowOf(text) !== rowOf(steps[index - 1]?.text || " "));
  const frames = changes.map(({ text, start }) => `${percent(start, total)} { transform: translateY(${em(-rowOf(text) * ROW)}); }`);
  return `@keyframes word { ${frames.join(" ")} }`;
}

const path = (part, d, x = 0) => `<path data-scope="wordmark" data-part="${part}" fill="currentColor" d="${d}"${x ? ` transform="translate(${+x.toFixed(2)} 0)"` : ""}/>`;

function image(left, width, paths) {
  const { top, height } = drawing.box;
  return `<svg data-scope="wordmark" data-part="mark" viewBox="${left} ${top} ${+width.toFixed(2)} ${height}">${paths.join("")}</svg>`;
}

function logo() {
  const { top } = drawing.box;
  const { before, advance, shapes } = drawing.scheme;
  const word = (text, row) => lettersOf(text).letters.map(({ x, d }) => `<path d="${d}" transform="translate(${+x.toFixed(2)} ${row * ROW})"/>`).join("");
  const lua = lettersOf("lua");
  return [
    `<span class="hazy">${[..."hazy"].map((letter) => image(0, widthOf(letter), [path("hazy", drawing.glyphs[letter].d)])).join("")}</span>`,
    `<span class="glow">${image(0, lua.width, lua.letters.map(({ x, d }) => path("lua", d, x)))}</span>`,
    `<span class="scheme">${image(-before, before + advance, Object.entries(shapes).map(([part, d]) => path(part, d)))}</span>`,
    `<span class="path"><span class="typed"><svg data-scope="wordmark" data-part="name-end" viewBox="0 ${top} ${+widest.toFixed(2)} ${rows.length * ROW}" fill="currentColor">${rows.map(word).join("")}</svg></span></span>`,
  ].join("\n        ");
}

function caretKeyframes(steps, total) {
  const blinks = steps.flatMap(({ start, ms, idle }) => {
    if (!idle) return [];
    return Array.from({ length: Math.floor(ms / MS.caretBlink) }, (_, blink) => {
      const at = start + (blink + 1) * MS.caretBlink;
      const lastBeforeNextKey = at + MS.caretBlink > start + ms;
      return { at, opacity: blink % 2 === 0 && !lastBeforeNextKey ? 0 : 1 };
    });
  });
  const changes = [{ at: 0, opacity: 1 }, ...blinks].filter(({ opacity }, index, all) => index === 0 || opacity !== all[index - 1].opacity);
  return `@keyframes caret { ${changes.map(({ at, opacity }) => `${percent(at, total)} { opacity: ${opacity}; }`).join(" ")} }`;
}

function faults(random) {
  const between = (low, high) => low + random() * (high - low);
  const times = (low, high, change) => Array.from({ length: Math.round(between(low, high)) }, change).flat();
  const lit = (low, high) => ({ opacity: 1, ms: between(low, high) });
  const dim = (from, to, low, high) => ({ opacity: +between(from, to).toFixed(2), ms: between(low, high) });
  const blink = () => times(1, 3, () => [dim(0.3, 0.6, 40, 90), lit(50, 180)]);
  const sag = () => times(3, 7, () => [dim(0.65, 0.85, 60, 220), dim(0.8, 0.95, 40, 120)]);
  const relight = () => times(2, 5, () => [dim(0.5, 0.9, 30, 80), dim(0.12, 0.3, 50, 260)]);
  const goDark = () => [...blink(), dim(0.12, 0.2, 350, 1100), ...relight()];
  return () => {
    const kind = random();
    if (kind < 0.45) return blink();
    if (kind < 0.7) return sag();
    if (kind < 0.88) return relight();
    return goDark();
  };
}

function neonKeyframes(name, { seed, seconds }) {
  const random = seededRandom(seed);
  const fault = faults(random);
  const loop = seconds * 1000;
  const frames = [{ at: 0, opacity: 1 }];
  let at = 900;
  for (;;) {
    const changes = fault();
    const end = changes.reduce((sum, { ms }) => sum + ms, at);
    if (end > loop - 400) break;
    for (const { opacity, ms } of changes) {
      frames.push({ at, opacity });
      at += ms;
    }
    frames.push({ at, opacity: 1 });
    at += 350 + 4200 * random() ** 2;
  }
  return `@keyframes neon-${name} { ${frames.map(({ at, opacity }) => `${percent(at, loop)} { opacity: ${opacity}; }`).join(" ")} }`;
}

function rewrite(file, rules) {
  const text = rules.reduce((before, [pattern, replacement]) => {
    if (!pattern.test(before)) throw new Error(`${file} has nothing matching ${pattern}`);
    return before.replace(pattern, () => replacement);
  }, readFileSync(file, "utf8"));
  writeFileSync(file, text);
}

const steps = withStartTimes(timeline(WORDS_IN_ORDER, seededRandom(SEED)));
const total = steps.at(-1).start + steps.at(-1).ms;
const seconds = `${+(total / 1000).toFixed(3)}s`;

rewrite(stylesheet, [
  [/--logo-word: [\d.]+em;/, `--logo-word: ${em(widthOf(SHOWN_WITHOUT_ANIMATION))};`],
  [/--logo-path: [\d.]+em;/, `--logo-path: ${em(widest + roomForCaret)};`],
  [/--logo-rows: [\d.]+em;/, `--logo-rows: ${em(rows.length * ROW)};`],
  [/animation: typed [\d.]+s/, `animation: typed ${seconds}`],
  [/animation: word [\d.]+s/, `animation: word ${seconds}`],
  [/animation: caret [\d.]+s/, `animation: caret ${seconds}`],
  [/@keyframes typed \{.*\}/, widthKeyframes(steps, total)],
  [/@keyframes word \{.*\}/, rowKeyframes(steps, total)],
  [/@keyframes caret \{.*\}/, caretKeyframes(steps, total)],
  ...Object.entries(TUBES).flatMap(([name, tube]) => [
    [new RegExp(`animation: neon-${name} [\\d.]+s`), `animation: neon-${name} ${tube.seconds}s`],
    [new RegExp(`@keyframes neon-${name} \\{.*\\}`), neonKeyframes(name, tube)],
  ]),
]);
rewrite(page, [[/(?<=<a [^>]*class="logo"[^>]*>\n)[^]*?(?=\n      <\/a>)/, `        ${logo()}`]]);
console.log(`home.css and index.html: ${steps.length} steps over ${seconds}`);
