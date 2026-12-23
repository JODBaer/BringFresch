// Obsonare – Wochenwahl-Knopf im Plan (Joshua 16.12.): ein kleiner Kalender schwebt unten links (#openVoteBtn), nur auf dem Plan,
// immer da. Er zeigt die Woche, für die gewählt wird (Mo–Mi diese, ab Donnerstag die nächste); Punkt = meine Wahl ist fällig.
// Die Karte «Nächster Schritt» oben im Plan ist weg (Joshua 16.12.: «der Button oben in der Wochenübersicht muss weg»);
// ihre Regeln bleiben in CORE.nextStep (getestet), falls sie wiederkommt.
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

  app.subscribe(renderStep);
  Object.assign(app, { renderStep });
})();
