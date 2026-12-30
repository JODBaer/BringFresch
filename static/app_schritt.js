// Obsonare – Wochenwahl-Knopf im Plan (Joshua 16.12.): ein kleiner Kalender schwebt unten links (#openVoteBtn), nur auf dem Plan,
// immer da. Er zeigt die Woche, für die gewählt wird (Mo–Mi diese, ab Donnerstag die nächste); Punkt = meine Wahl ist fällig.
// Teil der App (Aufbau und Namensraum BF_APP: siehe Kopf von app.js).
(() => {
  "use strict";
  const app = window.BF_APP;
  if (!app) return;
  const { state, $, weekKey, nextWeekKey, canPlanNext } = app;

  function renderStep() {
    if (!state.plan) return;
    const week = canPlanNext() ? nextWeekKey() : weekKey();
    const kw = +week.split("W")[1];
    $("openVoteKw").textContent = kw;
    const fab = $("openVoteBtn");
    $("openVoteWord").textContent = fab.classList.contains("due") ? "Wählen" : "Wahl"; // ein Wort statt nur «KW» (App-Test 24.12.)
    fab.setAttribute("aria-label", `Wochenwahl KW ${kw}${fab.classList.contains("due") ? " – du hast noch nicht gewählt" : ""}`);
  }

  // Liegt der Knopf über «Rezept» des offenen Tags (Sonntag, Samstag auf kleinen Handys), tritt er so lange zurück
  function makeWay() {
    const links = document.querySelector("#days .prow.open .links"), fab = $("openVoteBtn");
    const a = links && links.getBoundingClientRect(), b = fab.getBoundingClientRect();
    fab.classList.toggle("away", !!a && a.height > 0 && a.top < b.bottom && a.bottom > b.top && a.left < b.right);
  }
  $("scroller").addEventListener("scroll", makeWay, { passive: true });
  $("days").addEventListener("click", () => setTimeout(makeWay, 380)); // nach dem Auf-/Zuklappen
  window.addEventListener("resize", () => setTimeout(makeWay, 200));

  app.subscribe(renderStep);
  app.subscribe(makeWay);
  Object.assign(app, { renderStep });
})();
