// The Tonight card's words on the profile page. Plain script, no build step. The moon, the systems panel and the
// visitor counter are drawn by the gateway (tools/cloudflare/src/moon.js and live.js) and need no script.
{
  const $ = (id) => document.getElementById(id);

  /* The words about tonight's moon in the Tonight card, for the reader's own clock. The phase is the same everywhere
     at one instant; the place shown is the reader's time zone. */

  const SYNODIC = 29.530588853;
  const KNOWN_NEW = Date.UTC(2000, 0, 6, 18, 14);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

  function moonAge(date) {
    const days = (date.getTime() - KNOWN_NEW) / 86400000;
    return ((days % SYNODIC) + SYNODIC) % SYNODIC;
  }

  function phaseName(age) {
    const names = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];
    return names[Math.floor(((age / SYNODIC) * 8 + 0.5) % 8)];
  }

  // The moon itself is drawn by the gateway (/live/moon.svg); this only writes the words beside it.
  function describeMoon() {
    const age = moonAge(new Date());
    const angle = (2 * Math.PI * age) / SYNODIC;
    const lit = Math.round(((1 - Math.cos(angle)) / 2) * 100);
    const name = phaseName(age);
    const toFull = (SYNODIC / 2 - age + SYNODIC) % SYNODIC;
    const toNew = SYNODIC - age;
    const days = (n) => (n < 1 ? "tonight" : `in ${Math.round(n)} day${Math.round(n) === 1 ? "" : "s"}`);
    $("moon-phase").textContent = `${name}, ${lit}% lit`;
    $("moon-next").textContent = toFull < toNew ? `full moon ${days(toFull)}` : `new moon ${days(toNew)}`;
    $("moon-where").textContent = `as seen from ${zone.split("/").pop().replaceAll("_", " ")}`;
    $("moon").alt = `Tonight's moon: ${name.toLowerCase()}, ${lit}% lit`;
  }
  describeMoon();
  setInterval(describeMoon, 10 * 60 * 1000);
}
