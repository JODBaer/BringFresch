// Seite «Neue WG gründen» (neue-wg.html): eigener Link, in der App nirgends verlinkt (Joshua 26.12.).
// Legt die WG über den WG-Server an (POST /wgs, worker/src/neue_wg.js) und macht gleich den ersten Einladungslink –
// gleich verschlüsselt wie in app_einladen.js (der Server sieht weder Code noch PIN der Einladung).
(() => {
  "use strict";
  const DEFAULT_SYNC_URL = "https://bringfrisch.bringfrisch-worker.workers.dev"; // Test-Version: ersetzt build_stage.mjs
  const { load, KEYS } = window.BF_STORE;
  const $ = id => document.getElementById(id);
  const saved = load(KEYS.SYNC_KEY, null) || {};
  const server = String(saved.url || DEFAULT_SYNC_URL).replace(/\/+$/, "");

  async function api(path, { wg = "", pin, body } = {}) {
    let res;
    try {
      res = await fetch(server + path, { method: body ? "POST" : "GET", body: body && JSON.stringify(body),
        headers: { "Content-Type": "application/json", "X-WG-PIN": pin, ...(wg ? { "X-WG": wg } : {}) } });
    } catch (e) { throw new Error("Keine Verbindung zum WG-Server – Internet?"); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || `Fehler ${res.status}`), { status: res.status });
    return data;
  }

  // Dieses Handy ist schon in der ersten WG: Freigabe ist damit da, das Feld fällt weg
  let own = null;
  if (saved.pin) {
    api("/wg", { wg: saved.wg, pin: saved.pin }).then(w => {
      if (!w.main) return;
      own = { wg: saved.wg, pin: saved.pin };
      $("okRow").hidden = true;
    }).catch(() => { /* dann eben von Hand */ });
  }

  const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  async function makeInvite(pin) {
    const enc = new TextEncoder(), sha = s => crypto.subtle.digest("SHA-256", enc.encode(s));
    const code = b64u(crypto.getRandomValues(new Uint8Array(12)));
    const key = await crypto.subtle.importKey("raw", await sha("obsonare-key:" + code), "AES-GCM", false, ["encrypt"]);
    const id = [...new Uint8Array(await sha("obsonare-id:" + code))].map(x => x.toString(16).padStart(2, "0")).join("");
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const box = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify({ pin })));
    return { code, invite: { id, iv: b64u(iv), box: b64u(box) } };
  }

  $("form").onsubmit = async e => {
    e.preventDefault();
    const name = $("name").value.trim(), pin = $("pin").value.trim(), ok = own || { pin: $("ok").value.trim() };
    const say = t => { $("status").textContent = t; };
    if (!/^[\x21-\x7e]{4,64}$/.test(pin)) return say("PIN: mindestens 4 Zeichen, ohne Leerzeichen und Umlaute");
    if (!/^[\x20-\x7e]+$/.test(ok.pin)) return say("Bitte den PIN der WG Allmen eingeben");
    say("");
    $("create").disabled = true;
    $("create").textContent = "Wird angelegt …";
    try {
      const { code, invite } = await makeInvite(pin);
      const wg = await api("/wgs", { ...ok, body: { name, pin, invite } });
      const link = window.BF_CORE.inviteLink(new URL("./", location.href).href, wg.slug, code);
      $("form").hidden = true;
      $("done").hidden = false;
      $("doneTitle").textContent = `«${wg.name}» ist angelegt`;
      $("link").textContent = link;
      $("open").href = link;
      $("share").hidden = !navigator.share;
      $("share").onclick = () => navigator.share({ title: "BringFresh", text: `Komm in die WG «${wg.name}» bei BringFresh 🥕`, url: link }).catch(() => {});
      $("copy").onclick = async () => {
        try { await navigator.clipboard.writeText(link); $("copy").textContent = "Kopiert ✓"; } catch (err) { $("copy").textContent = "Link oben markieren und kopieren"; }
      };
      $("doneTitle").focus();
    } catch (err) {
      say(err.status === 401 ? "Der PIN der WG Allmen stimmt nicht" : err.message);
    } finally {
      $("create").disabled = false;
      $("create").textContent = "WG gründen";
    }
  };
})();
