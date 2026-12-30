// Obsonare – Reiter Rezepte = «Alle Rezepte» (Joshua 14.11. / 25.11., Entwurf docs/design/review-2511-entwurf.html):
// kleine Memory-Karten (3 pro Zeile), Abschnitte ausklappbar (6 Karten, «Alle zeigen»), Ordnen (pro Handy gemerkt),
// Karte antippen = umdrehen, «Tag wählen» = einplanen. Grundrezepte haben das Add-on «Saison» (Gemüse vom Monat, antippen = wechseln).
// «+ Einfügen» öffnet das Blatt mit Foto, Text, Von Hand (app_einlesen.js), Link und Rezeptseiten (app_rezepte.js).
// Teil der App (Aufbau und Namensraum BF_APP: siehe Kopf von app.js).
(() => {
  "use strict";
  const app = window.BF_APP;
  if (!app) return;
  const { CORE, DATA, STORE, DAYS, MONTHS, state, savePlan, load, save, $, esc, currentMonth, toast, allRecipes, makeDay, DIET_LABEL, refresh,
    recipeHref, recipeLinkLabel, inSeason, canViewNext, isoWeek, plusWeek } = app;

  const SHOW = 6; // Karten pro Abschnitt, Rest mit «Alle zeigen» (Joshua 25.11.)
  let open = null; // umgedrehte Karte (Rezept-ID)
  let query = "";
  const closed = new Set(); // zugeklappte Abschnitte
  const more = new Set(); // Abschnitte mit allen Karten
  const pick = {}; // Rezept-ID → gewähltes Gemüse (Add-on «Saison»)
  // Filter: simple, quick, protein, leicht, vegi (an/aus), veg (Hauptgemüse). Eine Auswahl für Reiter, Menü-Blatt und
  // Wochenwahl, pro Handy gemerkt wie «Ordnen» (Joshua 29.12.)
  const filter = { ...load(STORE.KEYS.RECIPE_FILTER_KEY, {}) };
  // Klicks auf die Filter-Chips in el; after = neu zeichnen
  function bindFilters(el, after) {
    const done = () => { save(STORE.KEYS.RECIPE_FILTER_KEY, filter); after(); };
    el.addEventListener("click", e => {
      if (e.target.closest("[data-reset]")) { Object.keys(filter).forEach(k => delete filter[k]); return done(); }
      const b = e.target.closest("[data-filter]");
      if (b) { filter[b.dataset.filter] = !filter[b.dataset.filter]; done(); }
    });
    el.addEventListener("change", e => { if (e.target.closest(".rz-veg select")) { filter.veg = e.target.value; done(); } });
  }
  const sortMode = () => { const m = load(STORE.KEYS.RECIPE_SORT_KEY, "herkunft"); return CORE.RECIPE_SORTS.some(([k]) => k === m) ? m : "herkunft"; };

  // An welchen Tagen der angezeigten Woche steht das Gericht schon?
  const daysOf = id => state.plan.map((d, i) => (d && !d.empty && String(d.id) === id ? i : -1)).filter(i => i >= 0);
  // Gemüse (season_items-Id oder Name) → kurzer Name für «Hauptgemüse»
  const vegName = v => {
    const s = (DATA.season_items || []).find(x => x.id === v);
    return s ? s.name.replace(/^Schweizer /, "").replace(/\s*\(.*\)$/, "") : String(v);
  };
  // Grundrezept mit dem gewählten Gemüse (sonst dem vom Monat)
  const seasonal = r => (r.addons ? CORE.withSeason(r, pick[String(r.id)], currentMonth()) : r);

  function weekText() {
    const kw = +app.shownWeek().split("W")[1];
    return `KW ${kw}${state.viewNext ? " (nächste Woche)" : ""} · Karte antippen, dann Tag wählen`;
  }

  // Kurzzeile auf der Karte: Ernährung · Zutaten · Zeit (aktive Zeit zählt, Ofen daneben steht dabei – Joshua 25.11.)
  function cardMeta(r) {
    const a = CORE.activeMin(r), t = CORE.totalMin(r);
    const n = r.is_leftovers ? 0 : CORE.ingredientCount(r); // ohne Salz/Pfeffer/Öl/Wasser (Plan Schritt 0: «6 Zutaten · 25 Min.»)
    return `${r.is_leftovers ? "♻️" : r.quick ? "⚡" : DIET_LABEL[r.diet] || "Vegi"}${n ? ` · ${n} Zutaten` : ""} · ${a}′${t > a ? ` · ${t}′ total` : ""}`;
  }
  // Umdrehen: Karte behält Grösse und Platz (Joshua 30.12.).
  // box = Liste, card = Karte die aufgeht (null = alle zu). Nur Klassen umschalten, damit man die Drehung sieht.
  function openCard(box, card) {
    box.querySelectorAll(".vcard").forEach(c => {
      const on = c === card;
      if (on === c.classList.contains("open")) return;
      void c.offsetWidth; // frisch gezeichnete Karte: Ausgangslage festhalten, sonst springt sie ohne Drehung
      c.classList.toggle("open", on);
    });
    // Reiter Rezepte: nicht unter die angehefteten Filter scrollen (Höhe je nach Handy und Filtern verschieden)
    const stick = card && card.closest(".rz-all") && document.querySelector(".rz-stick");
    if (stick) card.style.scrollMarginTop = `${(parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--bar")) || 60) + stick.offsetHeight + 8}px`;
    if (card && card.scrollIntoView) card.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  const longT = r => (r.title.length > 40 ? " long" : "");
  const backHead = r => `<span class="ab-t${longT(r)}">${esc(r.title)}</span><span class="ab-m">${esc(cardMeta(r))}</span>`;
  // Zutaten kurz (Menü-Blatt, weitere Rezepte der Wochenwahl): hilft beim Entscheiden
  const backIngs = r => `<span class="ab-i">${esc((r.ingredients || []).map(i => app.CORE.cleanIngredient(i.name)).map(n => (n && n.name) || n).join(", "))}</span>`;
  const goLink = r => { const h = recipeHref(r); return h ? `<a class="ab-go" href="${esc(h)}" target="_blank" rel="noopener" title="${esc(recipeLinkLabel(r))}" aria-label="${esc(recipeLinkLabel(r))}">🌐<span class="go-l"> Rezept</span></a>` : ""; };
  // Karte im Menü-Blatt des Plans: antippen = umdrehen wie überall, hinten der Knopf zum Wählen (.opt, «Für Mittwoch»)
  function pickCard(r, month, pop, label) {
    return `<div class="mcard vcard acard${inSeason(r, month) ? "" : " off"}" data-id="${esc(r.id)}"><div class="vflip">`
      + `<div class="vfront" role="button" tabindex="0" aria-label="${esc(r.title)} ansehen">${app.imgSpan(r)}<span class="vshade" aria-hidden="true"></span>`
      + `<span class="vband"><span class="n vbt">${esc(r.title)}</span><span class="vbm">${esc(cardMeta(r))}</span></span>`
      + `${pop ? `<span class="vwish">♥ ${pop}</span>` : ""}</div>`
      + `<div class="vback" role="group" aria-label="${esc(r.title)}">${backHead(r)}${backIngs(r)}<span class="ab-row"><button type="button" class="opt vpick" data-id="${esc(r.id)}">${esc(label)}</button>${goLink(r)}</span></div></div></div>`;
  }
  // Filter-Chips (an/aus) + Hauptgemüse als Auswahl: die häufigsten der Treffer (ohne Gemüse-Filter gezählt)
  function filterChips(found, diet, selectId) {
    const vegCount = new Map();
    found.filter(r => CORE.recipeFilter(r, { ...filter, veg: "" }, diet, vegName)).forEach(r => { const v = CORE.mainVeg(r, vegName); if (v) vegCount.set(v, (vegCount.get(v) || 0) + 1); });
    const vegs = [...vegCount].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "de")).slice(0, 30).map(([v]) => v);
    if (filter.veg && !vegs.includes(filter.veg)) vegs.unshift(filter.veg);
    return CORE.RECIPE_FILTERS.map(([k, l]) => `<button type="button" data-filter="${k}" aria-pressed="${!!filter[k]}">${esc(l)}</button>`).join("")
      + `<label class="rz-veg rz-dd${filter.veg ? " on" : ""}"><span aria-hidden="true">🥬 ${esc(filter.veg || "Gemüse")} ▾</span><select id="${selectId}" aria-label="Hauptgemüse"><option value="">🥬 Gemüse</option>${vegs.map(v => `<option value="${esc(v)}"${v === filter.veg ? " selected" : ""}>🥬 ${esc(v)}</option>`).join("")}</select></label>`
      + (Object.values(filter).some(Boolean) ? `<button type="button" class="rz-reset" data-reset="1" aria-label="Alle Filter aus">✕ Filter aus</button>` : "");
  }
  // Abschnitte (Kopf antippen = auf/zu, je 6 Karten, «Alle N zeigen»); beim Suchen alles offen
  function sections(groups, { month, q, closed, more, card: cardFn }) {
    return groups.map(g => {
      const isOpen = !closed.has(g.key) || !!q;
      const all = more.has(g.key) || !!q;
      const label = g.key === "einfach" ? `Einfach im ${MONTHS[month - 1]}` : g.label;
      const shown = all ? g.recipes : g.recipes.slice(0, SHOW);
      return `
        <section class="asec asrc" data-src="${esc(g.key)}" data-open="${isOpen}">
          <button type="button" class="asec-h" data-sec="${esc(g.key)}" aria-expanded="${isOpen}">${esc(label)} <small>${g.recipes.length}</small><i aria-hidden="true">›</i></button>
          ${isOpen ? `<div class="agrid">${shown.map(cardFn).join("")}${shown.length < g.recipes.length ? `<button type="button" class="amore" data-more="${esc(g.key)}">Alle ${g.recipes.length} zeigen</button>` : ""}</div>` : ""}
        </section>`;
    }).join("");
  }
  const sortOptions = mode => CORE.RECIPE_SORTS.map(([k, l]) => `<option value="${k}"${k === mode ? " selected" : ""}>${l}</option>`).join("");
  const sortLabel = mode => (CORE.RECIPE_SORTS.find(([k]) => k === mode) || [, ""])[1];

  // Bleistift unten am Rand (Joshua 24.12.): eigene Rezepte schon vorne, alle anderen umgedreht (dort eigene Kopie)
  const isOwn = r => !!r.is_custom || String(r.id).startsWith("custom-");
  const editBtn = r => `<button type="button" class="ab-edit" data-edit="${esc(r.id)}" aria-label="${esc(r.title)} ${isOwn(r) ? "bearbeiten" : "anpassen (eigene Kopie)"}">✏️</button>`;
  function editRecipe(r) {
    state.catalogMode = "save";
    app.openRecipeForm(null, isOwn(r) ? { edit: r } : { copyOf: seasonal(r) }); // Grundrezept: mit dem Gemüse, das auf der Karte steht
  }

  function card(r, month) {
    const id = String(r.id);
    const on = daysOf(id);
    const img = app.imgSpan(r); // gemeinsamer Bild-Lader (app_wahl.js)
    const meta = cardMeta(r);
    const s = r.addons ? seasonal(r) : null;
    return `
      <div class="vcard acard${on.length ? " on" : ""}${open === id ? " open" : ""}${inSeason(r, month) ? "" : " off"}" data-id="${esc(id)}">
        <div class="vflip">
          <div class="vfront" role="button" tabindex="0" aria-label="${esc(r.title)} einplanen">
            ${img}
            <span class="vshade" aria-hidden="true"></span>
            <span class="vband"><span class="vbt">${esc(r.title)}</span><span class="vbm">${meta}</span></span>
            ${isOwn(r) ? editBtn(r) : ""}
            ${on.length ? `<span class="vwish">${on.map(i => DAYS[i].slice(0, 2)).join(" ")}</span>` : ""}
          </div>
          <div class="vback" role="group" aria-label="${esc(r.title)}">
            ${backHead(r)}
            ${s ? `<button type="button" class="ab-addon" data-season="${esc(id)}" title="Gemüse vom Monat wechseln">🥬 + ${esc(s.season_label)}</button>` : ""}
            <label class="day-dd"><span aria-hidden="true">${on.length ? on.map(i => DAYS[i].slice(0, 2)).join(" ") : "Tag wählen"} ▾</span><select data-plan="${esc(id)}" aria-label="Einplanen für"><option value="">Tag wählen</option>${DAYS.map((d, i) => {
              const p = state.plan[i];
              return `<option value="${i}">${esc(on.includes(i) ? `✓ ${d} – wegnehmen` : p && !p.empty ? `${d} – ersetzt ${p.title}` : d)}</option>`;
            }).join("")}</select></label>
            <span class="ab-row">${goLink(s ? { ...s, id: `${id}-${s.season_key}` } : r)}${editBtn(r)}</span>
          </div>
        </div>
      </div>`;
  }

  // Keine Treffer: nicht in der Sackgasse lassen (App-Prüfung 8). «Im Web suchen» steht schon unter dem Suchfeld (.websearch);
  // sind Filter an, gleich hier «Filter aus».
  function emptyHTML(q) {
    const filtered = Object.values(filter).some(Boolean);
    return `<div class="empty">Keine Rezepte gefunden.${q ? " Oben bei «Im Web suchen» weitersuchen." : ""}`
      + (filtered ? `<div class="empty-ways"><button type="button" class="btn" data-reset="1">✕ Filter aus</button></div>` : "") + `</div>`;
  }

  function render() {
    $("allSubtitle").textContent = weekText();
    const weeks = $("allWeeks");
    weeks.hidden = !canViewNext();
    if (!weeks.hidden) {
      weeks.innerHTML = [false, true].map(next =>
        `<button type="button" data-next="${next}" aria-pressed="${state.viewNext === next}">KW ${isoWeek(next ? plusWeek() : new Date())}</button>`).join("");
    }
    const mode = sortMode();
    $("recipeSort").innerHTML = sortOptions(mode);
    $("recipeSortLabel").textContent = sortLabel(mode);
    const q = query.trim();
    const found = allRecipes().filter(r => CORE.recipeMatches(r, q)); // gleiche Suchregel wie Menü-Blatt
    const diet = (app.meMember() || {}).diet;
    const list = found.filter(r => CORE.recipeFilter(r, filter, diet, vegName));
    $("recipeFilters").innerHTML = filterChips(found, diet, "recipeVeg");
    const month = currentMonth();
    const groups = CORE.recipeGroups(list, mode, month, vegName);
    $("allCount").textContent = `${list.length} Rezepte`;
    $("allList").innerHTML = groups.length === 0
      ? emptyHTML(q)
      : sections(groups, { month, q, closed, more, card: r => card(r, month) })
      // Andere WGs (Issue #28): ohne geteilte Rezepte sagen, warum der Abschnitt fehlt
      + (mode === "herkunft" && !q && !Object.values(filter).some(Boolean) && app.connected && app.connected() && !groups.some(g => g.key === "geteilt")
        ? `<p class="hint asrc-none">Andere WGs: noch keine geteilten Rezepte. Teilt eine andere WG ein eigenes Rezept, steht es hier.</p>` : "");
    app.watchImages($("allList"), null); // Bilder erst laden, wenn die Karte sichtbar wird
  }

  function flipTo(id) {
    open = id;
    openCard($("allList"), id && [...document.querySelectorAll("#allList .acard")].find(c => c.dataset.id === id));
  }

  $("allSearch").oninput = () => { query = $("allSearch").value; open = null; render(); };
  $("recipeSort").onchange = () => { save(STORE.KEYS.RECIPE_SORT_KEY, $("recipeSort").value); open = null; closed.clear(); more.clear(); render(); };
  bindFilters($("recipeFilters"), () => { open = null; render(); });
  bindFilters($("mFilters"), () => app.sheetOptions());
  bindFilters($("voteFilters"), () => app.redrawMore());
  $("allWeeks").addEventListener("click", e => {
    const b = e.target.closest("[data-next]");
    if (!b) return;
    app.setWeekView(b.dataset.next === "true");
    render();
  });

  $("allList").addEventListener("keydown", e => {
    if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("vfront")) { e.preventDefault(); e.target.click(); }
  });
  $("allList").addEventListener("click", e => {
    if (e.target.closest("a, .day-dd")) return; // Link, Tag-Auswahl: öffnen, nicht umdrehen
    const reset = e.target.closest("[data-reset]");
    if (reset) return $("recipeFilters").querySelector("[data-reset]").click();
    const sec = e.target.closest("[data-sec]");
    if (sec) { const k = sec.dataset.sec; closed.has(k) ? closed.delete(k) : closed.add(k); return render(); }
    const mo = e.target.closest("[data-more]");
    if (mo) { more.add(mo.dataset.more); return render(); }
    const ed = e.target.closest("[data-edit]");
    if (ed) { const r = allRecipes().find(x => String(x.id) === ed.dataset.edit); return r && editRecipe(r); }
    const add = e.target.closest("[data-season]");
    if (add) { // Add-on «Saison»: nächstes Gemüse, das jetzt Saison hat
      const r = allRecipes().find(x => String(x.id) === add.dataset.season);
      const opts = r ? CORE.seasonChoices(r, currentMonth()) : [];
      if (opts.length) {
        const cur = seasonal(r).season_key;
        pick[add.dataset.season] = opts[(opts.findIndex(o => o.key === cur) + 1) % opts.length].key;
        render();
      }
      return;
    }
    const c = e.target.closest(".acard");
    if (c) flipTo(open === c.dataset.id ? null : c.dataset.id);
  });

  // Tag wählen = Auswahl des Handys statt einer Reihe Mo–So (Joshua 30.12.); in der Wochenwahl bleibt die ganze Woche sichtbar
  $("allList").addEventListener("change", e => {
    const sel = e.target.closest("[data-plan]");
    if (!sel || sel.value === "") return;
    const idx = +sel.value;
    const found = allRecipes().find(r => String(r.id) === sel.dataset.plan);
    if (!found) return;
    const recipe = seasonal(found);
    const previous = state.plan[idx];
    // schon an diesem Tag? nochmals wählen = wieder abwählen (Tag wird offen, Esser/Gäste/Puffer bleiben)
    const off = !!previous && !previous.empty && String(previous.id) === String(recipe.id);
    state.plan[idx] = off
      ? { ...app.emptyDay(idx), eaters: [...(previous.eaters || [])], leftover_buffer: previous.leftover_buffer, extra_guests: previous.extra_guests || 0, ...(previous.time ? { time: previous.time, time_by: previous.time_by } : {}) }
      : makeDay(recipe, idx, previous);
    if (!off) app.countDish(recipe.id);
    savePlan();
    refresh();
    open = String(recipe.id); // Karte bleibt offen: weitere Tage wählen oder gleich wieder abwählen
    render();
    const plan = state.plan;
    toast(off ? `${DAYS[idx].slice(0, 2)}: ${recipe.title} abgewählt – Tag ist offen` : `${DAYS[idx].slice(0, 2)}: ${recipe.title}`, {
      label: "Rückgängig",
      run: () => {
        if (state.plan !== plan) return toast("Woche gewechselt – nichts geändert");
        state.plan[idx] = previous; savePlan(); refresh();
        toast("Rückgängig gemacht");
      }
    });
  });

  // «+ Einfügen»: Blatt mit Link, Rezeptseiten, Text, Von Hand
  // state.addMode = "day": aus dem Menü-Blatt im Plan geöffnet – das neue Rezept kommt gleich auf den Tag (state.catalogDay)
  $("addRecipeBtn").onclick = () => { state.addMode = null; app.renderSites(); $("addDialog").showModal(); };
  // Foto mit KI, Text, Von Hand: app_einlesen.js

  // Reiter offen: nach jeder Änderung neu zeichnen (Plan-Tage auf den Karten, Woche, neue Rezepte)
  app.subscribe(() => app.renderRecipes());
  Object.assign(app, { renderRecipes: () => { if (!$("tab-season").hidden) render(); }, recipeCards: { pickCard, openCard, longT, backHead, backIngs, goLink, filter, filterChips, sections, sortMode, sortOptions, sortLabel, vegName } });
})();
