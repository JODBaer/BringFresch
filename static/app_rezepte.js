// Obsonare – eigenes Rezept (Formular, auch löschen), «Im Web suchen», Webseiten zum Stöbern, Rezept-Link importieren.
// Teil der App (Aufbau und Namensraum BF_APP: siehe Kopf von app.js).
(() => {
  "use strict";
  const app = window.BF_APP;
  if (!app) return;
  const { importer, DAYS, DEFAULT_SERVINGS, load, save, SITES_KEY, state, otherPlan, savePlan, $,
    guessMeat, esc, toast, makeDay, refresh, CORE } = app;

  // «Im Web suchen» unter jedem Rezept-Suchfeld (Menü-Blatt, Alle Rezepte): Swissmilk, Google, eigene Webseiten (Joshua 18.11.)
  function renderWebSearch(input) {
    const box = document.querySelector(`.websearch[data-ws="${input.id}"]`);
    if (!box) return;
    const links = CORE.webSearchLinks(input.value, state.mySites);
    box.hidden = !links.length;
    box.innerHTML = links.length ? `<small>Im Web suchen:</small> ${links.map(l => `<a class="hofroute" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.name)} ↗</a>`).join("")}` : "";
  }
  document.addEventListener("input", e => { if (e.target && e.target.id && document.querySelector(`.websearch[data-ws="${e.target.id}"]`)) renderWebSearch(e.target); });
  // leeres Feld beim Öffnen = Zeile weg (die Felder werden von den Ansichten geleert)
  for (const id of ["msearch", "allSearch"]) { const el = $(id); if (el) el.addEventListener("focus", () => renderWebSearch(el)); }
  function assignRecipe(recipe, dayIdx) {
    state.plan[dayIdx] = makeDay(recipe, dayIdx, state.plan[dayIdx]);
    savePlan();
    refresh();
  }

  // Gericht verwenden: am Tag (state.catalogDay) oder in der Wochenwahl ("vote")
  function useRecipe(recipe, mode) {
    if (mode === "vote") {
      const id = String(recipe.id);
      if (!state.vote.candidates.includes(id)) state.vote.candidates.push(id);
      app.saveVote();
      app.pushCandidates();
      app.renderVote();
      $("voteDialog").showModal();
      toast(`${recipe.title} ist in der Wochenwahl`);
      return;
    }
    assignRecipe(recipe, state.catalogDay);
    app.countDish(recipe.id);
    toast(`${DAYS[state.catalogDay]}: ${recipe.title}`);
  }

  // ---------------------------------------------------------------------------
  // Eigenes Rezept
  // ---------------------------------------------------------------------------
  // edit: eigenes Rezept bearbeiten · copyOf: Katalog-Rezept als eigene Kopie anpassen (z.B. Personen)
  let editingId = null;
  let copying = null; // «Anpassen»: das Katalog-Rezept – bewusst eine eigene Kopie, auch bei gleichem Link
  let formNo = 0; // welches Formular ist offen? Eine späte Antwort der Rezeptseite gehört nur in ihr eigenes
  function openRecipeForm(link, { edit = null, copyOf = null, draft = null } = {}) { // draft: eingelesener Text (CORE.parseRecipeText) zum Prüfen
    $("recipeForm").reset();
    lastFetched = "";
    editingId = edit ? edit.id : null;
    copying = copyOf;
    formNo++;
    const base = edit || copyOf;
    $("recipeFormTitle").textContent = edit ? "Rezept bearbeiten" : copyOf ? "Rezept anpassen (eigene Kopie)" : draft ? "Kurz prüfen" : "Eigenes Rezept";
    $("recipeForm").classList.toggle("nolink", !!draft); // eingelesen: gleich zu Titel und Zutaten, Link zum Original unten
    $("recipeLinkSub").textContent = draft ? "zum Original, optional" : "z.B. Betty Bossi, Swissmilk, Fooby, Migusto, Chefkoch, Blogs – auch geteilter Text geht";
    $("recipeFormSub").textContent = draft ? (draft.estimated ? "Von der KI geschätzt, nicht abgelesen – Mengen anpassen" : `${draft.ingredients.length} ${draft.ingredients.length === 1 ? "Zutat" : "Zutaten"} erkannt – stimmen Mengen und Personen?`) : "Link einer Rezeptseite einfügen oder von Hand eintragen";
    $("recipeSubmitBtn").textContent = state.catalogMode === "save" ? "Speichern" : state.catalogMode === "vote" ? "Speichern & zur Wochenwahl" : "Speichern & einplanen";
    $("recipeServingsHint").textContent = "Die Zutaten unten gelten für so viele Personen; BringFresh rechnet dann für eure Esser um.";
    $("recipeServings").value = base ? base.servings || DEFAULT_SERVINGS : DEFAULT_SERVINGS;
    if (base) {
      $("recipeTitle").value = base.title || "";
      $("recipeUrl").value = base.source_url || "";
      lastFetched = base.source_url || "";
      $("recipeDiet").value = base.diet || "vegi";
      $("recipeIngredients").value = importer.ingredientsToText(base.ingredients);
      $("recipeInstructions").value = base.instructions || "";
      $("recipeActive").value = base.active_min || "";
      $("recipeTotal").value = base.prep_time_min || "";
    }
    if (draft) {
      $("recipeTitle").value = draft.title;
      $("recipeUrl").value = lastFetched = draft.url || "";
      $("recipeServings").value = draft.servings || DEFAULT_SERVINGS;
      if (!draft.servings) $("recipeServingsHint").textContent = "Im Text stand keine Personenzahl – bitte prüfen.";
      $("recipeIngredients").value = draft.ingredients.join("\n");
      $("recipeInstructions").value = draft.steps;
      $("recipeActive").value = draft.active || "";
      $("recipeTotal").value = draft.total || "";
      // Fleisch in den Zutaten schlägt die Angabe der KI: ein Vegi soll nie Fleisch als «Vegi» sehen
      $("recipeDiet").value = guessMeat(`${draft.title}\n${draft.ingredients.join("\n")}`) ? "fleisch" : draft.diet || "vegi";
    }
    const del = $("recipeDeleteBtn"); // nur eigene; zuerst «Wirklich?»
    del.hidden = !edit;
    del.textContent = "Rezept löschen";
    delete del.dataset.armed;
    $("recipeShared").checked = !(edit && edit.shared === false); // Standard: geteilt
    $("recipeDialog").showModal();
    if ($("addDialog").open) $("addDialog").close(); // «+ Einfügen» → Formular
    if (link) { $("recipeUrl").value = link; fetchRecipeLink(true); }
  }

  $("recipeDeleteBtn").onclick = e => {
    const b = e.currentTarget;
    if (!b.dataset.armed) { b.dataset.armed = "1"; b.textContent = "Wirklich löschen?"; return; }
    importer.deleteCustomRecipe(editingId);
    $("recipeDialog").close();
    app.renderRecipes();
    app.settingsChanged();
    toast("Rezept gelöscht");
  };

  $("recipeDialog").addEventListener("close", () => {
    editingId = null;
    formNo++;
    if (state.catalogMode === "save") state.catalogMode = "day";
    if (state.catalogMode === "vote") {
      state.catalogMode = "day";
      app.renderVote();
      $("voteDialog").showModal();
    }
  });

  // Link: erster https-Link aus beliebigem Text («Schau mal: https://… 😋» aus dem Teilen-Menü)
  const linkIn = text => { const m = String(text || "").match(/https?:\/\/[^\s<>"']+/); return m ? m[0].replace(/[),.!?]+$/, "") : ""; };
  let lastFetched = "";
  let linkNutrition = null; // { url, n } – Nährwerte, die der WG-Server von der Rezeptseite geholt hat
  async function fetchRecipeLink(force) {
    const link = linkIn($("recipeUrl").value);
    if (!force && $("recipeForm").classList.contains("nolink")) return; // Zutaten sind schon eingelesen, der Link ist nur das Original
    if (!link) { if (force) toast("Kein Link gefunden – bitte https://… einfügen"); return; }
    if (link === lastFetched && !force) return;
    lastFetched = link;
    $("recipeUrl").value = link;
    if (CORE.isSocialLink(link)) return toast("Instagram & Co. geben das Rezept nicht heraus – Beschreibung unten einfügen oder «+ Einfügen» → «Foto mit KI»");
    if (await importFromLink(link)) return;
    const title = $("recipeTitle");
    if (!title.value.trim()) title.value = importer.analyzeRecipeUrl(link).title;
  }
  $("recipeUrl").addEventListener("change", () => fetchRecipeLink(false));
  $("recipeUrl").addEventListener("paste", () => setTimeout(() => fetchRecipeLink(false), 0));
  $("recipeFetchBtn").onclick = () => fetchRecipeLink(true);

  $("recipeForm").addEventListener("submit", e => {
    e.preventDefault();
    const fields = {
      title: $("recipeTitle").value,
      url: linkIn($("recipeUrl").value),
      diet: $("recipeDiet").value,
      servings: $("recipeServings").value,
      ingredientsText: $("recipeIngredients").value,
      instructions: $("recipeInstructions").value,
      active: $("recipeActive").value,
      total: $("recipeTotal").value,
      shared: $("recipeShared").checked
    };
    if (linkNutrition && fields.url && CORE.sameLink(linkNutrition.url, fields.url) && linkNutrition.n) fields.nutrition = linkNutrition.n;
    // Gleicher Link schon im Katalog (Swissmilk, Fooby … oder geteilt)? Dann das bestehende Rezept nehmen, keine Kopie (Joshua 18.11.)
    const known = !editingId && !copying && app.recipeByLink(fields.url);
    if (known && !known.is_custom && !String(known.id).startsWith("custom-")) {
      const mode0 = state.catalogMode;
      state.catalogMode = "day";
      $("recipeDialog").close();
      toast(`Schon da: ${known.title}`);
      if (mode0 === "save") return;
      return useRecipe(known, mode0);
    }
    const recipe = editingId ? importer.updateCustomRecipe(editingId, fields) : importer.createCustomRecipe({ ...fields, from: copying });
    const mode = state.catalogMode;
    state.catalogMode = "day";
    editingId = null;
    $("recipeDialog").close();
    if (!recipe) return;
    // geänderte Rezepte gelten sofort auch in Plan und Einkaufsliste
    let touched = false;
    for (const plan of [state.plan, otherPlan()]) {
      (plan || []).forEach((d, i) => { if (d && String(d.id) === String(recipe.id)) { plan[i] = makeDay(recipe, i, d); touched = true; } });
    }
    if (touched) { savePlan(); app.saveOther(); refresh(); }
    app.renderRecipes();
    app.settingsChanged();
    if (mode === "save") return toast(`${recipe.title} gespeichert`);
    useRecipe(recipe, mode);
  });

  // «+ Einfügen»: Webseiten zum Stöbern (eigene dazu), Link einfügen
  const DEFAULT_SITES = [
    ["Betty Bossi", "https://www.bettybossi.ch/de/rezepte/"],
    ["Swissmilk", "https://www.swissmilk.ch/de/rezepte-kochideen/"],
    ["Fooby", "https://fooby.ch/de/rezepte.html"],
    ["Migusto", "https://migusto.migros.ch/de/rezepte"],
    ["Chefkoch", "https://www.chefkoch.de/"],
    ["gemuese.ch", "https://www.gemuese.ch/rezepte"],
    ["kartoffel.ch", "https://www.kartoffel.ch/de/rezepte.html"],
    ["Schweizer Fleisch", "https://schweizerfleisch.ch/rezepte"],
    ["Joël & Muriel", "https://joelundmuriel.ch/blogs/rezepte"],
  ];
  state.mySites = load(SITES_KEY, []) || [];
  function renderSites() {
    $("recipeSites").innerHTML = DEFAULT_SITES.map(([n, u]) => `<a class="btile" href="${esc(u)}" target="_blank" rel="noopener">${esc(n)} ↗</a>`).join("")
      + state.mySites.map((x, i) => `<span class="btile"><a href="${esc(x.url)}" target="_blank" rel="noopener" style="color:inherit;text-decoration:none">${esc(x.name)} ↗</a><button type="button" class="x" data-site-del="${i}" aria-label="${esc(x.name)} entfernen">✕</button></span>`).join("")
      + `<button type="button" class="btile" id="siteAddBtn">+ Webseite</button>`;
  }
  $("recipeSites").addEventListener("click", e => {
    if (e.target.closest("#siteAddBtn")) { $("siteForm").hidden = !$("siteForm").hidden; if (!$("siteForm").hidden) $("siteName").focus(); return; }
    const del = e.target.closest("[data-site-del]");
    if (del) { state.mySites.splice(+del.dataset.siteDel, 1); save(SITES_KEY, state.mySites); renderSites(); app.settingsChanged(); }
  });
  $("siteForm").addEventListener("submit", e => {
    e.preventDefault();
    let url = linkIn($("siteUrl").value) || ($("siteUrl").value.trim() ? "https://" + $("siteUrl").value.trim().replace(/^\/+/, "") : "");
    const name = $("siteName").value.trim();
    if (!name || !url) return;
    state.mySites.push({ name, url });
    save(SITES_KEY, state.mySites);
    app.settingsChanged();
    $("siteForm").reset();
    $("siteForm").hidden = true;
    renderSites();
    toast(`${name} hinzugefügt`);
  });
  function quickImport() {
    const link = linkIn($("quickLink").value);
    if (!link) return toast("Kein Link gefunden – bitte https://… einfügen");
    $("quickLink").value = "";
    if (CORE.isSocialLink(link)) return app.photoForLink(link); // Instagram, TikTok: Screenshots statt Link (Link bleibt als Original)
    state.catalogMode = state.addMode || "save"; // aus dem Menü-Blatt: «day» = gleich einplanen
    openRecipeForm(link);
  }
  $("quickLinkBtn").onclick = quickImport;

  // Zurück von der Rezeptseite (Rezeptseiten-Kacheln, «Im Web suchen»): den dort kopierten Link gleich ins Feld setzen,
  // dann nur noch «Holen» antippen. Darf das Handy die Zwischenablage nicht ungefragt lesen (iPhone), steht ein Knopf
  // «Kopierten Link einfügen & holen» bereit (ein Tipp: einfügen + holen).
  let awaitingLink = false, lastClip = "";
  const isSiteStart = link => [...DEFAULT_SITES.map(([, u]) => u), ...state.mySites.map(x => x.url)].some(u => CORE.sameLink(u, link));
  function showClipLink(link) {
    if (!$("addDialog").open) { renderSites(); $("addDialog").showModal(); }
    $("quickLink").value = link;
    $("quickPasteBtn").hidden = true;
    $("quickLinkHint").hidden = false;
    $("quickLinkHint").textContent = "Link von der Rezeptseite eingefügt ✓ – jetzt «Holen» antippen";
    $("quickLinkBtn").classList.add("pulse");
  }
  async function readClipLink() {
    const text = await navigator.clipboard.readText();
    const link = linkIn(text);
    return link && !isSiteStart(link) ? link : "";
  }
  async function backFromSite() {
    if (!awaitingLink || document.visibilityState !== "visible") return;
    awaitingLink = false;
    try {
      const link = await readClipLink();
      if (link && link !== lastClip) { lastClip = link; return showClipLink(link); }
      if (link) return;
    } catch (e) { /* Zwischenablage nur nach Antippen (iPhone) */ }
    if (!$("addDialog").open) { renderSites(); $("addDialog").showModal(); }
    $("quickPasteBtn").hidden = false;
  }
  document.addEventListener("click", e => {
    if (e.target.closest("#recipeSites a, .websearch a")) { awaitingLink = true; $("quickLinkHint").hidden = true; }
  });
  document.addEventListener("visibilitychange", () => setTimeout(backFromSite, 300));
  window.addEventListener("focus", () => setTimeout(backFromSite, 300));
  $("quickPasteBtn").onclick = async () => {
    let link = "";
    try { link = await readClipLink(); } catch (e) { /* abgelehnt */ }
    if (!link) return toast("Kein Rezept-Link kopiert – auf der Rezeptseite «Teilen» → «Link kopieren»");
    lastClip = link;
    $("quickLink").value = link;
    $("quickPasteBtn").hidden = true;
    quickImport();
  };
  $("addDialog").addEventListener("close", () => {
    if (state.addMode === "vote" && !$("recipeDialog").open) { state.catalogMode = "day"; app.renderVote(); $("voteDialog").showModal(); }
    state.addMode = null; $("quickPasteBtn").hidden = true; $("quickLinkHint").hidden = true; $("quickLinkBtn").classList.remove("pulse"); });
  $("quickLink").addEventListener("paste", () => setTimeout(() => { if (linkIn($("quickLink").value)) quickImport(); }, 0));
  renderSites();

  // Rezept-Link: Zutaten und Portionen direkt von der Rezeptseite holen
  async function importFromLink(link) {
    if (!link) return false;
    if (!app.connected()) {
      toast("Zutaten holen braucht den WG-Server (Einstellungen → Mehr → WG-PIN). Sonst Zutaten unten einfügen.");
      return false;
    }
    const no = formNo;
    try {
      const r = await app.api(`/recipe?url=${encodeURIComponent(link)}`);
      if (no !== formNo) return true; // Formular inzwischen zu oder ein anderes Rezept offen
      if (!$("recipeTitle").value.trim()) $("recipeTitle").value = r.title || "";
      if (r.minutes && !$("recipeTotal").value) $("recipeTotal").value = r.minutes;
      // Mengen und Personenzahl gehören zusammen: stehen schon Zutaten da, bleibt beides
      if ($("recipeIngredients").value.trim()) { toast("Deine Zutaten bleiben – zum Neuholen das Feld leeren"); return true; }
      $("recipeServings").value = r.servings || DEFAULT_SERVINGS;
      $("recipeServingsHint").textContent = `Laut Webseite für ${r.servings || DEFAULT_SERVINGS} Personen – anpassen, falls es nicht stimmt.`;
      $("recipeIngredients").value = (r.ingredients || []).join("\n");
      linkNutrition = { url: link, n: CORE.cleanNutrition(r.nutrition) }; // Nährwerte der Seite, beim Speichern dabei
      // Fleisch oder Fisch im Titel/den Zutaten -> «Fleisch» vorwählen (sonst steht z.B. «Wirzwickel mit Hackfleisch» als Vegi da)
      const meat = guessMeat(`${$("recipeTitle").value}\n${$("recipeIngredients").value}`);
      if (meat && $("recipeDiet").value !== "fleisch") $("recipeDiet").value = "fleisch";
      toast(`${(r.ingredients || []).length} Zutaten übernommen${meat ? " · als Fleisch erkannt" : ""}${linkNutrition.n ? ` · ${linkNutrition.n.kcal} kcal pro Portion` : ""}`);
      return true;
    } catch (e) {
      if (no !== formNo) return true;
      toast(e.message);
      return false;
    }
  }

  Object.assign(app, { openRecipeForm, renderWebSearch, linkIn, renderSites });
})();
