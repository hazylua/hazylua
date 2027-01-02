const RESTED = 300;
const LEFT = 100;
const KEPT = "my-work-drawing";

const sidebar = document.querySelector('[data-scope="sidebar"][data-part="container"]');
const button = document.querySelector('[data-scope="drawing-button"][data-part="container"]');
const { change, names } = JSON.parse(button.dataset.drawings);
const drawings = Object.keys(names);

function keptDrawing() {
  try {
    return localStorage.getItem(KEPT);
  } catch {
    return null;
  }
}

function keepDrawing(drawing) {
  try {
    localStorage.setItem(KEPT, drawing);
  } catch {
    return;
  }
}

function draw(drawing) {
  sidebar.dataset.drawing = drawing;
  button.dataset.drawing = drawing;
  button.title = `${change}: ${names[drawing]}`;
  button.querySelector('[data-part="label"]').textContent = button.title;
}

const kept = keptDrawing();
draw(drawings.includes(kept) ? kept : drawings[0]);
button.hidden = false;
button.addEventListener("click", () => {
  const next = drawings[(drawings.indexOf(button.dataset.drawing) + 1) % drawings.length];
  draw(next);
  keepDrawing(next);
});

const places = [...sidebar.querySelectorAll('[data-scope="nav-item"][data-part="container"]')].map((item) => ({
  item,
  section: document.querySelector(item.hash),
}));
let pressed = location.hash;

function markPlace() {
  const { scrollHeight, clientHeight, scrollTop } = document.documentElement;
  const line = clientHeight * (scrollTop / Math.max(1, scrollHeight - clientHeight));
  const top = (place) => place.section.getBoundingClientRect().top;
  const passed = places.filter((place) => top(place) <= line);
  const reached = passed.at(-1) ?? places[0];
  const beside = places.filter((place) => top(place) === top(reached));
  const inView = places.find((place) => place.item.hash === pressed && top(place) >= 0 && top(place) < clientHeight);
  const current = inView ?? beside[0];
  for (const { item } of places) {
    if (item === current.item) item.setAttribute("aria-current", "true");
    else item.removeAttribute("aria-current");
  }
}

for (const { item } of places) {
  item.addEventListener("click", () => {
    pressed = item.hash;
    markPlace();
  });
}
for (const moved of ["wheel", "touchmove"]) addEventListener(moved, () => (pressed = ""), { passive: true });
addEventListener("scroll", markPlace, { passive: true });
addEventListener("resize", markPlace);
markPlace();

document.querySelectorAll('[data-scope="preview-card"][data-part="container"]').forEach((card, at) => {
  const link = card.querySelector('[data-scope="link"][data-part="container"]');
  const layer = card.querySelector('[data-part="layer"]');
  let waiting;

  const place = () => {
    card.dataset.edge = "start";
    card.dataset.side = "below";
    const box = layer.getBoundingClientRect();
    const words = link.getBoundingClientRect();
    const { clientWidth, clientHeight } = document.documentElement;
    if (box.right > clientWidth && words.right - box.width >= 0) card.dataset.edge = "end";
    if (box.bottom > clientHeight && words.top - (box.bottom - words.bottom) >= 0) card.dataset.side = "above";
  };
  const set = (open, after = 0) => {
    clearTimeout(waiting);
    waiting = setTimeout(() => {
      card.toggleAttribute("data-open", open);
      if (open) place();
    }, after);
  };

  layer.id = `facts-${at}`;
  link.setAttribute("aria-describedby", layer.id);
  card.addEventListener("pointerenter", (event) => event.pointerType !== "touch" && set(true, RESTED));
  card.addEventListener("pointerleave", (event) => event.pointerType !== "touch" && set(false, LEFT));
  link.addEventListener("focus", () => link.matches(":focus-visible") && set(true));
  link.addEventListener("blur", () => set(false));
  document.addEventListener("keydown", (event) => event.key === "Escape" && set(false));
});
