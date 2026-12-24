// Obsonare – Plan-Ansicht: Kopf, Tage (auf/zu, Esser, Reste, Zeit), Menü-Blatt «Gericht wechseln», Dichte d1–d3,
// Bring!-Chip, Woche wechseln (Chip/Wischen), Plan per Link teilen, Scrollbalken.
// Teil der App (Aufbau und Namensraum BF_APP: siehe Kopf von app.js).
(() => {
  "use strict";
  const app = window.BF_APP;
  if (!app) return;
  const { DATA, isoWeek, plusWeek, portionsFor, formatAmount, formatCookAmount, cleanIngredient, importer, DAYS, MONTHS,
    DEFAULT_SERVINGS, load, save, DINNER_KEY, ME_KEY, COUNTS_KEY, state, savePlan, $, recipeHref, recipeLinkLabel, esc, currentMonth,
    todayIndex, initialsMap, toast, copyText, allRecipes, inSeason, makeDay, generateWeek, refresh, canViewNext,
    nextPlan, isOpenWeek, normalizeWeek, STORE } = app;

  // ---------------------------------------------------------------------------
  // Rendering: Plan
  // ---------------------------------------------------------------------------
  function renderHeader() {
    const now = new Date();
    const kwNow = isoWeek(now);
    const kwNext = isoWeek(plusWeek());
    $("weekLabel").textContent = state.viewNext ? `KW ${kwNext} · nächste Woche` : `KW ${kwNow} · ${MONTHS[now.getMonth()]}`;
    $("appbar").classList.toggle("nextwk", state.viewNext);
    // Niemand hat gewählt, die App hat die Woche selbst gefüllt: das steht darüber (App-Test 24.12.)
    const auto = !!(state.plan && state.plan.length) && state.plan.every(d => d && d.auto);
    $("secTitle").textContent = auto ? "Vorschlag" : state.viewNext ? "Nächste Woche" : "Wochenplan";
    const open = !state.viewNext && isOpenWeek(state.plan), last = open && load(STORE.KEYS.LAST_PLAN_KEY, null);
    const moved = $("openWeek").hidden === open;
    $("openWeek").hidden = !open;
    $("openWeekLast").hidden = !last;
    $("secHint").textContent = open ? "noch nichts geplant" : auto ? "zufällig, noch nicht gewählt" : state.viewNext || (state.plan || []).some(d => d.cooked)
      ? "Tag antippen = Zutaten, wechseln" : "Nach rechts wischen = gekocht"; // bis es jemand diese Woche getan hat
    const chip = $("weekChip");
    chip.hidden = !canViewNext();
    chip.textContent = state.viewNext ? `← KW ${kwNow}` : `KW ${kwNext} →`;
    chip.setAttribute("aria-label", state.viewNext ? `Zurück zu dieser Woche (KW ${kwNow})` : `Nächste Woche planen (KW ${kwNext})`);
    return moved; // Knöpfe der offenen Woche kamen oder gingen: Platz für die Tage neu rechnen
  }

  app.subscribe(() => { if (renderHeader()) fitDensity(); }); // Gericht gewählt: «Vorschlag»/offene Woche oben gleich nachführen

  $("openWeekVote").onclick = () => app.openVoteFor();
  $("openWeekLast").onclick = () => { // der gemerkte Plan der Vorwoche, ohne Gäste und «gekocht»
    const last = load(STORE.KEYS.LAST_PLAN_KEY, null), before = state.plan;
    if (!last) return;
    const plan = normalizeWeek(last.plan);
    app.CORE.resetGuests(plan);
    const put = p => { if (state.viewNext) setWeekView(false); state.plan = p; savePlan(); refresh(); fitDensity(); };
    put(plan);
    toast("Letzte Woche übernommen", { label: "Rückgängig", run: () => put(before) });
  };

  function renderSeasonHint() {
    const m = currentMonth();
    const names = (DATA.season_items || [])
      .filter(it => (it.field_months || []).includes(m))
      .map(it => it.name.replace(/^Schweizer\s+/i, "").replace(/\s*\(.*\)$/, ""));
    $("seasonHint").textContent = names.length ? `Saison im ${MONTHS[m - 1]}: ${names.slice(0, 8).join(", ")}.` : "";
    // Was heissen «+2» und die grosse Zahl in der Zeile? (Issue #73)
    $("seasonHint").insertAdjacentHTML("afterbegin", `<span class="legend">Zahl rechts = Portionen, davon «+2» = zwei für Reste. Antippen ändert die Reste.</span>`);
  }

  // Bring!-Chip oben: ruhig «24 Artikel» · nach Sync «24 für Bring!» (hervorgehoben) · danach «✓ in Bring!»
  function renderCta() {
    const diff = app.bringDiff();
    const n = diff.missing.length;
    const more = diff.changed.length;
    const wanted = state.shopping.filter(it => !it.isStaple).length;
    const allOn = n === 0 && more === 0 && wanted > 0;
    if (!allOn && chipState === "done") chipState = "quiet";
    if (n === 0 && chipState === "ready") chipState = "quiet";
    const chip = $("syncBtn");
    chip.classList.toggle("ready", chipState === "ready");
    $("ctaCount").innerHTML = allOn ? "<b>✓</b> in Bring!"
      : chipState === "ready" ? `<b>${n}</b> für Bring!`
      : n === 0 && more ? `<b>${more}</b> mehr`
      : `<b>${n}</b> Artikel${more ? ` · ${more} mehr` : ""}`;
    chip.setAttribute("aria-label", allOn ? "Alles ist in Bring! – antippen zum Prüfen" : `${n} Artikel für Bring!${more ? `, ${more} mit mehr Menge` : ""} – antippen zum Füllen`);
    chip.disabled = wanted === 0; // auch bei «alles drauf» antippbar -> fragt nach
  }

  // ---------------------------------------------------------------------------
  // Aktionen: Plan
  // ---------------------------------------------------------------------------
  function toggleEater(dayIdx, memberId) {
    const day = state.plan[dayIdx];
    if (!day) return;
    day.eaters = day.eaters.includes(memberId) ? day.eaters.filter(id => id !== memberId) : [...day.eaters, memberId];
    savePlan();
    refresh();
  }

  function planRandomWeek() {
    const previous = state.plan;
    state.plan = generateWeek();
    savePlan();
    refresh();
    toast("Neue Woche geplant", {
      label: "Rückgängig",
      run: () => { state.plan = previous; savePlan(); refresh(); }
    });
  }

  // Woche wechseln: nur Inhalt und Beschriftung ändern sich, das Raster bleibt stehen
  function setWeekView(next) {
    next = !!next && canViewNext();
    if (next === state.viewNext) return;
    if (next) {
      state.curPlan = state.plan;
      state.viewNext = true;
      state.plan = nextPlan();
    } else {
      state.viewNext = false;
      state.plan = state.curPlan || state.plan;
      state.curPlan = null;
    }
    openIdx = -1;
    renderHeader();
    refresh();
    fitDensity();
    app.markWahl();
    const days = $("days");
    if (days.animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      days.animate([{ transform: `translateX(${next ? 28 : -28}px)`, opacity: 0.25 }, { transform: "none", opacity: 1 }], { duration: 280, easing: "cubic-bezier(.3,0,.1,1)" });
    }
  }

  function encodePlan() {
    const json = JSON.stringify({ v: 2, members: state.members, weekPlan: state.plan });
    return btoa(unescape(encodeURIComponent(json)));
  }

  function importPlanFromHash() {
    if (!location.hash.startsWith("#plan=")) return false;
    try {
      const json = decodeURIComponent(escape(atob(decodeURIComponent(location.hash.slice(6)))));
      const payload = JSON.parse(json);
      if (Array.isArray(payload.members) && payload.members.length) state.members = payload.members;
      state.plan = payload.weekPlan || payload.plan || [];
      history.replaceState(null, "", location.pathname);
      return true;
    } catch (e) {
      console.warn("Plan-Link ungültig", e);
      return false;
    }
  }

  $("sharePlanBtn").onclick = async () => {
    const url = `${location.href.split("#")[0]}#plan=${encodeURIComponent(encodePlan())}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "BringFresh Wochenplan", text: "Unser WG-Wochenplan:", url });
        return;
      } catch (e) { /* abgebrochen → kopieren */ }
    }
    toast((await copyText(url)) ? "Plan-Link kopiert" : "Kopieren nicht möglich");
  };

  // ---------------------------------------------------------------------------
  // Plan-Ansicht (Redesign): Tag oder Gericht = Menü auf/zu (dort wechseln) · Kreise = mitessen · Zahl = +1
  // ---------------------------------------------------------------------------
  const CHEV = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5z"/></svg>`;
  let openIdx = -1;

  function dayMeta(day) {
    if (day.empty) return "Antippen oder Wochenwahl";
    const kind = day.is_leftovers ? "Reste" : day.quick ? "schnell" : day.diet === "fleisch" ? "Fleisch" : day.diet === "vegan" ? "vegan" : "vegi";
    return `${kind} · ${app.CORE.timeText(day)}`; // Gäste stehen als Kreis «G» bei den Essern (Joshua 3.12.)
  }

  // Zutaten für die Portionen dieses Tages (gleiche Rechnung wie die Einkaufsliste)
  function dayIngredients(day) {
    const portions = portionsFor(day);
    const scale = (portions || day.servings || DEFAULT_SERVINGS) / (day.servings || DEFAULT_SERVINGS);
    return (day.ingredients || []).map(ing => {
      const raw = parseFloat(ing.amount);
      const amt = Number.isFinite(raw) ? formatCookAmount(raw * scale, (ing.unit || "").trim(), ing.name, scale) : ""; // kochen: auf halbe Stück; Einkauf rundet auf ganze
      return { amt, name: cleanIngredient(ing.name).name || ing.name };
    });
  }

  // Randnotiz unter den Zutaten: Kalorien und Protein für mich (bzw. pro Portion), Schätzung aus den Zutaten
  function nutriLine(day) {
    const html = app.nutritionHTML(day);
    if (!html) return "";
    const n = app.nutritionOf(day);
    const who = n.mine ? "für dich" : "pro Portion";
    const how = n.src === "seite" ? "laut Rezeptseite" : "geschätzt aus den Zutaten";
    return `<p class="nutri" title="${who}, ${how}${n.mine ? " – mit Extra-Fleisch/-Käse und Salat" : ""}">${html} <span class="nwho">${who}</span></p>`;
  }

  // dasselbe kurz für die Kopfzeile (nur bei knapper Dichte d3 sichtbar, siehe app.css .mnut)
  function mnut(day) {
    const n = app.nutritionOf(day);
    return n ? `<span class="mnut"> · <span class="${n.goals.includes("kcal") ? "b" : ""}">${n.kcal} kcal</span> · <span class="${n.goals.includes("protein") ? "b" : ""}">${n.protein} g P</span></span>` : "";
  }

  const totalLabel = (day, idx) =>
    `${DAYS[idx]}: für ${portionsFor(day)} kochen (${day.eaters.length + app.CORE.guestsOf(day)} Personen + ${day.leftover_buffer || 0} Reste). Antippen: plus eins`;

  // Gast = zusätzliche Person (eingetragen unter Einstellungen → Wer isst wann), an jedem Tag mit Gast sichtbar (Issue #42)
  function guestHTML(day) {
    const g = day.extra_guests || 0;
    return g ? `<span class="av guest" role="img" aria-label="${g} ${g === 1 ? "Gast isst" : "Gäste essen"} mit">G${g > 1 ? g : ""}</span>` : "";
  }

  function rowHTML(day, idx, short, today) {
    const meId = load(ME_KEY, null);
    const many = state.members.length >= 5;
    const cols = Math.ceil(state.members.length / 2);
    const ings = dayIngredients(day);
    const b = day.leftover_buffer || 0;
    const { href, own } = app.webLink(day); // Zubereitung steht auf der Kochseite, hier nur Links ins Web
    return `<div class="prow${day.cooked ? " cooked" : ""}${idx === today ? " today" : ""}${idx === openIdx ? " open" : ""}${day.empty ? " unplanned" : ""}" data-i="${idx}">
      <div class="phead">
        <button type="button" class="pday" aria-expanded="${idx === openIdx}" aria-label="${DAYS[idx]}: ganzes Menü zeigen">${DAYS[idx].slice(0, 2)}</button>
        <div class="dish">
          <button type="button" class="t"${day.empty ? ` data-pick="${idx}"` : ""} aria-expanded="${idx === openIdx}" aria-label="${DAYS[idx]}: ${esc(day.title)} – ${day.empty ? "Gericht wählen" : `${day.cooked ? "gekocht, " : ""}ganzes Menü zeigen`}">${esc(day.title)}</button>
          <span class="meta">${esc(dayMeta(day))}${mnut(day)}${day.time ? ` · <span class="by">🕖 ${esc(day.time)}${day.time_by ? ` (${esc(day.time_by)})` : ""}</span>` : ""}</span>
        </div>
        <div class="who${many ? " many" : ""}"${many ? ` style="--cols:${cols}"` : ""}>${state.members.map((m, k) => {
          const on = day.eaters.includes(m.id);
          return `<button type="button" class="av${on ? "" : " off"}${m.id === meId ? " me" : ""}${many && k >= cols && state.members.length % 2 ? " r2" : ""}" data-day="${idx}" data-member="${esc(m.id)}" aria-pressed="${on}" aria-label="${esc(m.name)} isst am ${DAYS[idx]} ${on ? "mit" : "nicht mit"}">${esc(short[m.id])}</button>`;
        }).join("")}${guestHTML(day)}<span class="plus${b ? "" : " zero"}" aria-hidden="true">+${b}</span></div>
        <div class="tot">
          <button type="button" class="num" data-inc="${idx}" aria-label="${esc(totalLabel(day, idx))}">${portionsFor(day)}</button>
          <span class="dd">${CHEV}<select class="buf" data-buffer="${idx}" aria-label="Reste am ${DAYS[idx]}">${[0, 1, 2, 3, 4, 5, 6].map(n => `<option value="${n}"${n === b ? " selected" : ""}>+${n}</option>`).join("")}</select></span>
        </div>
      </div>
      <div class="more"><div><div class="inner">
        <ul class="ing">${vegChips(day, idx)}${ings.length ? ings.map(x => `<li>${x.amt ? `<b>${esc(x.amt)}</b> ` : ""}${esc(x.name)}</li>`).join("") : `<li class="none">${day.empty ? "Noch kein Menü – Gericht antippen oder Wochenwahl starten" : day.is_leftovers ? "Was im Kühlschrank ist – nichts einkaufen" : "Keine Zutaten hinterlegt"}</li>`}</ul>
        ${nutriLine(day)}
        <div class="links">${app.canCook(day) ? `<button type="button" class="cook" data-cook="${idx}">Kochen</button>` : ""}${href ? `<a href="${esc(href)}" target="_blank" rel="noopener" aria-label="${own ? "Original ↗" : esc(recipeLinkLabel(day))}">${own ? "Original ↗" : day.source_url ? "Rezept ↗" : "Google ↗"}</a>` : ""}${day.cooked && !day.is_leftovers ? `<button type="button" class="sw" data-foto="${idx}">📷 Foto</button>` : `<button type="button" class="sw" data-pick="${idx}">Wechseln</button>`}${day.empty ? "" : `<input class="tm" type="time" data-time="${idx}" value="${esc(day.time || load(DINNER_KEY, "18:30"))}" aria-label="Znacht-Zeit am ${DAYS[idx]} (gilt für alle)">`}</div>
      </div></div></div>
    </div>`;
  }

  // Grundrezept aufgeklappt: Gemüse direkt im Plan wählen (Joshua 27.11.), mehrere zugleich – antippen = dazu / weg
  function vegChips(day, idx) {
    if (day.empty || !day.base_id) return "";
    const base = allRecipes().find(r => r.base_id === day.base_id && r.addons);
    const choices = base ? app.CORE.seasonChoices(base, currentMonth()) : [];
    if (choices.length < 2) return "";
    const on = String(day.season_key || "").split("+");
    // erste Zeile der Zutaten (scrollt mit ihnen, damit auch mit offenem Tag alle 7 Tage sichtbar bleiben)
    return `<li class="vegpick" role="group" aria-label="Gemüse am ${DAYS[idx]}"><span>🥬</span>${choices.map(o =>
      `<button type="button" class="mswap-d" data-veg="${esc(o.key)}" data-day="${idx}" aria-pressed="${on.includes(o.key)}">${esc(o.label)}</button>`).join("")}</li>`;
  }
  // Gemüse an/aus (Plan-Tag oder Menü-Blatt): Rezept, Esser, Gäste bleiben
  function setVeg(idx, key) {
    const previous = state.plan[idx];
    const base = allRecipes().find(r => r.base_id === previous.base_id && r.addons);
    if (!base) return;
    const next = app.CORE.toggleSeasonKey(previous.season_key, key);
    if (next === previous.season_key) return toast("Mindestens ein Gemüse");
    state.plan[idx] = makeDay(app.CORE.withSeason(base, next, currentMonth()), idx, previous);
    savePlan();
    refresh();
    toast(`${DAYS[idx].slice(0, 2)}: ${state.plan[idx].title}`, {
      label: "Rückgängig",
      run: () => { state.plan[idx] = previous; savePlan(); refresh(); toast("Rückgängig gemacht"); }
    });
  }

  function renderDays() {
    const short = initialsMap();
    const today = state.viewNext ? -1 : todayIndex();
    $("days").innerHTML = state.plan.map((day, idx) => rowHTML(day, idx, short, today)).join("");
  }

  // Auf-/Zuklappen ändert nur Klassen – die anderen Zeilen werden nicht neu gezeichnet
  function setOpen(i) {
    openIdx = i;
    [...$("days").children].forEach((row, k) => {
      row.classList.toggle("open", k === i);
      row.querySelectorAll(".pday, .t[aria-expanded]").forEach(b => b.setAttribute("aria-expanded", String(k === i)));
    });
  }

  // Kleines Handy: passt der aufgeklappte Tag nicht mehr über die Navigation, so weit scrollen, dass er ganz zu sehen ist
  // (mindestens 5 Tage bleiben sichtbar, Joshua 10.12.)
  function showOpen() {
    const row = openIdx >= 0 && $("days").children[openIdx];
    const nav = document.querySelector(".bnav");
    if (!row || !nav) return;
    const over = row.getBoundingClientRect().bottom - (nav.getBoundingClientRect().top - 6);
    if (over > 0) scroller.scrollTop += over;
  }

  // Tippen ja, Scrollen nein: Aktion nur, wenn Finger und Liste sich kaum bewegt haben
  const scroller = $("scroller");
  app.tapStart = null;
  function trackTaps(el, getScroll) {
    el.addEventListener("pointerdown", e => { app.tapStart = { x: e.clientX, y: e.clientY, st: getScroll(), moved: false }; });
    el.addEventListener("pointermove", e => { if (app.tapStart && Math.hypot(e.clientX - app.tapStart.x, e.clientY - app.tapStart.y) > 8) app.tapStart.moved = true; });
  }
  const wasScroll = getScroll => !!app.tapStart && (app.tapStart.moved || Math.abs(getScroll() - app.tapStart.st) > 2);
  trackTaps($("days"), () => scroller.scrollTop);

  function bumpNum(idx) {
    const btn = $("days").children[idx] && $("days").children[idx].querySelector(".num");
    if (!btn) return;
    btn.classList.remove("pop");
    void btn.offsetWidth;
    btn.classList.add("pop");
  }

  function setBuffer(idx, n) {
    state.plan[idx].leftover_buffer = n;
    savePlan();
    refresh();
    bumpNum(idx);
  }

  // Gekocht (Joshua 24.12., kein Knopf): Zeile nach rechts wischen wie ein Mail beim Archivieren, nach links nimmt es zurück.
  // Heute geht es immer, an anderen Tagen nur aufgeklappt. Steht im Plan, gilt also für die ganze WG. Der Grundvorrat bleibt bei «Woche gekocht».
  function setCooked(idx, on) {
    if (on) state.plan[idx].cooked = true;
    else delete state.plan[idx].cooked;
    savePlan();
    refresh();
    const undo = { label: "Rückgängig", run: () => setCooked(idx, !on) };
    const day = state.plan[idx];
    if (on && !day.is_leftovers && !app.fotoKey(day.id)) return app.openFoto(day, undo.run); // noch kein eigenes Foto: Pop-up, freiwillig
    toast(`${DAYS[idx].slice(0, 2)}: ${on ? "gekocht ✓" : "doch nicht gekocht"}`, on && !day.is_leftovers ? [{ label: "📷 Foto", run: () => app.openFoto(day) }, undo] : undo);
  }
  const canStrike = idx => idx >= 0 && !state.viewNext && !!state.plan[idx] && !state.plan[idx].empty && (idx === todayIndex() || idx === openIdx);

  $("days").addEventListener("click", e => {
    const row = e.target.closest(".prow");
    if (!row) return;
    if (wasScroll(() => scroller.scrollTop)) { e.preventDefault(); return; }
    if (e.target.closest("a")) return; // «Zum Rezept» normal öffnen
    const idx = +row.dataset.i;
    // Wochentag oder Gericht antippen = aufklappen (Issue #29); wechseln erst aufgeklappt mit «Wechseln» oder nach links wischen.
    // Offener Tag ohne Menü: gleich das Blatt zum Wählen (es gibt nichts zu ersetzen).
    if (e.target.closest(".pday") || e.target.closest(".t:not([data-pick])")) { setOpen(openIdx === idx ? -1 : idx); return setTimeout(showOpen, 360); }
    const chip = e.target.closest("[data-member]");
    if (chip) return toggleEater(idx, chip.dataset.member);
    if (e.target.closest("[data-inc]")) return setBuffer(idx, ((state.plan[idx].leftover_buffer || 0) + 1) % 7);
    const veg = e.target.closest("[data-veg]");
    if (veg) return setVeg(idx, veg.dataset.veg);
    if (e.target.closest("[data-cook]")) return app.openCook(idx);
    if (e.target.closest("[data-foto]")) return app.openFoto(state.plan[idx]);
    if (e.target.closest("[data-pick]")) return openMenuSheet(idx, e.target.closest("button"));
  });

  // Reste per Auswahl (▾): +0 … +6
  $("days").addEventListener("change", e => {
    const sel = e.target.closest("[data-buffer]");
    if (sel) setBuffer(+sel.dataset.buffer, parseInt(sel.value, 10));
    const tm = e.target.closest("[data-time]");
    if (tm && /^\d{2}:\d{2}$/.test(tm.value)) setDayTime(+tm.dataset.time, tm.value);
  });

  // Zeit pro Tag: gilt für alle (Plan + Kalender-Abo), man sieht, wer sie geändert hat
  function setDayTime(idx, value) {
    const day = state.plan[idx];
    if (value === load(DINNER_KEY, "18:30")) { delete day.time; delete day.time_by; }
    else {
      const me = state.members.find(m => m.id === load(ME_KEY, null));
      day.time = value;
      day.time_by = me ? me.name : "";
    }
    savePlan();
    refresh();
    toast(`${DAYS[idx]}: Znacht um ${value} – gilt für alle`);
  }

  // ---------------------------------------------------------------------------
  // Dichte: einmal beim Start/Drehen so wählen, dass 7 Tage + ein offener Tag hineinpassen
  // ---------------------------------------------------------------------------
  function fitDensity() {
    if (!$("tab-plan") || $("tab-plan").hidden) return;
    const root = document.documentElement;
    const keep = openIdx;
    root.classList.add("measuring");
    root.classList.remove("d1", "d2", "d3");
    // den «längsten» Tag zum Messen öffnen
    let probe = 0;
    const size = d => (d.title || "").length + (d.ingredients || []).length * 8;
    state.plan.forEach((d, i) => { if (size(d) > size(state.plan[probe])) probe = i; });
    setOpen(probe);
    const nav = document.querySelector(".bnav");
    const ok = () => {
      const last = $("days").lastElementChild;
      if (!last || !nav) return true;
      return last.getBoundingClientRect().bottom <= nav.getBoundingClientRect().top - 6;
    };
    // Dichte nach einem normal langen Menü wählen: eine sehr lange Zutatenliste darf nicht alles klein machen
    // (sie scrollt dann im offenen Tag, siehe --ing-max unten)
    root.style.setProperty("--ing-max", "120px");
    for (const d of ["d1", "d2", "d3"]) { if (ok()) break; root.classList.add(d); }
    // Reicht auch d3 nicht (sehr lange Zutatenliste, kleines Handy): Zutaten bekommen eine feste
    // Höchsthöhe und scrollen im offenen Tag – so bleiben trotzdem alle 7 Tage sichtbar.
    root.style.removeProperty("--ing-max");
    if (nav && $("days").lastElementChild) {
      let allowed = Infinity;
      state.plan.forEach((_, i) => {
        setOpen(i);
        const ing = $("days").children[i].querySelector(".ing");
        const over = $("days").lastElementChild.getBoundingClientRect().bottom - (nav.getBoundingClientRect().top - 6);
        if (over > 0 && ing) allowed = Math.min(allowed, ing.getBoundingClientRect().height - over);
      });
      if (Number.isFinite(allowed)) root.style.setProperty("--ing-max", Math.max(34, Math.floor(allowed)) + "px");
    }
    setOpen(keep);
    void root.offsetHeight;
    root.classList.remove("measuring");
  }
  let fitTimer = null;
  window.addEventListener("resize", () => { clearTimeout(fitTimer); fitTimer = setTimeout(fitDensity, 150); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitDensity);

  // App-Leiste: beim Scrollen klein (Issue #82), bei Google wechselt auch der Ton
  scroller.addEventListener("scroll", () => $("appbar").classList.toggle("scrolled", scroller.scrollTop > 4), { passive: true });

  // ---------------------------------------------------------------------------
  // Menü wechseln: Blatt von unten, «Beliebt bei euch» oben
  // ---------------------------------------------------------------------------
  function dishCounts() {
    let c = load(COUNTS_KEY, null);
    if (!c) {
      c = {};
      state.plan.forEach(d => { if (d.id != null) c[d.id] = (c[d.id] || 0) + 1; });
      save(COUNTS_KEY, c);
    }
    return c;
  }
  function countDish(id) {
    const c = dishCounts();
    c[id] = (c[id] || 0) + 1;
    save(COUNTS_KEY, c);
  }

  let sheetDay = -1;
  let sheetReturn = null;
  const coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
  const norm = s => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

  // Menü wählen = dieselben Karten wie im Reiter Rezepte (Joshua 15.12.: nur noch zwei Ansichten zum Wählen – Wochenwahl
  // und die Karten). 3 pro Zeile, Abschnitte nach «Ordnen» (pro Handy, wie im Reiter); «Mehr» = Ordnen, Filter, «+ Einfügen».
  const mFilter = {}; // Filter im Blatt (nicht gemerkt, wie im Reiter)
  const mClosed = new Set(), mMore = new Set();
  function sheetOptions() {
    const C = app.recipeCards;
    const raw = $("msearch").value.trim(), f = norm(raw);
    const pasted = app.linkIn($("msearch").value);
    if (pasted) {
      $("mlist").innerHTML = `<button type="button" class="opt" role="option" data-link="${esc(pasted)}"><span><span class="n">🔗 Rezept von diesem Link holen</span><small>${esc(pasted.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60))}</small></span></button>`;
      return;
    }
    const pc = app.popularCounts(), counts = Object.keys(pc).length ? pc : dishCounts(); // WG-Stimmen, sonst dieses Handy
    // Wochenwahl «+ Gericht»: was schon in der Wahl steht, nicht nochmals anbieten; sonst das Gericht des Tages
    const skip = new Set(sheetMode === "vote" ? ((state.vote && state.vote.candidates) || []).map(String) : state.plan[sheetDay] ? [String(state.plan[sheetDay].id)] : []);
    const found = allRecipes().filter(r => !skip.has(String(r.id)) && app.CORE.recipeMatches(r, f, dayMeta(r))); // gleiche Suchregel wie Katalog/«Alle Rezepte»
    const diet = (app.meMember() || {}).diet;
    const all = found.filter(r => app.CORE.recipeFilter(r, mFilter, diet, C.vegName));
    const mode = C.sortMode(), month = currentMonth();
    $("mSort").innerHTML = C.sortOptions(mode);
    $("mSortLabel").textContent = C.sortLabel(mode);
    $("mFilters").innerHTML = C.filterChips(found, mFilter, diet, "mVeg");
    const active = Object.values(mFilter).filter(Boolean).length;
    $("mMoreN").textContent = active ? `· ${active}` : "";
    const card = r => C.pickCard(r, month, counts[r.id]);
    let h = "";
    if (!f) {
      const popular = all.filter(r => counts[r.id]).sort((a, b) => counts[b.id] - counts[a.id]).slice(0, 3);
      if (popular.length) h += `<div class="msec">Beliebt bei euch</div><div class="agrid">${popular.map(card).join("")}</div>`;
      h += C.sections(app.CORE.recipeGroups(all, mode, month, C.vegName), { month, q: "", closed: mClosed, more: mMore, card });
    } else {
      // Treffer im Titel zuerst, dann über Zutaten; innerhalb: beliebt zuerst
      const inTitle = r => app.CORE.recipeMatches({ title: r.title }, f) ? 1 : 0;
      const hits = all.sort((a, b) => (inTitle(b) - inTitle(a)) || ((counts[b.id] || 0) - (counts[a.id] || 0)));
      if (hits.length) h += `<div class="agrid">${hits.map(card).join("")}</div>`;
      h += `<button type="button" class="opt" role="option" data-new="1"><span><span class="n">«${esc(raw)}» eintragen</span><small>eigenes Menü</small></span></button>`;
    }
    if (!all.length && !f) h += `<div class="empty">Keine Rezepte – Filter unter «Mehr» lockern.</div>`;
    $("mlist").innerHTML = h;
    app.watchImages($("mlist"), $("mlist")); // Vorschaubilder (WG-Server, verkleinert), erst wenn sichtbar
  }
  function setMore(open) {
    $("mmore").hidden = !open;
    $("mMoreBtn").setAttribute("aria-expanded", String(open));
  }
  $("mMoreBtn").onclick = () => { setMore($("mmore").hidden); if (!$("mmore").hidden) tall(true); };
  $("mSort").onchange = () => { save(app.STORE.KEYS.RECIPE_SORT_KEY, $("mSort").value); mClosed.clear(); mMore.clear(); sheetOptions(); };
  $("mFilters").addEventListener("click", e => {
    if (e.target.closest("[data-reset]")) { Object.keys(mFilter).forEach(k => delete mFilter[k]); return sheetOptions(); }
    const b = e.target.closest("[data-filter]");
    if (b) { mFilter[b.dataset.filter] = !mFilter[b.dataset.filter]; sheetOptions(); }
  });
  $("mFilters").addEventListener("change", e => { if (e.target.id === "mVeg") { mFilter.veg = e.target.value; sheetOptions(); } });
  // «+ Einfügen»: dasselbe Blatt wie im Reiter Rezepte (Link, Rezeptseiten, Text, Von Hand) – das neue Rezept kommt auf diesen Tag
  $("mAddBtn").onclick = () => {
    const idx = sheetDay, vote = sheetMode === "vote";
    closeMenuSheet(false);
    state.catalogDay = idx;
    state.addMode = vote ? "vote" : "day"; // aus der Wochenwahl: neues Rezept kommt in die Wahl
    app.renderSites();
    $("addDialog").showModal();
  };
  $("mCatalogBtn").onclick = () => {
    const idx = sheetDay;
    closeMenuSheet();
    state.catalogMode = "day";
    app.openCatalog(idx);
  };

  function fitKeyboard() {
    const vv = window.visualViewport;
    if (!vv) return;
    const kb = Math.max(0, window.innerHeight - (vv.height + vv.offsetTop));
    $("msheet").style.setProperty("--kb", kb + "px");
    $("msheet").style.setProperty("--vvh", vv.height + "px");
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", fitKeyboard);
    window.visualViewport.addEventListener("scroll", fitKeyboard);
  }

  // mode "vote": dasselbe Blatt für «+ Gericht» in der Wochenwahl (Issue #53: Rezepte überall gleich) – Karte antippen = in die Wahl
  let sheetMode = "day";
  function openMenuSheet(idx, from, mode = "day") {
    sheetDay = idx;
    sheetReturn = from || null;
    sheetMode = mode;
    const vote = mode === "vote";
    $("mswap").hidden = vote;
    $("mCatalogBtn").hidden = vote;
    if (vote) {
      $("msheetTitle").innerHTML = `Gericht zur Wochenwahl<small>Karte antippen = kommt in die Wochenwahl</small>`;
      $("mswap").innerHTML = "";
      $("mseason").hidden = true;
      return showSheet();
    }
    const day = state.plan[idx];
    $("msheetTitle").innerHTML = `${esc(DAYS[idx].slice(0, 2))}: Menü wechseln<small>jetzt: ${esc(day.title)}</small>`;
    // Gericht auf einen anderen Tag verschieben (tauschen): Esser, Gäste und Zeit bleiben am Tag
    $("mswap").innerHTML = `<span class="mswap-l">Tauschen mit</span>` + DAYS.map((d, j) => j === idx ? "" :
      `<button type="button" class="mswap-d" data-swap="${j}" title="${esc(state.plan[j] ? state.plan[j].title : "")}">${esc(d.slice(0, 2))}</button>`).join("");
    // Grundrezept: Add-on «Saison» – Gemüse wechseln (Rezept, Esser, Gäste bleiben)
    const base = !day.empty && day.base_id ? allRecipes().find(r => r.base_id === day.base_id && r.addons) : null;
    const choices = base ? app.CORE.seasonChoices(base, currentMonth()) : [];
    $("mseason").hidden = choices.length < 2;
    $("mseason").innerHTML = choices.length < 2 ? "" : `<span class="mswap-l">🥬 Gemüse</span>` + choices.map(o =>
      `<button type="button" class="mswap-d mseason-d" data-season="${esc(o.key)}" aria-pressed="${String(day.season_key || "").split("+").includes(o.key)}">${esc(o.label)}</button>`).join("");
    showSheet();
  }
  let sheetBack = () => {};
  function showSheet() {
    sheetBack();
    sheetBack = app.onBack(() => closeMenuSheet());
    $("msearch").value = "";
    setMore(false);
    sheetOptions();
    $("mlist").scrollTop = 0;
    $("msheet").classList.remove("tall");
    $("msheet").classList.add("show");
    $("mscrim").classList.add("show");
    // Auf dem Handy die Tastatur nicht ungefragt öffnen (sie würde die Liste verdecken)
    if (!coarse) setTimeout(() => $("msearch").focus(), 60);
    else { const first = $("mlist").querySelector(".opt"); if (first) first.focus({ preventScroll: true }); }
  }
  // Menü-Blatt: zuerst halbe Höhe; sobald man sucht, in der Liste scrollt oder oben nach oben wischt = ganzer Bildschirm
  // (Joshua 27.11.). Oben nach unten wischen: zuerst wieder halb, dann zu.
  const tall = on => $("msheet").classList.toggle("tall", on);
  // nur wenn der Mensch scrollt (Finger/Mausrad) – nicht wenn die Liste selbst etwas ins Bild rückt
  $("mlist").addEventListener("touchmove", () => tall(true), { passive: true });
  $("mlist").addEventListener("wheel", () => tall(true), { passive: true });
  $("msearch").addEventListener("input", () => tall(true));
  (function sheetSwipe() {
    let y0 = null;
    const top = $("msheet");
    top.addEventListener("touchstart", e => { y0 = e.touches.length === 1 && e.target.closest(".grip, header") ? e.touches[0].clientY : null; }, { passive: true });
    top.addEventListener("touchend", e => {
      if (y0 === null || app.zoomed()) { y0 = null; return; }
      const dy = e.changedTouches[0].clientY - y0;
      y0 = null;
      if (dy < -30) tall(true);
      else if (dy > 50) { if (top.classList.contains("tall")) tall(false); else closeMenuSheet(); }
    }, { passive: true });
  })();
  // back = false: es geht anderswo weiter (Formular, Einfügen, Gericht gewählt); sonst aus der Wochenwahl zurück in die Wahl
  function closeMenuSheet(back = true) {
    sheetBack();
    sheetBack = () => {};
    $("msearch").blur();
    $("msheet").classList.remove("show");
    $("mscrim").classList.remove("show");
    const fromVote = sheetMode === "vote";
    sheetMode = "day";
    if (fromVote) { if (back !== false) { app.renderVote(); $("voteDialog").showModal(); } return; }
    if (sheetReturn && sheetReturn.isConnected) sheetReturn.focus({ preventScroll: true });
  }
  function pickForVote(btn) {
    closeMenuSheet(false);
    if (btn.dataset.link) { state.catalogMode = "vote"; return app.openRecipeForm(btn.dataset.link); }
    let recipe;
    if (btn.dataset.new) {
      recipe = importer.createCustomRecipe({ title: $("msearch").value.trim(), diet: "vegi", servings: DEFAULT_SERVINGS });
      app.settingsChanged();
    } else recipe = allRecipes().find(r => String(r.id) === btn.dataset.id);
    if (recipe) app.useRecipe(recipe, "vote"); // in die Wahl, Wochenwahl geht wieder auf
    else { app.renderVote(); $("voteDialog").showModal(); }
  }
  function pickFromSheet(btn) {
    if (sheetMode === "vote") return pickForVote(btn);
    const idx = sheetDay;
    if (btn.dataset.link) {
      closeMenuSheet();
      state.catalogMode = "day";
      state.catalogDay = idx;
      return app.openRecipeForm(btn.dataset.link);
    }
    let recipe;
    if (btn.dataset.new) {
      recipe = importer.createCustomRecipe({ title: $("msearch").value.trim(), diet: "vegi", servings: DEFAULT_SERVINGS });
      app.settingsChanged();
    } else {
      recipe = allRecipes().find(r => String(r.id) === btn.dataset.id);
    }
    if (!recipe) return;
    const previous = state.plan[idx];
    state.plan[idx] = makeDay(recipe, idx, previous);
    countDish(recipe.id);
    savePlan();
    refresh();
    closeMenuSheet();
    toast(`${DAYS[idx].slice(0, 2)}: ${recipe.title}`, {
      label: "Rückgängig",
      run: () => { state.plan[idx] = previous; savePlan(); refresh(); toast("Rückgängig gemacht"); }
    });
  }
  // Zwei Gerichte tauschen (Menü-Blatt «Tauschen mit» oder lange drücken + ziehen): Esser, Gäste, Zeit bleiben am Tag
  function swapDays(a, j) {
    const before = state.plan.slice();
    state.plan.splice(0, 7, ...app.CORE.swapDishes(state.plan, a, j));
    savePlan();
    refresh();
    toast(`${DAYS[a].slice(0, 2)} ↔ ${DAYS[j].slice(0, 2)} getauscht`, {
      label: "Rückgängig",
      run: () => { state.plan.splice(0, 7, ...before); savePlan(); refresh(); toast("Rückgängig gemacht"); }
    });
  }
  $("mswap").addEventListener("click", e => {
    const b = e.target.closest("[data-swap]");
    if (!b) return;
    const a = sheetDay;
    closeMenuSheet();
    swapDays(a, +b.dataset.swap);
  });

  // Plan verschieben (Review Joshua 25.11., nur diese Funktion): Gericht lange drücken = es hebt sich und wackelt
  // (wie Apps auf dem iPhone-Homescreen), auf einen anderen Tag ziehen und loslassen = die zwei Gerichte tauschen.
  // Loslassen daneben = nichts. Das Gericht wandert unverändert (swapDishes), sonst bleibt der Plan, wie er ist.
  (function dragSwap() {
    const HOLD = 450;
    let timer = null, start = null, from = -1, over = -1;
    const rows = () => [...$("days").children];
    const mark = () => rows().forEach((r, k) => { r.classList.toggle("lift", k === from); r.classList.toggle("over", k === over && k !== from); });
    function cancel() { clearTimeout(timer); timer = null; start = null; }
    function finish(drop) {
      const a = from, j = over;
      from = -1; over = -1;
      app.dragging = false;
      app.justDragged = true; // der Klick nach dem Loslassen öffnet kein Menü-Blatt
      setTimeout(() => { app.justDragged = false; }, 80);
      mark();
      if (drop && a >= 0 && j >= 0 && j !== a) swapDays(a, j);
    }
    $("days").addEventListener("pointerdown", e => {
      const dish = e.target.closest(".dish");
      if (!dish || e.button > 0 || state.plan.length !== 7) return;
      const row = dish.closest(".prow");
      start = { x: e.clientX, y: e.clientY, id: e.pointerId };
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        if (!start) return;
        from = +row.dataset.i;
        over = from;
        app.dragging = true;
        mark();
        if (navigator.vibrate) try { navigator.vibrate(15); } catch (err) { /* ohne Vibration */ }
      }, HOLD);
    });
    document.addEventListener("pointermove", e => {
      if (!start || e.pointerId !== start.id) return;
      if (!app.dragging) { if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) cancel(); return; } // Scrollen, kein Halten
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const r = el && el.closest("#days > .prow");
      const o = r ? +r.dataset.i : -1;
      if (o !== over) { over = o; mark(); }
    });
    const end = e => {
      if (!start || (e && e.pointerId !== start.id)) return;
      const was = app.dragging;
      cancel();
      if (was) finish(e && e.type === "pointerup");
    };
    document.addEventListener("pointerup", end);
    document.addEventListener("pointercancel", end);
    // Während des Ziehens nicht scrollen, kein Kontextmenü; der Klick nach dem Loslassen öffnet kein Menü-Blatt
    $("days").addEventListener("touchmove", e => { if (app.dragging) e.preventDefault(); }, { passive: false });
    $("days").addEventListener("contextmenu", e => { if (start || app.dragging) e.preventDefault(); });
    $("days").addEventListener("click", e => { if (app.justDragged) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  })();
  $("mseason").addEventListener("click", e => {
    const b = e.target.closest("[data-season]");
    if (!b) return;
    const idx = sheetDay;
    closeMenuSheet();
    setVeg(idx, b.dataset.season); // dazu / weg wie im Plan-Tag
  });
  $("msearch").addEventListener("input", sheetOptions);
  trackTaps($("mlist"), () => $("mlist").scrollTop);
  $("mlist").addEventListener("click", e => {
    const sec = e.target.closest("[data-sec]");
    if (sec) { const k = sec.dataset.sec; mClosed.has(k) ? mClosed.delete(k) : mClosed.add(k); return sheetOptions(); }
    const mo = e.target.closest("[data-more]");
    if (mo) { mMore.add(mo.dataset.more); return sheetOptions(); }
    const b = e.target.closest(".opt");
    if (!b) return;
    if (wasScroll(() => $("mlist").scrollTop)) return;
    pickFromSheet(b);
  });
  // Touch: schon beim Loslassen wählen. Ist das Suchfeld aktiv, schliesst der Browser beim Antippen zuerst die Tastatur
  // (blur) und der nachfolgende Klick ging ins Leere (Treffer nach der Suche liess sich nicht wählen). preventDefault
  // verhindert den doppelten Klick; Wischen (wasScroll) wählt nichts.
  $("mlist").addEventListener("touchend", e => {
    const b = e.target.closest(".opt");
    if (!b || e.changedTouches.length !== 1 || wasScroll(() => $("mlist").scrollTop)) return;
    e.preventDefault();
    pickFromSheet(b);
  }, { passive: false });
  $("mscrim").onclick = () => closeMenuSheet();
  $("msheetClose").onclick = () => closeMenuSheet();
  $("msheet").addEventListener("keydown", e => {
    const opts = [...$("mlist").querySelectorAll(".opt")];
    const at = opts.indexOf(document.activeElement);
    if (e.key === "Escape") { e.preventDefault(); closeMenuSheet(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); (opts[at + 1] || opts[0]).focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); if (at <= 0) $("msearch").focus(); else opts[at - 1].focus(); }
    else if (e.key === "Enter" && document.activeElement === $("msearch")) {
      e.preventDefault();
      if ($("msearch").value.trim() && opts[0]) pickFromSheet(opts[0]); else $("msearch").blur();
    }
  });
  $("msearch").addEventListener("focus", () => setTimeout(() => { fitKeyboard(); if ($("msearch").scrollIntoView) $("msearch").scrollIntoView({ block: "nearest" }); }, 250));
  $("msearch").addEventListener("blur", () => setTimeout(fitKeyboard, 250));


  // Bring!-Chip: ruhig «24 Artikel» · nach Sync hervorgehoben «24 für Bring!» · nach dem Füllen «✓ in Bring!»
  let chipState = "quiet";
  function setChip(stateName) {
    chipState = stateName;
    renderCta();
    if (stateName === "ready") {
      const c = $("syncBtn");
      c.classList.remove("bump");
      void c.offsetWidth;
      c.classList.add("bump");
    }
  }

  // Woche wechseln: Chip in der Abschnittszeile oder seitlich über die Tage wischen
  $("weekChip").onclick = () => setWeekView(!state.viewNext);
  (function weekSwipe() {
    let sx = null, sy = 0;
    let startRow = -1, slide = null; // slide = Zeile, die gerade am Finger hängt: { row, field, act, dx, armed }
    const GO = 88; // ab hier gilt es beim Loslassen
    const ICON = { cook: "M9 16.2l-3.5-3.5L4 14.2l5 5L20 8.2l-1.5-1.5z", undo: "M12.5 8c-2.6 0-5 1-6.9 2.6L2 7v9h9l-3.6-3.6A8 8 0 0 1 20.1 16l2.4-.8A10.5 10.5 0 0 0 12.5 8z", menu: "M7 7h11l-3-3 1.4-1.4L21.8 8l-5.4 5.4L15 12l3-3H7zm10 10H6l3 3-1.4 1.4L2.2 16l5.4-5.4L9 12l-3 3h11z" };
    const WORD = { cook: "Gekocht", undo: "Doch nicht", menu: "Wechseln" };
    // Was macht Wischen auf dieser Zeile? Heute oder offener Tag: rechts = gekocht, links nimmt es zurück;
    // aufgeklappt nach links = Menü wechseln (Issue #29). Sonst null = Woche wechseln
    const actionFor = dx => {
      const day = startRow >= 0 && state.plan[startRow];
      if (!day || day.empty) return null;
      if (dx > 0) return canStrike(startRow) && !day.cooked ? "cook" : null;
      if (canStrike(startRow) && day.cooked) return "undo";
      return startRow === openIdx ? "menu" : null;
    };
    function startSlide(dx) {
      const act = actionFor(dx);
      if (!act) return;
      const row = $("days").children[startRow];
      const field = document.createElement("div");
      field.className = `swfield ${act}`;
      field.setAttribute("aria-hidden", "true");
      field.innerHTML = `<span><svg viewBox="0 0 24 24"><path d="${ICON[act]}"/></svg>${WORD[act]}</span>`;
      row.appendChild(field);
      row.classList.add("sliding");
      slide = { row, field, act, dx: 0, armed: false };
    }
    function moveSlide(dx) {
      // nur in die angefangene Richtung; die Zeile bleibt am Finger, das Feld füllt die Lücke
      const way = slide.act === "cook" ? 1 : -1;
      const far = Math.max(0, dx * way);
      const armed = far > GO;
      slide.dx = way * Math.max(0, far - 14);
      slide.row.style.transform = `translateX(${slide.dx}px)`;
      slide.field.style.width = `${Math.abs(slide.dx)}px`;
      if (armed !== slide.armed) {
        slide.armed = armed;
        slide.field.classList.toggle("armed", armed);
        if (armed && navigator.vibrate) try { navigator.vibrate(12); } catch (err) { /* ohne Vibration */ }
      }
    }
    // Loslassen: die Zeile gleitet zurück, das Feld schliesst sich. Nach refresh() ist die Zeile neu, darum hier auf der aktuellen
    function endSlide() {
      const { field, dx, row: old } = slide;
      const row = $("days").children[startRow];
      slide = null;
      old.classList.remove("sliding");
      old.style.transform = "";
      field.remove();
      if (!row || !row.animate || !dx || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      row.appendChild(field);
      row.classList.add("sliding");
      const opt = { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" };
      field.animate([{ width: `${Math.abs(dx)}px` }, { width: "0px" }], opt);
      const done = () => { field.remove(); if (!slide || slide.row !== row) row.classList.remove("sliding"); };
      const back = row.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], opt);
      back.onfinish = back.oncancel = done;
    }
    const drop = () => { sx = null; app.swiping = false; if (slide) endSlide(); };
    $("days").addEventListener("touchstart", e => {
      if (slide) return drop(); // zweiter Finger
      const row = e.touches.length === 1 && e.target.closest && e.target.closest(".prow");
      startRow = row ? +row.dataset.i : -1;
      sx = (canViewNext() || startRow === openIdx || canStrike(startRow)) && e.touches.length === 1 ? e.touches[0].clientX : null;
      sy = sx === null ? 0 : e.touches[0].clientY;
    }, { passive: true });
    $("days").addEventListener("touchmove", e => {
      if (sx === null) return;
      if (e.touches.length !== 1 || app.zoomed() || app.dragging) return drop();
      const dx = e.touches[0].clientX - sx, dy = e.touches[0].clientY - sy;
      if (!slide && Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.5) startSlide(dx);
      if (!slide) return;
      app.swiping = true; // kein Herunterziehen, solange die Zeile am Finger hängt
      moveSlide(dx);
    }, { passive: true });
    $("days").addEventListener("touchcancel", drop, { passive: true });
    $("days").addEventListener("touchend", e => {
      if (sx === null) return;
      if (slide) {
        const { act, armed } = slide, idx = startRow;
        if (armed && act !== "menu") setCooked(idx, act === "cook");
        drop();
        if (armed && act === "menu") openMenuSheet(idx);
        return;
      }
      if (app.zoomed()) { sx = null; return; } // gezoomt = Ansicht verschieben, nicht Woche wechseln
      if (app.dragging || app.justDragged) { sx = null; return; }
      const t = e.changedTouches[0];
      const dx = t.clientX - sx, dy = t.clientY - sy;
      sx = null;
      if (Math.abs(dx) > 70 && Math.abs(dy) < 40 && !actionFor(dx) && canViewNext()) setWeekView(dx < 0);
    }, { passive: true });
  })();

  // Unsichtbarer Scrollbalken: Greifstreifen rechts, feiner Balken nur beim Scrollen/Ziehen
  (function scrollGrip() {
    const bar = $("sbar");
    const thumb = $("sthumb");
    let hideT = null;
    let dragging = false;
    let off = 0;
    function update(show) {
      const max = scroller.scrollHeight - scroller.clientHeight;
      bar.hidden = max < 4;
      if (max < 4) return;
      const h = bar.clientHeight;
      const tH = Math.max(36, h * scroller.clientHeight / scroller.scrollHeight);
      thumb.style.height = tH + "px";
      thumb.style.top = ((h - tH) * scroller.scrollTop / max) + "px";
      if (show) { bar.classList.add("on"); clearTimeout(hideT); hideT = setTimeout(() => bar.classList.remove("on"), 900); }
    }
    scroller.addEventListener("scroll", () => update(true), { passive: true });
    window.addEventListener("resize", () => update(false));
    if (window.ResizeObserver) new ResizeObserver(() => update(false)).observe(scroller);
    function move(e) {
      if (!dragging) return;
      const r = bar.getBoundingClientRect();
      const tH = thumb.offsetHeight;
      const max = scroller.scrollHeight - scroller.clientHeight;
      const y = Math.min(Math.max(e.clientY - r.top - off, 0), r.height - tH);
      scroller.scrollTop = max * y / Math.max(1, r.height - tH);
    }
    bar.addEventListener("pointerdown", e => {
      dragging = true;
      if (bar.setPointerCapture) bar.setPointerCapture(e.pointerId);
      bar.classList.add("drag", "on");
      const tr = thumb.getBoundingClientRect();
      off = e.clientY >= tr.top && e.clientY <= tr.bottom ? e.clientY - tr.top : thumb.offsetHeight / 2;
      move(e);
    });
    bar.addEventListener("pointermove", move);
    const end = () => { dragging = false; bar.classList.remove("drag"); update(true); };
    bar.addEventListener("pointerup", end);
    bar.addEventListener("pointercancel", end);
    update(false);
  })();

  // Woche wechseln auch neben den Tagen: Titel, Überschrift, freie Fläche darunter (Issue #90). Die Tage selbst: weekSwipe
  (function pageSwipe() {
    let x0 = null, y0 = 0;
    const start = e => {
      const free = !$("tab-plan").hidden && canViewNext() && e.touches.length === 1 && !e.target.closest("#days");
      x0 = free ? e.touches[0].clientX : null;
      y0 = free ? e.touches[0].clientY : 0;
    };
    const end = e => {
      if (x0 === null) return;
      const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
      x0 = null;
      if (app.zoomed() || app.dragging || document.querySelector("dialog[open]")) return;
      if (Math.abs(dx) > 70 && Math.abs(dy) < 40) setWeekView(dx < 0);
    };
    [scroller, $("appbar")].forEach(el => {
      el.addEventListener("touchstart", start, { passive: true });
      el.addEventListener("touchend", end, { passive: true });
      el.addEventListener("touchcancel", () => { x0 = null; }, { passive: true });
    });
  })();

  app.subscribe(renderHeader);
  Object.assign(app, { dayIngredients, openMenuSheet, renderHeader, renderSeasonHint, renderCta, toggleEater, planRandomWeek, setWeekView,
    importPlanFromHash, renderDays, scroller, fitDensity, countDish, setChip });
})();
