// Obsonare – Einstellungen + Willkommen: Mitbewohner, Anwesenheit, «Du bist», Verbindung (WG + PIN),
// erster Start, Bring!-Liste, Znacht-Zeit, Kalender-Abo, Aktualisieren.
// Teil der App (Aufbau und Namensraum BF_APP: siehe Kopf von app.js).
(() => {
  "use strict";
  const app = window.BF_APP;
  if (!app) return;
  const { portionsFor, DAYS, APP_VERSION, DONATE_URL, TEST_URL, LIVE_URL, DEFAULT_SYNC_URL, load, save, SYNC_KEY,
    PLAN_UPDATED_KEY, SETTINGS_UPDATED_KEY, DINNER_KEY, ME_KEY, WELCOME_KEY, TERMS_KEY, state, otherPlan, savePlan,
    saveMembers, $, esc, initialsMap, toast, copyText, DIET_LABEL, refresh, shownWeek } = app;

  // ---------------------------------------------------------------------------
  // Rendering: WG
  // ---------------------------------------------------------------------------
  // Pro Person Knöpfe (Joshua 23.11., statt einer Auswahl mit 9 Möglichkeiten): Ernährung = eins von Fleisch/Vegi/Vegan,
  // Ziel = proteinreich und/oder leicht (antippen = an/aus, CORE.toggleGoal)
  const DIETS = [["fleisch", "Fleisch"], ["vegi", "Vegi"], ["vegan", "Vegan"]];
  const setDiet = (m, value) => { m.diet = DIETS.some(([v]) => v === value) ? value : "fleisch"; return m; };
  // Mitbewohner kompakt (Review Joshua 25.11.): eine Zeile pro Person, Bubbles mit Piktogrammen (antippen = an/aus),
  // Namen antippen = umbenennen oder entfernen
  const ICON = { fleisch: "🥩", vegi: "🥦", vegan: "🌱", protein: "💪", kcal: "🪶" };
  const chip = (attr, id, val, label, on, name) =>
    `<button type="button" class="mchip" ${attr}="${esc(id)}" data-val="${val}" aria-pressed="${on}" aria-label="${esc(name)}: ${label}" title="${label}">${ICON[val] || label}</button>`;
  let editingMember = null, removeArmed = null;
  // Lieblings-KI (pro Handy, Review Joshua 25.11.): für «Foto mit KI» (app_einlesen.js)
  const AI_KEY = window.BF_STORE.KEYS.AI_KEY;
  const AIS = [["chatgpt", "ChatGPT"], ["claude", "Claude"], ["gemini", "Gemini"], ["andere", "andere"]];
  function renderAi() {
    const cur = load(AI_KEY, "chatgpt");
    $("aiPick").innerHTML = AIS.map(([v, l]) => `<button type="button" class="mchip" data-ai="${v}" aria-pressed="${v === cur}">${l}</button>`).join("");
  }
  $("aiPick").addEventListener("click", e => {
    const b = e.target.closest("[data-ai]");
    if (!b) return;
    save(AI_KEY, b.dataset.ai);
    renderAi();
    toast(`Lieblings-KI: ${b.textContent} ✓`);
  });
  renderAi();
  app.renderAi = renderAi;

  function renderMembers() {
    if ($("meSelect")) {
      const me = load(ME_KEY, null);
      const cur = state.members.some(m => m.id === me) ? me : "";
      $("meSelect").innerHTML = (cur ? "" : `<option value="" selected>– wählen –</option>`) + state.members.map(m => `<option value="${esc(m.id)}"${m.id === cur ? " selected" : ""}>${esc(m.name)}</option>`).join("");
    }
    const short = initialsMap();
    $("members").innerHTML = state.members.map(m => `
      <div class="member">
        <span class="mav" aria-hidden="true">${esc(short[m.id] || m.name.slice(0, 2))}</span>
        <button class="mname" type="button" data-edit="${esc(m.id)}" aria-expanded="${editingMember === m.id}" aria-label="${esc(m.name)} umbenennen oder entfernen">${esc(m.name)}</button>
        <span class="mchips">
          <span class="mgroup" role="group" aria-label="Ernährung von ${esc(m.name)}">${DIETS.map(([v, l]) => chip("data-diet", m.id, v, l, (m.diet || "fleisch") === v, m.name)).join("")}</span>
          <span class="msep" aria-hidden="true"></span>
          <span class="mgroup" role="group" aria-label="Ziel von ${esc(m.name)}">${Object.entries(app.CORE.GOAL_WORD).map(([g, w]) => chip("data-goal", m.id, g, w[0].toUpperCase() + w.slice(1), app.CORE.goalsOf(m).includes(g), m.name)).join("")}</span>
        </span>
        ${editingMember === m.id ? `<form class="medit" data-rename="${esc(m.id)}">
          <input type="text" value="${esc(m.name)}" aria-label="Name von ${esc(m.name)}" maxlength="40" required>
          <button class="btn dark" type="submit">Speichern</button>
          <button class="btn" type="button" data-remove="${esc(m.id)}">${removeArmed === m.id ? "Entfernen?" : "Entfernen"}</button>
        </form>` : ""}
      </div>`).join("");
    $("memberLegend").textContent = "🥩 Fleisch · 🥦 Vegi · 🌱 Vegan · 💪 proteinreich · 🪶 leicht";
    $("inviteRow").hidden = !app.connected();
  }

  function renderAttendance() {
    const short = initialsMap();
    const head = `<tr><th></th>${DAYS.map(d => `<th>${d.slice(0, 2)}</th>`).join("")}</tr>`;
    const rows = state.members.map(m => `<tr><td>${esc(m.name)}</td>${state.plan.map((day, idx) => {
      const on = day.eaters.includes(m.id);
      return `<td><button type="button" class="att${on ? "" : " off"}" data-day="${idx}" data-member="${esc(m.id)}" aria-pressed="${on}" aria-label="${esc(m.name)} am ${DAYS[idx]}">${esc(short[m.id])}</button></td>`;
    }).join("")}</tr>`).join("");
    // Gäste an allen 7 Tagen eintragbar (Issue #42), zählen immer mit (Zahl rechts + Einkauf, CORE.guestsOf)
    const guests = `<tr><td>Gäste</td>${state.plan.map((day, idx) =>
      `<td><button type="button" class="att guest" data-guests="${idx}" aria-label="Gäste am ${DAYS[idx]}: ${day.extra_guests || 0}">${day.extra_guests || 0}</button></td>`).join("")}</tr>`;
    const totals = `<tr><td class="muted">Portionen</td>${state.plan.map(day => `<td class="muted">${portionsFor(day)}</td>`).join("")}</tr>`;
    $("attendance").innerHTML = head + rows + guests + totals;
  }
  // «Du bist» in den Einstellungen (pro Handy)
  $("meSelect").onchange = () => {
    if (!$("meSelect").value) return;
    save(ME_KEY, $("meSelect").value);
    renderMembers();
    app.renderDays();
    const m = state.members.find(x => x.id === $("meSelect").value);
    toast(`Du bist ${m ? m.name : ""} ✓`);
    if (app.pushSendPrefs) app.pushSendPrefs().catch(() => {}); // Benachrichtigungen gelten für die neue Person
  };

  // ---------------------------------------------------------------------------
  // WG: Mitbewohner, Anwesenheit, Plan teilen
  // ---------------------------------------------------------------------------
  // Ernährung / Ziel antippen – gemeinsam für die WG
  $("members").addEventListener("click", e => {
    const c = e.target.closest("[data-diet], [data-goal]");
    if (!c) return;
    const m = state.members.find(x => x.id === (c.dataset.diet || c.dataset.goal));
    if (!m) return;
    if (c.dataset.diet) setDiet(m, c.dataset.val); else app.CORE.toggleGoal(m, c.dataset.val);
    saveMembers();
    app.settingsChanged();
    renderMembers();
    refresh();
  });

  // Namen antippen = Bearbeiten auf/zu; Speichern = umbenennen (gemeinsam für die WG)
  $("members").addEventListener("click", e => {
    const b = e.target.closest("[data-edit]");
    if (!b) return;
    editingMember = editingMember === b.dataset.edit ? null : b.dataset.edit;
    removeArmed = null;
    renderMembers();
  });
  $("members").addEventListener("submit", e => {
    const f = e.target.closest("[data-rename]");
    if (!f) return;
    e.preventDefault();
    const m = state.members.find(x => x.id === f.dataset.rename);
    const name = f.querySelector("input").value.trim();
    editingMember = null;
    if (m && name && name !== m.name) {
      m.name = name;
      saveMembers();
      app.settingsChanged();
    }
    renderMembers();
    refresh();
  });

  $("members").addEventListener("click", e => {
    const b = e.target.closest("[data-remove]");
    if (!b) return;
    if (state.members.length <= 1) return toast("Mindestens eine Person braucht es");
    if (removeArmed !== b.dataset.remove) { // Nachfrage, bleibt auch beim Neuzeichnen stehen
      removeArmed = b.dataset.remove;
      b.textContent = "Entfernen?";
      return;
    }
    const id = b.dataset.remove;
    editingMember = null;
    removeArmed = null;
    state.members = state.members.filter(m => m.id !== id);
    [state.plan, otherPlan()].filter(Boolean).forEach(p => p.forEach(d => { d.eaters = d.eaters.filter(x => x !== id); }));
    saveMembers();
    app.settingsChanged();
    savePlan();
    renderMembers();
    refresh();
  });

  $("addMemberForm").addEventListener("submit", e => {
    e.preventDefault();
    const name = $("newMemberName").value.trim();
    if (!name) return;
    const id = name.toLowerCase().replace(/[^a-z0-9äöü]+/g, "-") + "-" + Date.now().toString(36);
    state.members.push(setDiet({ id, name }, $("newMemberDiet").value));
    [state.plan, otherPlan()].filter(Boolean).forEach(p => p.forEach(d => d.eaters.push(id)));
    saveMembers();
    app.settingsChanged();
    savePlan();
    $("newMemberName").value = "";
    renderMembers();
    refresh();
  });

  $("attendance").addEventListener("click", e => {
    const att = e.target.closest("[data-member]");
    if (att) return app.toggleEater(+att.dataset.day, att.dataset.member);
    const g = e.target.closest("[data-guests]");
    if (g) {
      const day = state.plan[+g.dataset.guests];
      day.extra_guests = ((day.extra_guests || 0) + 1) % 5;
      savePlan();
      refresh();
    }
  });

  function renderSyncSettings() {
    $("syncPin").value = state.sync.pin || "";
    $("syncWg").value = state.sync.wg || "";
    $("dinnerTime").value = load(DINNER_KEY, "18:30");
    $("marketsMapUrl").value = load(app.STORE.KEYS.MAPS_URL_KEY, "");
    app.setSyncStatus(app.connected() ? "Verbinde …" : "Nicht verbunden – bis dahin Bring! über Teilen/Kopieren", false);
    connLabel();
    if (app.connected()) loadBringLists(); else openMore(true);
  }

  // «Mehr» als Knopf, der den Bereich auf- und zuklappt (Issue #36: <details> ging auf dem iPhone nicht auf)
  function openMore(on) {
    $("setMore").hidden = !on;
    $("setMoreBtn").setAttribute("aria-expanded", String(on));
  }
  $("setMoreBtn").onclick = () => {
    const on = $("setMore").hidden;
    openMore(on);
    if (on) requestAnimationFrame(() => $("setMoreBtn").scrollIntoView({ block: "start", behavior: "smooth" })); // man sieht gleich, was aufging
  };
  // Oben neben der Bring!-Liste: verbunden = «Abgleichen», sonst «Verbinden» (springt zum WG-PIN)
  function connLabel() {
    $("syncNowBtn").textContent = app.connected() ? "Abgleichen" : "Verbinden";
    const name = $("bringListName");
    if (!app.connected()) name.textContent = "Noch nicht verbunden";
    else if (name.textContent === "Noch nicht verbunden") name.textContent = "…"; // bis die Liste vom Server da ist
  }

  $("syncForm").addEventListener("submit", async e => {
    e.preventDefault();
    const wgName = $("syncWg").value.trim();
    if (wgName !== (state.sync.wg || "")) app.forgetWgStand();
    state.sync = { url: state.sync.url || DEFAULT_SYNC_URL, pin: $("syncPin").value.trim(), wg: wgName };
    save(SYNC_KEY, state.sync);
    connLabel();
    if (!app.connected()) return app.setSyncStatus("WG-PIN eingeben", false);
    app.setSyncStatus("Verbinde …", false);
    await app.pullShared();
    if ($("syncStatus").textContent.startsWith("Verbunden")) {
      save(PLAN_UPDATED_KEY, Math.max(load(PLAN_UPDATED_KEY, 0), 1));
      app.schedulePlanPush();
      loadBringLists();
      app.api("/wg").then(i => toast(`Verbunden mit ${i.name ? i.name.charAt(0).toUpperCase() + i.name.slice(1) : "der WG"} ✓`)).catch(() => toast("Verbunden ✓"));
    } else toast(`✗ ${$("syncStatus").textContent || "Nicht verbunden"}`);
  });

  // ---------------------------------------------------------------------------
  // Erster Start: WG-Name + PIN, dann «Wer bist du?». Wer schon verbunden ist, sieht das nie.
  // ---------------------------------------------------------------------------
  const TERMS_VERSION = "2026-12";
  function openWelcome() {
    $("welcomeJoin").hidden = false;
    ["welcomeWho", "welcomeBring", "welcomeDone"].forEach(id => { $(id).hidden = true; });
    $("welcomeDots").innerHTML = "";
    $("welcomeWg").value = state.sync.wg || "";
    $("welcomeStatus").textContent = "";
    $("welcomeDialog").showModal();
  }
  // pop: Wochenwahl-Pop-up danach (nicht nach «Fertig», dort steht der nächste Schritt schon)
  function closeWelcome() {
    save(WELCOME_KEY, true);
    $("welcomeDialog").close();
    renderSyncSettings();
    renderMembers();
    refresh();
    app.markWahl();
    if (app.connected()) app.pullShared(); // Stand der WG holen (setzt auch «Verbunden ✓»)
  }
  $("welcomeJoin").addEventListener("submit", async e => {
    e.preventDefault();
    const wg = $("welcomeWg").value.trim(), pin = $("welcomePin").value.trim();
    if (!wg || !pin) return ($("welcomeStatus").textContent = "Bitte WG-Name und PIN eingeben");
    await connectWelcome(wg, pin);
  });
  // Verbinden (Formular oder Einladungslink, app_einladen.js): bei Erfolg weiter zu «Wer bist du?»
  async function connectWelcome(wg, pin) {
    const status = $("welcomeStatus");
    const before = state.sync;
    state.sync = { url: state.sync.url || DEFAULT_SYNC_URL, pin, wg };
    status.textContent = "Verbinde …";
    const btn = $("welcomeJoin").querySelector('button[type="submit"]');
    btn.disabled = true;
    btn.textContent = "Verbinde …";
    const done = () => { btn.disabled = false; btn.textContent = "Verbinden"; };
    let remote;
    try {
      const info = await app.api("/wg");
      remote = await app.api("/settings");
      const name = info.name ? info.name.charAt(0).toUpperCase() + info.name.slice(1) : wg;
      status.textContent = `Verbunden mit ${name} ✓`;
      $("welcomeOk").textContent = `✓ Verbunden mit ${name}`;
    } catch (err) {
      state.sync = before;
      done();
      status.textContent = /Failed to fetch|NetworkError|Load failed/.test(err.message) ? "Keine Verbindung zum WG-Server – Internet?" : `✗ ${err.message} – nochmals versuchen`;
      return;
    }
    done();
    if ((before.wg || "") !== wg) app.forgetWgStand();
    save(SYNC_KEY, state.sync);
    save(TERMS_KEY, { version: TERMS_VERSION, at: Date.now() });
    const fresh = !(remote && remote.settings && Array.isArray(remote.settings.members) && remote.settings.members.length);
    if (!fresh) {
      app.applySettings(remote.settings);
      save(SETTINGS_UPDATED_KEY, remote.updated);
      app.setBase("settings", remote.updated, Object.entries(app.wgSettings()));
    }
    welcomeFresh = fresh;
    renderWelcomeWho();
    app.showWelcomeStep("who");
  }
  let welcomeFresh = false, trial = false;
  // «Wer bist du?» = Kacheln mit den Namen der WG (ein Tipp), «Ich bin neu» = Name + Vegi/Fleisch
  function renderWelcomeWho() {
    trial = false;
    $("welcomeNameL").textContent = "Nicht dabei? Dein Name";
    $("welcomeName").placeholder = "";
    const name = (state.sync.wg || "").replace(/^./, c => c.toUpperCase());
    $("welcomeWhoTitle").textContent = name ? `Willkommen in der WG «${name}»` : "Willkommen in eurer WG";
    $("welcomeWhoText").textContent = welcomeFresh
      ? "Eure WG ist noch leer – trag dich als Erste:r ein. Die anderen kommen dazu, wenn sie sich verbinden."
      : "Wer bist du? Antippen.";
    const short = initialsMap();
    $("welcomeMembers").innerHTML = welcomeFresh ? "" : state.members.map(m => `<button class="wtile" type="button" data-me="${esc(m.id)}"><span class="mav" aria-hidden="true">${esc(short[m.id] || m.name.slice(0, 2))}</span><b>${esc(m.name)}</b><small>${esc(DIET_LABEL[m.diet || "fleisch"] || "")}</small></button>`).join("")
      + `<button class="wtile new" type="button" id="welcomeNewBtn"><span class="mav" aria-hidden="true">+</span><b>Ich bin neu</b><small>Name + Vegi/Fleisch</small></button>`;
    $("welcomeAdd").hidden = !welcomeFresh;
  }
  $("welcomeMembers").addEventListener("click", e => {
    if (e.target.closest("#welcomeNewBtn")) { $("welcomeAdd").hidden = false; $("welcomeName").focus(); return; }
    const b = e.target.closest("[data-me]");
    if (!b) return;
    save(ME_KEY, b.dataset.me);
    app.afterWho();
    app.pullShared();
  });
  $("welcomeAdd").addEventListener("submit", async e => {
    e.preventDefault();
    const name = $("welcomeName").value.trim() || (trial ? "Du" : "");
    if (!name) return $("welcomeName").focus();
    const id = name.toLowerCase().replace(/[^a-z0-9äöü]+/g, "-") + "-" + Date.now().toString(36);
    const me = setDiet({ id, name }, $("welcomeDiet").value);
    // neue WG: nur ich (die Beispiel-WG fällt weg); bestehende WG: ich komme dazu
    const alone = welcomeFresh || trial;
    const members = alone ? [me] : [...state.members, me];
    app.applySettings({ members });
    if (alone) [state.plan, otherPlan()].filter(Boolean).forEach(p => p.forEach(d => { d.eaters = d.empty ? [] : [id]; }));
    save(ME_KEY, id);
    saveMembers();
    if (trial) { // nur dieses Handy: gilt nie als neuerer Stand, wenn man sich später mit einer WG verbindet
      save(SETTINGS_UPDATED_KEY, 0);
      save(app.KEYS.plan, state.plan);
      return app.afterWho();
    }
    save(SETTINGS_UPDATED_KEY, Date.now());
    await app.pushSettingsNow();
    savePlan();
    app.afterWho();
    app.pullShared();
  });
  // «Ohne WG ausprobieren» (Issue #72): mit dem eigenen Namen, nicht mit den Mitbewohnern unserer WG
  $("welcomeSkip").onclick = () => {
    trial = true;
    $("welcomeOk").textContent = "";
    $("welcomeWhoTitle").textContent = "Wie heisst du?";
    $("welcomeWhoText").textContent = "Du probierst BringFresh nur auf diesem Handy aus. Mitbewohner kannst du später unter Einstellungen dazunehmen.";
    $("welcomeNameL").textContent = "Dein Name";
    $("welcomeName").placeholder = "Du";
    $("welcomeMembers").innerHTML = "";
    $("welcomeAdd").hidden = false;
    app.showWelcomeStep("who");
  };

  // Welche Bring!-Liste? Auswahl gilt für die ganze WG (im Worker gespeichert).
  async function loadBringLists() {
    const field = $("bringListField"), sel = $("bringListSelect"), hint = $("bringListHint");
    if (!field || !app.connected()) return;
    try {
      const { lists, active } = await app.api("/bring/lists");
      sel.innerHTML = "";
      for (const l of lists) {
        const o = document.createElement("option");
        o.value = l.uuid;
        o.textContent = l.name;
        o.selected = l.uuid === active;
        sel.appendChild(o);
      }
      const cur = lists.find(l => l.uuid === active);
      $("bringListName").textContent = cur ? cur.name : "Liste wählen";
      field.hidden = false;
      hint.hidden = false;
    } catch (e) {
      app.setSyncStatus(e.message, false);
    }
  }

  $("bringListSelect").addEventListener("change", async e => {
    try {
      const { name } = await app.api("/bring/target", { method: "PUT", body: { uuid: e.target.value } });
      $("bringListName").textContent = name;
      app.setBringList(await app.api("/bring/list"));
      refresh();
      toast(`Bring!-Liste: ${name} ✓`);
    } catch (err) {
      toast(err.message);
      loadBringLists();
    }
  });

  $("syncNowBtn").onclick = () => {
    if (app.connected()) return app.runPullSync();
    openMore(true); // nicht verbunden: direkt zum WG-PIN
    $("syncForm").scrollIntoView({ block: "center", behavior: "smooth" });
    $("syncPin").focus({ preventScroll: true });
  };

  $("dinnerTime").addEventListener("change", () => {
    save(DINNER_KEY, $("dinnerTime").value || "18:30");
    app.schedulePlanPush();
    app.settingsChanged();
  });

  $("marketsMapUrl").addEventListener("change", () => {
    const v = $("marketsMapUrl").value.trim();
    if (v && !/^https:\/\//.test(v)) { toast("Der Link muss mit https:// beginnen"); $("marketsMapUrl").value = load(app.STORE.KEYS.MAPS_URL_KEY, ""); return; }
    save(app.STORE.KEYS.MAPS_URL_KEY, v);
    app.settingsChanged();
  });

  // Kalender: persönlich (nur meine Abende). iPhone: webcal öffnet die Kalender-App.
  // Android/PC: Google Kalender «Per URL hinzufügen» direkt öffnen (die Android-App kann selbst nicht abonnieren).
  const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  async function myCalUrl(extra = "") {
    const { url } = await app.api("/cal-link");
    return `${url}?me=${encodeURIComponent(app.myId())}${extra}`;
  }
  $("calendarBtn").onclick = async () => {
    if (!app.connected()) return toast("Zuerst mit dem WG-Server verbinden");
    try {
      const url = await myCalUrl();
      const webcal = url.replace(/^https:/, "webcal:");
      await copyText(url);
      if (isApple()) {
        toast("Kalender öffnet sich – «Abonnieren» tippen");
        setTimeout(() => { location.href = url.replace(/^https:/, "webcal:"); }, 400);
      } else {
        toast("Google Kalender öffnet sich – «Hinzufügen» tippen. Link ist auch kopiert (Outlook: «Aus dem Internet»)");
        setTimeout(() => { window.open(`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`, "_blank", "noopener"); }, 400);
      }
    } catch (e) {
      toast(e.message);
    }
  };
  $("calendarDlBtn").onclick = async () => {
    if (!app.connected()) return toast("Zuerst mit dem WG-Server verbinden");
    try {
      if (state.planPushTimer) await app.pushPlanNow();
      if (state.nextPushTimer) await app.pushNextNow();
      const url = await myCalUrl(`&week=${shownWeek()}&dl=1`);
      toast("Termine werden geladen – «Zum Kalender hinzufügen» tippen");
      setTimeout(() => { location.href = url; }, 300);
    } catch (e) {
      toast(e.message);
    }
  };

  // Aktualisieren: erst eigene Änderungen senden und den Stand der WG holen, dann neue App-Version laden
  // «1.6.8-test.3» = [1, 6, 8, 3] (Test-Version: 4. Zahl = Commits seit dem Release)
  const verNum = v => String(v || "0").split(/[^0-9]+/).filter(Boolean).map(n => parseInt(n, 10));
  const isNewer = (a, b) => { const x = verNum(a), y = verNum(b); for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
  async function latestVersion() {
    const r = await fetch(`app.js?v=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const m = (await r.text()).match(/const APP_VERSION = "([^"]+)"/);
    return m ? m[1] : null;
  }
  function setUpdateState(html, isNew) {
    $("updateState").innerHTML = html;
    $("versionCard").classList.toggle("new", !!isNew);
  }
  async function hardReload() {
    // Browser-Cache der App-Dateien auffrischen (GitHub Pages: max-age=600), sonst kommt nach dem Neuladen die alte Version
    try {
      const files = [location.href.split("#")[0], ...[...document.scripts].map(s => s.src), ...[...document.querySelectorAll('link[rel="stylesheet"]')].map(l => l.href)]
        .filter(u => u && u.startsWith(location.origin));
      await Promise.all(files.map(u => fetch(u, { cache: "reload" }).catch(() => {})));
    } catch (e) { /* egal */ }
    try { const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration(); if (reg) await reg.update(); } catch (e) { /* egal */ }
    try { if (window.caches) for (const k of await caches.keys()) await caches.delete(k); } catch (e) { /* egal */ }
    location.reload();
  }
  // Link neben der Version: in der WG-Version zur Test-Version, in der Test-Version zurück zur WG-Version (Quellcode steht in der Zeile darunter)
  const IS_TEST = DEFAULT_SYNC_URL === TEST_URL;
  const otherHtml = () => `<a id="repoLinkTop" href="${esc(IS_TEST ? LIVE_URL : TEST_URL)}" target="_blank" rel="noopener">${IS_TEST ? "WG-Version" : "Test-Version"} ↗</a>`;
  $("updateState").innerHTML = otherHtml();
  async function checkUpdate(quiet) {
    try {
      const latest = await latestVersion();
      if (latest && isNewer(latest, APP_VERSION)) {
        setUpdateState(`Neue Version <b>${esc(latest)}</b> verfügbar · ${otherHtml()}`, true);
        if (quiet) toast(`Neue Version ${latest} verfügbar`, { label: "Laden", run: () => $("updateBtn").click() });
        return latest;
      }
      if (!quiet) setUpdateState(`Neueste Version ✓ · ${otherHtml()}`);
      return null;
    } catch (e) {
      if (!quiet) setUpdateState(`Offline – später nochmals · ${otherHtml()}`);
      return null;
    }
  }
  $("updateBtn").onclick = async () => {
    const btn = $("updateBtn");
    btn.disabled = true;
    setUpdateState("Wird abgeglichen …");
    try {
      if (app.connected()) await app.syncNow(); // eigene Änderungen zuerst hoch, dann Stand der WG holen
      const latest = await checkUpdate(false);
      if (latest) {
        setUpdateState(`Version ${esc(latest)} wird geladen …`, true);
        toast(`Version ${latest} wird geladen …`);
        setTimeout(hardReload, 600);
        return;
      }
      toast(app.connected() ? `Alles aktuell: Version ${APP_VERSION}, synchronisiert ✓` : `Neueste Version ${APP_VERSION} ✓ (nicht verbunden)`);
    } finally {
      btn.disabled = false;
    }
  };
  setTimeout(() => checkUpdate(true), 4000); // beim Start leise nachsehen
  if (DONATE_URL) { $("donateLink").href = DONATE_URL; $("donateRow").hidden = false; }

  Object.assign(app, { renderMembers, renderAttendance, renderSyncSettings, openWelcome, closeWelcome, connectWelcome });
})();
