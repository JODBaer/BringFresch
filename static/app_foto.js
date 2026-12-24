// Obsonare – eigene Fotos zu Gerichten (Joshua 24.12.): aufnehmen oder aus der Galerie, im Rezept-Formular und nach «gekocht».
// Pro Rezept ein Foto, für die ganze WG (WG-Server: worker/src/fotos.js), es geht dem Bild der Rezeptseite vor (imgSpan, app_wahl.js).
// Ohne Netz oder ohne WG bleibt es auf dem Handy und geht beim nächsten Abgleich hoch (pending).
// Teil der App (Aufbau und Namensraum BF_APP: siehe Kopf von app.js).
(() => {
  "use strict";
  const app = window.BF_APP;
  if (!app) return;
  const { STORE, state, $, load, save, toast, refresh } = app;
  const { FOTOS_KEY } = STORE.KEYS;
  const CACHE = "bf-foto";   // bleibt über App-Updates (sw.js)
  const RESEND_MS = 90000;   // so lange darf das Verzeichnis auf dem Server nachhinken, dann nochmals senden
  const MAX_PX = 640, MAX_BYTES = 240000;

  // { wg, index: { id: t }, pending: { id: { t, sent, del } } }
  let doc = { wg: "", index: {}, pending: {}, ...(load(FOTOS_KEY, null) || {}) };
  const store = () => save(FOTOS_KEY, doc);
  const fotoTime = id => { const p = doc.pending[id]; return p ? (p.del ? 0 : p.t) : doc.index[id] || 0; };
  const fotoKey = id => { const t = fotoTime(String(id)); return t ? `foto:${id}|${t}` : ""; };
  const isFotoKey = u => u.startsWith("foto:");
  const parts = u => { const i = u.lastIndexOf("|"); return { id: u.slice(5, i), t: u.slice(i + 1) }; };

  // Bilder auf dem Handy: Cache, sonst nur für diese Sitzung im Speicher
  const mem = new Map();
  const cacheReq = u => { const { id, t } = parts(u); return `${location.origin}/bf-foto?id=${encodeURIComponent(id)}&t=${t}`; };
  const openCache = async () => { try { return window.caches ? await caches.open(CACHE) : null; } catch (e) { return null; } };
  async function readLocal(u) {
    if (mem.has(u)) return mem.get(u);
    const c = await openCache();
    const res = c && await c.match(cacheReq(u)).catch(() => null);
    return res ? res.blob() : null;
  }
  async function writeLocal(u, blob) {
    const c = await openCache();
    try { if (!c) throw 0; await c.put(cacheReq(u), new Response(blob, { headers: { "Content-Type": blob.type } })); } catch (e) { mem.set(u, blob); }
  }
  async function dropLocal(u) {
    if (!u) return;
    mem.delete(u);
    const c = await openCache();
    if (c) await c.delete(cacheReq(u)).catch(() => {});
  }

  const server = (path, opts = {}) => fetch(state.sync.url.replace(/\/+$/, "") + path, {
    ...opts, headers: { ...(opts.headers || {}), "X-WG-PIN": state.sync.pin, ...(state.sync.wg ? { "X-WG": state.sync.wg } : {}) }
  });

  // Bild zu einem Schlüssel: null = später nochmals, "" = keines da
  async function loadFoto(u) {
    const here = await readLocal(u);
    if (here) return here;
    if (!app.connected()) return null;
    const res = await server(`/foto?id=${encodeURIComponent(parts(u).id)}`);
    if (res.status === 204 || res.status === 404) return "";
    if (!res.ok) return null;
    const blob = await res.blob();
    await writeLocal(u, blob);
    return blob;
  }

  // Immer neu zeichnen: so gehen Standort und andere Angaben aus der Kamera nie mit
  async function shrink(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
      const k = Math.min(1, MAX_PX / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext("2d");
      g.fillStyle = "#fff"; // durchsichtige Screenshots: JPEG macht sonst Schwarz daraus
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      for (const q of [0.8, 0.6, 0.4]) {
        const out = await new Promise(r => c.toBlob(r, "image/jpeg", q));
        if (out && out.size && out.size <= MAX_BYTES) return out;
      }
      return null;
    } catch (e) { return null; } finally { URL.revokeObjectURL(url); }
  }

  // ---------------------------------------------------------------------------
  // Abgleich
  // ---------------------------------------------------------------------------
  const sending = new Set();
  async function send(id) {
    const p = doc.pending[id];
    if (!p || !app.connected() || sending.has(id)) return;
    sending.add(id);
    try {
      const blob = p.del ? null : await readLocal(`foto:${id}|${p.t}`);
      if (!p.del && !blob) { if (doc.pending[id] === p) delete doc.pending[id]; store(); return; } // vom Handy verschwunden: nichts mehr zu senden
      const res = await server(`/foto?id=${encodeURIComponent(id)}&t=${p.t}${p.del ? "&weg=1" : ""}`,
        { method: "PUT", ...(blob ? { headers: { "Content-Type": blob.type }, body: blob } : {}) });
      if (res.ok) { p.sent = Date.now(); store(); }
    } catch (e) { /* offline: beim nächsten Abgleich */ } finally { sending.delete(id); }
    if (doc.pending[id] && doc.pending[id] !== p) return send(id); // inzwischen nochmals geändert
  }
  // Verzeichnis vom WG-Server. Eigenes gilt, bis es dort steht (KV liest kurz nach dem Speichern noch alt).
  async function pullFotos() {
    if (!app.connected()) return;
    const wg = state.sync.wg || "";
    if (doc.wg !== wg) { doc = { wg, index: {}, pending: doc.wg ? {} : doc.pending }; store(); } // andere WG: nichts mitnehmen
    let index;
    try { const res = await server("/fotos"); index = res.ok ? (await res.json()).fotos : null; } catch (e) { return; }
    if (!index || typeof index !== "object") return; // älterer Server
    const before = JSON.stringify([doc.index, doc.pending]);
    doc.index = index;
    Object.entries(doc.pending).forEach(([id, p]) => {
      const t = index[id] || 0;
      if (t > p.t || (p.del ? !t : t === p.t)) delete doc.pending[id];
      else if (Date.now() - (p.sent || 0) > RESEND_MS) send(id);
    });
    if (JSON.stringify([doc.index, doc.pending]) !== before) { store(); refresh(); }
  }

  async function setFoto(id, blob) {
    id = String(id);
    const old = fotoKey(id);
    const t = Math.max(Date.now(), fotoTime(id) + 1);
    if (blob) await writeLocal(`foto:${id}|${t}`, blob);
    doc.pending[id] = { t, sent: 0, ...(blob ? {} : { del: true }) };
    store();
    dropLocal(old);
    refresh();
    return send(id);
  }
  // Rezept gelöscht: Foto auch
  const dropFoto = id => { if (fotoKey(id)) setFoto(id, null); };

  // ---------------------------------------------------------------------------
  // Kamera in der App (nur Android): kein Wechsel in die Kamera-App, bei dem Android BringFresh aus dem Speicher wirft.
  // Geht sie nicht (nicht erlaubt, belegt), steht dort warum, und die Kamera-App bleibt als zweiter Weg.
  // ---------------------------------------------------------------------------
  const inAppCamera = () => /Android/i.test(navigator.userAgent) && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  const cam = $("camDialog"), video = $("camVideo");
  let stream = null, camTurn = 0, onShot = null, onNative = null;
  function stopCamera() {
    camTurn++;
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = video.srcObject = null;
    onShot = onNative = null;
  }
  async function openCamera(shot, native) {
    stopCamera();
    const mine = camTurn;
    onShot = shot;
    onNative = native;
    $("camErr").hidden = true;
    $("camShot").disabled = true;
    cam.showModal();
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 960 } } });
      if (mine !== camTurn) return s.getTracks().forEach(t => t.stop()); // inzwischen geschlossen
      stream = s;
      video.srcObject = s;
      await video.play();
      if (mine === camTurn) $("camShot").disabled = false;
    } catch (e) {
      if (mine !== camTurn) return;
      $("camErrText").textContent = e.name === "NotAllowedError"
        ? "Die Kamera ist für BringFresh nicht erlaubt. Erlauben: Handy-Einstellungen → Apps → BringFresh oder Chrome → Berechtigungen → Kamera."
        : "Die Kamera lässt sich hier nicht öffnen.";
      $("camErr").hidden = false;
    }
  }
  $("camShot").onclick = async () => {
    const done = onShot;
    if (!done || !video.videoWidth) return;
    $("camShot").disabled = true;
    const c = document.createElement("canvas");
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    c.getContext("2d").drawImage(video, 0, 0);
    const blob = await new Promise(r => c.toBlob(r, "image/jpeg", 0.92));
    cam.close();
    done(blob);
  };
  $("camNative").onclick = () => { const f = onNative; cam.close(); if (f) f(); };
  cam.addEventListener("close", stopCamera);
  document.addEventListener("visibilitychange", () => { if (document.hidden && cam.open && stream) cam.close(); });

  // ---------------------------------------------------------------------------
  // Auswahl «Aufnehmen / Aus Galerie» (zwei Felder: Android zeigt bei der Galerie keine Kamera)
  // ---------------------------------------------------------------------------
  const pickerHTML = `
    <span class="foto-prev" data-foto-prev hidden></span>
    <span class="foto-btns">
      <label class="btn">📷 Aufnehmen<input type="file" accept="image/*" capture="environment" data-foto-in></label>
      <label class="btn">🖼️ Galerie<input type="file" accept="image/*" data-foto-in></label>
      <button type="button" class="btn" data-foto-del hidden>Entfernen</button>
    </span>`;
  // onChange(blob | null): neues Bild gewählt bzw. entfernt
  function picker(box, onChange) {
    box.innerHTML = pickerHTML;
    const prev = box.querySelector("[data-foto-prev]"), del = box.querySelector("[data-foto-del]");
    let url = "", turn = 0;
    const show = blob => {
      if (url) URL.revokeObjectURL(url);
      url = blob ? URL.createObjectURL(blob) : "";
      prev.hidden = del.hidden = !blob;
      prev.style.backgroundImage = url ? `url(${url})` : "";
    };
    box.addEventListener("change", async e => {
      const input = e.target.closest("[data-foto-in]");
      const file = input && input.files && input.files[0];
      if (!file) return;
      await take(file);
      input.value = "";
    });
    const native = box.querySelector("[capture]");
    let direct = false; // Kamera-App gewünscht: der nächste Klick geht ans Feld
    native.addEventListener("click", e => {
      if (direct || !inAppCamera()) { direct = false; return; }
      e.preventDefault();
      openCamera(take, () => { direct = true; native.click(); });
    });
    async function take(file) {
      const mine = ++turn;
      const blob = file && await app.shrinkFoto(file);
      if (mine !== turn) return;
      if (!blob) return toast("Dieses Bild lässt sich nicht lesen");
      show(blob);
      onChange(blob);
    }
    del.onclick = () => { turn++; show(null); onChange(null); };
    return {
      async open(id) { // vorhandenes Foto zeigen
        const mine = ++turn;
        show(null);
        const u = id && fotoKey(id);
        const blob = u && await loadFoto(u).catch(() => null);
        if (blob && mine === turn) show(blob);
      }
    };
  }

  // Im Formular: erst beim Speichern ans Rezept
  let staged; // undefined = unverändert, null = entfernen
  const formPicker = picker($("recipeFoto"), blob => { staged = blob; });
  function openFormFoto(id) { staged = undefined; formPicker.open(id); }
  function saveFormFoto(id) {
    const s = staged;
    staged = undefined;
    if (s || (s === null && fotoKey(id))) setFoto(id, s);
  }

  // Nach dem Kochen (Hinweis «gekocht ✓», offener Tag, Kochseite): gleich speichern
  let target = null, undoCooked = null;
  const sheetPicker = picker($("fotoBox"), blob => {
    if (!target) return;
    setFoto(target, blob);
    $("fotoDialog").close();
    toast(blob ? (app.connected() ? "Foto gespeichert, eure WG sieht es auch" : "Foto auf diesem Handy gespeichert") : "Foto entfernt");
  });
  // undo: Pop-up gleich nach «gekocht» (Joshua 24.12.), mit «Nein danke» und Rückgängig
  function openFoto(recipe, undo) {
    if (!recipe || !recipe.id) return;
    target = String(recipe.id);
    undoCooked = undo || null;
    $("fotoTitle").textContent = undo ? "Gekocht ✓ Foto dazu?" : recipe.title;
    $("fotoSub").textContent = undo ? recipe.title : "Euer Foto erscheint auf der Rezeptkarte";
    $("fotoFoot").hidden = !undo;
    sheetPicker.open(target);
    $("fotoDialog").showModal();
  }
  $("fotoUndo").onclick = () => { const undo = undoCooked; $("fotoDialog").close(); if (undo) undo(); };
  $("fotoDialog").addEventListener("close", () => { target = undoCooked = null; });

  Object.assign(app, { fotoKey, isFotoKey, loadFoto, pullFotos, setFoto, dropFoto, openFormFoto, saveFormFoto, openFoto, shrinkFoto: shrink });
})();
