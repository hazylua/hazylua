import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const stylesheet = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "home.css");

const SHOWN_WITHOUT_ANIMATION = "home";
const WORDS_IN_ORDER = ["home", "about", "systems", "me", "home", "systems", "me", "about"];
const SEED = 20261222;
const ZERO_WIDTH_SPACE = "\\200B";

const MS = {
  keystroke: [85, 230],
  hesitation: [160, 380],
  backspace: [40, 115],
  stuckBackspace: [140, 260],
  read: [2400, 3600],
  emptyLine: [320, 720],
  caretBlink: 550,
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

function textKeyframes(steps, total) {
  const frames = steps.map(({ text, start }) => `${percent(start, total)} { content: "${text || ZERO_WIDTH_SPACE}"; }`);
  return `@keyframes paths { ${frames.join(" ")} }`;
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

function replaceOnce(css, pattern, replacement) {
  if (!pattern.test(css)) throw new Error(`home.css has nothing matching ${pattern}`);
  return css.replace(pattern, () => replacement);
}

const steps = withStartTimes(timeline(WORDS_IN_ORDER, seededRandom(SEED)));
const total = steps.at(-1).start + steps.at(-1).ms;
const seconds = `${+(total / 1000).toFixed(3)}s`;

const rules = [
  [/\.path::before \{[^}]*\}/, `.path::before { content: "${SHOWN_WITHOUT_ANIMATION}"; animation: paths ${seconds} steps(1) infinite; }`],
  [/@keyframes paths \{.*\}/, textKeyframes(steps, total)],
  [/animation: caret [\d.]+s steps\(1\) infinite;/, `animation: caret ${seconds} steps(1) infinite;`],
  [/@keyframes caret \{.*\}/, caretKeyframes(steps, total)],
];
writeFileSync(stylesheet, rules.reduce((css, [pattern, replacement]) => replaceOnce(css, pattern, replacement), readFileSync(stylesheet, "utf8")));
console.log(`home.css: ${steps.length} text steps over ${seconds}`);
