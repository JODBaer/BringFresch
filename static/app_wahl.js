// Obsonare – Wochenwahl (Memory): 14 Saison-Gerichte, Stimmen der WG, Bilder, Top 7 -> Plan.
// Teil der App (Aufbau und Namensraum BF_APP: siehe Kopf von app.js).
(() => {
  "use strict";
  const app = window.BF_APP;
  if (!app) return;
  const { CORE, weekKey, DAYS, STORE, load, save, VOTE_KEY, ME_KEY, state, savePlan, $,
    recipeLinkLabel, recipeHref, esc, currentMonth, initialsMap, toast, allRecipes, makeDay, DIET_LABEL, refresh,
    recipeById, dietGroup, nextWeekKey, canPlanNext, shownWeek } = app;

  // ---------------------------------------------------------------------------
  // Wochenwahl (Memory): 14 Saison-Gerichte, alle tippen Favoriten an, Top 7 → Plan
  // ---------------------------------------------------------------------------
  const GRID_SIZE = 14;
  const PLAN_SIZE = 7;


  // Ersatz-Gericht: zuerst saisonal + gleiche Gruppe, dann saisonal, dann irgendeins
  // quick = Schnelles/Reste (Pizza, Nuggets, Gnocchi …): eigener Topf, damit sie das Saison-Memory nicht fluten
  const backupRecipe = (group, excludeIds, quick = false) => CORE.backupRecipe(allRecipes(), group, excludeIds, quick, currentMonth());

  // 14 Kandidaten: halb vegi (inkl. vegan), halb Fleisch, saisonal zuerst
  const QUICK_SLOTS = 2; // pro Woche 2 schnelle Sachen / Resteessen im Memory
  const MIN_SIMPLE = 5; // mindestens 5 von 14 einfach (Joshua 25.11.)
  const pickCandidates = () => CORE.pickCandidates(allRecipes(), currentMonth(), GRID_SIZE, QUICK_SLOTS, MIN_SIMPLE);
  // ohne Unbekanntes und ohne doppelte Gerichte, wieder auf 14 aufgefüllt
  const cleanCandidates = ids => CORE.cleanCandidates(allRecipes(), ids, currentMonth(), GRID_SIZE, QUICK_SLOTS, MIN_SIMPLE);
  // Liste vom WG-Server mit demselben Gericht zweimal (alte Version hat beim Mischen doppelt gezogen)?
  function hasDuplicateDish(ids) {
    const known = ids.map(recipeById).filter(Boolean);
    return known.some((r, i) => known.findIndex(o => CORE.sameDish(o, r)) !== i);
  }

  const voteKey = week => `${VOTE_KEY}_${week}`;
  function loadVote() {
    const week = shownWeek();
    const saved = load(voteKey(week), null);
    if (saved && saved.week === week && Array.isArray(saved.candidates)) {
      saved.candidates = cleanCandidates(saved.candidates);
      return saved;
    }
    const carry = carryIds(week).filter(id => recipeById(id)).slice(0, 4);
    return { week, candidates: carry.length ? cleanCandidates([...carry, ...pickCandidates()].slice(0, GRID_SIZE)) : pickCandidates(), votes: {} };
  }

  state.vote = null;
  state.votePush = null; // vom WG-Server: { pushers: wer Meldungen hat, nudged: wer heute angestupst ist } (app_push.js)
  const saveVote = () => save(voteKey(state.vote.week), state.vote);

  // Mit dem Worker abgleichen: Kandidaten + Stimmen aller holen, eigene Stimme bleibt lokal führend
  async function pullVote() {
    if (!app.connected() || !state.vote) return;
    const v = state.vote; // Woche kann während des Wartens wechseln: nur in die Wahl schreiben, die angefragt wurde
    try {
      const remote = await app.api(`/week/${v.week}`);
      if (v !== state.vote) return;
      if (!remote.candidates) {
        await app.api(`/week/${v.week}/candidates`, { method: "PUT", body: { candidates: v.candidates } });
      } else if (hasDuplicateDish(remote.candidates)) {
        // doppelte Karten auf dem Server: bereinigen und für alle zurückschreiben
        v.candidates = cleanCandidates(remote.candidates);
        app.api(`/week/${v.week}/candidates`, { method: "PUT", body: { candidates: v.candidates } }).catch(e => app.setSyncStatus(e.message, false));
      } else {
        // Unbekanntes (z.B. eigenes Rezept, das hier noch fehlt) nur ausblenden, nicht vom Server löschen
        const list = remote.candidates.map(recipeById).filter(Boolean);
        // Was ich gewählt habe, bleibt in der Wahl: ohne Netz oder zugleich mit jemand anderem dazugelegt, fehlt es auf dem Server
        const added = v.candidates.filter(id => myVote().likes.includes(id) && recipeById(id) && !list.some(r => CORE.sameDish(r, recipeById(id))));
        v.candidates = [...remote.candidates.filter(id => recipeById(id)), ...added];
        if (added.length) await app.api(`/week/${v.week}/candidates`, { method: "PUT", body: { candidates: [...remote.candidates, ...added] } });
      }
      state.votePush = { pushers: remote.pushers || [], nudged: remote.nudged || [] };
      const me = myId();
      Object.entries(remote.votes || {}).forEach(([member, mv]) => {
        if (member !== me || !v.votes[me]) v.votes[member] = mv;
      });
      saveVote();
      if ($("voteDialog").open) renderVote();
    } catch (e) {
      app.setSyncStatus(e.message, false);
    }
  }

  // Pro Person ein eigener Timer: wechselt «Ich bin» innerhalb von 0.5 s, geht die Stimme davor nicht verloren
  const votePushTimers = {};
  function pushMyVote() {
    if (!app.connected()) return;
    const id = myId(), v = state.vote; // die Woche kann in der halben Sekunde wechseln
    v.unsent = { ...v.unsent, [id]: Date.now() };
    save(voteKey(v.week), v);
    clearTimeout(votePushTimers[id]);
    votePushTimers[id] = setTimeout(() => {
      delete votePushTimers[id];
      sendVote(v, id);
    }, 500);
  }
  // Ohne Netz gewählt oder die App gleich geschlossen: beim nächsten Abgleich nachholen (diese und nächste Woche)
  function sendUnsentVotes() {
    [weekKey(), app.nextWeekKey()].forEach(week => {
      const v = state.vote && state.vote.week === week ? state.vote : load(voteKey(week), null);
      if (v && v.votes) Object.keys(v.unsent || {}).forEach(id => { if (!votePushTimers[id]) sendVote(v, id); });
    });
  }
  // «unsent» bleibt gespeichert, bis der Server die Stimme hat
  async function sendVote(v, id) {
    const at = v.unsent && v.unsent[id];
    try {
      await app.api(`/week/${v.week}/vote/${encodeURIComponent(id)}`, { method: "PUT", body: v.votes[id] || { likes: [], days: {} } });
      if (v.unsent && v.unsent[id] === at) { delete v.unsent[id]; save(voteKey(v.week), v); }
    } catch (e) {
      app.setSyncStatus(e.message, false);
    }
  }

  function pushCandidates() {
    if (!app.connected()) return;
    app.api(`/week/${state.vote.week}/candidates`, { method: "PUT", body: { candidates: state.vote.candidates } }).catch(e => app.setSyncStatus(e.message, false));
  }

  function myId() {
    const saved = load(ME_KEY, null);
    return state.members.some(m => m.id === saved) ? saved : state.members[0].id;
  }

  function myVote() {
    const id = myId();
    state.vote.votes[id] = state.vote.votes[id] || { likes: [], days: {} };
    return state.vote.votes[id];
  }

  const votersOf = recipeId => CORE.votersOf(state.members, state.vote.votes, recipeId);

  const ranking = () => CORE.ranking(state.vote.candidates, state.members, state.vote.votes);

  // Bilder zu den Gerichten: der WG-Server holt sie einmal von der Rezeptseite; das Handy merkt sie sich (Cache «bf-img»)
  const imgCache = new Map(); // source_url -> Objekt-URL, "" = kein Bild
  const imgState = u => (imgCache.has(u) ? (imgCache.get(u) ? " ok" : " none") : "");
  // ohne Bild: ein passendes Emoji auf ruhiger Fläche (Reste, Pizza, Pasta, Suppe, Curry, Salat, Fisch, Fleisch, sonst Gemüse)
  function dishEmoji(r) {
    const t = `${r.title || ""} ${(r.ingredients || []).map(i => i.name).join(" ")}`.toLowerCase();
    if (r.is_leftovers) return "♻️";
    const rules = [[/müesli|muesli/, "🥣"], [/café complet|kaffee/, "☕"], [/fondue|raclette|käseschnitt/, "🧀"], [/abendbrot|toast|fotzel/, "🥪"], [/pizza|flammkuchen/, "🍕"], [/dumpling|maultasch|gyoza/, "🥟"], [/nugget|schnitzel|cordon/, "🍗"], [/spaghetti|penne|pasta|nudel|magronen|hörnli|lasagne|orecchiette|pappardelle|gnocchi/, "🍝"], [/suppe|eintopf|voressen/, "🍲"], [/curry|dal\b|massaman/, "🍛"], [/risotto|reis\b/, "🍚"], [/salat/, "🥗"], [/rösti|gschwellti|kartoffel/, "🥔"], [/lachs|fisch|forelle|thun|kabeljau|saibling|seeteufel/, "🐟"], [/poulet|huhn|chicken/, "🍗"], [/burger|wrap|quesadilla|tortilla/, "🌯"], [/wähe|quiche|tarte|gratin/, "🥧"]];
    const hit = rules.find(([re]) => re.test(t));
    return hit ? hit[1] : r.diet === "fleisch" ? "🥩" : "🥕";
  }
  const imgLoading = new Set();
  // Bild verkleinern (Joshua 19.11.: «darfst komprimieren»): höchstens 480 px, WebP ~0.72 – nur auf dem Handy, nie im Repo
  async function shrinkImage(blob) {
    try {
      if (!window.createImageBitmap || !blob || !blob.size) return blob;
      const bmp = await createImageBitmap(blob);
      const k = Math.min(1, 480 / Math.max(bmp.width, bmp.height));
      if (k >= 1 && blob.size < 60000) return blob;
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      const out = await new Promise(r => c.toBlob(r, "image/webp", 0.72));
      return out && out.size && out.size < blob.size ? out : blob;
    } catch (e) { return blob; }
  }
  const IMG_CACHE = "bf-img-s"; // verkleinerte Bilder; die alte Ablage «bf-img» (Originalgrösse) wird einmal gelöscht
  try { if (window.caches) caches.delete("bf-img").catch(() => {}); } catch (e) { /* ohne Cache */ }
  async function loadImg(u) {
    const req = `${state.sync.url.replace(/\/+$/, "")}/img?url=${encodeURIComponent(u)}`;
    let cache = null;
    try { cache = window.caches ? await caches.open(IMG_CACHE) : null; } catch (e) { /* ohne Cache */ }
    let res = cache ? await cache.match(req).catch(() => null) : null;
    let blob;
    if (res) blob = await res.blob();
    else {
      const r = await fetch(req, { headers: { "X-WG-PIN": state.sync.pin, ...(state.sync.wg ? { "X-WG": state.sync.wg } : {}) } });
      if (r.status === 204 || r.status === 404) { imgCache.set(u, ""); return; } // kein Bild zu diesem Rezept
      if (!r.ok) return; // später nochmals
      const orig = await r.blob();
      blob = await shrinkImage(orig);
      if (cache) await cache.put(req, new Response(blob, { headers: { "Content-Type": blob.type || "image/jpeg" } })).catch(() => {});
      // kleinere Fassung zurück auf den WG-Server (Cloudflare), damit dort und auf den anderen Handys nur noch die kleine liegt
      if (blob !== orig && blob.size < orig.size && !r.headers.get("X-Img-Small")) {
        fetch(req, { method: "PUT", headers: { "Content-Type": blob.type, "X-WG-PIN": state.sync.pin, ...(state.sync.wg ? { "X-WG": state.sync.wg } : {}) }, body: blob }).catch(() => {});
      }
    }
    imgCache.set(u, URL.createObjectURL(blob));
  }
  // Bild-Fläche zu einem Rezept (Wochenwahl, «Alle Rezepte», Katalog, Menü-Blatt): Bild vom WG-Server oder passendes Emoji
  function imgSpan(r, cls = "vimg") {
    const emoji = dishEmoji(r);
    const u = (app.connected() && r.source_url) || "";
    return u
      ? `<span class="${cls}${imgState(u)}" data-img="${esc(u)}" data-emoji="${emoji}" aria-hidden="true"${imgCache.get(u) ? ` style="background-image:url(${imgCache.get(u)})"` : ""}></span>`
      : `<span class="${cls} none" data-emoji="${emoji}" aria-hidden="true"></span>`;
  }
  // Bilder in einem Bereich erst laden, wenn sie sichtbar werden (höchstens 6 gleichzeitig – Issue #9: mit 3 dauerte die Wochenwahl lange). root = scrollender Bereich.
  const watchers = new Map();
  function watchImages(container, root, stop = false) {
    if (!container) return;
    const old = watchers.get(container);
    if (old) { old.disconnect(); watchers.delete(container); }
    if (stop || typeof IntersectionObserver === "undefined") return;
    const show = u => container.querySelectorAll("[data-img]").forEach(e => {
      if (e.dataset.img !== u || !imgCache.has(u)) return;
      const src = imgCache.get(u);
      e.classList.remove("ok", "none"); e.classList.add(src ? "ok" : "none");
      if (src) e.style.backgroundImage = `url(${src})`;
    });
    const queue = [];
    let running = 0;
    const pump = () => {
      while (running < 6 && queue.length) {
        const u = queue.shift();
        if (imgCache.has(u)) { show(u); continue; }
        running++;
        loadImg(u).catch(() => {}).finally(() => { running--; show(u); pump(); });
      }
    };
    const ob = new IntersectionObserver(entries => entries.forEach(en => {
      if (!en.isIntersecting) return;
      ob.unobserve(en.target);
      const u = en.target.dataset.img;
      if (imgCache.has(u)) show(u); else if (!queue.includes(u)) { queue.push(u); pump(); }
    }), { root: root || null, rootMargin: "200px" });
    container.querySelectorAll("[data-img]:not(.ok):not(.none)").forEach(e => ob.observe(e));
    watchers.set(container, ob);
  }
  async function loadVoteImages() {
    const todo = [...new Set([...document.querySelectorAll("#voteGrid .vimg[data-img]")].map(e => e.dataset.img))]
      .filter(u => !imgCache.has(u) && !imgLoading.has(u));
    const show = u => document.querySelectorAll("#voteGrid .vimg[data-img]").forEach(e => {
      if (e.dataset.img !== u || !imgCache.has(u)) return;
      const src = imgCache.get(u);
      e.className = `vimg${src ? " ok" : " none"}`;
      if (src) e.style.backgroundImage = `url(${src})`;
    });
    const worker = async () => {
      for (let u; (u = todo.shift()); ) {
        imgLoading.add(u);
        try { await loadImg(u); } catch (e) { /* offline: Fläche bleibt grau */ }
        imgLoading.delete(u);
        show(u);
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker)); // höchstens 6 gleichzeitig (Issue #9)
  }

  let voteOpen = null; // umgedrehte Memory-Karte (Gericht-ID)
  function renderVote() {
    state.vote.candidates = state.vote.candidates.filter(id => recipeById(id)); // inzwischen gelöschtes Rezept: nur ausblenden
    const short = initialsMap();
    const mine = myVote();
    $("voteSubtitle").textContent = `KW ${+state.vote.week.split("W")[1]}${state.viewNext ? " (nächste Woche)" : ""} · die Top ${PLAN_SIZE} kommen in den Plan`;
    $("voteMe").innerHTML = state.members.map(m => `<option value="${esc(m.id)}"${m.id === myId() ? " selected" : ""}>${esc(m.name)}</option>`).join("");
    $("voteMine").textContent = `${mine.likes.length} gewählt`;
    $("voteGridTitle").textContent = `Diese Woche · KW ${+state.vote.week.split("W")[1]}`;
    $("voteGridCount").textContent = state.vote.candidates.length;

    $("voteGrid").innerHTML = state.vote.candidates.map(id => {
      const r = recipeById(id);
      const on = mine.likes.includes(id);
      const wish = mine.days[id];
      // Memory-Karte: Umdrehen = wählen. Umgedreht nimmt sie eine ganze Zeile ein;
      // hinten Wunschtag (oder «egal») und «Doch nicht». Antippen irgendwo dreht zurück (bleibt gewählt).
      const href = recipeHref(r);
      const nt = app.nutritionOf(r); // achte ich auf Kalorien/Protein? Dann steht es auf der Karte («proteinreich», «leicht» …)
      const meta = `${r.is_leftovers ? "♻️ Reste" : r.quick ? "⚡ schnell" : DIET_LABEL[r.diet] || "Vegi"} · ${CORE.timeText(r)}${nt && nt.tag ? ` · <span class="ntag${/wenig|reichhaltig/.test(nt.tag) ? " warn" : ""}">${nt.tag}</span>` : ""}`;
      const band = `<span class="vband"><span class="vbt">${esc(r.title)}</span><span class="vbm">${meta}</span></span>${href
        ? `<a class="vgo" href="${esc(href)}" target="_blank" rel="noopener" aria-label="${esc(recipeLinkLabel(r))}" title="${esc(recipeLinkLabel(r))}">🌐</a>` : ""}`;
      return `
        <div class="vcard${on ? " on" : ""}${voteOpen === id ? " open" : ""}" data-id="${esc(id)}">
          <div class="vflip">
            <div class="vfront" role="button" tabindex="0" aria-label="${esc(r.title)} ${on ? "umdrehen" : "wählen"}">
              ${imgSpan(r)}
              <span class="vshade" aria-hidden="true"></span>
              ${band}
              ${on && wish != null ? `<span class="vwish">${DAYS[wish].slice(0, 2)}</span>` : ""}
              ${CORE.isSimple(r) ? `<span class="vtag easy${on && wish != null ? " low" : ""}">einfach</span>` : CORE.timeBadge(r) ? `<span class="vtag${on && wish != null ? " low" : ""}">${CORE.timeBadge(r)}</span>` : ""}
              <span class="vv">${votersOf(id).map(m => `<span class="mini" title="${esc(m.name)}">${esc(short[m.id])}</span>`).join("")}</span>
            </div>
            <div class="vback" role="group" aria-label="${esc(r.title)}">
                <span class="ab-t vt${app.recipeCards.longT(r)}">${esc(r.title)}</span>
                <span class="ab-m vm">${meta}</span>
                <span class="days-l">${on ? "✓ Gewählt · Wunschtag?" : "Nicht gewählt"}</span>
                ${on ? `<span class="days-pick" role="group" aria-label="Wunschtag">${DAYS.map((d, i) => `<button type="button" data-wish="${esc(id)}" data-day="${i}" aria-pressed="${wish === i}">${d.slice(0, 2)}</button>`).join("")}<button type="button" class="egal" data-wish="${esc(id)}" data-day="-1" aria-pressed="${wish == null}">egal</button></span>` : ""}
                <span class="ab-row"><button class="vpick" type="button" data-like="${esc(id)}" aria-pressed="${on}">${on ? "Doch nicht" : "Wählen"}</button>${app.recipeCards.goLink(r)}</span>
            </div>
          </div>
        </div>`;
    }).join("");

    loadVoteImages();
    renderMore();
    const voted = state.members.filter(m => ((state.vote.votes[m.id] || {}).likes || []).length > 0);
    $("voteWho").textContent = `${voted.length} von ${state.members.length} haben gewählt`;
    if (app.renderNudge) app.renderNudge(); // «👋 … anstupsen» (app_push.js)
    const rank = ranking();
    const days = topDays(rank);
    const carried = new Set(carryIds(state.vote.week));
    const dayOf = Object.fromEntries(Object.entries(days).map(([id, d]) => [d, id]));
    const WHY = { wish: "★", home: "🏠" };
    $("voteRank").innerHTML = rank.map((x, k) => {
      const r = recipeById(x.id);
      const top = k < PLAN_SIZE, d = days[x.id];
      const why = top && d != null ? WHY[picked[x.id] === d ? "" : CORE.dayReason(x.id, d, state.plan, state.members, state.vote.votes)] || "" : "";
      const chip = top && d != null
        ? `<button type="button" class="rday" data-rday="${esc(x.id)}" aria-expanded="${dayOpen === x.id}" aria-label="Tag für ${esc(r.title)}: ${DAYS[d]}">${DAYS[d].slice(0, 2)}${why ? `<span class="why" aria-hidden="true">${why}</span>` : ""} ▾</button>`
        : "<span></span>";
      const pick = top && dayOpen === x.id
        ? `<div class="rpick" role="group" aria-label="Tag wählen">${DAYS.map((n, i) => {
            const other = dayOf[i];
            const lbl = other == null ? "frei" : other === x.id ? "hier" : (recipeById(other) || { title: "" }).title.split(" ")[0];
            return `<button type="button" data-rpick="${esc(x.id)}" data-day="${i}" aria-pressed="${d === i}">${n.slice(0, 2)}<small>${esc(lbl)}</small></button>`;
          }).join("")}<span class="rpick-hint">Belegter Tag = die zwei Gerichte tauschen</span></div>`
        : "";
      return `<div class="rank-row${top ? "" : " out"}">
        <span class="n">${k + 1}</span><span class="t">${esc(r.title)}${carried.has(x.id) ? ` <small class="carried">von letzter Woche</small>` : ""}</span>
        <span class="vv">${x.voters.map(m => `<span class="mini">${esc(short[m.id])}</span>`).join("")}</span>
        ${chip}${pick}
      </div>`;
    }).join("");
  }

  // ---------------------------------------------------------------------------
  // Weitere Rezepte unter der Wahl (Joshua 16.12.: «gleich wie die Rezepte aufgebaut, nur zwei Spalten»): Suche, Ordnen,
  // Filter und Abschnitte wie im Reiter Rezepte (Bausteine app.recipeCards aus app_alle.js), ohne die Gerichte der Wahl.
  // Karte antippen = umdrehen, «Wählen» = kommt in die Wochenwahl und ist gleich meine Stimme.
  // ---------------------------------------------------------------------------
  let moreQuery = "", moreOpen = null;
  const moreClosed = new Set(), moreMore = new Set();
  function moreCard(r, month) {
    const id = String(r.id);
    const meta = `${r.is_leftovers ? "♻️" : r.quick ? "⚡" : DIET_LABEL[r.diet] || "Vegi"} · ${CORE.timeText(r)}`;
    return `
      <div class="vcard acard${moreOpen === id ? " open" : ""}${app.inSeason(r, month) ? "" : " off"}" data-id="${esc(id)}">
        <div class="vflip">
          <div class="vfront" role="button" tabindex="0" aria-label="${esc(r.title)} ansehen">
            ${imgSpan(r)}<span class="vshade" aria-hidden="true"></span>
            <span class="vband"><span class="vbt">${esc(r.title)}</span><span class="vbm">${esc(meta)}</span></span>
          </div>
          <div class="vback" role="group" aria-label="${esc(r.title)}">
            ${app.recipeCards.backHead(r)}${app.recipeCards.backIngs(r)}
            <span class="ab-row"><button type="button" class="vpick" data-addvote="${esc(id)}">Wählen</button>${app.recipeCards.goLink(r)}</span>
          </div>
        </div>
      </div>`;
  }
  function renderMore() {
    const rc = app.recipeCards;
    if (!rc) return;
    $("voteBackN").textContent = `· ${myVote().likes.length} gewählt`;
    const mode = rc.sortMode();
    $("voteSort").innerHTML = rc.sortOptions(mode);
    $("voteSortLabel").textContent = rc.sortLabel(mode);
    const q = moreQuery.trim();
    const inVote = new Set(state.vote.candidates.map(String));
    const found = allRecipes().filter(r => !inVote.has(String(r.id)) && CORE.recipeMatches(r, q));
    const diet = (app.meMember() || {}).diet;
    const list = found.filter(r => CORE.recipeFilter(r, rc.filter, diet, rc.vegName));
    $("voteFilters").innerHTML = rc.filterChips(found, diet, "voteVeg");
    const month = currentMonth();
    const groups = CORE.recipeGroups(list, mode, month, rc.vegName);
    $("voteMore").innerHTML = groups.length
      ? rc.sections(groups, { month, q, closed: moreClosed, more: moreMore, card: r => moreCard(r, month) })
      : `<div class="empty">Keine Rezepte gefunden.</div>`;
    watchImages($("voteMore"), $("voteDialog").querySelector(".sheet-body"));
  }
  // «↑ Wochenwahl»: zurück nach oben zur Wahl (Joshua 16.12.: hochscrollen = Wochenwahl)
  $("voteBackBtn").onclick = () => { const b = $("voteDialog").querySelector(".sheet-body"); if (b.scrollTo) b.scrollTo({ top: 0, behavior: "smooth" }); };
  $("voteSearch").oninput = () => { moreQuery = $("voteSearch").value; moreOpen = null; renderMore(); };
  $("voteSort").onchange = () => { save(STORE.KEYS.RECIPE_SORT_KEY, $("voteSort").value); moreOpen = null; moreClosed.clear(); moreMore.clear(); renderMore(); };
  app.redrawMore = () => { moreOpen = null; renderMore(); };
  $("voteMore").addEventListener("keydown", e => {
    if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("vfront")) { e.preventDefault(); e.target.click(); }
  });
  $("voteMore").addEventListener("click", e => {
    if (e.target.closest("a")) return;
    const sec = e.target.closest("[data-sec]");
    if (sec) { const k = sec.dataset.sec; moreClosed.has(k) ? moreClosed.delete(k) : moreClosed.add(k); return renderMore(); }
    const mo = e.target.closest("[data-more]");
    if (mo) { moreMore.add(mo.dataset.more); return renderMore(); }
    const add = e.target.closest("[data-addvote]");
    if (add) {
      const id = add.dataset.addvote;
      const r = recipeById(id);
      if (!r) return;
      if (!state.vote.candidates.includes(id)) state.vote.candidates.push(id);
      const mine = myVote();
      if (!mine.likes.includes(id)) mine.likes.push(id);
      saveVote();
      pushCandidates();
      pushMyVote();
      moreOpen = null;
      renderVote();
      toast(`${r.title} ist in der Wochenwahl – gewählt`);
      return;
    }
    const c = e.target.closest(".acard");
    if (!c) return;
    moreOpen = moreOpen === c.dataset.id ? null : c.dataset.id;
    app.recipeCards.openCard($("voteMore"), moreOpen && c);
  });

  // Tage im WG-Ranking (Entwurf A, docs/design/wahl-tage-entwurf.html): Vorschlag wie beim Übernehmen, von Hand umstellbar.
  // Gilt nur auf diesem Handy, bis übernommen wird; wer übernimmt, legt die Tage fest.
  let picked = {}, dayOpen = null;
  const topIds = rank => rank.slice(0, PLAN_SIZE).map(x => x.id);
  const topDays = rank => CORE.rankDays(topIds(rank), assignDays(topIds(rank)), picked);
  $("voteRank").addEventListener("click", e => {
    const chip = e.target.closest("[data-rday]");
    if (chip) { dayOpen = dayOpen === chip.dataset.rday ? null : chip.dataset.rday; renderVote(); return; }
    const b = e.target.closest("[data-rpick]");
    if (!b) return;
    const id = b.dataset.rpick, day = +b.dataset.day;
    const before = topDays(ranking());
    const after = CORE.moveDay(before, id, day);
    picked = after;
    dayOpen = null;
    const other = Object.keys(before).find(k => k !== id && before[k] === day);
    const t = x => (recipeById(x) || { title: "" }).title;
    toast(other ? `${t(id)} → ${DAYS[day]}, ${t(other)} → ${DAYS[after[other]]}` : `${t(id)} → ${DAYS[day]}`);
    renderVote();
  });

  // Platz 8+ mit Stimme aus der Vorwoche (Wahl auf diesem Handy) kommt in die Wochenwahl dieser Woche
  function prevWeekKey(week) {
    const d = CORE.mondayOf(week);
    if (!d) return null;
    d.setUTCDate(d.getUTCDate() - 4); // Donnerstag der Vorwoche
    return weekKey(d);
  }
  const carryIds = week => { const prev = prevWeekKey(week); return prev ? CORE.carryOver(load(voteKey(prev), null), state.members, PLAN_SIZE) : []; };

  const voteBody = $("voteDialog").querySelector(".sheet-body");
  let votePoll = null;
  const allVoted = () => state.members.length > 0 && state.members.every(m => ((state.vote.votes[m.id] || {}).likes || []).length > 0);
  function jumpToRank() {
    $("voteRankLabel").scrollIntoView({ block: "start", behavior: "smooth" });
    return true;
  }
  function openVote() {
    voteOpen = null;
    moreOpen = null;
    picked = {};
    dayOpen = null;
    state.vote = loadVote();
    saveVote();
    renderVote();
    $("voteDialog").showModal();
    voteBody.scrollTop = 0;
    // Haben alle gewählt, geht es direkt zum WG-Ranking (Plan übernehmen) – einmal pro Öffnen, auch nach dem Nachladen (Joshua 19.11.)
    let jumped = allVoted() && jumpToRank();
    pullVote().then(() => { if (!jumped && $("voteDialog").open && allVoted()) jumped = jumpToRank(); });
    clearInterval(votePoll);
    // Stimmen der anderen live nachladen – alle 30 s und nur, wenn die App sichtbar ist (schont das Gratis-Kontingent des WG-Servers)
    if (app.connected()) votePoll = setInterval(() => { if (document.visibilityState !== "hidden") pullVote(); }, 30000);
  }
  // Wochenwahl zu: Knopf unten links sofort nachführen (Issue #53: blieb auf «Starten» stehen)
  $("voteDialog").addEventListener("close", () => { clearInterval(votePoll); markWahl(); });

  // Wochenwahl (Knopf unten links): ab Donnerstag geht es zur nächsten Woche, solange dort noch nichts gewählt ist
  function openVoteFor() {
    if (canPlanNext() && !state.viewNext && !wahlDone(nextWeekKey())) app.setWeekView(true);
    else if (!canPlanNext() && state.viewNext) app.setWeekView(false); // Di/Mi auf der nächsten Woche: gewählt wird für diese
    openVote();
  }
  $("openVoteBtn").onclick = openVoteFor;

  $("voteMe").onchange = () => {
    save(ME_KEY, $("voteMe").value);
    renderVote();
    app.renderMembers();
    app.renderDays();
    if (app.pushSendPrefs) app.pushSendPrefs().catch(() => {}); // Benachrichtigungen gelten für die neue Person
  };

  // Tastatur: Enter/Leertaste auf der Vorderseite dreht um
  $("voteGrid").addEventListener("keydown", e => {
    if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("vfront")) { e.preventDefault(); e.target.click(); }
  });
  $("voteGrid").addEventListener("click", e => {
    if (e.target.closest("a")) return; // Link zum Rezept: öffnen, nicht umdrehen
    const card = e.target.closest(".vcard");
    if (card && !e.target.closest("[data-like], [data-wish]")) {
      // ganze Karte = umdrehen; Umdrehen aufs Bild-Rückseite = wählen (zurückdrehen lässt es gewählt)
      const id = card.dataset.id;
      const opening = voteOpen !== id;
      const mine = myVote();
      if (opening && !mine.likes.includes(id)) {
        mine.likes.push(id);
        saveVote();
        pushMyVote();
        renderVote(); // zeichnet noch mit der alten offenen Karte – gedreht wird gleich danach
      }
      flipTo(opening ? id : null);
      return;
    }
    const wish = e.target.closest("[data-wish]");
    if (wish) {
      const mine = myVote();
      const day = +wish.dataset.day;
      if (day < 0 || mine.days[wish.dataset.wish] === day) delete mine.days[wish.dataset.wish]; // «egal» = kein Wunschtag
      else mine.days[wish.dataset.wish] = day;
      saveVote();
      pushMyVote();
      renderVote();
      return;
    }
    const like = e.target.closest("[data-like]");
    if (!like) return;
    const mine = myVote();
    const id = like.dataset.like;
    const off = mine.likes.includes(id);
    if (off) {
      mine.likes = mine.likes.filter(x => x !== id);
      delete mine.days[id];
    } else {
      mine.likes.push(id);
    }
    saveVote();
    pushMyVote();
    renderVote();
    if (off && voteOpen === id) flipTo(null); // abgewählt: zurück aufs Bild
  });

  function flipTo(id) {
    voteOpen = id;
    app.recipeCards.openCard($("voteGrid"), id && [...document.querySelectorAll("#voteGrid .vcard")].find(c => c.dataset.id === id));
  }

  // Nur Gerichte ohne Stimme werden durch saisonale Reserve ersetzt
  $("voteShuffleBtn").onclick = () => {
    let swapped = 0;
    // alles, was schon im Raster steht oder gerade neu gezogen wurde, nie doppelt (sonst 2× dasselbe Gericht)
    const taken = [...state.vote.candidates];
    state.vote.candidates = state.vote.candidates.map(id => {
      if (votersOf(id).length > 0) return id;
      const old = recipeById(id);
      const r = backupRecipe(dietGroup(old), taken, !!(old && old.quick));
      if (!r) return id;
      swapped++;
      taken.push(String(r.id));
      return String(r.id);
    });
    saveVote();
    pushCandidates();
    renderVote();
    toast(swapped ? `${swapped} Gerichte neu gemischelt` : "Alle Gerichte haben schon Stimmen");
  };

  // «Einfügen» in der Wochenwahl: dasselbe Blatt wie überall (Foto mit KI, Text, Link, von Hand); das Rezept kommt in die Wahl.
  // Ohne Rezept geschlossen = zurück in die Wochenwahl (app_rezepte.js)
  $("voteNewBtn").onclick = () => {
    $("voteDialog").close();
    state.addMode = "vote";
    app.renderSites();
    $("addDialog").showModal();
  };

  // Faire Tagesverteilung: Gericht auf Tag, an dem seine Fans zuhause sind (+2 je Fan), Wunschtag +3
  const assignDays = recipeIds => CORE.assignDays(recipeIds, state.plan, state.members, state.vote.votes);

  function applyVote() {
    const top = ranking().slice(0, PLAN_SIZE);
    const withVotes = top.filter(x => x.voters.length > 0).length;
    if (withVotes === 0) return toast("Noch niemand hat gewählt");
    const previous = state.plan;
    const days = topDays(top);
    const next = [...state.plan];
    Object.entries(days).forEach(([id, day]) => { next[day] = makeDay(recipeById(id), day, state.plan[day]); app.countDish(id); });
    state.plan = next;
    savePlan();
    refresh();
    save(STORE.wahlKey(state.vote.week), true);
    markWahl();
    $("voteDialog").close();
    toast(withVotes < PLAN_SIZE ? `Plan übernommen (${PLAN_SIZE - withVotes} ohne Stimme aufgefüllt)` : "Plan übernommen", {
      label: "Rückgängig",
      run: () => { state.plan = previous; savePlan(); refresh(); }
    });
  }
  $("voteApplyBtn").onclick = applyVote;
  $("voteRandomBtn").onclick = () => {
    $("voteDialog").close();
    app.planRandomWeek();
  };

  // Für diese Woche schon gewählt (oder übernommen)?
  function wahlDone(week = shownWeek()) {
    if (load(STORE.wahlKey(week), false)) return true;
    if (week === nextWeekKey() && state.nextDoc && state.nextDoc.week === week && Array.isArray(state.nextDoc.plan) && state.nextDoc.plan.every(d => !d.empty)) return true;
    const v = load(voteKey(week), null);
    const me = load(ME_KEY, null);
    return !!(v && v.week === week && me && v.votes && v.votes[me] && (v.votes[me].likes || []).length);
  }
  // Wochenwahl fällig (roter Punkt am schwebenden Knopf): Mo–Mi für diese Woche, ab Donnerstag für die nächste
  const wahlDue = () => (canPlanNext() ? !wahlDone(nextWeekKey()) : !wahlDone(weekKey()));
  function markWahl() { $("openVoteBtn").classList.toggle("due", wahlDue()); if (app.renderStep) app.renderStep(); }
  Object.assign(app, { imgSpan, watchImages, saveVote, pullVote, sendUnsentVotes, pushCandidates, myId, renderVote, openVoteFor, markWahl });
})();
