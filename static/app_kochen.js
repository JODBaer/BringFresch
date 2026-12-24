// Obsonare – Kochseite (Plan: Tag aufklappen → «Kochen»): Zutaten gross und schon für die Portionen des Tages gerechnet,
// antippen = abgehakt, darunter die Anleitung (falls in der App) und der Link zum Rezept. Der Bildschirm bleibt an.
// Abhaken gilt nur fürs Kochen auf diesem Handy – eingekauft und abgehakt wird in Bring!.
// Teil der App (Aufbau und Namensraum BF_APP: siehe Kopf von app.js).
(() => {
  "use strict";
  const app = window.BF_APP;
  if (!app) return;
  const { CORE, STORE, DAYS, DEFAULT_SERVINGS, state, $, esc, load, save, recipeHref, recipeLinkLabel, portionsFor, weekKey, nextWeekKey } = app;
  const { COOK_KEY } = STORE.KEYS;
  const dialog = $("cookDialog");
  let cooking = null; // { key, done } des offenen Gerichts
  let dish = null;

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
  // Seite
  // ---------------------------------------------------------------------------
  const row = (id, amt, name, note) => {
    const on = cooking.done.includes(id);
    return `<button type="button" class="cook-i" data-i="${esc(id)}" aria-pressed="${on}"><i aria-hidden="true"></i><span>${amt ? `<b>${esc(amt)}</b> ` : ""}${esc(name)}${note ? `<small>${esc(note)}</small>` : ""}</span></button>`;
  };

  function openCook(idx) {
    const day = state.plan[idx];
    if (!day || !canCook(day)) return;
    const portions = portionsFor(day);
    const servings = day.servings || DEFAULT_SERVINGS;
    // Häkchen bleiben, wenn die App zwischendurch neu lädt (Rezept im Browser), aber nur für dieses Gericht an diesem Tag
    const key = [state.viewNext ? nextWeekKey() : weekKey(), idx, day.id || day.title, day.season_key || ""].join("|");
    const saved = load(COOK_KEY, null);
    dish = day;
    cooking = saved && saved.key === key && Array.isArray(saved.done) ? saved : { key, done: [] };

    const extras = CORE.dayExtras(day, state.members);
    const steps = CORE.cookSteps(day.instructions);
    const { href, own } = webLink(day);
    $("cookTitle").textContent = day.title;
    $("cookSub").textContent = `${DAYS[idx]} · für ${portions || servings} Portionen · ${CORE.timeText(day)}`;
    const other = portions && portions !== servings;
    $("cookBody").innerHTML = `
      <div class="cook-list" role="group" aria-label="Zutaten">${app.dayIngredients(day).map((x, i) => row(`z${i}`, x.amt, x.name)).join("")}</div>
      ${extras.length ? `<p class="label">Dazu</p>
      <div class="cook-list" role="group" aria-label="Dazu">${extras.map((x, i) => row(`d${i}`, CORE.formatCookAmount(x.amount, x.unit, x.name, 1), CORE.cleanIngredient(x.name).name, x.who ? `für ${x.who}` : "")).join("")}</div>` : ""}
      ${steps.length ? `<p class="label">Anleitung</p><ol class="cook-steps">${steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}
      ${other && (steps.length || day.source_url) ? `<p class="hint cook-note">Mengen ${steps.length ? "in der Anleitung" : "auf der Rezeptseite"} gelten für ${servings} Portionen, die Liste oben für ${portions}.</p>` : ""}
      ${href ? `<a class="btn${steps.length ? "" : " primary"} cook-link" href="${esc(href)}" target="_blank" rel="noopener">${own ? "Original ↗" : esc(recipeLinkLabel(day))}</a>` : ""}
      <button type="button" class="btn cook-link" data-cook-foto>📷 Foto vom Gericht</button>
      ${ownRecipe(day) ? `<button type="button" class="btn cook-link" data-cook-edit>✏️ Rezept bearbeiten</button>` : ""}`;
    dialog.showModal();
    $("cookBody").scrollTop = 0;
    stayAwake();
  }

  $("cookBody").addEventListener("click", e => {
    if (e.target.closest("[data-cook-foto]")) return app.openFoto(dish);
    if (e.target.closest("[data-cook-edit]")) {
      const r = ownRecipe(dish);
      dialog.close();
      state.catalogMode = "save";
      return app.openRecipeForm(null, { edit: r });
    }
    const b = e.target.closest("[data-i]");
    if (!b) return;
    const id = b.dataset.i, on = !cooking.done.includes(id);
    cooking.done = on ? [...cooking.done, id] : cooking.done.filter(x => x !== id);
    b.setAttribute("aria-pressed", String(on));
    save(COOK_KEY, cooking);
  });

  Object.assign(app, { canCook, webLink, openCook });
})();
