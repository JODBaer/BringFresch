// Obsonare – «Nächster Schritt»-Karte oben im Plan (plan.md Schritt 2, Entwurf docs/design/naechster-schritt-entwurf.html,
// entschieden von Joshua 10.12.): genau ein nächster Schritt mit einem Knopf – Wochenwahl → anstupsen → übernehmen →
// Bring! füllen → Bring! öffnen → am Kochtag das Rezept (Resteabend: Lieblings-KI). Ersetzt das Wochenwahl-Pop-up.
// Dazu der schwebende Wochenwahl-Knopf unten links (#openVoteBtn): nur wenn die Wahl fällig ist oder die Karte weggescrollt.
// Die Regeln stehen in CORE.nextStep (getestet in tests/core.test.mjs); hier nur Daten sammeln und anzeigen.
// Teil der App (Aufbau und Namensraum BF_APP: siehe Kopf von app.js).
(() => {
  "use strict";
  const app = window.BF_APP;
  if (!app) return;
  const { CORE, STORE, state, $, load, ME_KEY, DINNER_KEY, weekKey, nextWeekKey, canPlanNext, todayIndex, portionsFor, recipeHref,
    copyText, toast } = app;

  // Woche, für die gewählt wird: Mo–Mi diese, ab Donnerstag die nächste (wie der rote Punkt)
  const targetWeek = () => (canPlanNext() ? nextWeekKey() : weekKey());
  const prevWeek = week => { const d = CORE.mondayOf(week); if (!d) return null; d.setUTCDate(d.getUTCDate() - 4); return weekKey(d); };
  const likes = (v, id) => (((v && v.votes) || {})[id] || {}).likes || [];

  function applied(week) {
    if (load(STORE.wahlKey(week), false)) return true;
    const doc = state.nextDoc;
    return week === nextWeekKey() && !!doc && doc.week === week && Array.isArray(doc.plan) && doc.plan.every(d => !d.empty);
  }

  function facts() {
    const week = targetWeek();
    const v = state.vote && state.vote.week === week ? state.vote : load(app.voteKey(week), null);
    const me = state.members.length ? app.myId() : load(ME_KEY, null); // wie die Wochenwahl: ohne «Ich bin» die erste Person
    const voted = state.members.filter(m => likes(v, m.id).length > 0);
    const open = state.members.filter(m => likes(v, m.id).length === 0 && m.id !== me);
    const prev = prevWeek(week);
    const first = !!prev && !load(STORE.wahlKey(prev), false) && !load(app.voteKey(prev), null) && !voted.length;

    const diff = app.bringDiff();
    const wanted = state.shopping.filter(it => !it.isStaple).length;
    const allOn = wanted > 0 && diff.missing.length === 0 && diff.changed.length === 0;

    let today = null;
    const i = todayIndex();
    const d = !state.viewNext && state.plan[i];
    if (d && !d.empty && portionsFor(d) > 0) {
      const r = app.recipeById(d.id) || d;
      today = { title: d.title, n: portionsFor(d), time: d.time || load(DINNER_KEY, "18:30"), active: d.is_leftovers ? "" : CORE.timeText(r),
        leftovers: !!d.is_leftovers, href: recipeHref(d), vegi: state.members.filter(m => d.eaters.includes(m.id) && m.diet && m.diet !== "fleisch").length };
    }
    return {
      kw: +week.split("W")[1], applied: applied(week), meVoted: !!me && likes(v, me).length > 0, solo: !app.connected(),
      voted: voted.map(m => m.name), open: open.map(m => m.name), first,
      bringN: diff.missing.length + diff.changed.length, allOn, filledToday: load(STORE.KEYS.FILLED_KEY, "") === CORE.dayKey(), today,
    };
  }

  let cur = null, curFacts = null, shown = null;
  function renderStep() {
    if (!$("nextCard") || !state.plan) return;
    curFacts = facts();
    cur = CORE.nextStep(curFacts);
    const card = $("nextCard");
    card.hidden = !cur;
    $("nextFirst").hidden = !(cur && cur.first);
    if (cur) {
      card.dataset.k = cur.k;
      $("nextIc").textContent = cur.ic;
      $("nextT").textContent = cur.t;
      $("nextS").textContent = cur.s;
      $("nextGo").textContent = cur.go;
      $("nextBar").hidden = cur.bar == null;
      if (cur.bar != null) $("nextBar").firstElementChild.style.width = cur.bar + "%";
    }
    // Karte kommt/geht: Höhe ändert sich → Dichte neu wählen, damit alle 7 Tage sichtbar bleiben
    const now = cur ? cur.k + (cur.first ? "1" : "") : "";
    if (shown !== null && (shown === "") !== (now === "") && app.fitDensity) app.fitDensity();
    shown = now;
    renderFab();
  }

  // Schwebender Wochenwahl-Knopf: fällig (Ich habe für die Zielwoche noch nicht gewählt) oder Karte nicht mehr im Bild
  function renderFab() {
    const fab = $("openVoteBtn");
    const due = !!curFacts && !curFacts.applied && !curFacts.meVoted;
    const card = $("nextCard");
    const away = app.scroller && app.scroller.scrollTop > (card && !card.hidden ? card.offsetTop + card.offsetHeight : 60);
    fab.hidden = !(due || away);
  }

  async function withKi(t) {
    const prompt = CORE.leftoverPrompt({ n: t.n, vegi: t.vegi, staples: state.staples.filter(s => s.in_stock !== false).map(s => s.name) });
    await copyText(prompt);
    const url = CORE.aiUrl(load(STORE.KEYS.AI_KEY, "chatgpt"), prompt);
    toast(url ? "Prompt kopiert – deine KI geht auf" : "Prompt kopiert – in deiner KI einfügen");
    if (url) window.open(url, "_blank", "noopener");
  }

  $("nextGo").onclick = () => {
    if (!cur) return;
    switch (cur.k) {
      case "wahl": case "warten": return app.openVoteFor(); // anstupsen steht in der Wochenwahl (app_push.js)
      case "uebernehmen": return app.applyFromCard();
      case "bring": return $("syncBtn").click();
      case "offen": location.href = "bring://"; return;
      case "reste": return withKi(curFacts.today);
      case "heute": if (curFacts.today.href) window.open(curFacts.today.href, "_blank", "noopener"); return;
    }
  };
  if (app.scroller) app.scroller.addEventListener("scroll", renderFab, { passive: true });
  app.subscribe(renderStep);
  Object.assign(app, { renderStep });
})();
