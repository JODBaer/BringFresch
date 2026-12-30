// Obsonare – WG-Menüplaner mit Schweizer Saisongemüse und Bring!-Übergabe.
// Läuft komplett im Browser; alle Daten liegen in localStorage (store.js), die reinen Regeln in core.js.
//
// Die App besteht aus klassischen Skripten (kein Bündler, kein Bau-Schritt), Reihenfolge wie in index.html:
//   app.js               Grundlage: Konstanten, Zustand (state, Woche), Speichern, Hilfsfunktionen, refresh()
//   app_plan.js          Plan-Ansicht (Tage, Menü-Blatt, Dichte, Woche wechseln, Plan teilen)
//   app_einkauf.js       Einkauf (Liste, Bring! füllen per Teilen/Kopieren)
//   app_vorrat.js        Grundvorrat (da oder leer) und Gegenüberstellung vor dem Senden
//   app_rezepte.js       Rezept-Formular (eigene, anpassen, löschen), Webseiten, Link-Import
//   app_wahl.js          Wochenwahl (Memory, Stimmen, Bilder)
//   app_sync.js          Abgleich mit dem WG-Server (Plan, nächste Woche, Vorrat, Einstellungen, Bring!)
//   app_einstellungen.js Einstellungen + Willkommen (Mitbewohner, Verbindung, Bring!-Liste, Kalender, Aktualisieren)
//   app_theme.js         Formen, Stil iPhone/Android, Farben, Hell/Dunkel
//   app_start.js         Navigation und Start
// Gemeinsamer Namensraum: window.BF_APP (hier «app»). Was app.js anbietet, holt jede Datei oben mit
// «const { … } = app;». Was aus einer anderen app_*.js kommt, heisst app.name (steht erst bereit, wenn alle Dateien
// geladen sind – beim Laden selbst nur Eigenes und app.js benutzen). Veränderliche Werte, die mehrere Dateien sehen
// (state.viewNext, state.curPlan, state.nextDoc, state.vote, state.sync …), stehen nur unter app.
(() => {
  "use strict";

  // Alte Seite aus dem Cache zusammen mit neuem app.js (core.js / store.js fehlen dann): einmal frisch laden statt abstürzen
  if (!window.BF_CORE || !window.BF_STORE) {
    try {
      if (!sessionStorage.getItem("bf-reload")) { sessionStorage.setItem("bf-reload", "1"); location.reload(); }
    } catch (e) { /* ohne Speicher: Seite von Hand neu laden */ }
    return;
  }
  const app = window.BF_APP = {};
  // Stempel einer eigenen Änderung: nie zweimal derselbe. Sonst gilt, was in derselben Millisekunde dazukommt wie ein Speichern, als schon gesendet
  let lastStamp = 0;
  app.stamp = () => (lastStamp = Math.max(Date.now(), lastStamp + 1));
  // Ebenso, wenn eine alte index.html nur app.js lädt und die app_*.js fehlen (app_start.js setzt app.started)
  window.addEventListener("load", () => {
    if (app.started) return;
    try {
      if (!sessionStorage.getItem("bf-reload")) { sessionStorage.setItem("bf-reload", "1"); location.reload(); }
    } catch (e) { /* ohne Speicher: Seite von Hand neu laden */ }
  });

  const DATA = window.OBSONARE_DATA || {};
  // Reine Regeln (auch vom WG-Server benutzt): core.js
  const CORE = window.BF_CORE;
  const { isoWeek, weekKey, plusWeek, portionsFor, formatAmount, formatCookAmount, cleanIngredient, hasWord, bringItemId, bringPayload } = CORE;
  const importer = window.recipeImporter;

  const DAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
  const MONTHS = DATA.months || ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
  const DEFAULT_SERVINGS = 4;
  const DEFAULT_BUFFER = 2;

  const DEFAULT_MEMBERS = [
    { id: "joshua", name: "Joshua", diet: "fleisch" },
    { id: "lukas", name: "Lukas", diet: "fleisch" },
    { id: "leonie", name: "Leonie", diet: "fleisch" },
    { id: "jo", name: "Jo", diet: "vegi" }
  ];

  // Adresse des Cloudflare Workers (nach dem ersten Deploy hier eintragen; in der App änderbar)
  const APP_VERSION = "1.5.2";
  // Spenden-Link (z.B. Wise «Pay me»-Link https://wise.com/pay/me/…); leer = Knopf ausgeblendet
  const DONATE_URL = "";
  const REPO_URL = "https://github.com/jodbaer/BringFresch";
  const TEST_URL = "https://bringfrisch-test.bringfrisch-worker.workers.dev"; // Test-Version (tools/build_stage.mjs)
  const LIVE_URL = "https://obsonare.pages.dev/";
  const DEFAULT_SYNC_URL = "https://bringfrisch.bringfrisch-worker.workers.dev";

  // Speicher auf dem Handy: alle Schlüssel, Lesen und Schreiben stehen in store.js
  const STORE = window.BF_STORE;
  const { load, save, remove, baseKey } = STORE;
  const {
    SYNC_KEY, PLAN_UPDATED_KEY, VORRAT_UPDATED_KEY, SETTINGS_UPDATED_KEY, PLAN_WEEK_KEY, DINNER_KEY, NEXT_KEY, SITES_KEY,
    VOTE_KEY, ME_KEY, WELCOME_KEY, TERMS_KEY, COUNTS_KEY, OS_KEY, THEME_KEY, MODE_KEY
  } = STORE.KEYS;
  const KEYS = { plan: STORE.KEYS.PLAN_KEY, members: STORE.KEYS.MEMBERS_KEY, staples: STORE.KEYS.STAPLES_KEY };

  // Migrationen (Altlasten, alte Wochenwahl): STORE.migrate(woche) in store.js, aufgerufen von app_start.js

  function loadMembers() {
    const saved = load(KEYS.members, null);
    const isOldPlaceholder = Array.isArray(saved) && saved.some(m => m.name === "Anna" || m.name === "Jonas");
    if (!Array.isArray(saved) || saved.length === 0 || isOldPlaceholder) return DEFAULT_MEMBERS.map(m => ({ ...m }));
    return saved;
  }

  const state = {
    members: loadMembers(),
    staples: load(KEYS.staples, null) || (DATA.pantry_staples || []).map(s => ({ ...s })),
    plan: [],
    shopping: [],
    bringItems: [],
    bringMine: [], // vom Bot gesetzt -> darf er wieder wegnehmen
    bringSpecs: {}, // name (klein) -> Mengenangabe auf Bring!
    sentSpecs: {}, // name (klein) -> was der Bot zuletzt gesendet hat
    sentInfo: {}, // name (klein) -> { name, spec, w: Woche, rows } – für welche Woche und welche Zeilen
    boughtWeeks: {}, // Woche -> in Bring! abgehakt (vom Worker, CORE.boughtOf)
    shopFilter: "toBuy",
    hof: { ref: null, km: 60, open: {} }, // Hofläden & Märkte: Standort nur im Speicher (nie gespeichert/gesendet), Umkreis, aufgeklappte Abschnitte
    catalogDay: 0,
    catalogMode: "day",
    // Geteilt zwischen den Dateien (früher lose unter app.*): eine Stelle für den ganzen Zustand
    viewNext: false, // zeigt gerade die nächste Woche
    curPlan: null, // Plan der laufenden Woche, solange die nächste angezeigt wird
    nextDoc: load(NEXT_KEY, null), // Plan der nächsten Woche { week, plan, updated }
    vote: null, // Wochenwahl der angezeigten Woche
    sync: null, // Verbindung zum WG-Server { url, pin, wg } (app_sync.js)
    mySites: [], // eigene Rezept-Webseiten (app_rezepte.js)
    planPushTimer: null, nextPushTimer: null, vorratTimer: null // wartende Uploads
  };

  // Abonnenten: subscribe(fn) meldet an (liefert die Abmeldung), notify() ruft alle; refresh() meldet nach dem Zeichnen
  const subscribers = [];
  function subscribe(fn) {
    subscribers.push(fn);
    return () => { const i = subscribers.indexOf(fn); if (i >= 0) subscribers.splice(i, 1); };
  }
  function notify() {
    subscribers.slice().forEach(fn => { try { fn(state); } catch (e) { console.error(e); } });
  }

  // Nächste Woche (ab Donnerstag): eigener Plan pro KW. state.plan ist immer die angezeigte Woche.
  const currentPlan = () => (state.viewNext ? state.curPlan : state.plan);
  const otherPlan = () => (state.viewNext ? state.curPlan : state.nextDoc && state.nextDoc.plan);

  const savePlan = () => {
    if (state.viewNext) {
      state.nextDoc = { week: nextWeekKey(), plan: state.plan, updated: app.stamp() };
      save(NEXT_KEY, state.nextDoc);
      app.scheduleNextPush();
      return;
    }
    save(KEYS.plan, state.plan);
    save(PLAN_UPDATED_KEY, app.stamp());
    app.schedulePlanPush();
  };
  // Die gerade nicht angezeigte Woche sichern (Person dazu oder weg, Rezept geändert: das gilt für beide Wochen)
  const saveOther = () => {
    if (state.viewNext && state.curPlan) {
      save(KEYS.plan, state.curPlan);
      save(PLAN_UPDATED_KEY, app.stamp());
      app.schedulePlanPush();
    } else if (!state.viewNext && state.nextDoc) {
      state.nextDoc.updated = app.stamp();
      save(NEXT_KEY, state.nextDoc);
      app.scheduleNextPush();
    }
  };
  const saveMembers = () => {
    save(KEYS.members, state.members);
    save(PLAN_UPDATED_KEY, app.stamp());
    app.schedulePlanPush();
  };
  // Grundvorrat gehört der ganzen WG: lokal speichern und (verbunden) an den Server schicken
  const saveStaples = () => {
    save(KEYS.staples, state.staples);
    save(VORRAT_UPDATED_KEY, app.stamp());
    let online = false;
    try { online = app.connected(); } catch (e) { /* beim Start noch nicht bereit */ }
    if (!online) return;
    clearTimeout(state.vorratTimer);
    state.vorratTimer = setTimeout(() => app.pushVorratNow().catch(e => app.setSyncStatus(e.message, false)), 800);
  };

  // ---------------------------------------------------------------------------
  // Hilfsfunktionen
  // ---------------------------------------------------------------------------
  const $ = id => document.getElementById(id);

  // Link zum Rezept: steht die Zubereitung in der App, liest man sie hier (#readDialog, app_einlesen.js), sonst Original-Seite,
  // sonst Google mit dem Titel (lieber suchen als falsch verlinken). Links prüfen: tests/links_live.mjs
  const hasSteps = r => !!(r && (r.is_custom || r.shared_from || !r.source_url) && String(r.instructions || "").trim());
  function recipeLinkLabel(r) {
    if (hasSteps(r)) return "Zum Rezept";
    if (!r.source_url) return "Auf Google suchen ↗";
    let h = "";
    try { h = new URL(r.source_url).hostname.replace(/^www\./, ""); } catch (e) { /* kein Link */ }
    const site = { "fooby.ch": "Fooby", "bettybossi.ch": "Betty Bossi", "migusto.migros.ch": "Migusto", "swissmilk.ch": "Swissmilk" }[h] || h;
    return `Rezept auf ${site} ↗`;
  }
  function recipeHref(r) {
    if (hasSteps(r)) return `#rezept=${encodeURIComponent(r.id)}`;
    if (r.source_url) return r.source_url;
    if (!r.title || r.empty || r.is_leftovers) return "";
    return CORE.recipeSearch(r.title); // ohne eigenen Link: Titel direkt bei Google suchen (Joshua 27.11.)
  }

  // Fleisch/Fisch in Titel oder Zutaten? (Zeilen mit Vegi-Ersatz wie «Vegi-Hack», «planted» zählen nicht)
  const MEAT_RE = /hackfleisch|ghackets|hackbraten|fleisch|poulet|hähnchen|huhn|chicken|rind(?!e)|schwein|kalb|lamm|speck|schinken|wurst|würst|cervelat|salami|lachs|fisch|forelle|thon|thun|kabeljau|crevette|garnele|saibling|steak|pancetta|chorizo|prosciutto|geschnetzelt|voressen|haxe|seeteufel|meeresfr|felchen|egli|zander|dorsch|scampi/i;
  const guessMeat = text => String(text).split("\n").filter(l => !/vegi|vegan|veget|planted|tofu|quorn|seitan/i.test(l)).some(l => MEAT_RE.test(l));

  function esc(str) {
    return String(str == null ? "" : str).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function currentMonth() {
    return new Date().getMonth() + 1;
  }

  function todayIndex() {
    return (new Date().getDay() + 6) % 7;
  }

  // Kürzel: erster Buchstabe, bei Kollision länger (Joshua=J, Lukas=L, Leonie=Le, Jo=Jo)
  function initialsMap() {
    const taken = new Set();
    const map = {};
    state.members.forEach(m => {
      const name = (m.name || "?").trim();
      let k = 1;
      let short = name.slice(0, k);
      while (taken.has(short.toLowerCase()) && k < name.length) {
        k++;
        short = name.slice(0, k);
      }
      taken.add(short.toLowerCase());
      map[m.id] = short;
    });
    return map;
  }

  let toastTimer = null;
  // Fenster geht zu: Hinweis darin wieder auf die Seite, damit er sichtbar bleibt
  document.addEventListener("close", e => { if (e.target && e.target.querySelectorAll) e.target.querySelectorAll(".toast").forEach(t => document.body.appendChild(t)); }, true);
  function toast(message, action) {
    document.querySelectorAll(".toast").forEach(t => t.remove());
    clearTimeout(toastTimer);
    const el = document.createElement("div");
    el.className = "toast";
    el.setAttribute("role", "status");
    el.textContent = message;
    (Array.isArray(action) ? action : action ? [action] : []).forEach((a, i) => { // eine Aktion oder mehrere
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = a.label;
      if (!i) btn.style.marginLeft = "auto";
      btn.onclick = () => { el.remove(); a.run(); };
      el.appendChild(btn);
    });
    // Offenes Fenster (Grundvorrat, Blatt …) liegt über der Seite: Hinweis dort hinein, sonst ist «Rückgängig» verdeckt
    const open = [...document.querySelectorAll("dialog[open]")].pop();
    (open || document.body).appendChild(el);
    toastTimer = setTimeout(() => el.remove(), action ? 6000 : 3200);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      return false;
    }
  }

  // ---------------------------------------------------------------------------
  // Rezepte & Wochenplan
  // ---------------------------------------------------------------------------
  // gleicher Bestand für alle WGs: Katalog + eigene + geteilte der anderen WGs (Stimmen bleiben pro WG)
  // Grundrezepte (Schritt 0 «Einfach & saisonal»): ein Rezept pro Grundrezept, Gemüse vom Monat als Add-on «Saison»
  const BASE_RECIPES = CORE.expandBases(DATA.bases, DATA.season_items, currentMonth());
  function allRecipesFull() {
    return [...BASE_RECIPES, ...(DATA.recipes || []),...(window.OBSONARE_IMPORTED || []), ...((importer && importer.customRecipes) || []), ...sharedRecipes()];
  }
  // Für Listen, Suche, Wochenwahl: ohne Doppelte (gleicher Link = ein Rezept, CORE.uniqueRecipes). Nach ID suchen: recipeById (volle Liste).
  function allRecipes() {
    return CORE.uniqueRecipes(allRecipesFull());
  }
  // Rezept mit diesem Link schon da (Katalog, eigene, geteilte)? → das bestehende verwenden statt eine Kopie anzulegen
  const recipeByLink = url => (url ? allRecipes().find(r => CORE.sameLink(r.source_url, url)) : null);
  if (importer && importer.dedupe) importer.dedupe(); // alte Doppelte auf diesem Handy aufräumen
  // Beliebtheit: Stimmen der Wochenwahl dieser WG (vom WG-Server); ohne Server: wie oft auf diesem Handy gewählt
  function popularCounts() {
    const wg = CORE.popularity((load(STORE.KEYS.POPULAR_KEY, null) || {}).weeks);
    return Object.keys(wg).length ? wg : (load(COUNTS_KEY, null) || {});
  }
  function sharedRecipes() {
    const list = load(STORE.KEYS.SHARED_RECIPES_KEY, []);
    return Array.isArray(list) ? list : [];
  }

  // Gemeinsamer Nenner der Anwesenden: vegan > vegi > fleisch
  const effectiveDiet = eaterIds => CORE.effectiveDiet(eaterIds, state.members);

  const { fitsDiet } = CORE;

  const inSeason = (recipe, month = currentMonth()) => CORE.inSeason(recipe, month);

  // Zufallsrezept passend zur Diät, saisonal bevorzugt, möglichst ohne Wiederholung
  const pickRecipe = (diet, excludeIds = []) => CORE.pickRecipe(allRecipes(), diet, excludeIds, currentMonth());

  function makeDay(recipe, dayIdx, previous) {
    const prev = previous || {};
    // Grundrezept: mit dem Gemüse vom Monat (oder dem schon gewählten, wenn dasselbe Rezept bleibt)
    if (recipe && recipe.addons) recipe = CORE.withSeason(recipe, prev.base_id === recipe.base_id ? prev.season_key : null, currentMonth());
    return {
      ...recipe,
      day: DAYS[dayIdx],
      eaters: prev.eaters ? [...prev.eaters] : state.members.map(m => m.id),
      leftover_buffer: prev.leftover_buffer !== undefined ? prev.leftover_buffer : DEFAULT_BUFFER,
      extra_guests: prev.extra_guests || 0,
      ...(prev.time ? { time: prev.time, time_by: prev.time_by } : {}) // die Znacht-Zeit gehört zum Tag, nicht zum Gericht
    };
  }

  function generateWeek() {
    const allIds = state.members.map(m => m.id);
    const diet = effectiveDiet(allIds);
    const used = [];
    return DAYS.map((_, idx) => {
      const recipe = pickRecipe(diet, used);
      used.push(recipe.id);
      return makeDay(recipe, idx, null);
    });
  }

  // Esser-IDs bereinigen (z.B. nach Mitbewohner-Wechsel) und Standardwerte setzen
  function normalizePlan() {
    state.plan = normalizeWeek(state.plan);
  }
  function normalizeWeek(plan) {
    const ids = new Set(state.members.map(m => m.id));
    if (!Array.isArray(plan) || plan.length !== 7 || plan.some(d => !d || !d.title)) {
      plan = generateWeek().map(d => ({ ...d, auto: true })); // von selbst gefüllt: im Plan steht «Vorschlag»
    }
    plan.forEach((day, idx) => {
      day.day = DAYS[idx];
      const before = Array.isArray(day.eaters) ? day.eaters : null;
      const valid = before ? before.filter(id => ids.has(id)) : null;
      day.eaters = !before || (valid.length === 0 && before.length > 0) ? [...ids] : valid;
      if (day.leftover_buffer === undefined) day.leftover_buffer = DEFAULT_BUFFER;
      if (!day.extra_guests) day.extra_guests = 0;
      // Rezeptdaten aus der aktuellen Datenbank nachziehen (Korrekturen an Zutaten wirken auch auf gespeicherte Pläne)
      let fresh = day.id != null && allRecipesFull().find(r => String(r.id) === String(day.id));
      // Grundrezept: mit dem Gemüse des Tages; alte Ids «b-hoernli-lauch» (Schritt 0) werden zu «b-hoernli» + Lauch
      const old = !fresh && CORE.legacyBaseId(day.id);
      if (old) fresh = BASE_RECIPES.find(r => r.id === old.id);
      if (fresh && fresh.addons) fresh = CORE.withSeason(fresh, old ? old.key : day.season_key, currentMonth());
      if (fresh) {
        const { eaters, leftover_buffer, extra_guests, time, time_by, auto, cooked } = day;
        plan[idx] = { ...fresh, day: DAYS[idx], eaters, leftover_buffer, extra_guests, ...(time ? { time, time_by } : {}), ...(auto ? { auto } : {}), ...(cooked ? { cooked } : {}) };
      }
    });
    return plan;
  }

  // ---------------------------------------------------------------------------
  // Einkaufsliste: die Regeln (Mengen, Namen, Bring!-Katalog, Grundvorrat) stehen in core.js
  // ---------------------------------------------------------------------------
  function computeShopping() {
    const week = shownWeek();
    state.shopping = CORE.shoppingList({ ...state, week, bought: CORE.boughtOf(state.boughtWeeks, week) });
  }

  const toBuyItems = () => state.shopping.filter(it => !it.isStaple && !it.isOnBring && !it.isBought);

  // Ernährung (Beschriftung für Mitbewohner, Katalog, Wochenwahl)
  const DIET_LABEL = { fleisch: "Fleisch", vegi: "Vegi", vegan: "Vegan" };

  // Alles neu berechnen und zeichnen
  function refresh() {
    computeShopping();
    app.renderDays();
    app.renderShop();
    notify();
  }

  // alte Ids der Gemüse-Karten («b-hoernli-lauch», Schritt 0) bleiben lesbar: Grundrezept mit diesem Gemüse, alte Id
  const recipeById = id => {
    const r = allRecipesFull().find(x => String(x.id) === String(id));
    if (r) return r;
    const old = CORE.legacyBaseId(id), base = old && BASE_RECIPES.find(x => x.id === old.id);
    return base ? { ...CORE.withSeason(base, old.key, currentMonth()), id: String(id) } : undefined;
  };
  const { dietGroup } = CORE;

  const nextWeekKey = () => weekKey(plusWeek());
  const canPlanNext = () => todayIndex() >= 3; // ab Donnerstag: die Wochenwahl gilt der nächsten Woche
  const canViewNext = () => todayIndex() >= 1; // ab Dienstag: nächste Woche ansehen und planen (Chip, Wischen; Issue #54)
  const shownWeek = () => (state.viewNext ? nextWeekKey() : weekKey());

  // Noch nicht geplanter Tag der nächsten Woche: kauft nichts, Gericht antippen = wählen
  function emptyDay(idx) {
    return { id: null, title: "noch offen", empty: true, day: DAYS[idx], ingredients: [], eaters: state.members.map(m => m.id), leftover_buffer: DEFAULT_BUFFER, extra_guests: 0 };
  }
  // Mit zwei Fingern hineingezoomt? Dann ist Schieben = Ansicht verschieben, keine Geste (Reiter, Woche, Herunterziehen, Blatt zu).
  // App-Prüfung 10.12.: sonst wechselte gezoomtes Schieben den Reiter oder die Woche («ins Nirgendwo»).
  const zoomed = () => { const vv = window.visualViewport; return !!vv && vv.scale > 1.05; };
  if (window.visualViewport) window.visualViewport.addEventListener("resize", () => document.documentElement.classList.toggle("zoomed", zoomed()));
  const isOpenWeek = plan => !Array.isArray(plan) || plan.every(d => d && d.empty);
  function nextPlan() {
    if (state.nextDoc && state.nextDoc.week === nextWeekKey() && Array.isArray(state.nextDoc.plan) && state.nextDoc.plan.length === 7) return normalizeWeek(state.nextDoc.plan);
    return DAYS.map((_, i) => emptyDay(i));
  }
  // Neue Woche ohne Plan (Issue #96): alle Tage offen, wer an welchem Tag isst und die Reste bleiben. Der alte Plan wird nur auf
  // diesem Handy gemerkt («Letzte Woche übernehmen»). Jedes Handy macht aus dem gleichen alten Plan die gleiche leere Woche.
  function openWeekFrom(plan, week) {
    const last = load(STORE.KEYS.LAST_PLAN_KEY, null);
    if (!isOpenWeek(plan) && (!last || last.week <= week)) save(STORE.KEYS.LAST_PLAN_KEY, { week, plan });
    return DAYS.map((_, i) => {
      const d = (plan || [])[i] || {};
      return { ...emptyDay(i), ...(Array.isArray(d.eaters) ? { eaters: d.eaters } : {}), ...(d.leftover_buffer != null ? { leftover_buffer: d.leftover_buffer } : {}) };
    });
  }
  function setCurrentPlan(plan) {
    if (state.viewNext) state.curPlan = plan;
    else state.plan = plan;
    save(KEYS.plan, plan);
  }

  // Nährwerte als Randnotiz (CORE.nutritionFor): für «Ich bin» gerechnet (eigene Ernährung + Extra-Fleisch/-Käse),
  // ohne «Ich bin» nur die Rezeptportion. me.goal = worauf diese Person achtet («kcal», «protein», beides oder nichts; CORE.goalsOf).
  function meMember() {
    const id = load(ME_KEY, null);
    return state.members.find(m => m.id === id) || null;
  }
  function nutritionOf(r) {
    const me = meMember();
    const n = CORE.nutritionFor(r, me ? me.diet : undefined);
    if (!n) return null;
    const goal = (me && me.goal) || "";
    return { ...n, goal, goals: CORE.goalsOf(me), tag: CORE.nutritionTag(n, goal), mine: !!me };
  }
  // «≈ 640 kcal · 32 g Protein · proteinreich» – Teil, auf den ich achte, fett
  function nutritionHTML(r) {
    const n = nutritionOf(r);
    if (!n) return "";
    const k = `${n.src === "seite" ? "" : "≈ "}${n.kcal} kcal`, p = `${n.protein} g Protein`;
    const tags = n.tag ? n.tag.split(" · ").map(t => ` · <span class="ntag${/wenig|reichhaltig/.test(t) ? " warn" : ""}">${t}</span>`).join("") : "";
    return `${n.goals.includes("kcal") ? `<b>${k}</b>` : k} · ${n.goals.includes("protein") ? `<b>${p}</b>` : p}${tags}`;
  }

  // «Zurück» auf Android schliesst ein eigenes Blatt (kein <dialog>, die schliesst Chrome selbst) statt die App (Issue #76).
  // Beim Öffnen aufrufen, die zurückgegebene Funktion beim Schliessen. Ohne CloseWatcher (iPhone, Firefox) passiert nichts.
  function onBack(close) {
    if (!window.CloseWatcher) return () => {};
    const w = new window.CloseWatcher();
    w.onclose = () => close();
    return () => w.destroy();
  }

  // Aufklappen ohne <details> (ging auf dem iPhone nicht auf: Issue #36, App-Prüfung 6): Knopf class="fold", der Inhalt steht
  // gleich dahinter (hidden). data-fold="<name>" merkt sich offen/zu, damit es nach dem Neuzeichnen offen bleibt (foldOpen).
  const folds = new Set();
  const foldOpen = key => folds.has(key);
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("button.fold");
    if (!b) return;
    const on = b.getAttribute("aria-expanded") !== "true";
    b.setAttribute("aria-expanded", String(on));
    if (b.nextElementSibling) b.nextElementSibling.hidden = !on;
    if (b.dataset.fold) { if (on) folds.add(b.dataset.fold); else folds.delete(b.dataset.fold); }
  });

  Object.assign(app, { onBack, zoomed, foldOpen, meMember, nutritionOf, nutritionHTML, emptyDay, DATA, CORE, isoWeek, weekKey, plusWeek, portionsFor, formatAmount, formatCookAmount, cleanIngredient, hasWord,
    bringItemId, bringPayload, importer, DAYS, MONTHS, DEFAULT_SERVINGS, DEFAULT_MEMBERS, APP_VERSION, DONATE_URL,
    REPO_URL, TEST_URL, LIVE_URL, DEFAULT_SYNC_URL, STORE, load, save, remove, baseKey, SYNC_KEY, PLAN_UPDATED_KEY,
    VORRAT_UPDATED_KEY, SETTINGS_UPDATED_KEY, PLAN_WEEK_KEY, DINNER_KEY, NEXT_KEY, SITES_KEY, VOTE_KEY, ME_KEY,
    WELCOME_KEY, TERMS_KEY, COUNTS_KEY, OS_KEY, THEME_KEY, MODE_KEY, KEYS, state, currentPlan, otherPlan, savePlan, saveOther,
    saveMembers, saveStaples, $, recipeLinkLabel, recipeHref, hasSteps, guessMeat, esc, currentMonth, todayIndex, initialsMap,
    toast, copyText, allRecipes, allRecipesFull, recipeByLink, popularCounts, effectiveDiet, fitsDiet, inSeason, makeDay, generateWeek, normalizePlan,
    normalizeWeek, subscribe, notify, toBuyItems, DIET_LABEL, refresh, recipeById, dietGroup, nextWeekKey, canPlanNext, canViewNext,
    shownWeek, isOpenWeek, openWeekFrom, nextPlan, setCurrentPlan });
})();
