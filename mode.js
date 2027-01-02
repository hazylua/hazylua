{
  const KEPT = "mode";
  const AFTER_A_SHORT_PRESS = 90;

  const page = document.documentElement;
  const prefersDark = matchMedia("(prefers-color-scheme: dark)");

  function keptMode() {
    try {
      return localStorage.getItem(KEPT);
    } catch {
      return null;
    }
  }

  function keepMode(mode) {
    try {
      localStorage.setItem(KEPT, mode);
    } catch {
      return;
    }
  }

  const afterNextPaint = (run) => requestAnimationFrame(() => requestAnimationFrame(run));
  const isDark = () => (page.dataset.mode === "system" ? prefersDark.matches : page.dataset.mode === "dark");
  const pullChain = () => document.querySelector('[data-scope="pull-chain"][data-part="container"]');

  function showOnChain() {
    const chain = pullChain();
    if (!chain) return;
    chain.setAttribute("aria-checked", String(isDark()));
    chain.dataset.on = isDark() ? "on" : "off";
  }

  function follow() {
    const kept = keptMode();
    page.dataset.mode = ["light", "dark"].includes(kept) ? kept : "system";
    showOnChain();
  }

  follow();
  addEventListener("storage", (event) => {
    if (event.key === KEPT || event.key === null) follow();
  });
  prefersDark.addEventListener("change", showOnChain);

  addEventListener("DOMContentLoaded", () => {
    const chain = pullChain();
    if (!chain) return;
    showOnChain();
    chain.hidden = false;
    chain.addEventListener("click", (event) => {
      if (event.pointerType !== "mouse") {
        chain.dataset.pulled = "";
        afterNextPaint(() => setTimeout(() => delete chain.dataset.pulled, AFTER_A_SHORT_PRESS));
      }
      page.dataset.mode = isDark() ? "light" : "dark";
      keepMode(page.dataset.mode);
      showOnChain();
    });
  });
}
