const escape = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
const part = (scope, name, more = "") => `data-scope="${scope}" data-part="${name}"${more && ` ${more}`}`;
const decoration = (scope, name) => `<div ${part(scope, name, 'aria-hidden="true"')}></div>`;

const link = (label, href, more) => `<a ${part("link", "container", `href="${href}"${more ? ` ${more}` : ""}`)}><span ${part("link", "label")}>${label}</span></a>`;

const code = (text) => text.replace(/`([^`]+)`/g, '<span class="code-name" translate="no">$1</span>');
const sentence = (text) => escape(text).split(/(\[[^\]]+\]\([^)]+\))/).map((piece) => {
  const found = piece.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
  return found ? link(code(found[1]), found[2], 'data-tone="quiet"') : code(piece);
}).join("");

function toolIcon(svg) {
  const [ground, figure] = [...svg.matchAll(/<path[^>]* d="([^"]+)"/g)].map((found) => found[1]);
  const shape = (name, d) => `<path ${part("tool-icon", name)} fill="currentColor" d="${d}"/>`;
  return `<div ${part("tool-icon", "container", 'data-ink="plain" aria-hidden="true"')}><svg ${part("tool-icon", "mark")} viewBox="1 1 46 46">${shape("ground", ground)}${shape("figure", figure)}</svg></div>`;
}

const fact = ([label, value]) => `<span ${part("preview-card", "fact")}><span ${part("preview-card", "label")}>${escape(label)}</span><span ${part("preview-card", "value")}>${escape(value)}</span></span>`;

const previewed = (entry, trigger) => `<span ${part("preview-card", "container")}><span ${part("preview-card", "trigger")}>${trigger}</span><span ${part("preview-card", "layer", `data-surface="sheet" role="tooltip"${entry.words ? "" : ' class="repository"'}`)}><span ${part("preview-card", "title")}>${escape(entry.name)}</span><span ${part("preview-card", "facts")}>${entry.facts.map(fact).join("")}</span></span></span>`;

function entryOf(entry, icons) {
  const name = link(escape(entry.name), entry.href, 'data-tone="quiet" data-lines="one"');
  const icon = entry.icon ? `<div ${part("entry", "icon")}>${toolIcon(icons[entry.icon])}</div>` : "";
  return `<li ${part("entry", "container", entry.words ? "" : 'data-name="repository"')}>${icon}<div ${part("entry", "words")}><div ${part("entry", "name")}>${entry.facts ? previewed(entry, name) : name}</div><div ${part("entry", "about")}><p>${sentence(entry.about)}</p></div></div></li>`;
}

function groupOf(group, at, groups, icons) {
  const axes = [`data-columns="${group.columns}"`];
  if (group.repository) axes.push('data-spine="named"');
  if (at > 0) axes.push('data-place="later"');
  if (at === groups.length - 1) axes.push('data-room="rest"');
  const spine = group.repository ? `<div ${part("island-group", "spine-name")}>${link(escape(group.repository), group.href, 'data-tone="quiet" data-lines="up"')}</div>` : "";
  return `<div ${part("island-group", "container", axes.join(" "))}><div ${part("island-group", "spine")}>${spine}</div><div ${part("island-group", "body")}><div ${part("island-group", "entries")}><ul ${part("island-group", "items")}>${group.entries.map((entry) => entryOf(entry, icons)).join("")}</ul></div></div></div>`;
}

const islandOf = (tag, { title, heading, more, groups = "" }) => `<${tag} ${part("island", "container", more)}>
<div ${part("island", "top")}>${decoration("island", "corner")}<div ${part("island", "heading")}>${heading(part("island", "title"), escape(title))}</div></div>${groups && `<div ${part("island", "groups")}>${groups}</div>`}
<div ${part("island", "lines", 'aria-hidden="true"')}>${["down", "across", "joint"].map((line) => decoration("island", line)).join("")}</div>
</${tag}>`;

const sectionOf = (section, icons) => islandOf("section", {
  title: section.title,
  heading: (attributes, title) => `<h2 ${attributes} id="${section.id}-title">${title}</h2>`,
  more: `id="${section.id}" aria-labelledby="${section.id}-title"${section.place ? ` data-place="${section.place}"` : ""}`,
  groups: section.groups.map((group, at, groups) => groupOf(group, at, groups, icons)).join(""),
});

const placeOf = ({ id, title }, at) => `<a ${part("nav-item", "container", `data-mark="node" href="#${id}"${at ? "" : ' aria-current="true"'}`)}><span ${part("nav-item", "lead")}><span ${part("nav-item", "name")}>${escape(title)}</span></span><span ${part("nav-item", "node", 'aria-hidden="true"')}></span></a>`;

const FACES = ["ibm-plex-sans-latin-400-normal", "ibm-plex-sans-latin-500-normal", "ibm-plex-sans-latin-600-normal", "ibm-plex-serif-latin-400-normal", "lilex-latin-400-normal"];

export function renderPage(content, { icons, wordmark, self, home, shared }) {
  const brand = (held) => `<a ${part("wordmark", "container", `data-size="title"${held} href="${home}" aria-label="${content.home}"`)}>${wordmark}</a>`;
  const drawings = escape(JSON.stringify(content.drawing));
  return `<!doctype html>
<html lang="en" data-mode="system">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escape(content.pageTitle)}</title>
<meta name="description" content="${escape(content.description)}">
<link rel="icon" href="${shared}icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="${shared}apple-touch-icon.png">
${FACES.map((face) => `<link rel="preload" href="${self}fonts/${face}.woff2" as="font" type="font/woff2" crossorigin>`).join("\n")}
<link rel="stylesheet" href="${self}self-web.min.css">
<link rel="stylesheet" href="${self}drawings.min.css">
<link rel="stylesheet" href="me.css">
<script src="${shared}mode.js"></script>
</head>
<body>
<div ${part("index-frame", "frame")}>
<nav ${part("sidebar", "container", `data-look="index" data-held="index-frame.sidebar" aria-label="${escape(content.places)}"`)}>
<div ${part("sidebar", "panel")}>
<div ${part("sidebar", "head")}><div ${part("sidebar", "head-content")}>${brand("")}<button ${part("drawing-button", "container", `type="button" data-drawings="${drawings}" hidden`)}><span ${part("drawing-button", "frame", 'aria-hidden="true"')}></span><span ${part("drawing-button", "glyph", 'aria-hidden="true"')}></span><span ${part("drawing-button", "label")}></span></button></div>${decoration("sidebar", "divider")}</div>
<div ${part("sidebar", "navigation")}><div ${part("sidebar", "places")}>${content.sections.map(placeOf).join("")}</div>${decoration("sidebar", "lines")}${decoration("sidebar", "faint")}</div>
</div>
${decoration("sidebar", "shadow")}${decoration("sidebar", "edge")}
</nav>
<header ${part("index-frame", "phone-bar")}>${brand(' data-held="index-frame.phone-wordmark"')}</header>
<main ${part("index-frame", "main", 'data-surface="sheet"')}>
<div ${part("index-frame", "grid")}><div ${part("index-frame", "islands")}>
${islandOf("header", { title: content.title, heading: (attributes, title) => `<h1 ${attributes}>${title}</h1>`, more: 'data-level="page"' })}
${content.sections.map((section) => sectionOf(section, icons)).join("\n")}
</div></div>
${decoration("index-frame", "tail")}
</main>
</div>
<script src="me.js"></script>
</body>
</html>
`;
}
