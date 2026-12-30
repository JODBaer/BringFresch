// Obsonare – Abgleich mit dem WG-Server (Cloudflare Worker): Verbindung, Plan / nächste Woche / Vorrat / Einstellungen
// ohne Uhrenvergleich zusammenführen, Herunterziehen = synchronisieren, Bring! füllen über den Bot.
// Teil der App (Aufbau und Namensraum BF_APP: siehe Kopf von app.js).
(() => {
  "use strict";
  const app = window.BF_APP;
  if (!app) return;
  const { STORE, weekKey, bringPayload, importer, DEFAULT_MEMBERS, DEFAULT_SYNC_URL, load, save, remove, baseKey, SYNC_KEY,
    PLAN_UPDATED_KEY, VORRAT_UPDATED_KEY, SETTINGS_UPDATED_KEY, DINNER_KEY, NEXT_KEY, SITES_KEY, KEYS, state,
    currentPlan, otherPlan, saveStaples, $, toast, normalizeWeek, refresh, nextWeekKey, canPlanNext, canViewNext, isOpenWeek,
    setCurrentPlan } = app;

  // ---------------------------------------------------------------------------
  // Verbindung zum Cloudflare Worker (Bring!-Sync, gemeinsamer Plan, Wochenwahl, Kalender)
  // ---------------------------------------------------------------------------
  state.sync = { url: DEFAULT_SYNC_URL, pin: "", wg: "", ...(load(SYNC_KEY, {}) || {}) };
  // alter Test-Server (bringfrisch-stage) ist im Test-Worker aufgegangen
  if (!state.sync.url || /\/\/bringfrisch-stage\./.test(state.sync.url)) state.sync.url = DEFAULT_SYNC_URL;

  function connected() {
    return !!(state.sync.url && state.sync.pin);
  }

  let bringAt = 0, bringSeq = 0; // Bring!-Stand: wann zuletzt übernommen/geschrieben, laufende Nummer (reloadBring)
  async function api(path, { method = "GET", body } = {}) {
    if (method !== "GET" && path.startsWith("/bring/")) { bringAt = Date.now(); bringSeq++; }
    const res = await fetch(state.sync.url.replace(/\/+$/, "") + path, {
      method,
      headers: { "X-WG-PIN": state.sync.pin, ...(state.sync.wg ? { "X-WG": state.sync.wg } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    let data = {};
    try { data = await res.json(); } catch (e) { /* keine JSON-Antwort */ }
    if (!res.ok) throw Object.assign(new Error(data.error || `Verbindungsfehler (${res.status})`), { status: res.status, data });
    return data;
  }

  function setSyncStatus(text, ok) {
    const el = $("syncStatus");
    if (!el) return;
    el.textContent = text;
    el.style.color = ok ? "var(--accent)" : "var(--muted)";
  }

  // ---------------------------------------------------------------------------
  // Abgleich mit dem WG-Server ohne Uhrenvergleich: pro Dokument (Plan, nächste Woche, Vorrat, Einstellungen)
  // merkt sich das Handy den Stand, den der Server beim letzten Abgleich hatte (Stempel des Servers + Inhalt).
  //   lokal geändert  = eigener Stempel ≠ gemerkter Stempel      Server geändert = Server-Stempel neuer als der gemerkte
  // Nur einer geändert -> der gilt. Beide geändert -> zusammenführen: pro Tag / Artikel / Einstellung gewinnt, wer
  // seit dem gemeinsamen Stand etwas geändert hat (beide denselben: dieses Handy). Beim Senden geht der gemerkte
  // Stempel mit («base»); hat inzwischen jemand gespeichert, antwortet der Server 409 mit seinem Stand.
  // ---------------------------------------------------------------------------
  const baseOf = n => load(baseKey(n), null); // { updated, data, week? }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // Überschrieben? Der Speicher des Servers liest bis zu 60 s alt. Speichern zwei Handys kurz nacheinander, sieht der Server
  // den Konflikt nicht und das zweite ersetzt das erste. Darum trägt jeder Stand mit, auf welchen Ständen er aufbaut («line»,
  // Stempel), und jedes Handy merkt sich 10 Min., was es selbst geändert hat («log»: Stempel + geänderte Teile mit Prüfzahl).
  // Fehlt der Stempel einer eigenen Änderung in der line, ging sie verloren: dieses Handy legt sie nochmals drauf.
  const LINE = 40, LOG_MS = 10 * 60 * 1000;
  const lineOf = b => (b ? [...(b.line || []), b.updated].slice(-LINE) : undefined);
  const digest = v => { const t = JSON.stringify(v) || ""; let h = 0; for (let i = 0; i < t.length; i++) h = (Math.imul(h, 31) + t.charCodeAt(i)) | 0; return `${t.length}.${h}`; };
  // Ein Dokument als Teile { Schlüssel: Prüfzahl }: Tag, Artikel, Einstellung (Listen darin pro Eintrag, siehe LIST_KEYS)
  function parts(name, data) {
    const out = {};
    (data || []).forEach((x, i) => {
      if (name === "vorrat") out[stapleKey(x)] = digest(x);
      else if (name !== "settings") out[i] = digest(x);
      else if (LIST_KEYS[x[0]] && Array.isArray(x[1])) x[1].forEach(y => { out[`${x[0]}/${LIST_KEYS[x[0]](y)}`] = digest(y); });
      else out[x[0]] = digest(x[1]);
    });
    return out;
  }
  // Teile, die dieses Handy geändert hat, hier noch so stehen, dem Server aber fehlen
  function lostParts(name, b, remote, mine, theirs) {
    const line = remote && remote.line, lost = new Set();
    if (!b || !b.log || !Array.isArray(line) || !(remote.updated > b.updated)) return lost;
    const m = parts(name, mine), t = parts(name, theirs), latest = {};
    b.log.forEach(e => Object.entries(e.set).forEach(([k, v]) => { latest[k] = { v, gone: e.updated >= line[0] && !line.includes(e.updated) }; }));
    Object.entries(latest).forEach(([k, { v, gone }]) => { if (gone && (m[k] || "") === v && (t[k] || "") !== v) lost.add(k); });
    return lost;
  }
  // line = Stände, auf denen der neue aufbaut. before = bisher gemerkter Stand (fehlt beim Wochenwechsel: neue Zählung),
  // sent = eben selbst gespeichert: was sich seit before geändert hat, kommt ins log
  function setBase(n, updated, data, { line, before, sent, ...extra } = {}) {
    const log = ((before && before.log) || []).filter(e => updated - e.updated < LOG_MS);
    if (sent && before) {
      const a = parts(n, before.data), b = parts(n, data), set = {};
      new Set([...Object.keys(a), ...Object.keys(b)]).forEach(k => { if (a[k] !== b[k]) set[k] = b[k] || ""; });
      if (Object.keys(set).length) log.push({ updated, set });
    }
    save(baseKey(n), { updated, data, ...(line ? { line } : {}), ...(log.length ? { log } : {}), ...extra });
  }
  // Was ein Mensch an einem Tag ändert (Rezeptdaten selbst kommen aus der Datenbank und zählen nicht als Änderung)
  const dayView = d => d && [d.id, d.title, [...(d.eaters || [])].sort(), d.leftover_buffer, d.extra_guests || 0, d.time || "", !!d.empty, d.servings || 0,
    ...(d.cooked ? ["gekocht"] : [])]; // nur wenn gesetzt: so passt der gemerkte Stand älterer Versionen weiter
  const planViews = plan => (plan || []).map(dayView);
  const byIndex = (x, i) => i;
  function merge3(base, mine, theirs, keyOf, view = x => x, lost = null, prefix = "") {
    if (!Array.isArray(base)) return mine; // kein gemeinsamer Stand bekannt: dieses Handy gilt (wie früher)
    const b = new Map(base.map((x, i) => [keyOf(x, i), x]));
    const m = new Map(mine.map((x, i) => [keyOf(x, i), x]));
    const t = new Set(theirs.map(keyOf));
    const changed = k => (lost && lost.has(prefix + k)) || !same(m.has(k) ? view(m.get(k)) : undefined, b.get(k));
    const out = [];
    theirs.forEach((x, i) => { const k = keyOf(x, i); if (!changed(k)) out.push(x); else if (m.has(k)) out.push(m.get(k)); });
    mine.forEach((x, i) => { const k = keyOf(x, i); if (!t.has(k) && changed(k)) out.push(x); }); // hier neu (oder dort gelöscht, hier geändert)
    return out;
  }
  // "take" = Stand des Servers übernehmen · "push" = meinen senden · "merge" = zusammenführen · "" = gleich
  function syncCase(b, localStamp, remoteStamp, lost) {
    if (!b) return remoteStamp > localStamp ? "take" : localStamp > remoteStamp ? "push" : ""; // Handy ohne gemerkten Stand: wie früher
    // «Server geändert» heisst: sein Stempel ist NEUER als der gemerkte. Ein älterer Stempel ist kein fremder Stand,
    // sondern ein verspätetes Lesen (der Speicher des Servers liefert kurz nach dem Speichern noch den alten Stand)
    // und wird nie übernommen. Beide Stempel stammen vom Server – Handy-Uhren spielen keine Rolle.
    const dirty = localStamp !== b.updated || !!(lost && lost.size), moved = remoteStamp > b.updated;
    return dirty && moved ? "merge" : dirty ? "push" : moved ? "take" : "";
  }
  // Nach dem Senden: gemerkt wird, was gesendet wurde – nicht, was inzwischen auf dem Handy steht. Hat jemand während des
  // Sendens weitergetippt, bleibt der eigene Stempel stehen, damit auch diese Änderung noch hochgeht.
  const copyOf = x => JSON.parse(JSON.stringify(x));
  // Kommt die Antwort erst, wenn ein Abgleich schon einen neueren Stand gemerkt hat, ändert sie nichts mehr.
  function landed(name, key, stamp, updated, sent) {
    const b = baseOf(name);
    if (b && b.updated >= updated) return;
    if (load(key, 0) === stamp) save(key, updated);
    setBase(name, updated, sent, { line: lineOf(b), before: b, sent: true });
    catchUpSoon();
  }
  // Pro Dokument ein Speichern nach dem anderen: überholt das zweite das erste (langsames Netz), hielte die App den eigenen
  // ersten Stand für den eines anderen Handys, und kurz hin und zurück Getipptes käme falsch heraus.
  const running = {};
  const inTurn = (name, fn) => (running[name] = (running[name] || Promise.resolve()).catch(() => {}).then(fn));
  const settled = name => (running[name] || Promise.resolve()).catch(() => {}); // vor dem Übernehmen: eigenes Speichern abwarten
  const conflictOf = e => (e && e.status === 409 && e.data && e.data.conflict ? e.data : null);
  // Zusammenführen nur mit einem wirklich neueren Stand; sonst gilt der gemerkte weiter
  const newer = (name, remote) => { const b = baseOf(name); return !b || remote.updated > b.updated; };

  state.planPushTimer = null;
  const pushPlanNow = () => inTurn("plan", sendPlan);
  async function sendPlan(again) {
    clearTimeout(state.planPushTimer);
    state.planPushTimer = null; // sonst schickt jedes spätere Herunterziehen den alten Plan wieder hoch
    const b = baseOf("plan"), sent = copyOf(planViews(currentPlan())), stamp = load(PLAN_UPDATED_KEY, 0);
    try {
      const r = await api("/plan", {
        method: "PUT",
        body: { week: weekKey(), plan: currentPlan(), members: state.members, dinnerTime: load(DINNER_KEY, "18:30"), ...(b ? { base: b.updated, line: lineOf(b) } : {}) }
      });
      landed("plan", PLAN_UPDATED_KEY, stamp, r.updated, sent);
    } catch (e) {
      const theirs = conflictOf(e);
      if (!theirs || again || !Array.isArray(theirs.plan)) throw e;
      mergePlan(theirs); // jemand war schneller: zusammenführen und nochmals senden
      await sendPlan(true);
      refresh();
    }
  }
  // Plan vom WG-Server: stammt er aus einer älteren Woche, ist diese Woche noch offen (Issue #96, wie app_start.js)
  function weekPlanOf(remote) {
    const plan = normalizeWeek(remote.plan);
    return remote.week && remote.week < weekKey() ? app.openWeekFrom(plan, remote.week) : plan;
  }
  // Wochenwechsel auf diesem Handy: die leere Woche ist der neue gemeinsame Stand, keine eigene Änderung – sonst überschriebe
  // sie beim Zusammenführen, was ein anderes Handy schon geplant hat
  function rebasePlan() {
    const b = baseOf("plan");
    if (b) setBase("plan", b.updated, planViews(currentPlan()));
  }
  // Montag, die nächste Woche war geplant: gemeinsamer Stand ist, was der Server zuletzt von ihr hatte. Nur was dieses Handy
  // danach geändert hat, zählt als eigene Änderung – ein alter Stand hier überschreibt nicht, was andere am Wochenende planten.
  function promoteNext(doc) {
    const b = baseOf("plan"), n = baseOf("next");
    if (!b || !n || n.week !== doc.week) return false;
    setBase("plan", b.updated, n.data);
    save(PLAN_UPDATED_KEY, doc.updated === n.updated ? b.updated : app.stamp());
    return true;
  }
  // (nur innerhalb derselben Woche)
  const planLost = (b, remote, theirs) => (remote.week === weekKey() ? lostParts("plan", b, remote, planViews(currentPlan()), planViews(theirs)) : null);
  function mergePlan(remote) {
    if (!newer("plan", remote)) return;
    const theirs = weekPlanOf(remote), b = baseOf("plan");
    setCurrentPlan(merge3(b && b.data, currentPlan(), theirs, byIndex, dayView, planLost(b, remote, theirs)));
    setBase("plan", remote.updated, planViews(theirs), { line: remote.line, before: b });
    save(PLAN_UPDATED_KEY, app.stamp());
  }
  // Nächste Woche noch nie abgeglichen: gemeinsamer Stand ist die leere Woche. So führen zwei Handys, die gleichzeitig zu
  // planen beginnen, ihre Tage zusammen, statt dass das zweite die Woche des ersten ersetzt.
  function nextBase(week) {
    const b = baseOf("next");
    return b && b.week === week ? b : { week, updated: 0, data: planViews(app.DAYS.map((_, i) => app.emptyDay(i))) };
  }
  state.nextPushTimer = null;
  const pushNextNow = () => inTurn("next", sendNext);
  async function sendNext(again) {
    clearTimeout(state.nextPushTimer);
    state.nextPushTimer = null;
    if (!state.nextDoc) return;
    const { week, updated: stamp } = state.nextDoc, sent = copyOf(planViews(state.nextDoc.plan)), b = nextBase(week);
    try {
      const r = await api(`/plan/${week}`, {
        method: "PUT",
        body: { plan: state.nextDoc.plan, members: state.members, dinnerTime: load(DINNER_KEY, "18:30"), base: b.updated, line: lineOf(b) }
      });
      if (nextBase(week).updated >= r.updated) return;
      if (state.nextDoc && state.nextDoc.week === week && state.nextDoc.updated === stamp) {
        state.nextDoc.updated = r.updated;
        save(NEXT_KEY, state.nextDoc);
      }
      setBase("next", r.updated, sent, { week, line: lineOf(b), before: nextBase(week), sent: true });
      catchUpSoon();
    } catch (e) {
      const theirs = conflictOf(e);
      if (!theirs || again || !Array.isArray(theirs.plan)) throw e;
      mergeNext(theirs);
      await sendNext(true);
      refresh();
    }
  }
  const nextLost = (b, remote, theirs) => lostParts("next", b, remote, planViews(state.nextDoc.plan), planViews(theirs));
  function mergeNext(remote) {
    const b = nextBase(state.nextDoc.week);
    if (remote.updated <= b.updated) return;
    const theirs = normalizeWeek(remote.plan);
    state.nextDoc = { week: state.nextDoc.week, plan: merge3(b.data, state.nextDoc.plan, theirs, byIndex, dayView, nextLost(b, remote, theirs)), updated: app.stamp() };
    save(NEXT_KEY, state.nextDoc);
    setBase("next", remote.updated, planViews(theirs), { week: state.nextDoc.week, line: remote.line, before: b });
    if (state.viewNext) state.plan = state.nextDoc.plan;
  }
  const stapleKey = st => String(st.name).toLowerCase();
  const pushVorratNow = () => inTurn("vorrat", sendVorrat);
  async function sendVorrat(again) {
    clearTimeout(state.vorratTimer);
    state.vorratTimer = null;
    const b = baseOf("vorrat"), sent = copyOf(state.staples), stamp = load(VORRAT_UPDATED_KEY, 0);
    try {
      const r = await api("/vorrat", { method: "PUT", body: { staples: state.staples, ...(b ? { base: b.updated, line: lineOf(b) } : {}) } });
      landed("vorrat", VORRAT_UPDATED_KEY, stamp, r.updated, sent);
    } catch (e) {
      const theirs = conflictOf(e);
      if (!theirs || again || !Array.isArray(theirs.staples)) throw e;
      mergeVorrat(theirs);
      await sendVorrat(true);
      refresh();
    }
  }
  function mergeVorrat(remote) {
    if (!newer("vorrat", remote)) return;
    const b = baseOf("vorrat");
    state.staples = merge3(b && b.data, state.staples, remote.staples, stapleKey, undefined, lostParts("vorrat", b, remote, state.staples, remote.staples));
    save(KEYS.staples, state.staples);
    setBase("vorrat", remote.updated, remote.staples, { line: remote.line, before: b });
    save(VORRAT_UPDATED_KEY, app.stamp());
  }
  function scheduleNextPush() {
    if (!connected()) return;
    clearTimeout(state.nextPushTimer);
    state.nextPushTimer = setTimeout(() => pushNextNow().catch(e => setSyncStatus(e.message, false)), 1500);
  }
  function schedulePlanPush() {
    if (!connected()) return;
    clearTimeout(state.planPushTimer);
    state.planPushTimer = setTimeout(() => pushPlanNow().catch(e => setSyncStatus(e.message, false)), 1500);
  }

  // Herunterziehen = jetzt synchronisieren: meine Änderungen hoch, dann den Stand der anderen holen
  let syncing = false;
  async function syncNow() {
    if (!connected()) return toast("Nicht verbunden – im Tab WG den PIN eingeben");
    if (syncing) return;
    syncing = true;
    try {
      if (settingsTimer) await pushSettingsNow(); // WG-Einstellungen gerade geändert: sofort an alle (statt «Speichern»)
      if (state.planPushTimer) await pushPlanNow();
      if (state.nextPushTimer) await pushNextNow();
      if (state.vorratTimer) await pushVorratNow();
      await pullShared();
      if ($("voteDialog").open) await app.pullVote();
      const okSync = $("syncStatus").textContent.startsWith("Verbunden");
      const ready = bringPayload(app.toBuyItems()).length;
      toast(okSync ? `Synchronisiert ✓${ready ? ` – ${ready} Artikel bereit für Bring!` : ""}` : $("syncStatus").textContent);
    } catch (e) {
      toast(e.message);
    } finally {
      syncing = false;
    }
  }

  // Herunterziehen = aktualisieren: Formwechsel-Anzeige (Android) bzw. Glas-Kreis (iPhone)
  async function runPullSync() {
    const ptr = $("ptr");
    ptr.classList.add("spin");
    ptr.style.transform = "translateY(24px) scale(1)";
    ptr.style.opacity = "1";
    try {
      await syncNow();
    } finally {
      ptr.classList.add("done");
      setTimeout(() => { ptr.className = "ptr g"; ptr.style.cssText = ""; }, 350);
    }
  }
  (function pullToRefresh() {
    const ptr = $("ptr");
    let startY = null, dist = 0;
    const blocked = () => document.querySelector("dialog[open]") || $("msheet").classList.contains("show");
    window.addEventListener("touchstart", e => {
      if (app.scroller.scrollTop > 0 || blocked() || app.zoomed() || e.touches.length !== 1 || syncing) return;
      startY = e.touches[0].clientY;
      dist = 0;
    }, { passive: true });
    const reset = () => { ptr.style.transition = "transform .2s, opacity .2s"; ptr.style.transform = ""; ptr.style.opacity = "0"; setTimeout(() => { ptr.style.transition = ""; }, 220); };
    window.addEventListener("touchmove", e => {
      if (startY === null) return;
      if (app.dragging || app.swiping) { startY = null; dist = 0; return reset(); } // Plan verschieben nach unten ist kein Herunterziehen (Issue #29)
      dist = Math.max(0, e.touches[0].clientY - startY);
      if (dist > 8 && app.tapStart) app.tapStart.moved = true;
      ptr.style.transform = `translateY(${Math.min(dist, 120) * 0.8 - 48}px) scale(${Math.min(1, 0.6 + dist / 200)}) rotate(${dist * 3}deg)`;
      ptr.style.opacity = String(Math.min(1, dist / 60));
    }, { passive: true });
    window.addEventListener("touchend", () => {
      if (startY === null) return;
      startY = null;
      if (dist > 70 && !app.dragging && !app.justDragged) runPullSync();
      else reset();
      dist = 0;
    });
  })();

  // Neuerer Plan von einem anderen Handy? Dann übernehmen.
  // ---------------------------------------------------------------------------
  // WG-Einstellungen für alle Handys (neuerer Stand gewinnt): Mitbewohner, Znacht-Zeit,
  // Rezept-Webseiten, eigene Rezepte. Pro Handy bleiben: PIN, «Ich bin», Stil, Farben.
  // ---------------------------------------------------------------------------
  let settingsTimer = null, settingsServer = true;
  function wgSettings() {
    return { members: state.members, dinnerTime: load(DINNER_KEY, "18:30"), recipeSites: state.mySites, favMarkets: load(STORE.KEYS.FAV_KEY, []), marketsMapUrl: load(STORE.KEYS.MAPS_URL_KEY, ""), customRecipes: importer.customRecipes };
  }
  function settingsChanged() {
    save(SETTINGS_UPDATED_KEY, app.stamp());
    showSettingsState("Wird gesendet …");
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(pushSettingsNow, 800);
  }
  const pushSettingsNow = () => inTurn("settings", sendSettings);
  async function sendSettings() {
    clearTimeout(settingsTimer);
    settingsTimer = null;
    if (!connected()) return showSettingsState("Nur auf diesem Handy (nicht verbunden)"), false;
    try {
      const b = baseOf("settings");
      let updated, sent = copyOf(wgSettings()), stamp = load(SETTINGS_UPDATED_KEY, 0);
      try {
        ({ updated } = await api("/settings", { method: "PUT", body: { settings: sent, ...(b ? { base: b.updated, line: lineOf(b) } : {}) } }));
      } catch (e) {
        const theirs = conflictOf(e);
        if (!theirs || !theirs.settings) throw e;
        mergeSettings(theirs); // jemand war schneller: zusammenführen und nochmals senden
        sent = copyOf(wgSettings());
        stamp = load(SETTINGS_UPDATED_KEY, 0);
        ({ updated } = await api("/settings", { method: "PUT", body: { settings: sent, base: theirs.updated, line: lineOf(baseOf("settings")) } }));
      }
      landed("settings", SETTINGS_UPDATED_KEY, stamp, updated, Object.entries(sent));
      settingsServer = true;
      showSettingsState("Für alle gespeichert ✓");
      return true;
    } catch (e) {
      if (/Endpunkt/.test(e.message)) settingsServer = false; // alter WG-Server: Mitbewohner reisen weiter mit dem Plan
      showSettingsState(settingsServer ? e.message : "WG-Server zu alt – bitte aktualisieren");
      return false;
    }
  }
  // Listen in den Einstellungen einzeln zusammenführen: erfassen zwei gleichzeitig je ein Rezept, bleiben beide
  const LIST_KEYS = { members: x => x.id, customRecipes: x => String(x.id), recipeSites: x => x.url, favMarkets: x => x };
  const settingsLost = (b, remote) => lostParts("settings", b, remote, Object.entries(wgSettings()), Object.entries(remote.settings));
  function mergeSettings(remote) {
    if (!newer("settings", remote)) return;
    const b = baseOf("settings"), lost = settingsLost(b, remote);
    const merged = Object.fromEntries(merge3(b && b.data, Object.entries(wgSettings()), Object.entries(remote.settings), e => e[0], undefined, lost));
    const mine = wgSettings(), before = b && Object.fromEntries(b.data || []);
    if (before) Object.entries(LIST_KEYS).forEach(([k, keyOf]) => {
      if (Array.isArray(mine[k]) && Array.isArray(remote.settings[k])) merged[k] = merge3(before[k] || [], mine[k], remote.settings[k], keyOf, undefined, lost, `${k}/`);
    });
    applySettings(merged);
    setBase("settings", remote.updated, Object.entries(remote.settings), { line: remote.line, before: b });
    save(SETTINGS_UPDATED_KEY, app.stamp());
  }
  function applySettings(st) {
    if (Array.isArray(st.members) && st.members.length) {
      const known = new Set(state.members.map(m => m.id));
      state.members = st.members;
      // neue Mitbewohner essen standardmässig mit, weggefallene verschwinden aus dem Plan
      const ids = new Set(state.members.map(m => m.id));
      [state.plan, otherPlan()].filter(Boolean).forEach(p => p.forEach(d => {
        d.eaters = d.eaters.filter(x => ids.has(x));
        state.members.forEach(m => { if (!known.has(m.id) && !d.empty && !d.eaters.includes(m.id)) d.eaters.push(m.id); });
      }));
      save(KEYS.members, state.members);
    }
    if (st.dinnerTime) { save(DINNER_KEY, st.dinnerTime); $("dinnerTime").value = st.dinnerTime; }
    if (Array.isArray(st.recipeSites)) { state.mySites = st.recipeSites; save(SITES_KEY, state.mySites); app.renderSites(); }
    if (Array.isArray(st.favMarkets)) { save(STORE.KEYS.FAV_KEY, st.favMarkets); if (app.renderHof && $("hofDialog").open) app.renderHof(); }
    if (typeof st.marketsMapUrl === "string") { save(STORE.KEYS.MAPS_URL_KEY, st.marketsMapUrl); $("marketsMapUrl").value = st.marketsMapUrl; if (app.renderHof && $("hofDialog").open) app.renderHof(); }
    if (Array.isArray(st.customRecipes)) { importer.customRecipes = st.customRecipes; importer.saveCustomRecipes(); if (importer.dedupe()) app.settingsChanged(); app.renderRecipes(); } // Doppelte (gleicher Link) gleich aufräumen
    app.renderMembers();
  }
  // Erster Start mit dieser Version: wer die WG schon angepasst hat (z.B. 5 Mitbewohner), dessen Stand gilt
  if (load(SETTINGS_UPDATED_KEY, null) === null) {
    const isDefault = state.members.length === DEFAULT_MEMBERS.length && state.members.every((m, i) => m.name === DEFAULT_MEMBERS[i].name && m.diet === DEFAULT_MEMBERS[i].diet);
    save(SETTINGS_UPDATED_KEY, isDefault && !importer.customRecipes.length ? 0 : Date.now());
  }
  // Steht oben in den Einstellungen neben «Verbunden ✓» (Issue #36: kein eigener Speichern-Knopf mehr – Änderungen
  // gehen nach 0.8 s von selbst an alle, «Abgleichen» schickt sofort)
  function showSettingsState(t) { const el = $("settingsState"); if (el) el.textContent = t; }

  // quiet = von selbst (catchUp): zeichnet nur neu, wenn sich etwas geändert hat
  let pulling = 0, pulledAt = 0;
  const shown = () => JSON.stringify([state.plan, state.nextDoc, state.staples, state.members, state.bringItems, state.bringMine, state.bringSpecs, state.sentSpecs, state.boughtWeeks, load(STORE.KEYS.POPULAR_KEY, null)]);
  async function pullShared({ quiet = false } = {}) {
    if (!connected()) return;
    const before = quiet ? shown() : "", seq = bringSeq, bringOld = quiet && Date.now() - bringAt < BRING_FRESH_MS;
    pulling++;
    pulledAt = Date.now();
    try {
      const [remote, bring, vorrat, remoteNext, remoteSettings, shared, popular] = await Promise.all([
        api("/plan"), api("/bring/list"), api("/vorrat"),
        canViewNext() ? api(`/plan/${nextWeekKey()}`).catch(() => null) : null,
        api("/settings").catch(e => { if (/Endpunkt/.test(e.message)) settingsServer = false; return null; }),
        api("/recipes/shared").catch(() => null), // älterer Server: keine geteilten Rezepte
        api("/popular").catch(() => null)         // Beliebtheit dieser WG (Stimmen pro Woche)
      ]);
      if (popular && popular.weeks) save(STORE.KEYS.POPULAR_KEY, { weeks: popular.weeks });
      // Rezepte der anderen WGs: gleicher Bestand für alle, offline zwischengespeichert
      if (shared && Array.isArray(shared.recipes)) {
        const before = JSON.stringify(load(STORE.KEYS.SHARED_RECIPES_KEY, []));
        if (before !== JSON.stringify(shared.recipes)) { save(STORE.KEYS.SHARED_RECIPES_KEY, shared.recipes); app.renderRecipes(); }
      }
      // WG-Einstellungen: hat der Server noch keine, bekommt er unsere; sonst siehe «Abgleich» oben
      if (remoteSettings) {
        settingsServer = true;
        await settled("settings");
        const todo = remoteSettings.settings ? syncCase(baseOf("settings"), load(SETTINGS_UPDATED_KEY, 0), remoteSettings.updated, settingsLost(baseOf("settings"), remoteSettings)) : "push";
        if (todo === "take") {
          applySettings(remoteSettings.settings);
          save(SETTINGS_UPDATED_KEY, remoteSettings.updated);
          setBase("settings", remoteSettings.updated, Object.entries(wgSettings()), { line: remoteSettings.line, before: baseOf("settings") });
          showSettingsState("Aktuell ✓");
        } else if (todo === "merge") {
          mergeSettings(remoteSettings);
          await pushSettingsNow();
        } else if (todo === "push") {
          await pushSettingsNow();
        } else {
          if (!baseOf("settings")) setBase("settings", remoteSettings.updated, Object.entries(wgSettings()));
          showSettingsState("Aktuell ✓");
        }
      }
      // Grundvorrat: hat der Server noch keinen, bekommt er unseren
      {
        await settled("vorrat");
        const todo = Array.isArray(vorrat.staples) ? syncCase(baseOf("vorrat"), load(VORRAT_UPDATED_KEY, 0), vorrat.updated, lostParts("vorrat", baseOf("vorrat"), vorrat, state.staples, vorrat.staples)) : "push";
        if (todo === "take") {
          state.staples = vorrat.staples;
          save(KEYS.staples, state.staples);
          save(VORRAT_UPDATED_KEY, vorrat.updated);
          setBase("vorrat", vorrat.updated, vorrat.staples, { line: vorrat.line, before: baseOf("vorrat") });
        } else if (todo === "merge") {
          mergeVorrat(vorrat);
          saveStaples();
        } else if (todo === "push") saveStaples();
        else if (!baseOf("vorrat")) setBase("vorrat", vorrat.updated, state.staples);
      }
      if (!bringOld && seq === bringSeq) setBringList(bring); // inzwischen gesendet: der neuere Stand gilt
      // Neue Woche, und ein anderes Handy hat sie schon geplant: dieser Plan wird zur laufenden Woche
      const promoted = remote.week && remote.week < weekKey() ? await api(`/plan/${weekKey()}`).catch(() => null) : null;
      await settled("plan");
      const localUpdated = load(PLAN_UPDATED_KEY, 0), b0 = baseOf("plan");
      if (promoted && !isOpenWeek(promoted.plan) && (b0 ? remote.updated >= b0.updated : promoted.updated > localUpdated)) {
        // (älter als der gemerkte Stand = verspätetes Lesen, siehe syncCase.) Was dieses Handy diese Woche schon selbst geändert hat, bleibt (merge3); ohne gemerkten Stand gilt der geplante Plan ganz
        const theirs = normalizeWeek(promoted.plan);
        setCurrentPlan(b0 ? merge3(b0.data, currentPlan(), theirs, byIndex, dayView) : theirs);
        save(PLAN_UPDATED_KEY, app.stamp());
        setBase("plan", remote.updated, planViews(theirs));
        await pushPlanNow();
        toast("Neue Woche: euer geplanter Plan gilt jetzt");
      } else if (remote.plan) {
        const todo = syncCase(b0, localUpdated, remote.updated, planLost(b0, remote, weekPlanOf(remote)));
        if (todo === "take") {
          if (!settingsServer && Array.isArray(remote.members) && remote.members.length) state.members = remote.members;
          const theirs = weekPlanOf(remote);
          setCurrentPlan(theirs);
          save(KEYS.members, state.members);
          save(PLAN_UPDATED_KEY, remote.updated);
          setBase("plan", remote.updated, planViews(theirs), { line: remote.line, before: remote.week === weekKey() ? b0 : null });
          app.renderMembers();
          toast("Wochenplan der WG geladen");
        } else if (todo === "merge") {
          mergePlan(remote);
          await pushPlanNow();
          toast("Wochenplan der WG übernommen – deine Änderungen bleiben");
        } else if (todo === "push" && b0) {
          schedulePlanPush(); // ohne Netz geändert oder die App gleich geschlossen: jetzt nachholen
        } else if (todo === "" && !b0) setBase("plan", remote.updated, planViews(currentPlan()));
      }
      // Nächste Woche
      await settled("next");
      const localNext = state.nextDoc && state.nextDoc.week === nextWeekKey() ? state.nextDoc.updated || 0 : 0;
      if (remoteNext && Array.isArray(remoteNext.plan)) {
        const todo = localNext ? syncCase(nextBase(nextWeekKey()), localNext, remoteNext.updated, nextLost(nextBase(nextWeekKey()), remoteNext, normalizeWeek(remoteNext.plan))) : "take";
        if (todo === "take") {
          state.nextDoc = { week: nextWeekKey(), plan: normalizeWeek(remoteNext.plan), updated: remoteNext.updated };
          save(NEXT_KEY, state.nextDoc);
          setBase("next", remoteNext.updated, planViews(state.nextDoc.plan), { week: state.nextDoc.week, line: remoteNext.line, before: nextBase(state.nextDoc.week) });
          if (state.viewNext) state.plan = state.nextDoc.plan;
        } else if (todo === "merge") {
          mergeNext(remoteNext);
          await pushNextNow();
        } else if (todo === "push") scheduleNextPush();
      } else if (remoteNext && localNext) {
        scheduleNextPush();
      }
      app.sendUnsentVotes();
      app.renderHeader();
      app.markWahl();
      if (!quiet || shown() !== before) refresh();
      setSyncStatus("Verbunden ✓", true);
    } catch (e) {
      setSyncStatus(e.message, false);
    } finally {
      pulling--;
    }
  }

  // Von selbst nachsehen, was die anderen geändert haben: zurück in der App, wieder Netz, und gut eine Minute nach eigenem
  // Speichern (dann liest der Server sicher neu, und eine überschriebene Änderung kommt zurück, siehe «Überschrieben?»).
  // Nie, während jemand tippt, zieht oder ein Blatt offen ist: dann später nochmals.
  const CATCH_UP_MS = 65000;
  let catchTimer = null;
  function catchUpSoon() {
    clearTimeout(catchTimer);
    catchTimer = setTimeout(() => catchUp(0), CATCH_UP_MS);
  }
  function catchUp(minAge = 60000) {
    if (!connected() || document.hidden || pulling || Date.now() - pulledAt < minAge) return false;
    const el = document.activeElement;
    if (app.dragging || app.swiping || document.querySelector("dialog[open]") || $("msheet").classList.contains("show") || (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName))) {
      catchUpSoon();
      return false;
    }
    pullShared({ quiet: true });
    return true;
  }
  // App wird verlassen: was noch auf das Senden wartet, geht sofort weg (sonst erst beim nächsten Öffnen)
  function flush() {
    if (!connected()) return;
    [[settingsTimer, pushSettingsNow], [state.planPushTimer, pushPlanNow], [state.nextPushTimer, pushNextNow], [state.vorratTimer, pushVorratNow]]
      .forEach(([waiting, send]) => { if (waiting) send().catch(e => setSyncStatus(e.message, false)); });
  }

  // Bring!-Stand übernehmen. Vorrat, den der Bot gesetzt hat und der jetzt weg ist, wurde gekauft -> wieder da.
  function setBringList(data) {
    bringAt = Date.now(); bringSeq++;
    state.bringItems = (data && data.items) || [];
    state.bringMine = (data && data.mine) || [];
    state.bringSpecs = Object.fromEntries(((data && data.details) || []).map(d => [d.name.toLowerCase(), d.spec || ""]));
    state.sentSpecs = Object.fromEntries(((data && data.mineDetails) || []).map(d => [d.name.toLowerCase(), d.spec || ""]));
    state.sentInfo = Object.fromEntries(((data && data.mineDetails) || []).map(d => [d.name.toLowerCase(), d]));
    state.boughtWeeks = (data && data.bought) || {};
    const on = new Set(state.bringItems.map(n => n.toLowerCase()));
    // was der Bot noch als seins führt, ist nicht gekauft: Bring! liest kurz nach dem Senden manchmal noch die alte Liste
    const mine = new Set(state.bringMine.map(n => n.toLowerCase()));
    let changed = false;
    state.staples.forEach(st => {
      const k = app.stapleTarget(st).toLowerCase();
      if (st.sent && !on.has(k) && !mine.has(k)) {
        st.in_stock = true;
        st.sent = false;
        changed = true;
      }
    });
    if (changed) saveStaples();
  }

  // Einkauf geöffnet oder zurück aus der Bring!-App: Liste neu holen, still im Hintergrund. Nicht kurz nach dem letzten
  // Stand oder Schreiben: Bring! liefert dann manchmal noch die alte Liste, eben Gesendetes sähe wie gekauft aus. Kommt
  // während des Ladens etwas Neueres (Senden, Herunterziehen), gilt das.
  const BRING_FRESH_MS = 15000;
  async function reloadBring() {
    if (!connected() || Date.now() - bringAt < BRING_FRESH_MS) return;
    bringAt = Date.now();
    const seq = ++bringSeq;
    try {
      const data = await api("/bring/list");
      if (seq !== bringSeq) return;
      const stand = () => JSON.stringify([state.bringItems, state.bringMine, state.bringSpecs, state.sentSpecs]);
      const before = stand();
      setBringList(data);
      if (stand() !== before) refresh(); // gleicher Stand: nicht neu zeichnen, sonst zuckt die Liste kurz (Issue #85)
    } catch (e) { /* offline: der letzte Stand bleibt stehen */ }
  }

  // So stand der Artikel auf Bring!, samt Woche und Zeilen – für «Rückgängig»
  function sentBefore(name) {
    const k = name.toLowerCase(), o = state.sentInfo[k] || {};
    return { name, spec: state.bringSpecs[k] || "", rows: o.rows, w: o.w };
  }
  async function undoBring({ remove, restore }) {
    try {
      for (let i = 0; i < remove.length; i += 40) {
        await api("/bring/remove", { method: "POST", body: { names: remove.slice(i, i + 40) } });
      }
      if (restore.length) await api("/bring/sync", { method: "POST", body: { items: restore } });
      setBringList(await api("/bring/list"));
      refresh();
      toast("Rückgängig gemacht – nichts eingefügt");
    } catch (e) {
      toast(`Bring!: ${e.message}`);
    }
  }

  // Andere WG: der Stand des Servers gilt (sonst landen Plan und Mitbewohner der alten WG in der neuen)
  function forgetWgStand() {
    [PLAN_UPDATED_KEY, VORRAT_UPDATED_KEY, SETTINGS_UPDATED_KEY].forEach(k => save(k, 0));
    ["plan", "next", "vorrat", "settings"].forEach(n => remove(baseKey(n)));
    state.nextDoc = null;
    remove(NEXT_KEY);
    remove(STORE.KEYS.SHARED_RECIPES_KEY); // Rezepte der anderen WGs gehören zum WG-Server
    remove(STORE.KEYS.POPULAR_KEY);
  }

  Object.assign(app, { connected, api, rebasePlan, promoteNext, setSyncStatus, setBase, pushPlanNow, pushNextNow, pushVorratNow,
    scheduleNextPush, schedulePlanPush, syncNow, runPullSync, wgSettings, settingsChanged, pushSettingsNow,
    applySettings, pullShared, catchUp, flush, setBringList, sentBefore, reloadBring, undoBring, forgetWgStand });
})();
