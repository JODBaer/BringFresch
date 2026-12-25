// Obsonare – Kochseite (Plan: Tag aufklappen → «Kochen»), aufgebaut wie die App Paprika (Joshua 24.12.): Reiter Zutaten | Anleitung.
// Zutaten für die Portionen des Tages (− / + rechnet um), antippen = durchgestrichen. Anleitung (falls in der App, sonst Link):
// Schritt antippen = hervorgehoben, «Kochen starten» führt durch die Schritte, Zeit antippen = Timer. Der Bildschirm bleibt an.
// Abhaken gilt nur fürs Kochen auf diesem Handy – eingekauft und abgehakt wird in Bring!.
// Teil der App (Aufbau und Namensraum BF_APP: siehe Kopf von app.js).
(() => {
  "use strict";
  const app = window.BF_APP;
  if (!app) return;
  const { CORE, STORE, DAYS, DEFAULT_SERVINGS, state, $, esc, load, save, toast, recipeHref, recipeLinkLabel, portionsFor, weekKey, nextWeekKey } = app;
  const { COOK_KEY } = STORE.KEYS;
  const dialog = $("cookDialog");
  // Offenes Gericht, bleibt über ein Neuladen: { key, done: [Zutaten], step (-1 = keiner), n + base: selbst gewählte Portionen, timers }
  let cooking = null;
  let dish = null, dishIdx = 0, steps = [], guided = false; // guided = «Kochen starten» läuft
  const keep = () => save(COOK_KEY, cooking);

  // Link ins Web: eigene Rezepte mit Zubereitung führen sonst zum Lese-Blatt (#rezept=…), hier zählt nur das Original
  function webLink(day) {
    const own = app.hasSteps(day);
    return { own, href: own ? day.source_url || "" : recipeHref(day) };
  }
  const ownRecipe = day => app.importer.customRecipes.find(r => String(r.id) === String(day.id));
  const canCook = day => !day.empty && !day.is_leftovers && !!((day.ingredients || []).length || day.instructions);

  // ---------------------------------------------------------------------------
  // Bildschirm wach halten (Wake Lock). Das Handy gibt die Sperre frei, sobald die App in den Hintergrund geht
  // (z.B. Rezept im Browser): beim Zurückkommen neu holen. Ohne Unterstützung oder im Stromsparmodus passiert nichts.
  // ---------------------------------------------------------------------------
  let lock = null;
  async function stayAwake() {
    if (lock || !navigator.wakeLock || document.visibilityState !== "visible") return;
    try {
      const l = await navigator.wakeLock.request("screen");
      if (!dialog.open || lock) return void l.release(); // inzwischen geschlossen
      lock = l;
      l.addEventListener("release", () => { if (lock === l) lock = null; });
    } catch (e) { /* nicht erlaubt (Stromsparmodus): Kochen geht trotzdem */ }
  }
  document.addEventListener("visibilitychange", () => { if (dialog.open) stayAwake(); });
  dialog.addEventListener("close", () => {
    const l = lock;
    lock = null;
    if (l) l.release().catch(() => {});
  });

  // ---------------------------------------------------------------------------
  // Timer: mehrere zugleich, laufen auch bei geschlossener Kochseite weiter, solange die App offen ist.
  // Sie gehören zum Handy, nicht zum Gericht (ein zweites Gericht öffnen stoppt sie nicht).
  // ---------------------------------------------------------------------------
  let timers = ((load(COOK_KEY, null) || {}).timers || []).filter(t => t.end > Date.now() - 600000); // { end, title, rang }
  let tick = null, audio = null;
  function storeTimers() {
    cooking = cooking || load(COOK_KEY, null) || { key: "", done: [] };
    cooking.timers = timers;
    keep();
  }
  // Ton nur nach einem Tipp erlaubt: das Antippen der Zeit öffnet ihn
  function openSound() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === "suspended") audio.resume().catch(() => {});
    } catch (e) { audio = null; }
  }
  function ring(t) {
    t.rang = true;
    if (navigator.vibrate) try { navigator.vibrate([400, 200, 400, 200, 400]); } catch (e) { /* ohne Vibration */ }
    if (audio) try {
      for (let i = 0; i < 6; i++) {
        const o = audio.createOscillator(), g = audio.createGain(), at = audio.currentTime + i * 0.45;
        o.frequency.value = i % 2 ? 1175 : 880;
        g.gain.setValueAtTime(0.35, at);
        g.gain.exponentialRampToValueAtTime(0.001, at + 0.4);
        o.connect(g).connect(audio.destination);
        o.start(at);
        o.stop(at + 0.42);
      }
    } catch (e) { /* ohne Ton */ }
    if (!dialog.open) toast(`Timer fertig: ${t.title}`);
  }
  const clock = sec => {
    const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = String(sec % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
  };
  function renderTimers() {
    $("cookTimers").innerHTML = timers.map((t, i) => {
      const left = Math.max(0, Math.ceil((t.end - Date.now()) / 1000));
      return `<div class="cook-tm${left ? "" : " done"}"><b role="timer">${clock(left)}</b><span>${left ? "" : "Fertig: "}${esc(t.title)}</span><button type="button" data-tm="${i}" aria-label="Timer ${left ? "stoppen" : "schliessen"}: ${esc(t.title)}">${left ? "Stopp" : "OK"}</button></div>`;
    }).join("");
  }
  function runTimers() {
    timers.filter(t => !t.rang && Date.now() >= t.end).forEach(t => { ring(t); storeTimers(); });
    if (dialog.open) renderTimers();
    const live = timers.some(t => !t.rang);
    if (live && !tick) tick = setInterval(runTimers, 500);
    if (!live && tick) { clearInterval(tick); tick = null; }
  }
  $("cookTimers").addEventListener("click", e => {
    const b = e.target.closest("[data-tm]");
    if (!b) return;
    timers.splice(+b.dataset.tm, 1);
    storeTimers();
    renderTimers();
    runTimers();
  });

  // ---------------------------------------------------------------------------
  // Seite
  // ---------------------------------------------------------------------------
  const row = (id, amt, name, note) =>
    `<button type="button" class="cook-i" data-i="${esc(id)}" aria-pressed="${cooking.done.includes(id)}">${amt ? `<b>${esc(amt)}</b> ` : ""}${esc(name)}${note ? `<small>, ${esc(note)}</small>` : ""}</button>`;
  const servingsOf = day => day.servings || DEFAULT_SERVINGS;
  const planned = day => portionsFor(day) || servingsOf(day);
  const ICON = {
    time: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    who: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21q1-7 8-7t8 7"/></svg>'
  };

  function renderHead() {
    $("cookTitle").textContent = dish.title;
    $("cookSub").textContent = DAYS[dishIdx];
    $("cookPic").innerHTML = app.imgSpan(dish);
    app.watchImages($("cookPic"), null);
  }
  function renderIngredients() {
    const n = cooking.n;
    const extras = CORE.dayExtras(dish, state.members);
    $("cookFacts").innerHTML = `<span>${ICON.time}${esc(CORE.timeText(dish))}</span><span>${ICON.who}${n} ${n === 1 ? "Portion" : "Portionen"}</span>`;
    $("cookPane0").innerHTML = `
      <div class="cook-scale"><span>Portionen</span><button type="button" data-n="-1" aria-label="Weniger Portionen"${n > 1 ? "" : " disabled"}>−</button><b>${n}</b><button type="button" data-n="1" aria-label="Mehr Portionen">+</button></div>
      <div role="group" aria-label="Zutaten">${app.dayIngredients(dish, n).map((x, i) => row(`z${i}`, x.amt, x.name)).join("")}</div>
      ${extras.length ? `<h3>Dazu</h3>
      <div role="group" aria-label="Dazu">${extras.map((x, i) => row(`d${i}`, CORE.formatCookAmount(x.amount, x.unit, x.name, 1), CORE.cleanIngredient(x.name).name, x.who ? `für ${x.who}` : "")).join("")}</div>` : ""}`;
  }
  function renderSteps() {
    const { href, own } = webLink(dish);
    const servings = servingsOf(dish);
    const other = cooking.n !== servings;
    const link = href ? `<a class="btn${steps.length ? "" : " primary"} cook-link" href="${esc(href)}" target="_blank" rel="noopener">${own ? "Original ↗" : esc(recipeLinkLabel(dish))}</a>` : "";
    $("cookPane1").innerHTML = `
      ${steps.length ? `<button type="button" class="btn primary cook-go" id="cookGo"${guided ? " hidden" : ""}>▶ Kochen starten</button>
      <ol class="cook-steps">${steps.map((s, i) => `<li data-s="${i}"${i === cooking.step ? ' class="on" aria-current="step"' : ""}>${CORE.cookTimes(s).map(p => p.sec ? `<button type="button" data-sec="${p.sec}" aria-label="Timer starten: ${esc(p.text)}">${esc(p.text)}</button>` : esc(p.text)).join("")}</li>`).join("")}</ol>`
      : `<p class="cook-none">Die Anleitung steht ${dish.source_url ? "auf der Rezeptseite" : "nicht in BringFresh"}. Was du bei den Zutaten durchstreichst, bleibt, wenn du zurückkommst.</p>`}
      ${other && (steps.length || dish.source_url) ? `<p class="hint cook-note">Mengen ${steps.length ? "in der Anleitung" : "auf der Rezeptseite"} gelten für ${servings} Portionen, die Zutaten für ${cooking.n}.</p>` : ""}
      <div class="cook-more">${link}
      <button type="button" class="btn cook-link" data-cook-foto>📷 Foto vom Gericht</button>
      ${ownRecipe(dish) ? `<button type="button" class="btn cook-link" data-cook-edit>✏️ Rezept bearbeiten</button>` : ""}</div>`;
    renderBar();
  }
  function renderBar() {
    $("cookSheet").classList.toggle("guided", guided);
    $("cookBar").hidden = !guided;
    $("cookPill").textContent = `Schritt ${cooking.step + 1} von ${steps.length}`;
    $("cookPrev").disabled = cooking.step < 1;
    $("cookNext").disabled = cooking.step >= steps.length - 1;
  }
  const calm = () => !!window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  function goStep(i) {
    cooking.step = i;
    keep();
    $("cookPane1").querySelectorAll("[data-s]").forEach(li => {
      const on = +li.dataset.s === i;
      li.classList.toggle("on", on);
      if (on) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current");
    });
    $("cookGo").hidden = guided;
    renderBar();
    const li = $("cookPane1").querySelector("li.on"), pane = $("cookPane1");
    if (li && guided && pane.scrollTo) pane.scrollTo({ top: li.offsetTop - pane.clientHeight / 4, behavior: calm() ? "auto" : "smooth" });
  }

  // Reiter: antippen oder seitlich wischen (die Seiten rasten ein); quer liegt beides nebeneinander
  const panes = $("cookBody");
  const showTab = (i, jump) => { if (panes.scrollTo) panes.scrollTo({ left: i * panes.clientWidth, behavior: jump || calm() ? "auto" : "smooth" }); };
  $("cookTab0").onclick = () => showTab(0);
  $("cookTab1").onclick = () => showTab(1);
  panes.addEventListener("scroll", () => {
    const at = panes.clientWidth ? panes.scrollLeft / panes.clientWidth : 0;
    $("cookInk").style.transform = `translateX(${at * 100}%)`;
    $("cookTab0").setAttribute("aria-selected", String(at < 0.5));
    $("cookTab1").setAttribute("aria-selected", String(at >= 0.5));
  }, { passive: true });

  function openCook(idx) {
    const day = state.plan[idx];
    if (!day || !canCook(day)) return;
    // Durchgestrichenes bleibt, wenn die App zwischendurch neu lädt (Rezept im Browser), aber nur für dieses Gericht an diesem Tag
    const key = [state.viewNext ? nextWeekKey() : weekKey(), idx, day.id || day.title, day.season_key || ""].join("|");
    const saved = load(COOK_KEY, null);
    const base = planned(day);
    dish = day;
    dishIdx = idx;
    steps = CORE.cookSteps(day.instructions);
    cooking = { key, done: [], step: -1, n: base, base };
    if (saved && saved.key === key && Array.isArray(saved.done)) {
      cooking.done = saved.done;
      if (saved.step < steps.length) cooking.step = saved.step;
      if (saved.base === base && saved.n > 0) cooking.n = saved.n; // Portionen im Plan geändert: der Plan gilt
    }
    cooking.timers = timers;
    guided = false;
    renderHead();
    renderIngredients();
    renderSteps();
    renderTimers();
    dialog.showModal();
    showTab(0, true);
    $("cookPane0").scrollTop = $("cookPane1").scrollTop = 0;
    stayAwake();
  }

  $("cookPic").onclick = () => app.openFoto(dish);
  app.subscribe(() => { if (dialog.open) renderHead(); }); // neues Foto gleich zeigen
  $("cookPrev").onclick = () => goStep(cooking.step - 1);
  $("cookNext").onclick = () => goStep(cooking.step + 1);
  $("cookStop").onclick = () => { guided = false; goStep(cooking.step); };

  panes.addEventListener("click", e => {
    const hit = sel => e.target.closest(sel);
    if (hit("[data-cook-foto]")) return app.openFoto(dish);
    if (hit("[data-cook-edit]")) {
      const r = ownRecipe(dish);
      dialog.close();
      state.catalogMode = "save";
      return app.openRecipeForm(null, { edit: r });
    }
    if (hit("#cookGo")) { guided = true; return goStep(Math.max(0, cooking.step)); }
    const more = hit("[data-n]");
    if (more) {
      cooking.n = Math.max(1, cooking.n + +more.dataset.n);
      keep();
      renderIngredients();
      renderSteps();
      return void $("cookPane0").querySelector(`[data-n="${more.dataset.n}"]`).focus();
    }
    const time = hit("[data-sec]");
    if (time) {
      openSound();
      timers.push({ end: Date.now() + time.dataset.sec * 1000, title: `Schritt ${+time.closest("[data-s]").dataset.s + 1} · ${dish.title}` });
      storeTimers();
      renderTimers();
      return runTimers();
    }
    const step = hit("[data-s]");
    if (step) return goStep(!guided && +step.dataset.s === cooking.step ? -1 : +step.dataset.s); // nochmals antippen = weg
    const b = hit("[data-i]");
    if (!b) return;
    const id = b.dataset.i, on = !cooking.done.includes(id);
    cooking.done = on ? [...cooking.done, id] : cooking.done.filter(x => x !== id);
    b.setAttribute("aria-pressed", String(on));
    keep();
  });

  if (timers.length) runTimers();
  Object.assign(app, { canCook, webLink, openCook });
})();
