// Obsonare – Grundvorrat: jeder Artikel ist «da» oder «leer» (Joshua 29.12., vorher Mengen, Packungen, Inventur), und die
// Gegenüberstellung Kaufen | Vorrat vor dem Senden. Nichts aus dem Vorrat geht ungefragt auf Bring!.
// Teil der App (Aufbau und Namensraum BF_APP: siehe Kopf von app.js).
(() => {
  "use strict";
  const app = window.BF_APP;
  if (!app) return;
  const { CORE, cleanIngredient, bringItemId, bringPayload, state, saveStaples, $, esc, toast, copyText, refresh } = app;
  const { stapleUse, bringSuggest, normName } = CORE;

  // ---------------------------------------------------------------------------
  // Hilfen: Bring!-Artikel zu einem Vorrat-Eintrag, Abteilung, Monat
  // ---------------------------------------------------------------------------
  // Sonst stünden hier «Pfeffer» und «Butter» doppelt bzw. frische Kräuter: dieser Vorrat hat einen eigenen Bring!-Artikel
  const OWN_TARGET = { chili: "Chiliflocken", oregano: "Oregano", bratbutter: "Bratbutter" };
  function stapleTarget(st) {
    if (OWN_TARGET[st.id]) return OWN_TARGET[st.id];
    const name = cleanIngredient(st.name).name;
    return bringItemId(name) || name;
  }
  const known = st => !!(window.BRING_CATALOG || {})[stapleTarget(st)];
  const katName = n => (window.BRING_CATALOG || {})[n] || n; // so heisst der Artikel in Bring! («Randen», nicht «Rote Bete»)
  const label = st => (known(st) ? window.BRING_CATALOG[stapleTarget(st)] : stapleTarget(st));
  const sectionOf = st => (known(st) && (window.BRING_SECTIONS || {})[stapleTarget(st)]) || "Eigene Artikel";
  function onBringNow(name) {
    return state.bringItems.some(n => n.toLowerCase() === String(name).toLowerCase());
  }
  const onBringSt = st => onBringNow(stapleTarget(st));
  const isLeer = st => st.in_stock === false;
  // Leer und nicht ohnehin schon aus dem Plan unter «Kaufen» (sonst stünde derselbe Artikel doppelt da)
  function leere() {
    const plan = new Set(bringPayload(state.shopping.filter(it => !it.isStaple && !it.isBought)).map(p => p.name.toLowerCase()));
    return state.staples.map((_, i) => i).filter(i => isLeer(state.staples[i]) && !plan.has(stapleTarget(state.staples[i]).toLowerCase()));
  }

  // ---------------------------------------------------------------------------
  // Einkauf: Leeres unter «Kaufen», Reiter «Vorrat» (Zeile antippen = leer / wieder da)
  // ---------------------------------------------------------------------------
  function vrow(i, text) {
    const st = state.staples[i], leer = isLeer(st);
    return `<button type="button" class="vrow${leer ? " zero" : ""}" data-vleer="${i}" aria-pressed="${leer}">
      <span class="l">${esc(label(st))}</span><span class="r">${esc(text || (leer ? "leer" : "da"))}${!text && onBringSt(st) ? " · auf Bring!" : ""}</span></button>`;
  }
  function vorratShopHtml() {
    const idx = state.staples.map((_, i) => i).sort((a, b) => label(state.staples[a]).localeCompare(label(state.staples[b]), "de"));
    const leer = idx.filter(i => isLeer(state.staples[i]));
    const week = idx.filter(i => !leer.includes(i) && stapleUse(state.staples[i], state.plan) > 0); // angezeigte Woche
    const rest = idx.filter(i => !leer.includes(i) && !week.includes(i));
    const sec = (cls, head, list) => (list.length ? `<section class="vsec ${cls}"><h3><span>${head}</span><small>${list.length}</small></h3>${list.map(i => vrow(i)).join("")}</section>` : "");
    return {
      count: leer.length,
      html: `<p class="hint vfoot">Antippen = leer oder wieder da. Leeres steht unter «Kaufen».</p>`
        + sec("low", "Leer", leer) + sec("woche", "Braucht der Plan", week) + sec("rest", "Alles andere", rest)
    };
  }
  // Kaufen: leerer Vorrat (noch nicht auf Bring!) – antippen = für Bring! vormerken, wie die Plan-Zeilen
  function leerShopHtml() {
    const list = leere().filter(i => !onBringSt(state.staples[i]));
    const open = new Set(list.map(i => state.staples[i].name));
    markedV.forEach(n => { if (!open.has(n)) markedV.delete(n); }); // inzwischen gesendet oder wieder da
    return {
      count: list.length,
      html: list.length ? `<section class="vsec low"><h3><span>Aus dem Vorrat – leer</span><small>${list.length}</small></h3>
        ${list.map(i => `<button type="button" class="vrow${isMarked(i) ? " marked" : ""}" data-vitem="${i}" aria-pressed="${isMarked(i)}"><span class="l">${esc(label(state.staples[i]))}</span><span class="r">leer</span></button>`).join("")}</section>` : ""
    };
  }
  // «Auf Bring!»: Vorrat, der schon auf der Bring!-Liste steht (Issue #37), mit der Menge aus Bring!
  function onBringVorratHtml() {
    const list = state.staples.map((_, i) => i).filter(i => onBringSt(state.staples[i]))
      .sort((a, b) => label(state.staples[a]).localeCompare(label(state.staples[b]), "de"));
    const spec = st => (state.bringSpecs || {})[stapleTarget(st).toLowerCase()] || "auf Bring!";
    return { count: list.length, html: list.length ? `<section class="vsec onbring"><h3><span>Aus dem Vorrat</span><small>${list.length}</small></h3>${list.map(i => vrow(i, spec(state.staples[i]))).join("")}</section>` : "" };
  }
  // In «Kaufen» vorgemerkter Vorrat (Name, denn Positionen verschieben sich, wenn der Vorrat der WG ankommt) – wie die vorgemerkten Plan-Artikel (app.shopMarked)
  const markedV = new Set();
  const isMarked = i => markedV.has(state.staples[i].name);
  const anyMarked = () => (app.shopMarked && app.shopMarked.size > 0) || markedV.size > 0;
  // Der eine Bring!-Knopf unten rechts: zählt, was die Gegenüberstellung vorauswählt (Plan + leerer Vorrat, noch nicht drauf)
  let undoLeft = 0, undoTimer = null, undoRun = null;
  function renderTray() {
    const fab = $("shopFab");
    if (undoLeft > 0) {
      $("shopFabL").textContent = `Rückgängig · ${undoLeft}`; $("shopFabN").hidden = true; fab.classList.add("undoing"); fab.disabled = false;
      return;
    }
    const { plan, vor } = compareRows();
    const mk = app.markedBring ? app.markedBring() : new Set();
    // vorgemerkt? dann genau das; sonst wie bisher alles aus dem Plan und der leere Vorrat
    const n = anyMarked() ? plan.filter(x => !x.on && mk.has(x.name)).length + vor.filter(x => !x.on && isMarked(x.i)).length
      : plan.filter(x => !x.on).length + vor.filter(x => !x.on).length;
    fab.classList.remove("undoing");
    $("shopFabL").textContent = "Auf Bring!"; $("shopFabN").hidden = false; $("shopFabN").textContent = n;
  }
  function startUndo(run) {
    clearInterval(undoTimer); undoRun = run; undoLeft = 10; renderTray();
    undoTimer = setInterval(() => { undoLeft--; if (undoLeft <= 0) { clearInterval(undoTimer); undoRun = null; } renderTray(); }, 1000);
  }

  function setLeer(i) {
    const st = state.staples[i];
    if (!st) return;
    st.in_stock = isLeer(st);
    saveStaples();
    refresh();
    toast(`${label(st)}: ${isLeer(st) ? "leer, steht unter «Kaufen»" : "wieder da"}`);
  }
  $("shopList").addEventListener("click", e => {
    const v = e.target.closest("[data-vleer]");
    if (v) return setLeer(+v.dataset.vleer);
    const it = e.target.closest("[data-vitem]");
    if (!it) return;
    const i = +it.dataset.vitem;
    if (!markedV.delete(state.staples[i].name)) markedV.add(state.staples[i].name);
    toast(isMarked(i) ? `${label(state.staples[i])}: vorgemerkt – mit «Auf Bring!» unten rechts senden` : `${label(state.staples[i])}: nicht mehr vorgemerkt`);
    app.renderShop();
  });
  $("shopFab").onclick = async () => {
    if (undoLeft > 0 && undoRun) { // innerhalb von 10 s: zurücknehmen
      const run = undoRun; clearInterval(undoTimer); undoLeft = 0; undoRun = null; renderTray();
      await run(); toast("Rückgängig gemacht"); return;
    }
    openCompare();
  };

  // ---------------------------------------------------------------------------
  // Gegenüberstellung: links Kaufen (Plan), rechts leerer Vorrat. Antippen = kommt auf Bring!
  // ---------------------------------------------------------------------------
  let cmp = null; // { plan: [...], vor: [...], sel: Set }
  function compareRows() {
    // Vorgemerkte Zeilen zählen allein: teilen sich zwei Zeilen einen Bring!-Namen (Grillkäse + Gruyère = «Käse»),
    // geht nur die Menge der vorgemerkten mit
    const own = state.shopping.filter(it => !it.isStaple && !it.isBought);
    const mkSet = app.shopMarked || new Set(), mkB = app.markedBring ? app.markedBring() : new Set();
    const nameOf = it => bringPayload([it])[0].name;
    const src = mkSet.size ? own.filter(it => mkSet.has(it.name) || !mkB.has(nameOf(it))) : own;
    const plan = bringPayload(src).map(d => {
      const group = own.filter(it => nameOf(it) === d.name), on = group.filter(it => it.isOnBring);
      const add = src.filter(it => nameOf(it) === d.name && !it.isOnBring);
      if (!add.length) return { key: "p:" + d.name, name: d.name, label: katName(d.name), spec: d.spec, on: onBringNow(d.name) };
      // Ein Teil steht schon auf Bring! (z.B. Appenzeller): der Rest kommt dazu, «Rückgängig» stellt die alte Menge zurück
      // oder zu wenig (Plan nach dem Senden geändert, Issue #94): neue Menge, die alte steht dabei
      const { spec, rows } = CORE.partPayload(group.filter(it => on.includes(it) || add.includes(it)), group);
      const old = onBringNow(d.name) ? app.sentBefore(d.name) : null;
      const more = add.filter(it => it.now), fresh = add.filter(it => !it.now);
      const sub = [spec, more.length ? `bisher ${more.map(it => it.now).join(" + ")}` : "", old && fresh.length ? `kommt dazu: ${fresh.map(it => it.name).join(", ")}` : ""].filter(Boolean).join(" · ");
      return { key: "p:" + d.name, name: d.name, label: katName(d.name), spec, rows, old, sub: old ? sub : "", on: false };
    });
    const seen = new Set();
    const vor = leere().filter(i => { const k = stapleTarget(state.staples[i]).toLowerCase(); return !seen.has(k) && seen.add(k); })
      .map(i => ({ key: "v:" + i, i, name: stapleTarget(state.staples[i]), label: label(state.staples[i]), spec: "Vorrat", sub: "leer", on: onBringSt(state.staples[i]) }));
    return { plan, vor };
  }
  function openCompare() {
    const { plan, vor } = compareRows();
    const mk = app.markedBring ? app.markedBring() : new Set(); // in «Kaufen» vorgemerkt? dann genau das vorwählen (Plan und Vorrat)
    const pre = anyMarked() ? [...plan.filter(p => mk.has(p.name)), ...vor.filter(v => isMarked(v.i))] : [...plan, ...vor];
    plan.sort((a, b) => a.on - b.on); // zuerst, was noch fehlt; «schon auf Bring!» darunter
    cmp = { plan, vor, sel: new Set(pre.filter(x => !x.on).map(x => x.key)) };
    renderCompare();
    $("compareDialog").showModal();
  }
  function renderCompare() {
    const chip = x => `<button type="button" class="dchip" data-cmp="${esc(x.key)}" aria-pressed="${x.on || cmp.sel.has(x.key)}"${x.on ? " disabled" : ""}>${esc(x.label || x.name)}<small>${x.on ? "schon auf Bring!" : esc(x.sub || x.spec)}</small></button>`;
    const col = (title, list, none) => `<div class="dc"><h3>${esc(title)}</h3>${list.length ? list.map(chip).join("") : `<p class="vnone">${esc(none)}</p>`}</div>`;
    $("compareCols").innerHTML = col("Kaufen · aus dem Plan", cmp.plan, "Nichts aus dem Plan.") + col("Vorrat · leer", cmp.vor, "Nichts leer.");
    const n = [...cmp.plan, ...cmp.vor].filter(x => !x.on && cmp.sel.has(x.key)).length;
    const b = $("compareSendBtn");
    b.disabled = !n;
    b.textContent = n ? `${n} auf Bring!` : "Nichts gewählt";
    const all = [...cmp.plan, ...cmp.vor].filter(x => !x.on);
    $("compareAllBtn").textContent = all.length && all.every(x => cmp.sel.has(x.key)) ? "Alle abwählen" : "Alle auswählen";
  }
  $("compareCols").addEventListener("click", e => {
    const b = e.target.closest("[data-cmp]");
    if (!b || b.disabled) return;
    const k = b.dataset.cmp;
    if (cmp.sel.has(k)) cmp.sel.delete(k); else cmp.sel.add(k);
    renderCompare();
  });
  // ganz unten: alle auswählen (oder, wenn schon alle gewählt, alle abwählen)
  $("compareAllBtn").onclick = () => {
    const all = [...cmp.plan, ...cmp.vor].filter(x => !x.on);
    const every = all.every(x => cmp.sel.has(x.key));
    all.forEach(x => (every ? cmp.sel.delete(x.key) : cmp.sel.add(x.key)));
    renderCompare();
  };
  $("compareSendBtn").onclick = async () => {
    let picked = [...cmp.plan, ...cmp.vor].filter(x => !x.on && cmp.sel.has(x.key));
    if (!picked.length) return;
    const items = picked.map(x => ({ name: x.name, spec: x.spec, rows: x.rows, w: x.rows && app.shownWeek() }));
    const btn = $("compareSendBtn");
    if (!app.connected()) {
      const ok = await copyText(items.map(x => `${katName(x.name)} (${x.spec})`).join("\n"));
      $("compareDialog").close();
      return toast(ok ? `${items.length} Artikel kopiert – in Bring! einfügen` : "Kopieren nicht möglich");
    }
    btn.disabled = true;
    try {
      const lost = []; // «Milch: 500» – von Bring! nicht angenommen
      for (let i = 0; i < items.length; i += 40) {
        const res = await app.api("/bring/sync", { method: "POST", body: { items: items.slice(i, i + 40) } });
        lost.push(...(res.errors || []).map(x => x.slice(0, x.lastIndexOf(": "))));
      }
      picked = picked.filter(x => !lost.includes(x.name));
      if (!picked.length) throw new Error("nichts angekommen, bitte nochmals versuchen");
      // auch wenn der leere Artikel als Zutat aus dem Plan mitging: in Bring! gekauft = wieder da
      const names = new Set(picked.map(x => x.name.toLowerCase()));
      const sent = state.staples.filter(st => isLeer(st) && names.has(stapleTarget(st).toLowerCase()));
      sent.forEach(st => { st.sent = true; });
      if (sent.length) saveStaples();
      app.setBringList(await app.api("/bring/list"));
      $("compareDialog").close();
      if (app.shopMarked) { // gesendet: Vormerkung erledigt (Zeilen, deren Bring!-Name mitging)
        const sentNames = new Set(picked.map(x => x.name.toLowerCase()));
        state.shopping.filter(it => sentNames.has(bringPayload([it])[0].name.toLowerCase())).forEach(it => app.shopMarked.delete(it.name));
      }
      refresh();
      const undo = async () => {
        sent.forEach(st => { st.sent = false; });
        if (sent.length) saveStaples();
        const more = picked.filter(x => x.old != null); // stand schon drauf, nur die Menge wurde grösser
        await app.undoBring({ remove: picked.filter(x => x.old == null).map(x => x.name), restore: more.map(x => x.old) });
      };
      const undoOnce = async () => { clearInterval(undoTimer); undoLeft = 0; undoRun = null; renderTray(); await undo(); }; // nur einmal (Hinweis oder Knopf)
      toast(lost.length ? `${picked.length} auf Bring!, nicht angekommen: ${lost.map(katName).join(", ")}` : `${picked.length} auf Bring! ✓`, { label: "Rückgängig", run: undoOnce });
      startUndo(undo); // 10 Sekunden «Rückgängig» direkt im Knopf
    } catch (err) {
      toast(`Bring!: ${err.message}`);
    } finally {
      btn.disabled = false;
    }
  };

  // ---------------------------------------------------------------------------
  // Grundvorrat verwalten: hinzufügen und wegnehmen, nach Abteilung; Name antippen = leer / wieder da
  // ---------------------------------------------------------------------------
  function renderStaples() {
    const order = window.BRING_SECTION_ORDER || [], rank = s => (order.indexOf(s) + 1) || 99;
    const groups = {};
    state.staples.forEach((st, i) => (groups[sectionOf(st)] = groups[sectionOf(st)] || []).push(i));
    $("staplesList").innerHTML = Object.keys(groups).sort((a, b) => rank(a) - rank(b)).map(s => `<section class="vsec bsec" aria-label="${esc(s)}"><h3><span>${esc(s)}</span><small>${groups[s].length}</small></h3>
      ${groups[s].map(i => `<div class="vline">${vrow(i)}<button type="button" class="icon-btn" data-del="${i}" aria-label="${esc(label(state.staples[i]))} wegnehmen">✕</button></div>`).join("")}</section>`).join("");
    renderSugg();
  }
  $("openStaplesBtn").onclick = () => { renderStaples(); $("staplesDialog").showModal(); };
  $("staplesList").addEventListener("click", e => {
    const v = e.target.closest("[data-vleer]"), del = e.target.closest("[data-del]");
    if (v) return setLeer(+v.dataset.vleer);
    if (!del) return;
    const i = +del.dataset.del, [st] = state.staples.splice(i, 1);
    saveStaples();
    refresh();
    toast(`${label(st)} weggenommen`, { label: "Rückgängig", run: () => { state.staples.splice(Math.min(i, state.staples.length), 0, st); saveStaples(); refresh(); } });
  });

  // Hinzufügen mit Vorschlägen aus Bring!; Unbekanntes darf als eigener Artikel (ohne Bild) dazu
  const findExisting = name => state.staples.find(st => normName(stapleTarget(st)) === normName(name) || normName(st.name) === normName(name));
  function renderSugg() {
    const q = $("newStaple").value.trim();
    if (!q) { $("stapleSugg").innerHTML = ""; return; }
    const list = bringSuggest(q);
    const row = (name, own) => {
      const ex = findExisting(name);
      return `<li class="srow"><span class="simg sm${own ? " own" : ""}" aria-hidden="true">${esc(name.charAt(0))}</span>
        <span class="st"><b>${esc(name)}</b><small>${own ? "Eigener Artikel (ohne Bring!-Bild)" : esc((window.BRING_SECTIONS || {})[bringItemId(name)] || "Bring!")}</small></span>
        ${ex ? `<span class="badge">ist schon da${normName(ex.name) !== normName(name) ? ` (${esc(ex.name)})` : ""}</span>` : `<button type="button" class="btn dark sm" data-add="${esc(name)}">Hinzufügen</button>`}</li>`;
    };
    const exact = list.some(n => normName(n) === normName(q));
    $("stapleSugg").innerHTML = `<ul class="sugg" aria-label="Vorschläge aus Bring!">${list.map(n => row(n, false)).join("")}${exact ? "" : row(q, true)}</ul>`;
  }
  function addStaple(name) {
    const id = "custom-" + Date.now();
    state.staples.push({ id, name, category: "Eigene", in_stock: true, keywords: [name.toLowerCase()] });
    saveStaples();
    $("newStaple").value = "";
    toast(`${name} hinzugefügt`);
    refresh();
  }
  $("newStaple").addEventListener("input", renderSugg);
  $("stapleSugg").addEventListener("click", e => { const b = e.target.closest("[data-add]"); if (b) addStaple(b.dataset.add); });
  $("addStapleForm").addEventListener("submit", e => {
    e.preventDefault();
    renderSugg();
    const b = $("stapleSugg").querySelector("[data-add]");
    if (b) addStaple(b.dataset.add);
    else if ($("newStaple").value.trim()) toast("Ist schon im Grundvorrat");
  });

  // Offene Ansichten nach jedem Neuzeichnen nachführen (app.subscribe, siehe app.js)
  app.subscribe(() => {
    renderTray();
    if ($("staplesDialog").open) renderStaples();
  });

  // Leeres, das wir selbst von Bring! nehmen, ist nicht gekauft: ohne das hier gälte es als «wieder da»
  function markSent(names, on) {
    const set = new Set(names.map(n => n.toLowerCase()));
    const list = state.staples.filter(st => isLeer(st) && !!st.sent !== on && set.has(stapleTarget(st).toLowerCase()));
    list.forEach(st => { st.sent = on; });
    if (list.length) saveStaples();
  }
  // Bring! füllen per Knopf (Zeile in «Auf Bring!» antippen): weg oder wieder drauf.
  // Wegnehmen nur, was der Bot selbst gesetzt hat. Rückgabe: "on", "off", "foreign" oder null (Fehler).
  async function toggleOnBring(target, spec, rows) {
    try {
      let result;
      if (onBringNow(target)) {
        const r = await app.api("/bring/remove", { method: "POST", body: { names: [target] } });
        if (r.notMine && r.notMine.length) {
          toast(`${katName(target)} hat jemand anderes auf Bring! gesetzt – dort abhaken`);
          result = "foreign";
        } else {
          toast(`${katName(target)} von Bring! genommen – nochmals antippen legt es zurück`);
          markSent([target], false);
          result = "off";
        }
      } else {
        const r = await app.api("/bring/sync", { method: "POST", body: { items: [{ name: target, spec: spec || "", rows, w: rows && app.shownWeek() }] } });
        if (r.ok === false) throw new Error(`${katName(target)} ist nicht angekommen`);
        markSent([target], true);
        toast(`${katName(target)} auf Bring! ✓`);
        result = "on";
      }
      app.setBringList(await app.api("/bring/list"));
      return result;
    } catch (err) {
      toast(`Bring!: ${err.message}`);
      return null;
    }
  }

  Object.assign(app, { stapleTarget, onBringNow, markSent, toggleOnBring, vorratShopHtml, leerShopHtml, onBringVorratHtml, renderTray, openCompare });
})();
