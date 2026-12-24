// Obsonare – Einkauf: Liste (zu kaufen / auf Bring! / Grundvorrat), kopieren, Bring! füllen per Teilen/Kopieren.
// Teil der App (Aufbau und Namensraum BF_APP: siehe Kopf von app.js).
(() => {
  "use strict";
  const app = window.BF_APP;
  if (!app) return;
  const { isoWeek, plusWeek, bringPayload, isOpenWeek, state, $, esc, toast, copyText, toBuyItems, listLine, refresh, CORE, DAYS, STORE, load, save } = app;
  // Sortierung (pro Handy): nach Rezept wie im Plan oder nach Kategorie wie in Bring!
  const sortMode = () => (load(STORE.KEYS.SHOP_SORT_KEY, "rezept") === "kat" ? "kat" : "rezept");
  // In «Kaufen» angetippt = für Bring! vorgemerkt (durchgestrichen, bleibt stehen); gesendet wird erst mit dem Knopf
  // unten rechts. Gemerkt wird der Bring!-Name (wie in der Gegenüberstellung).
  const marked = new Set();
  const bringName = it => bringPayload([it])[0].name;

  // «Auf Bring!» zeigt die ganze Liste: was jemand direkt in Bring! eingetragen hat, steht unten nur zum Anschauen –
  // abgehakt und eingekauft wird in der Bring!-App (Joshua 24.12.)
  function otherHtml(onBring, unneeded) {
    const skip = new Set(unneeded);
    const other = CORE.otherOnBring(state.bringItems, onBring, state.staples.map(app.stapleTarget)).filter(n => !skip.has(n));
    if (!other.length) return "";
    return `<section class="vsec other"><h3><span>Sonst noch auf Bring!</span><small>${other.length}</small></h3>${other.map(n =>
      `<div class="vrow ro" data-other="${esc(n)}"><span class="l">${esc((window.BRING_CATALOG || {})[n] || n)}</span><span class="r">${esc((state.bringSpecs || {})[n.toLowerCase()] || "")}</span></div>`).join("")}</section>`;
  }

  const catName = n => (window.BRING_CATALOG || {})[n] || n;
  // Gericht nach dem Senden gewechselt (Issue #95): was der Plan nicht mehr braucht, auf Wunsch von Bring! nehmen
  const unneededNow = () => CORE.noLongerNeeded(state.sentInfo, app.shownWeek(), state.bringItems, state.shopping);
  function unneededHtml(list) {
    if (!list.length) return "";
    return `<section class="vsec unneeded"><h3><span>Auf Bring!, aber nicht mehr im Plan</span><small>${list.length}</small></h3>
      <div class="vrow ro"><span class="l">${esc(list.map(catName).join(", "))}</span><button type="button" class="btn" data-unneeded="1">Wegnehmen</button></div></section>`;
  }
  async function takeUnneeded() {
    const list = unneededNow(), before = list.map(app.sentBefore);
    try {
      await app.api("/bring/remove", { method: "POST", body: { names: list.slice(0, 40) } });
      app.setBringList(await app.api("/bring/list"));
      refresh();
      toast(`${list.length} von Bring! genommen`, { label: "Rückgängig", run: async () => {
        await app.api("/bring/sync", { method: "POST", body: { items: before } });
        app.setBringList(await app.api("/bring/list"));
        refresh();
      } });
    } catch (e) { toast(`Bring!: ${e.message}`); }
  }
  // In Bring! abgehakt = gekauft (Issue #93), für die ganze WG. Doch nicht gekauft? Antippen = wieder unter «Kaufen»
  function boughtHtml() {
    const list = state.shopping.filter(it => it.isBought);
    if (!list.length) return "";
    const open = app.foldOpen("bought");
    return `<div class="vall"><button type="button" class="fold vall-sum" data-fold="bought" aria-expanded="${open}">Gekauft <small>${list.length}</small></button><div${open ? "" : " hidden"}>${list.map(it =>
      `<button type="button" class="vrow" data-unbuy="${esc(it.name)}" data-unit="${esc(it.unit)}" aria-label="${esc(it.name)}: doch noch kaufen"><span class="l">${esc(it.name)}</span><span class="r">${esc(it.spec)}</span></button>`).join("")}<p class="hint vfoot">In Bring! abgehakt. Antippen = doch noch kaufen.</p></div></div>`;
  }
  async function unbuy(name, unit) {
    try {
      const r = await app.api("/bring/unbuy", { method: "POST", body: { week: app.shownWeek(), name, unit } });
      state.boughtWeeks = r.bought || {};
      refresh();
      toast(`${name} steht wieder unter «Kaufen»`);
    } catch (e) { toast(`Bring!: ${e.message}`); }
  }

  // ---------------------------------------------------------------------------
  // Rendering: Einkauf
  // ---------------------------------------------------------------------------
  // Drei Bereiche wie bisher: «Kaufen» (aus dem Plan + knapper Vorrat), «Auf Bring!», «Vorrat» (Liste aus app_vorrat.js)
  function renderShop() {
    const toBuy = toBuyItems();
    const onBring = state.shopping.filter(it => (it.isOnBring || it.now) && !it.isStaple).map(it => (it.now ? { ...it, isOnBring: true, spec: it.now } : it));
    const unneeded = unneededNow();
    const knapp = app.knappShopHtml();
    const vorrat = app.vorratShopHtml();
    const vorratOnBring = app.onBringVorratHtml(); // Vorrat, der schon auf Bring! steht (Issue #37)
    $("cntToBuy").textContent = toBuy.length + knapp.count;
    $("cntOnBring").textContent = state.bringItems.length; // Einträge auf Bring!, nicht Zeilen (Lauch für 2 Gerichte = 1)
    $("cntStaples").textContent = vorrat.count;
    $("shopSummary").textContent = state.viewNext ? `Nächste Woche (KW ${isoWeek(plusWeek())})` : "";
    document.querySelectorAll("#shopSort [data-sort]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.sort === sortMode())));
    $("shopTool").innerHTML = state.shopFilter === "staples" ? app.cookSwHtml() : ""; // «Woche gekocht» oben, nur im Vorrat
    $("hofBtn").hidden = state.shopFilter === "staples"; // Hofläden & Märkte nur bei Kaufen / Auf Bring!
    document.querySelectorAll("#tab-shop .seg button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.filter === state.shopFilter)));
    app.renderTray();

    if (state.shopFilter === "staples") {
      $("shopList").innerHTML = vorrat.html;
      return;
    }
    const items = state.shopFilter === "toBuy" ? toBuy : onBring;
    const toBuyTab = state.shopFilter === "toBuy", bought = toBuyTab ? boughtHtml() : "";
    const extra = unneededHtml(unneeded) + (toBuyTab ? knapp.html : vorratOnBring.html + otherHtml(onBring, unneeded));
    if (items.length === 0) {
      // Woche noch leer: nicht «Nichts mehr zu kaufen», sondern zum Plan (App-Prüfung 10.12.)
      if (state.shopFilter === "toBuy" && isOpenWeek(state.plan)) {
        $("shopList").innerHTML = `<div class="empty" id="shopNoPlan">Noch nichts geplant – der Einkauf kommt aus dem Plan.<br><button type="button" class="btn" data-goplan="1" style="margin-top:10px">Zum Plan</button></div>` + extra + bought;
        return;
      }
      const msg = state.shopFilter === "toBuy" ? "Nichts mehr zu kaufen. 🎉" : "Auf Bring! steht noch nichts.";
      $("shopList").innerHTML = (extra ? "" : `<div class="empty">${msg}</div>`) + extra + bought;
      return;
    }
    // nach Gericht (Reihenfolge des Plans) oder nach Kategorie (wie in Bring!); Gemeinsames unter «Für mehrere Gerichte»
    const daysOf = title => state.plan.map((d, i) => (d && d.title === title && !d.empty ? DAYS[i].slice(0, 2) : "")).filter(Boolean).join(", ");
    const groups = sortMode() === "kat" ? CORE.groupByCategory(items) : CORE.groupByDish(items, state.plan);
    $("shopList").innerHTML = (extra ? `<h3 class="vplan">Aus dem Plan</h3>` : "") + groups.map(g => `
      <div class="aisle dish">
        <h3>${g.several || g.cat || g.title === "Sonstiges" ? esc(g.title) : `<span class="dd-day">${esc(daysOf(g.title))}</span> ${esc(g.title)}`}</h3>
        ${g.items.map(it => { const mk = state.shopFilter === "toBuy" && marked.has(it.name); return `<button type="button" class="item tap-item${it.isOnBring ? " on" : ""}${mk ? " marked" : ""}" data-shop="${esc(it.name)}" aria-pressed="${it.isOnBring || mk}"><span>${esc(it.name)}${g.several ? `<small class="from">${esc((it.from || []).length)} Gerichte</small>` : ""}</span><span class="amt">${esc(it.spec)}${it.now && state.shopFilter === "toBuy" ? `<small class="from">auf Bring! erst ${esc(it.now)}</small>` : ""}</span></button>`; }).join("")}
      </div>`).join("") + extra + bought;
  }

  // ---------------------------------------------------------------------------
  // Einkauf & Grundvorrat
  // ---------------------------------------------------------------------------
  document.querySelector("#tab-shop .seg").addEventListener("click", e => {
    const b = e.target.closest("[data-filter]");
    if (!b) return;
    state.shopFilter = b.dataset.filter;
    renderShop();
    app.reloadBring();
  });
  $("shopSort").addEventListener("click", e => {
    const b = e.target.closest("[data-sort]");
    if (!b) return;
    save(STORE.KEYS.SHOP_SORT_KEY, b.dataset.sort);
    renderShop();
  });
  $("shopList").addEventListener("click", e => { if (e.target.closest("[data-goplan]")) document.querySelector('.bnav [data-tab="plan"]').click(); });
  // Wischen nach links/rechts wechselt den Reiter: Kaufen ⇄ Auf Bring! ⇄ Vorrat
  (() => {
    const order = ["toBuy", "onBring", "staples"];
    let x0 = null, y0 = null;
    const tab = $("tab-shop");
    tab.addEventListener("touchstart", e => { if (e.touches.length === 1) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; } else x0 = null; }, { passive: true });
    tab.addEventListener("touchend", e => {
      if (x0 == null || document.querySelector("dialog[open]") || app.zoomed()) return;
      const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
      x0 = null;
      if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      const k = order.indexOf(state.shopFilter) + (dx < 0 ? 1 : -1);
      if (k < 0 || k > 2) return;
      state.shopFilter = order[k];
      renderShop();
      app.reloadBring();
    }, { passive: true });
  })();

  $("copyListBtn").onclick = async () => {
    const items = toBuyItems();
    const ok = await copyText(items.map(listLine).join("\n"));
    toast(ok ? `${items.length} Artikel kopiert` : "Kopieren nicht möglich");
  };

  $("shopList").addEventListener("click", async e => {
    if (e.target.closest("[data-unneeded]")) { e.target.closest("button").disabled = true; return takeUnneeded(); }
    const ub = e.target.closest("[data-unbuy]");
    if (ub) { ub.disabled = true; return unbuy(ub.dataset.unbuy, ub.dataset.unit); }
    const b = e.target.closest("[data-shop]");
    if (!b || b.disabled) return;
    const it = state.shopping.find(x => x.name === b.dataset.shop);
    if (!it) return;
    if (state.shopFilter === "toBuy") { // vormerken statt sofort senden
      // pro Zeile vormerken (nicht pro Bring!-Name: Grillkäse und Gruyère sind auf Bring! beide «Käse», Issue 27.11.)
      const k = it.name;
      if (marked.has(k)) marked.delete(k); else marked.add(k);
      toast(marked.has(k) ? `${it.name}: vorgemerkt – mit «Auf Bring!» unten rechts senden` : `${it.name}: nicht mehr vorgemerkt`);
      return renderShop();
    }
    if (!app.connected()) return toast("Ohne WG-Server: «Bring! füllen» → Teilen/Kopieren");
    b.disabled = true;
    const [payload] = bringPayload([it]);
    await app.toggleOnBring(payload.name, payload.spec, payload.rows);
    refresh();
  });

  // ---------------------------------------------------------------------------
  // Bring! füllen (Übergabe per Teilen / Kopieren)
  // ---------------------------------------------------------------------------
  function openHandoff() {
    const items = toBuyItems();
    $("handoffSubtitle").textContent = `${items.length} Artikel · Teilen-Menü, Kopieren oder direkt in Bring! einfügen`;
    $("handoffPreview").textContent = items.map(listLine).join("\n");
    $("handoffDialog").showModal();
  }

  $("syncBtn").onclick = () => (app.connected() ? app.syncToBring() : openHandoff());

  $("shareListBtn").onclick = async () => {
    const text = toBuyItems().map(listLine).join("\n");
    if (navigator.share) {
      try {
        await navigator.share({ title: "BringFresh Einkaufsliste", text });
        return;
      } catch (e) { /* abgebrochen → kopieren */ }
    }
    toast((await copyText(text)) ? "Liste kopiert" : "Kopieren nicht möglich");
  };

  $("copyOnlyBtn").onclick = async () => {
    const items = toBuyItems();
    toast((await copyText(items.map(listLine).join("\n"))) ? `${items.length} Artikel kopiert` : "Bitte Text oben markieren und kopieren");
  };

  $("copyOpenBringBtn").onclick = async () => {
    await copyText(toBuyItems().map(listLine).join("\n"));
    toast("Kopiert – Bring! wird geöffnet");
    setTimeout(() => { location.href = "bring://"; }, 300);
  };

  // Bring!-Namen der vorgemerkten Zeilen (für den Bring!-Knopf und die Gegenüberstellung)
  const markedBring = () => new Set(state.shopping.filter(it => marked.has(it.name)).map(bringName));
  Object.assign(app, { shopMarked: marked, markedBring, renderShop, openHandoff });
})();
