// Obsonare – Rezept einlesen («+ Einfügen»: Foto mit KI, Text) und eigene Rezepte lesen (#readDialog). plan.md Schritt 5.
// Foto mit KI geht über die eigene KI-App (kein Schlüssel, keine Kosten, kein Bild über unseren Server): Obsonare kopiert die
// Anweisung und öffnet die App, dort Foto schicken, Antwort kopieren, hier einfügen. Danach dasselbe Formular wie von Hand.
// Regeln (Anweisung, Text lesen): CORE.photoPrompt / parseRecipeText. Teil der App (Namensraum BF_APP: siehe Kopf von app.js).
(() => {
  "use strict";
  const app = window.BF_APP;
  if (!app) return;
  const { CORE, STORE, state, $, esc, load, save, toast, copyText, allRecipes, importer, DEFAULT_SERVINGS } = app;
  const { AI_KEY, AI_WAIT_KEY } = STORE.KEYS;
  const AIS = [["chatgpt", "ChatGPT"], ["claude", "Claude"], ["gemini", "Gemini"], ["andere", "andere"]];
  const WAIT_MS = 30 * 60000; // so lange geht das Blatt nach einem Neuladen wieder auf

  let mode = "";      // "" = Link-Ansicht, "photo", "text"
  let original = "";  // Instagram-Link, bleibt als «Original ↗» am Rezept

  function renderAiStep() {
    const cur = load(AI_KEY, "chatgpt");
    const name = (AIS.find(([k]) => k === cur) || AIS[0])[1];
    $("aiPick2").innerHTML = AIS.map(([v, l]) => `<button type="button" class="mchip" data-ai="${v}" aria-pressed="${v === cur}">${l}</button>`).join("");
    const url = CORE.aiUrl(cur, CORE.photoPrompt());
    const a = $("aiOpenBtn");
    if (url) a.href = url; else a.removeAttribute("href");
    a.setAttribute("role", url ? "link" : "button");
    a.tabIndex = 0;
    a.textContent = url ? `${name} öffnen ↗` : "Anweisung kopieren";
    $("aiOpenHint").textContent = `${url ? "Die Anweisung ist dann schon kopiert." : "Dann deine KI öffnen."} Dort das Foto anhängen, die Anweisung einfügen (falls sie nicht schon dasteht) und senden.`;
  }

  function setMode(m) {
    mode = m;
    $("addPhotoBtn").setAttribute("aria-pressed", String(m === "photo"));
    $("addTextBtn").setAttribute("aria-pressed", String(m === "text"));
    $("pasteBox").hidden = !m;
    $("addLink").hidden = !!m;
    $("photoSteps").hidden = m !== "photo";
    $("photoNote").hidden = !original;
    $("photoNote").textContent = original ? "Instagram & Co. geben das Rezept nicht heraus. Mach 1–3 Screenshots von der Beschreibung und schick sie deiner KI. Der Link bleibt am Rezept." : "";
    $("pasteText").placeholder = m === "photo" ? "Antwort der KI" : "Lauchsuppe\nfür 4 Personen\n500 g Lauch\n2 dl Rahm\n…";
    $("pasteBtn").textContent = m === "photo" ? "📋 Antwort einfügen" : "📋 Text einfügen";
    if (m === "photo") renderAiStep();
  }
  $("addPhotoBtn").onclick = () => { original = ""; setMode(mode === "photo" ? "" : "photo"); };
  $("addTextBtn").onclick = () => { original = ""; setMode(mode === "text" ? "" : "text"); };
  $("addHandBtn").onclick = () => {
    state.catalogMode = state.addMode || "save";
    app.openRecipeForm();
    $("recipeTitle").focus();
  };
  $("aiPick2").addEventListener("click", e => {
    const b = e.target.closest("[data-ai]");
    if (!b) return;
    save(AI_KEY, b.dataset.ai);
    renderAiStep();
    app.renderAi(); // gleiche Wahl unter Einstellungen
  });
  // Echter Link statt window.open: so öffnet das Handy die installierte App; das Kopieren startet noch im Antippen
  const goAi = () => {
    save(AI_WAIT_KEY, { t: Date.now(), url: original });
    copyText(CORE.photoPrompt()).then(ok => toast(ok ? "Anweisung kopiert ✓" : "Kopieren nicht möglich"));
  };
  $("aiOpenBtn").addEventListener("click", goAi);
  $("aiOpenBtn").addEventListener("keydown", e => { if (!$("aiOpenBtn").href && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); goAi(); } });

  // Text → Formular zum Prüfen. false = kein Rezept darin
  function read(text) {
    const r = CORE.parseRecipeText(text);
    if (!r) {
      toast(/Lies das Rezept auf meinem Foto/.test(text) ? "Das ist noch die Anweisung – zuerst die Antwort der KI kopieren" : "Keine Zutaten gefunden – ist das ganze Rezept kopiert?");
      return false;
    }
    if (original) r.url = original;
    state.catalogMode = state.addMode || "save"; // aus dem Plan: gleich einplanen, aus der Wochenwahl: in die Wahl
    app.openRecipeForm(null, { draft: r }); // schliesst das Einfügen-Blatt
    toast(`${r.ingredients.length} Zutaten erkannt`);
    return true;
  }
  $("pasteBtn").onclick = async () => {
    let text = $("pasteText").value;
    if (!text.trim()) {
      try { text = await navigator.clipboard.readText(); } catch (e) { text = null; }
      if (text === null) { $("pasteText").focus(); return toast("Ins Feld tippen und dort «Einfügen» wählen"); }
      if (!text.trim()) return toast("Noch nichts kopiert");
    }
    read(text);
  };
  $("pasteText").addEventListener("paste", () => setTimeout(() => { if (CORE.parseRecipeText($("pasteText").value)) read($("pasteText").value); }, 0));
  $("addDialog").addEventListener("close", () => {
    STORE.remove(AI_WAIT_KEY);
    original = "";
    $("pasteText").value = "";
    setMode("");
  });

  // Instagram-/TikTok-Link bei «Holen»: gleich der Weg über Screenshots
  function photoForLink(link) {
    if (!$("addDialog").open) $("addDialog").showModal();
    original = link;
    setMode("photo");
  }
  function resumePhoto() {
    const w = load(AI_WAIT_KEY, null);
    if (!w) return;
    if (!(Date.now() - w.t < WAIT_MS)) return STORE.remove(AI_WAIT_KEY);
    state.addMode = null;
    app.renderSites();
    $("addDialog").showModal();
    original = w.url || "";
    setMode("photo");
  }

  // ---------------------------------------------------------------------------
  // Eigenes Rezept lesen: jeder Rezept-Link «#rezept=<id>» (recipeHref) öffnet dieses Blatt
  // ---------------------------------------------------------------------------
  let reading = null;
  function openRead(id, dayIdx) {
    const day = state.plan[dayIdx] && String(state.plan[dayIdx].id) === id ? state.plan[dayIdx] : null;
    const r = day || allRecipes().find(x => String(x.id) === id) || state.plan.find(d => d && String(d.id) === id);
    if (!r) return toast("Rezept nicht mehr da");
    reading = id;
    const n = (day && app.CORE.portionsFor(day)) || r.servings || DEFAULT_SERVINGS;
    $("readTitle").textContent = r.title;
    $("readSub").textContent = `für ${n} · ${CORE.timeText(r)}`;
    const ings = app.dayIngredients(day || { ...r, eaters: Array(n).fill(0), leftover_buffer: 0, extra_guests: 0 });
    $("readIng").innerHTML = ings.map(x => `<li>${x.amt ? `<b>${esc(x.amt)}</b> ` : ""}${esc(x.name)}</li>`).join("");
    $("readSteps").innerHTML = String(r.instructions || "").split("\n").filter(l => l.trim()).map(l => `<p>${esc(l)}</p>`).join("");
    $("readEditBtn").hidden = !importer.customRecipes.some(x => String(x.id) === id);
    $("readOrig").hidden = !r.source_url;
    if (r.source_url) $("readOrig").href = r.source_url;
    $("readDialog").showModal();
  }
  document.addEventListener("click", e => {
    const a = e.target.closest('a[href^="#rezept="]');
    if (!a) return;
    e.preventDefault();
    const row = a.closest(".prow");
    openRead(decodeURIComponent(a.getAttribute("href").slice(8)), row ? +row.dataset.i : -1);
  });
  $("readEditBtn").onclick = () => {
    const r = importer.customRecipes.find(x => String(x.id) === reading);
    $("readDialog").close();
    if (!r) return;
    state.catalogMode = "save";
    app.openRecipeForm(null, { edit: r });
  };

  Object.assign(app, { photoForLink, resumePhoto });
})();
