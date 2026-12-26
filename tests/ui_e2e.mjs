// UI-Test wie ein Mensch: echter Chrome/Edge (headless), Handy 390×844 mit Touch, tippt sich durch jede Seite und jede Funktion.
//   node ui_e2e.mjs            -> alle Abläufe, am Schluss «ALLES OK» oder «n FEHLER» (Exit-Code 1)
//   node ui_e2e.mjs --shots    -> zusätzlich Bildschirmfotos in tests/shots/ui/ (Fehlerfotos immer)
//   node ui_e2e.mjs --core     -> nur die Kernabläufe (PR-Prüfung): verbundenes Handy B (Wochenwahl, Bring! füllen +
//                                 Rückgängig, Nachfrage, Vorrat, Herunterziehen, Server weg) und Erster Start (D).
//                                 Alles andere läuft vor jedem Release (run_ci.mjs ohne --pr). Siehe docs/teststrategie.md
// Ohne Internet und ohne Zugangsdaten, jedes Mal gleich:
//   - static/ läuft über einen kleinen lokalen Webserver (wie GitHub Pages, mit Service Worker)
//   - feste Uhr (Di 10.11.2026 12:00, Do 12.11. für «nächste Woche», Mo 16.11. für den Wochenwechsel) + fester Zufall
//   - WG-Server: Anfragen der App an den Worker werden abgefangen und vom echten Worker-Code (worker/src/index.js)
//     hier im Prozess beantwortet – mit Speicher im RAM und einem nachgebauten Bring! (Listen «WG», «Ferien» und die reservierte «Home-test»).
// Browser: BROWSER=/pfad/zu/chrome, sonst Edge/Chrome/Chromium des Systems, sonst `npm run chrome` (lädt Chrome nach tests/.chrome).
//
// Neuen Schritt hinzufügen (siehe README «Tests»): in einem Ablauf unten
//   await step(A, "Was geprüft wird", async () => { await tap(A, "#knopf"); await toastIs(A, /Erwarteter Text/); });
import puppeteer from "puppeteer-core";
import http from "node:http";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const staticDir = path.join(here, "..", "static");
const SHOTS = process.argv.includes("--shots");
const CORE = process.argv.includes("--core");
const CORE_PHONES = /^(B-|D-)/; // Kernabläufe: verbunden (Bring!, Abgleich, Vorrat) und Erster Start
let skipped = 0;
const shotDir = path.join(here, "shots", "ui");
mkdirSync(shotDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------------------------------------------------------------------------------------------
// Browser finden
function findBrowser() {
  const found = [];
  const walk = (dir, depth) => {
    if (depth > 7 || !existsSync(dir)) return;
    for (const f of readdirSync(dir)) {
      const p = path.join(dir, f);
      if (statSync(p).isDirectory()) walk(p, depth + 1);
      else if (/^(chrome|chrome\.exe|Google Chrome for Testing)$/.test(f)) found.push(p);
    }
  };
  walk(path.join(here, ".chrome"), 0); // npm run chrome
  return [
    process.env.BROWSER,
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/opt/pw-browsers/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ...found,
  ].find(p => p && existsSync(p));
}
const browserPath = findBrowser();
if (!browserPath) {
  console.log("FAIL  Kein Chrome/Edge gefunden. BROWSER=/pfad/zu/chrome setzen oder einmal `npm run chrome` ausführen.");
  process.exit(1);
}

// ---------------------------------------------------------------------------------------------
// WG-Server (echter Worker-Code) + Bring!-Attrappe
const worker = (await import(pathToFileURL(path.join(here, "..", "worker", "src", "index.js")).href)).default;
const WORKER = "https://bringfrisch.bringfrisch-worker.workers.dev"; // DEFAULT_SYNC_URL der App
const PIN = "2468"; // nur für diesen Test-Worker im Speicher – nicht der WG-PIN
const kv = new Map(), kvMeta = new Map();
const env = {
  WG_PIN: PIN, MAIN_WG: "wg1", CAL_TOKEN: "cal-test", BRING_EMAIL: "bot@test.invalid", BRING_PASSWORD: "test",
  // Uhr der Benachrichtigungen fest auf Di 10.11. 12:00 Zürich: abends (Ruhezeit 21–8) landete der Anstupser sonst in der Warteschlange
  TEST_NOW: "2026-11-10T11:00:00Z",
  WG: {
    async get(k, t) { const v = kv.get(k); return v == null ? null : t === "json" ? JSON.parse(v) : v; },
    async put(k, v, o) { kv.set(k, v); if (o && o.metadata) kvMeta.set(k, o.metadata); else kvMeta.delete(k); },
    async getWithMetadata(k) { const v = kv.get(k); return { value: v == null ? null : v, metadata: kvMeta.get(k) || null }; },
    async delete(k) { kv.delete(k); },
    async list({ prefix }) { return { keys: [...kv.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })) }; },
  },
};
const kvJson = k => (kv.has(k) ? JSON.parse(kv.get(k)) : null);
// Benachrichtigungen: eigener VAPID-Schlüssel nur für diesen Test; Meldungen an die Push-Dienste werden hier gezählt
{
  const vk = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  env.VAPID_PUBLIC = Buffer.from(await crypto.subtle.exportKey("raw", vk.publicKey)).toString("base64url");
  env.VAPID_PRIVATE = (await crypto.subtle.exportKey("jwk", vk.privateKey)).d;
}
const pushSent = [];
const fakePushSub = async name => {
  const k = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  return { endpoint: `https://fcm.googleapis.com/fcm/send/ui-${name}`, keys: { p256dh: Buffer.from(await crypto.subtle.exportKey("raw", k.publicKey)).toString("base64url"), auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url") } };
};
const bring = { L: { name: "WG", items: [] }, H: { name: "Ferien", items: [] }, T: { name: "Home-test", items: [] } };
const RECIPE_URL = "https://www.bettybossi.ch/de/rezepte/rezept/kuerbis-lasagne-10001234/";
const RECIPE_HTML = `<html><head><script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org", "@type": "Recipe", name: "Kürbis-Lasagne", recipeYield: "6 Personen", totalTime: "PT50M",
  recipeIngredient: ["600 g Butternuss-Kürbis", "250 g Lasagneblätter", "2 dl Halbrahm"],
})}</script></head><body><h1>Kürbis-Lasagne</h1></body></html>`;
// Der Worker ruft fetch() für Bring! und Rezeptseiten auf – hier beantwortet, nichts geht ins Internet
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  const method = init.method || "GET";
  if (url.endsWith("/bringauth")) return Response.json({ uuid: "u", access_token: "t", bringListUUID: "L" });
  if (url.endsWith("/bringusers/u/lists")) return Response.json({ lists: Object.entries(bring).map(([listUuid, l]) => ({ listUuid, name: l.name })) });
  const bm = url.match(/\/bringlists\/(\w+)\/items$/); // Batch: ein Aufruf für viele Änderungen
  if (bm && bring[bm[1]] && method === "PUT") {
    const items = bring[bm[1]].items;
    for (const c of JSON.parse(init.body).changes) {
      const i = items.findIndex(x => x.name === c.itemId);
      if (c.operation === "REMOVE") { if (i >= 0) items.splice(i, 1); } else if (i >= 0) items[i].specification = c.spec; else items.push({ name: c.itemId, specification: c.spec });
    }
    return new Response(null, { status: 204 });
  }
  const lm = url.match(/\/bringlists\/(\w+)$/);
  if (lm && bring[lm[1]]) {
    const items = bring[lm[1]].items;
    if (method === "GET") return Response.json({ purchase: items.map(x => ({ ...x })) });
    const p = new URLSearchParams(init.body);
    if (p.get("remove")) {
      const i = items.findIndex(x => x.name === p.get("remove"));
      if (i >= 0) items.splice(i, 1);
    } else {
      const ex = items.find(x => x.name === p.get("purchase"));
      if (ex) ex.specification = p.get("specification");
      else items.push({ name: p.get("purchase"), specification: p.get("specification") });
    }
    return new Response(null, { status: 204 });
  }
  if (url.startsWith("https://fcm.googleapis.com/")) { pushSent.push(url); return new Response(null, { status: 201 }); }
  // Rezeptseiten der Wochenwahl: Vorschaubild (og:image) -> winziges PNG
  if (/^https:\/\/(fooby\.ch|www\.swissmilk\.ch|migusto\.migros\.ch|www\.bettybossi\.ch)\//.test(url) &&url.split("?")[0] !== RECIPE_URL) return new Response(`<html><head><meta property="og:image" content="https://bilder.test/${encodeURIComponent(url).slice(-40)}.png"></head></html>`, { headers: { "Content-Type": "text/html" } });
  if (url.startsWith("https://bilder.test/")) return new Response(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64"), { headers: { "Content-Type": "image/png" } });
  if (url.split("?")[0] === RECIPE_URL) return new Response(RECIPE_HTML, { headers: { "Content-Type": "text/html" } });
  return new Response("kein Netz im Test", { status: 599 });
};
const wg = () => bring.L.items;
const wgNames = () => wg().map(x => x.name).sort();
const wgSnap = () => JSON.stringify([...wg()].sort((a, b) => a.name.localeCompare(b.name)));
const workerCall = async (p, init = {}) => (await worker.fetch(new Request(WORKER + p, { ...init, headers: { "X-WG-PIN": PIN, "Content-Type": "application/json", ...(init.headers || {}) } }), env));

// ---------------------------------------------------------------------------------------------
// Lokaler Webserver für static/
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p.endsWith("/")) p += "index.html";
  const f = path.join(staticDir, p);
  if (!f.startsWith(staticDir) || !existsSync(f) || statSync(f).isDirectory()) { res.writeHead(404); return res.end("nicht gefunden"); }
  res.writeHead(200, { "Content-Type": MIME[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-cache" });
  res.end(readFileSync(f));
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

// ---------------------------------------------------------------------------------------------
// Bericht
let fails = 0;
let shotNo = 0;
async function step(P, name, fn) {
  if (CORE && !CORE_PHONES.test(P.name)) { skipped++; return; }
  const t0 = Date.now();
  try {
    await fn();
    console.log(`PASS  ${P.name}: ${name}${process.env.UI_TIMES ? ` (${((Date.now() - t0) / 1000).toFixed(1)} s)` : ""}`);
  } catch (e) {
    fails++;
    console.log(`FAIL  ${P.name}: ${name}\n        ${String(e.message || e).split("\n")[0]}`);
    try {
      await P.page.screenshot({ path: path.join(shotDir, `FEHLER-${++shotNo}-${P.name}.png`) });
      // aufräumen, damit der nächste Schritt nicht auch scheitert: offene Fenster, Blatt, Menü, Pop-up schliessen
      await P.page.evaluate(() => {
        document.querySelectorAll("dialog[open]").forEach(d => d.close());
        document.querySelectorAll(".msheet.show, .mscrim.show, .navmenu.show, .wscrim.show").forEach(e => e.classList.remove("show"));
        document.querySelectorAll(".toast").forEach(t => t.remove());
      });
    } catch { /* Seite weg */ }
  }
}
function expect(cond, msg) { if (!cond) throw new Error(msg); }

// ---------------------------------------------------------------------------------------------
// Ein «Handy»: eigener Browser-Kontext (eigener Speicher), feste Uhr, Touch, WG-Server abgefangen
const launchArgs = ["--no-first-run", "--no-default-browser-check", "--disable-gpu", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", ...(process.env.CI || process.platform === "linux" ? ["--no-sandbox", "--disable-dev-shm-usage"] : [])];
const browser = await puppeteer.launch({ executablePath: browserPath, headless: true, args: launchArgs, protocolTimeout: 30000 });

async function phone({ name, os, scheme, now, preset = {}, context, url }) {
  context = context || (await browser.createBrowserContext());
  const page = await context.newPage();
  const P = { name, os, scheme, page, context, errors: [], allow: [], offline: false, blocked: [], calls: [] };
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  // iPhone/Android wie echte Handys erkennen (Kalender-Abo: iPhone = Kalender-App, Android = Google Kalender)
  await page.setUserAgent(os === "ios"
    ? "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
    : "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36");
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: scheme }]);
  await page.emulateTimezone("Europe/Zurich");
  await page.evaluateOnNewDocument(() => {
    const send = window.fetch;
    window.fetch = async (url, init) => {
      if (init && init.body instanceof Blob) window.__blob = btoa(String.fromCharCode(...new Uint8Array(await init.body.arrayBuffer())));
      return send(url, init);
    };
  });
  await page.evaluateOnNewDocument((nowIso, preset) => {
    // Kalendertag fest; Date.now() läuft echt weiter (der WG-Server vergleicht Zeitstempel: neuerer Stand gewinnt)
    const Real = Date, fixed = new Real(nowIso).getTime();
    window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(fixed); } static now() { return Real.now(); } };
    // fester Zufall (Mulberry32), damit jeder Lauf dieselben Gerichte zeigt
    let s = 46;
    Math.random = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    try {
      if (!localStorage.getItem("__ui_seeded")) {
        for (const [k, v] of Object.entries({ bringfrisch_welcome: "true", ...preset })) localStorage.setItem(k, v);
        localStorage.setItem("__ui_seeded", "1");
      }
    } catch (e) { /* ohne Speicher */ }
    // Das native Teilen-Blatt lässt sich headless nicht bedienen: wie ein Gerät ohne Teilen -> die App kopiert stattdessen
    try { delete Navigator.prototype.share; } catch (e) { /* egal */ }
    // Zwischenablage braucht headless Fokus/Erlaubnis: wir schreiben mit, was kopiert würde (window.__clip)
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async t => { window.__clip = String(t); } } });
    // Andere Apps öffnen (location.href = "bring://" bzw. "webcal://…" nach kurzer Pause) geht headless nicht und würde
    // unter Windows sogar echte Programme starten oder Chrome blockieren: der Sprung wird nur mitgeschrieben (window.__nav).
    // Neue Fenster (z.B. Google Kalender «Hinzufügen») öffnen headless nichts: nur mitschreiben (window.__opened)
    window.open = u => { window.__opened = String(u); return null; };
    const realSetTimeout = window.setTimeout;
    window.setTimeout = function (fn, ms, ...rest) {
      if (typeof fn === "function" && /location\.href\s*=/.test(String(fn))) return realSetTimeout(() => { window.__nav = String(fn); }, ms);
      return realSetTimeout.call(this, fn, ms, ...rest);
    };
  }, now, preset);
  const record = t => { if (!P.allow.some(re => re.test(t))) P.errors.push(t); };
  page.on("pageerror", e => record(`pageerror: ${e.message}`));
  page.on("console", m => { if (m.type() === "error") record(`console: ${m.text()}`); });
  page.on("response", r => { if (r.status() >= 400 && process.env.DEBUG_HTTP) console.log(`   [${name}] ${r.status()} ${r.request().method()} ${r.url()}`); }); // DEBUG_HTTP=1: welche Anfrage schlug fehl?
  await page.setRequestInterception(true);
  page.on("request", req => handle(P, req));
  await page.goto(url || `${BASE}?os=${os}`, { waitUntil: "load" });
  await page.waitForFunction(() => document.querySelectorAll("#days .prow").length === 7, { timeout: 8000 });
  await page.evaluate(() => document.fonts.ready);
  return P;
}

const TILE_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mO8XwcAAkUBnRGyqqwAAAAASUVORK5CYII=", "base64");
async function handle(P, req) {
  const url = req.url();
  if (url.startsWith(WORKER)) {
    if (P.offline) return req.abort("internetdisconnected");
    try {
      // Jedes Handy hat seine eigene IP: die Sperre nach 10 falschen PINs zählt pro Absender, nicht über alle Abläufe zusammen
      const init = { method: req.method(), headers: { ...req.headers(), "CF-Connecting-IP": P.name } };
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method())) {
        // Bilder (Blob) gibt Puppeteer beim Abfangen nicht heraus: die Seite hat sie sich vor dem Senden gemerkt
        const blob = new URL(url).pathname === "/foto" ? await P.page.evaluate(() => window.__blob || "") : "";
        init.body = blob ? Buffer.from(blob, "base64") : req.postData() || "";
      }
      const res = await worker.fetch(new Request(url, init), env);
      P.calls.push(`${req.method()} ${new URL(url).pathname}`);
      return req.respond({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
    } catch (e) {
      console.log(`        (Worker-Fehler ${url}: ${e.message})`);
      return req.abort("failed");
    }
  }
  if (url.startsWith(BASE) || /^(data|blob):/.test(url)) return req.continue(); // blob: = Rezeptbilder aus dem Speicher des Handys, kein Netz
  // Kartenbilder (Hofläden & Märkte): kleines graues Bild statt OpenStreetMap
  if (url.startsWith("https://tile.openstreetmap.org/")) { P.tiles = (P.tiles || 0) + 1; return req.respond({ status: 200, contentType: "image/png", body: TILE_PNG }); }
  P.blocked.push(url); // nichts darf ins Internet
  return req.abort("blockedbyclient");
}

// ---------------------------------------------------------------------------------------------
// Bausteine wie ein Mensch: tippen, schreiben, auswählen, wischen, warten
async function settle(P, h = null) {
  // Bewegung abwarten (Blatt fährt hoch, Pop-up fliegt, Woche gleitet …): am Ziel und seinen Eltern sowie an
  // Blatt/Pop-up/Menü/Fenstern. Endlos-Animationen und Symbol-Animationen anderswo zählen nicht.
  await P.page.waitForFunction(el => {
    const busy = a => a.playState === "running" && !(a.effect && a.effect.getTiming().iterations === Infinity);
    const nodes = [...document.querySelectorAll(".msheet, .mscrim, .navmenu, dialog[open], #days")];
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) nodes.push(n);
    return nodes.every(n => n.getAnimations().every(a => !busy(a)));
  }, { timeout: 2500, polling: 50 }, h).catch(() => {});
}

// Antippen wie mit dem Finger: Element muss sichtbar, ruhig (bewegt sich nicht mehr) und nicht verdeckt sein –
// sonst wäre es auch für einen Menschen nicht sicher tippbar.
async function tap(P, sel) {
  let h = typeof sel === "string" ? await P.page.waitForSelector(sel, { visible: true, timeout: 6000 }).catch(() => null) : sel;
  if (!h) throw new Error(`nicht sichtbar: ${sel}`);
  let hit = { cover: "?" };
  const t0 = Date.now();
  for (let attempt = 0; Date.now() - t0 < 6000; attempt++) {
    // Liste neu gezeichnet (z.B. Grundvorrat nach dem Bring!-Abgleich)? Dann das neue Element nehmen, wie ein Mensch es sieht.
    // (Ein abgehängtes Element misst 0×0 – der Punkt läge auf dem Hintergrund des Dialogs: «nicht tippbar: <dialog>».)
    if (typeof sel === "string" && !(await h.evaluate(el => el.isConnected).catch(() => false))) {
      h = await P.page.waitForSelector(sel, { visible: true, timeout: 3000 }).catch(() => null);
      if (!h) throw new Error(`nicht mehr sichtbar: ${sel}`);
    }
    await settle(P, h);
    hit = await h.evaluate(async (el, attempt) => {
      const frame = () => new Promise(r => requestAnimationFrame(() => r()));
      const box = () => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(v => Math.round(v * 2) / 2).join(); };
      const before = box();
      await frame(); await frame(); await frame();
      if (box() !== before) return { ok: false, cover: "bewegt sich noch" };
      const probe = () => {
        const r = el.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        const top = document.elementFromPoint(x, y);
        return { x, y, ok: !!top && (top === el || el.contains(top) || (top.tagName === "LABEL" && top.contains(el))), cover: !top ? "nichts" : top.closest(".toast") ? "toast" : top.outerHTML.slice(0, 90) };
      };
      let p = probe();
      if (!p.ok && p.cover !== "toast" && attempt > 1) { el.scrollIntoView({ block: "center", behavior: "instant" }); await frame(); p = probe(); }
      return p;
    }, attempt);
    if (hit.ok) { await P.page.touchscreen.tap(hit.x, hit.y); return; }
    // Hinweis-Leiste (Toast) liegt drüber: wegwischen wie ein Mensch
    if (hit.cover === "toast") await P.page.evaluate(() => document.querySelectorAll(".toast").forEach(t => t.remove()));
    else await sleep(60);
  }
  throw new Error(`${sel} ist nicht tippbar: ${hit.cover}`);
}

// Feld antippen und Text eintippen
async function typeInto(P, sel, text) {
  await tap(P, sel);
  await P.page.$eval(sel, e => { e.value = ""; });
  await P.page.keyboard.type(text, { delay: 5 });
}

// Auswahlliste: das native Auswahlrad lässt sich headless nicht bedienen; page.select wählt die Option
// und löst dieselben input/change-Ereignisse aus wie ein Mensch.
async function choose(P, sel, value) {
  await P.page.waitForSelector(sel, { timeout: 5000 });
  const r = await P.page.select(sel, value);
  expect(r.includes(value), `Option ${value} fehlt in ${sel}`);
}

// Nativer Farb-/Zeitwähler: headless nicht bedienbar -> Wert setzen und «change» auslösen wie nach dem Wählen
async function pickNative(P, sel, value) {
  await P.page.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, value);
}

// Warten auf etwas auf dem WG-Server (Node-Seite, nicht im Browser)
async function waitFor(fn, msg) {
  for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 50)); }
  throw new Error(msg);
}
async function until(P, fn, msg, arg, timeout = 6000) {
  try { await P.page.waitForFunction(fn, { timeout, polling: 50 }, arg); }
  catch (e) { throw new Error(`${msg}${e.message && !/Waiting failed|timeout/i.test(e.message) ? " – " + e.message : ""}`); }
}
const text = (P, sel) => P.page.$eval(sel, e => e.textContent.trim());
const count = (P, sel) => P.page.$$eval(sel, l => l.length);
const isOpen = (P, id) => P.page.$eval(`#${id}`, d => d.open);
const clip = P => P.page.evaluate(() => window.__clip || "");
const clearToasts = P => P.page.evaluate(() => document.querySelectorAll(".toast").forEach(t => t.remove()));
async function toastIs(P, re, timeout = 6000) {
  await until(P, ([src, fl]) => [...document.querySelectorAll(".toast")].some(t => new RegExp(src, fl).test(t.textContent)), `Hinweis ${re} erscheint nicht`, [re.source, re.flags], timeout);
  return P.page.evaluate(() => [...document.querySelectorAll(".toast")].map(t => t.textContent).join(" | "));
}
const dayTitle = (P, i) => text(P, `.prow[data-i="${i}"] .t`);
// Menü-Blatt eines Tages öffnen wie ein Mensch (Issue #29): Gericht antippen = aufklappen, dann «Wechseln»;
// offener Tag ohne Menü öffnet das Blatt gleich
async function openMenu(P, i) {
  const row = `.prow[data-i="${i}"]`;
  // aufklappen; ein Tipp direkt nach dem Scrollen zählt als Scrollen (Schutz in der App) – dann nochmals, wie ein Mensch
  for (let k = 0; k < 3 && !(await P.page.$eval(row, r => r.classList.contains("open") || r.classList.contains("unplanned"))); k++) {
    await tap(P, `${row} .pday`);
    await sleep(250);
  }
  if (await P.page.$eval(row, r => r.classList.contains("unplanned"))) { if (!(await P.page.evaluate(() => document.getElementById("msheet").classList.contains("show")))) await tap(P, `${row} .t`); return; }
  await until(P, r => document.querySelector(r).classList.contains("open"), "Tag klappt beim Antippen des Gerichts nicht auf", row);
  await tap(P, `${row} .links [data-pick]`);
}
// Menü-Blatt: alte Liste mit Bearbeiten liegt unter «Mehr» (bis die Karten Anpassen/Löschen haben, Schritt 3)
async function sheetCatalog(P) {
  await until(P, () => document.getElementById("msheet").classList.contains("show"), "Blatt geht nicht auf");
  if (await P.page.$eval("#mmore", m => m.hidden)) await tap(P, "#mMoreBtn");
  await until(P, () => !document.getElementById("mmore").hidden, "«Mehr» geht nicht auf");
  await tap(P, "#mCatalogBtn");
}
const dayNum = async (P, i) => +(await text(P, `.prow[data-i="${i}"] .num`));
const titles = P => P.page.$$eval("#days .prow .t", l => l.map(e => e.textContent));
const ctaCount = async P => parseInt((await text(P, "#ctaCount")).replace(/\D/g, "") || "0", 10);
const ls = (P, k) => P.page.evaluate(k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return localStorage.getItem(k); } }, k);
async function shot(P, name) { if (SHOTS) { await settle(P); await P.page.screenshot({ path: path.join(shotDir, `${P.name}-${name}.png`) }); } }

// Bottom-Navigation: Plan, Einkauf, Rezepte & Saison, Einstellungen (jede direkt als Seite, kein Pop-up)
async function goTab(P, tab) {
  await tap(P, `.bnav [data-tab="${tab}"]`);
  await until(P, t => !document.getElementById(`tab-${t}`).hidden && [...document.querySelectorAll(".tab")].filter(s => !s.hidden).length === 1, `Tab ${tab} erscheint nicht`, tab);
  // Einstellungen: direkt nur «Du bist» + «Wer isst wann?» (Joshua 27.11.) – für alles andere «Mehr» aufklappen wie ein Mensch
  if (tab === "wg" && (await P.page.$eval("#setMore", d => d.hidden))) {
    await tap(P, "#setMoreBtn"); // Knopf statt <details> (Issue #36: ging auf dem iPhone nicht auf)
    await until(P, () => !document.getElementById("setMore").hidden && document.getElementById("setMoreBtn").getAttribute("aria-expanded") === "true", "«Mehr» geht nicht auf");
  }
}
async function noHScroll(P, tag) {
  const w = await P.page.evaluate(() => ({ doc: document.documentElement.scrollWidth, main: document.getElementById("scroller").scrollWidth, mainW: document.getElementById("scroller").clientWidth, vw: innerWidth }));
  expect(w.doc <= w.vw + 1 && w.main <= w.mainW + 1, `${tag}: seitliches Scrollen (${w.doc}/${w.main} > ${w.vw})`);
}
async function dialogNoHScroll(P, id) {
  const r = await P.page.$eval(`#${id}`, d => ({ sw: d.scrollWidth, cw: d.clientWidth, right: d.getBoundingClientRect().right, vw: innerWidth }));
  expect(r.sw <= r.cw + 1 && r.right <= r.vw + 1, `${id}: breiter als der Bildschirm`);
}
// Wischen (Finger): seitlich über die Tage = Woche wechseln, von oben nach unten = synchronisieren
async function swipe(P, x1, y1, x2, y2) {
  const t = P.page.touchscreen;
  await t.touchStart(x1, y1);
  for (let k = 1; k <= 10; k++) { await t.touchMove(x1 + (x2 - x1) * k / 10, y1 + (y2 - y1) * k / 10); await sleep(12); }
  // Finger am Ende kurz ruhig halten, dann heben: sonst «wirft» Chrome die Seite weiter (Fling), und das nächste
  // Tippen stoppt nur diese Bewegung statt zu klicken – genau wie auf einem echten Handy.
  await sleep(120);
  await t.touchMove(x2, y2);
  await sleep(120);
  await t.touchEnd();
  await sleep(300);
}
async function pullDown(P) { await settle(P); await swipe(P, 195, 180, 195, 360); }
async function closeDialog(P, id) {
  await tap(P, `#${id} [data-close]`);
  await until(P, id => !document.getElementById(id).open, `${id} geht nicht zu`, id);
}
async function background(P) {
  return P.page.evaluate(() => {
    const c = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g).map(Number);
    return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
  });
}
async function waitPushed(P) { await sleep(1800); } // Plan/Vorrat werden nach 0.8–1.5 s an den WG-Server geschickt

// ---------------------------------------------------------------------------------------------
// Ablauf A: iPhone, hell, Dienstag, zuerst ohne WG-Server
// ---------------------------------------------------------------------------------------------
const A = await phone({ name: "A-iphone-hell", os: "ios", scheme: "light", now: "2026-11-10T12:00:00" });

await step(A, "Start: oben keine Karte und kein Bring!-Chip, Kalender «KW 46» unten links, iPhone-Stil, hell", async () => {
  await until(A, () => document.getElementById("openVoteKw").textContent === "46", "Kalender-Knopf zeigt nicht KW 46");
  expect(!(await A.page.$("#nextCard")), "Karte «Nächster Schritt» gibt es noch");
  expect(await A.page.$eval("#syncBtn", b => b.offsetParent === null), "Bring!-Chip oben noch sichtbar");
  expect(!(await A.page.$("#wpop")), "Wochenwahl-Pop-up gibt es noch");
  expect(await A.page.$eval("#openVoteBtn", b => !b.hidden && b.classList.contains("due") && b.getBoundingClientRect().left < 60), "Wochenwahl-Knopf unten links fehlt");
  expect(await A.page.$eval("html", h => h.classList.contains("glass")), "nicht im iPhone-Stil");
  expect((await background(A)) > 0.7, "Hintergrund nicht hell");
  await shot(A, "01-start-karte");
});

await step(A, "Plan: Kopfzeile und Wochen-Chip", async () => {
  expect(await text(A, "#weekLabel") === "KW 46 · November", `Kopfzeile: ${await text(A, "#weekLabel")}`);
  expect(await A.page.$eval("#weekChip", c => !c.hidden && c.textContent === "KW 47 →"), "Wochen-Chip am Dienstag fehlt (ab Dienstag, Issue #54)");
  await shot(A, "02-plan");
});

let nutriDays = 0;
await step(A, "Plan: jeden Tag auf- und zuklappen, alle 7 Tage bleiben sichtbar, Nährwerte als Randnotiz", async () => {
  for (let i = 0; i < 7; i++) {
    await tap(A, `.prow[data-i="${i}"] .pday`);
    await until(A, i => document.querySelector(`.prow[data-i="${i}"]`).classList.contains("open") && document.querySelectorAll(".prow.open").length === 1, `Tag ${i} geht nicht auf`, i);
    await settle(A);
    const r = await A.page.evaluate(i => {
      const nav = document.querySelector(".bnav").getBoundingClientRect().top;
      const last = document.querySelector('.prow[data-i="6"]').getBoundingClientRect().bottom;
      const ing = document.querySelector(`.prow[data-i="${i}"] .ing`);
      const nutri = document.querySelector(`.prow[data-i="${i}"] .nutri`), mnut = document.querySelector(`.prow[data-i="${i}"] .mnut`);
      const shown = el => el && el.getBoundingClientRect().height > 0 && /\d+ kcal · \d+ g P/.test(el.textContent); // eigene Zeile, bei d3 kurz in der Kopfzeile
      return { fits: last <= nav + 0.5, ing: ing.getBoundingClientRect().height > 0 && ing.children.length > 0, nutri: !nutri || shown(nutri) || shown(mnut), hasNutri: !!nutri };
    }, i);
    expect(r.fits && r.ing && r.nutri, `Tag ${i}: Zutaten sichtbar=${r.ing}, Nährwerte sichtbar=${r.nutri}, alle Tage sichtbar=${r.fits}`);
    nutriDays += r.hasNutri ? 1 : 0;
    if (i === 2) await shot(A, "03-tag-offen");
    await tap(A, `.prow[data-i="${i}"] .pday`);
    await until(A, i => !document.querySelector(`.prow[data-i="${i}"]`).classList.contains("open"), `Tag ${i} geht nicht zu`, i);
  }
  expect(nutriDays >= 5, `Nährwerte nur bei ${nutriDays} von 7 Menüs`);
});

await step(A, "Plan: Esser pro Person an- und abwählen (Portionen zählen mit, niemand = 0)", async () => {
  const start = await dayNum(A, 0);
  const members = await A.page.$$eval('.prow[data-i="0"] .av', l => l.map(b => b.dataset.member));
  expect(members.join() === "joshua,lukas,leonie,jo", `Personen: ${members}`);
  for (let k = 0; k < members.length; k++) {
    await tap(A, `.prow[data-i="0"] .av[data-member="${members[k]}"]`);
    await until(A, ([m, n]) => document.querySelector(`.prow[data-i="0"] .av[data-member="${m}"]`).classList.contains("off") && +document.querySelector('.prow[data-i="0"] .num').textContent === n,
      `${members[k]} abwählen: Portionen stimmen nicht`, [members[k], k === members.length - 1 ? 0 : start - k - 1]);
  }
  for (const m of members) await tap(A, `.prow[data-i="0"] .av[data-member="${m}"]`);
  await until(A, n => +document.querySelector('.prow[data-i="0"] .num').textContent === n && !document.querySelector('.prow[data-i="0"] .av.off'), "alle wieder an: Portionen falsch", start);
});

await step(A, "Plan: Reste-Puffer per Auswahl (+5) und per Antippen der Zahl (+6, dann +0)", async () => {
  const eaters = 4;
  await choose(A, '.prow[data-i="1"] select.buf', "5");
  await until(A, n => +document.querySelector('.prow[data-i="1"] .num').textContent === n, "Auswahl +5 wirkt nicht", eaters + 5);
  expect((await text(A, '.prow[data-i="1"] .plus')) === "+5", "Anzeige +5 fehlt");
  await tap(A, '.prow[data-i="1"] .num');
  await until(A, n => +document.querySelector('.prow[data-i="1"] .num').textContent === n, "Antippen: +6 fehlt", eaters + 6);
  await tap(A, '.prow[data-i="1"] .num');
  await until(A, n => +document.querySelector('.prow[data-i="1"] .num').textContent === n, "Antippen nach +6: zurück auf +0 fehlt", eaters);
  await choose(A, '.prow[data-i="1"] select.buf', "2");
  await until(A, n => +document.querySelector('.prow[data-i="1"] .num').textContent === n, "zurück auf +2", eaters + 2);
});

let pickedTitle = "";
await step(A, "Menü wechseln: Blatt öffnen, suchen, Gericht wählen, «Rückgängig»", async () => {
  const before = await dayTitle(A, 2);
  // Issue #29: Gericht antippen klappt auf (wie der Wochentag) und schlägt nichts Neues vor
  await tap(A, '.prow[data-i="2"] .t');
  await until(A, () => document.querySelector('.prow[data-i="2"]').classList.contains("open"), "Gericht antippen klappt nicht auf");
  await sleep(300);
  expect(!(await A.page.evaluate(() => document.getElementById("msheet").classList.contains("show"))) && (await dayTitle(A, 2)) === before, "Gericht antippen öffnet das Blatt oder ändert das Menü");
  await openMenu(A, 2);
  await until(A, () => document.getElementById("msheet").classList.contains("show"), "Blatt geht nicht auf");
  expect((await text(A, "#msheetTitle")).startsWith("Mi: Menü wechseln"), "Titel des Blatts");
  // Joshua 15.12.: Menü wählen = dieselben Karten wie im Reiter Rezepte, 3 pro Zeile, Abschnitte nach «Ordnen»
  expect(await A.page.$$eval("#mlist .asec .asec-h", l => l.length > 1), "Abschnitte (wie Reiter Rezepte) fehlen");
  expect(await A.page.$$eval("#mlist .mcard[data-id]", o => o.length > 0 && o.every(x => x.querySelector(".vimg"))), "Menü-Blatt: Bild-Fläche pro Gericht fehlt");
  expect(await A.page.$eval("#mlist .asec .agrid", g => { const xs = [...g.querySelectorAll(".mcard")].slice(0, 4).map(c => Math.round(c.getBoundingClientRect().top)); return xs[0] === xs[1] && xs[1] === xs[2] && xs[3] > xs[0]; }), "Menü-Blatt: nicht 3 Karten pro Zeile");
  await shot(A, "04-menu-blatt");
  const target = await A.page.$eval("#mlist .mcard[data-id]:nth-of-type(3) .n", e => e.textContent);
  const word = target.split(/\s+/).find(w => w.length >= 4) || target;
  await typeInto(A, "#msearch", word);
  // gleiche Suchregel wie Katalog/«Alle Rezepte»: Titel oder Zutaten → mindestens ein Titel passt, die Liste wird kürzer
  await until(A, w => { const n = [...document.querySelectorAll("#mlist .mcard[data-id] .n")]; const f = x => x.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); return n.length > 0 && n.length < 60 && n.some(x => f(x.textContent).includes(f(w))) && document.querySelector("#mlist [data-new]"); }, `Suche «${word}» filtert nicht`, word);
  // Das Blatt schrumpft mit der kürzeren Liste (Animation): erst tippen, wenn es stillsteht – wie ein Mensch
  await A.page.waitForFunction(() => new Promise(r => { const y = () => document.getElementById("msheet").getBoundingClientRect().top; const a = y(); setTimeout(() => r(Math.abs(y() - a) < 1), 250); }), { timeout: 5000 }).catch(() => {});
  const opt = await A.page.evaluateHandle(t => [...document.querySelectorAll("#mlist .mcard[data-id]")].find(o => o.querySelector(".n").textContent === t), target);
  await tap(A, opt);
  await until(A, ([t]) => document.querySelector('.prow[data-i="2"] .t').textContent === t && !document.getElementById("msheet").classList.contains("show"), "Gericht nicht übernommen", [target]);
  await toastIs(A, new RegExp(`^Mi: `));
  await tap(A, ".toast button");
  await until(A, t => document.querySelector('.prow[data-i="2"] .t').textContent === t, "«Rückgängig» stellt nicht wieder her", before);
  // nochmals wählen und behalten
  await openMenu(A, 2);
  await until(A, () => document.getElementById("msheet").classList.contains("show"), "Blatt geht nicht auf");
  const first = await A.page.$eval("#mlist .mcard[data-id] .n", e => e.textContent);
  await tap(A, "#mlist .mcard[data-id]");
  await until(A, t => document.querySelector('.prow[data-i="2"] .t').textContent === t, "Gericht nicht übernommen", first);
  pickedTitle = first;
});

await step(A, "Menü-Blatt schliessen: mit ✕ und durch Tippen daneben; scrollen = ganzer Bildschirm", async () => {
  await openMenu(A, 3);
  await until(A, () => document.getElementById("msheet").classList.contains("show"), "Blatt geht nicht auf");
  // Joshua 27.11.: halbe Höhe, sobald man in der Liste scrollt = ganzer Bildschirm
  expect(await A.page.$eval("#msheet", m => !m.classList.contains("tall") && m.getBoundingClientRect().height < innerHeight * 0.6), "Blatt öffnet nicht auf halber Höhe");
  // mit dem Finger in der Liste scrollen (touchmove direkt an der Liste – puppeteer-Wischen landet je nach Lage im Blatt daneben)
  await A.page.$eval("#mlist", l => { const t = new Touch({ identifier: 1, target: l, clientX: 195, clientY: 600 }); l.dispatchEvent(new TouchEvent("touchmove", { bubbles: true, touches: [t], changedTouches: [t] })); });
  await until(A, () => document.getElementById("msheet").getBoundingClientRect().height > innerHeight * 0.85, "Scrollen in der Liste macht das Blatt nicht ganz hoch");
  await tap(A, "#msheetClose");
  await until(A, () => !document.getElementById("msheet").classList.contains("show"), "✕ schliesst nicht");
  await openMenu(A, 3);
  await until(A, () => document.getElementById("msheet").classList.contains("show"), "Blatt geht nicht auf");
  await settle(A);
  await A.page.touchscreen.tap(195, 40); // oben neben das Blatt
  await until(A, () => !document.getElementById("msheet").classList.contains("show"), "Tippen daneben schliesst nicht");
});

await step(A, "Eigenes Menü eintippen («… eintragen»)", async () => {
  await openMenu(A, 3);
  await until(A, () => document.getElementById("msheet").classList.contains("show"), "Blatt geht nicht auf");
  await typeInto(A, "#msearch", "Omas Testsuppe");
  await until(A, () => document.querySelector("#mlist [data-new]"), "«eintragen» fehlt");
  await tap(A, "#mlist [data-new]");
  await until(A, () => document.querySelector('.prow[data-i="3"] .t').textContent === "Omas Testsuppe", "eigenes Menü nicht im Plan");
});

let allCount = 0;
await step(A, "Rezept-Katalog: über das Blatt öffnen, Filter Alle/Vegi/Fleisch/Saison/Eigene, Suche", async () => {
  await openMenu(A, 4);
  await until(A, () => document.getElementById("msheet").classList.contains("show"), "Blatt geht nicht auf");
  await sheetCatalog(A);
  await until(A, () => document.getElementById("catalogDialog").open, "Katalog geht nicht auf");
  expect((await text(A, "#catalogSubtitle")) === "für Freitag · 4 Esser", `Untertitel: ${await text(A, "#catalogSubtitle")}`);
  allCount = await count(A, "#catalogList .recipe");
  const counts = {};
  for (const f of ["vegi", "fleisch", "season", "custom", "protein", "leicht", "all"]) {
    await tap(A, `#catalogFilters [data-filter="${f}"]`);
    await until(A, f => document.querySelector(`#catalogFilters [data-filter="${f}"]`).getAttribute("aria-pressed") === "true", `Filter ${f} nicht aktiv`, f);
    counts[f] = await count(A, "#catalogList .recipe");
  }
  expect(counts.vegi > 0 && counts.vegi < allCount && counts.fleisch > 0 && counts.fleisch < allCount && counts.season > 0 && counts.season <= allCount && counts.all === allCount, `Filter-Zahlen ${JSON.stringify(counts)} / ${allCount}`);
  expect(counts.protein > 0 && counts.protein < allCount && counts.leicht > 0 && counts.leicht < allCount, `Filter Proteinreich/Leicht: ${counts.protein} / ${counts.leicht} von ${allCount}`);
  expect(await A.page.$$eval("#catalogList .recipe .nutri", n => n.length > 0 && n.every(x => /kcal · \d+ g Protein/.test(x.textContent))), "Katalog: kcal und Protein pro Rezept fehlen");
  await tap(A, '#catalogFilters [data-filter="custom"]');
  await until(A, () => [...document.querySelectorAll("#catalogList .recipe b")].map(b => b.textContent).join() === "Omas Testsuppe", "Filter Eigene zeigt nicht nur das eigene Menü");
  await tap(A, '#catalogFilters [data-filter="all"]');
  await typeInto(A, "#catalogSearch", "kartoffel");
  await until(A, n => { const k = document.querySelectorAll("#catalogList .recipe").length; return k > 0 && k < n; }, "Suche «kartoffel» filtert nicht", allCount);
  await until(A, () => { const a = [...document.querySelectorAll('.websearch[data-ws="catalogSearch"] a')]; return a.length >= 2 && /swissmilk.*query=kartoffel/.test(a[0].href) && a[0].classList.contains("fav") && /google\.com\/search\?q=kartoffel%20Rezept/.test(a[1].href); }, "«Im Web suchen» unter der Katalog-Suche fehlt (Lieblingsseite + Google)");
  expect(await A.page.$$eval("#catalogList .recipe", r => r.length > 0 && r.every(x => x.querySelector(".rthumb"))), "Katalog: Bild-Fläche pro Rezept fehlt");
  expect(await A.page.$$eval("#catalogList .rthumb.none", t => t.length > 0 && t.every(x => x.dataset.emoji)), "ohne WG-Server: Emoji statt Bild");
  await shot(A, "05-katalog");
  await dialogNoHScroll(A, "catalogDialog");
});

await step(A, "Rezept-Katalog: Gericht einplanen, «Zufällig», mit ✕ schliessen", async () => {
  const t = await A.page.$eval("#catalogList .recipe b", b => b.textContent);
  await tap(A, "#catalogList [data-assign]");
  await until(A, t => !document.getElementById("catalogDialog").open && document.querySelector('.prow[data-i="4"] .t').textContent === t, "Einplanen klappt nicht", t);
  await toastIs(A, /^Freitag: /);
  await openMenu(A, 4);
  await sheetCatalog(A);
  await until(A, () => document.getElementById("catalogDialog").open, "Katalog geht nicht auf");
  await clearToasts(A);
  await tap(A, "#randomPickBtn");
  await until(A, t => !document.getElementById("catalogDialog").open && document.querySelector('.prow[data-i="4"] .t').textContent !== t, "Zufällig klappt nicht", t);
  await toastIs(A, /^Freitag: /);
  await openMenu(A, 4);
  await sheetCatalog(A);
  await until(A, () => document.getElementById("catalogDialog").open, "Katalog geht nicht auf");
  await closeDialog(A, "catalogDialog");
});

await step(A, "Eigenes Rezept direkt aus dem Menü-Blatt («Mehr» → «＋ Einfügen» → Von Hand): Titel aus Link, Formular, Speichern & einplanen, Mengen umgerechnet", async () => {
  await openMenu(A, 5);
  // «Mehr» → Ordnen, Filter, «+ Einfügen» (Joshua 15.12.) → «Von Hand»
  await until(A, () => document.getElementById("msheet").classList.contains("show") && document.getElementById("mmore").hidden, "Blatt geht nicht auf («Mehr» zu)");
  await tap(A, "#mMoreBtn");
  await until(A, () => !document.getElementById("mmore").hidden && document.querySelectorAll("#mFilters [data-filter]").length >= 4 && document.querySelectorAll("#mSort option").length >= 6, "«Mehr» zeigt Ordnen/Filter nicht");
  await shot(A, "04b-menu-blatt-mehr");
  await tap(A, "#mAddBtn");
  await until(A, () => document.getElementById("addDialog").open && !document.getElementById("msheet").classList.contains("show"), "«+ Einfügen» geht nicht auf");
  await tap(A, "#addHandBtn");
  await until(A, () => document.getElementById("recipeDialog").open && !document.getElementById("msheet").classList.contains("show"), "Rezept-Formular geht nicht auf");
  expect((await text(A, "#recipeSubmitBtn")) === "Speichern & einplanen", "Knopf sollte «Speichern & einplanen» heissen");
  // ohne WG-Server: Titel wird aus dem Link abgeleitet
  await typeInto(A, "#recipeUrl", "https://www.bettybossi.ch/de/rezepte/rezept/lauch-gratin");
  await tap(A, "#recipeServings"); // Feld verlassen -> «change»
  await until(A, () => document.getElementById("recipeTitle").value === "Lauch Gratin", "Titel aus Link fehlt");
  await typeInto(A, "#recipeTitle", "Testgratin");
  await choose(A, "#recipeDiet", "fleisch");
  await typeInto(A, "#recipeServings", "3");
  await typeInto(A, "#recipeIngredients", "300 g Lauch\n2 dl Halbrahm");
  await shot(A, "06-eigenes-rezept");
  await dialogNoHScroll(A, "recipeDialog");
  await tap(A, '#recipeForm button[type="submit"]');
  await until(A, () => !document.getElementById("recipeDialog").open && document.querySelector('.prow[data-i="5"] .t').textContent === "Testgratin", "eigenes Rezept nicht im Plan");
  const meta5 = await A.page.$eval('.prow[data-i="5"] .meta', m => { const c = m.cloneNode(true); c.querySelectorAll(".mnut").forEach(x => x.remove()); return c.textContent.trim(); }); // .mnut = Nährwerte, nur bei d3 sichtbar
  expect(meta5 === "Fleisch · 30 Min.", `Meta: ${meta5}`);
  await tap(A, '.prow[data-i="5"] .pday');
  // 6 Portionen (4 + 2 Reste) aus einem Rezept für 3: 300 g -> 600 g
  await until(A, () => [...document.querySelectorAll('.prow[data-i="5"] .ing li')].map(l => l.textContent).join("|") === "600 g Lauch|4 dl Halbrahm", "Zutaten nicht auf 6 Portionen umgerechnet");
  await tap(A, '.prow[data-i="5"] .pday');
});

await step(A, "Eigenes Rezept löschen (Katalog → Eigene → Löschen → Wirklich?)", async () => {
  await openMenu(A, 6);
  await sheetCatalog(A);
  await until(A, () => document.getElementById("catalogDialog").open, "Katalog geht nicht auf");
  await tap(A, '#catalogFilters [data-filter="custom"]');
  await until(A, () => document.querySelectorAll("#catalogList .recipe").length === 2, "zwei eigene Rezepte erwartet");
  const del = await A.page.evaluateHandle(() => [...document.querySelectorAll("#catalogList .recipe")].find(r => r.querySelector("b").textContent === "Omas Testsuppe").querySelector("[data-delete]"));
  await tap(A, del);
  await until(A, () => [...document.querySelectorAll("#catalogList [data-delete]")].some(b => b.textContent === "Wirklich?"), "Nachfrage «Wirklich?» fehlt");
  await tap(A, del);
  await toastIs(A, /Rezept gelöscht/);
  await until(A, () => [...document.querySelectorAll("#catalogList .recipe b")].map(b => b.textContent).join() === "Testgratin", "Rezept nicht gelöscht");
  await tap(A, '#catalogFilters [data-filter="all"]');
  await closeDialog(A, "catalogDialog");
});

await step(A, "Bring! ohne WG-Server: Chip zählt, Übergabe mit Teilen (→ Kopieren), Nur kopieren, Kopieren & Bring! öffnen", async () => {
  const n = await ctaCount(A);
  expect(n > 0 && /Artikel/.test(await text(A, "#ctaCount")), `Chip: ${await text(A, "#ctaCount")}`);
  await A.page.$eval("#syncBtn", b => b.click()); // Chip oben ist weg (Joshua 16.12.), «Bring! füllen» läuft über denselben Knopf
  await until(A, () => document.getElementById("handoffDialog").open, "Übergabe geht nicht auf");
  const preview = await text(A, "#handoffPreview");
  expect(preview.split("\n").length >= n, `Vorschau hat ${preview.split("\n").length} Zeilen, Chip ${n}`);
  await shot(A, "07-uebergabe");
  await dialogNoHScroll(A, "handoffDialog");
  await tap(A, "#shareListBtn"); // ohne Teilen-Blatt (headless): App kopiert
  await toastIs(A, /^Liste kopiert$/);
  expect((await clip(A)) === preview, "kopierter Text ≠ Vorschau");
  await clearToasts(A);
  await tap(A, "#copyOnlyBtn");
  await toastIs(A, /Artikel kopiert$/);
  // bring:// kann headless nicht geöffnet werden – geprüft: Hinweis + der Sprung zur Bring!-App wurde ausgelöst
  await clearToasts(A);
  await tap(A, "#copyOpenBringBtn");
  await toastIs(A, /Kopiert – Bring! wird geöffnet/);
  await until(A, () => /bring:\/\//.test(window.__nav || ""), "Bring!-App wird nicht geöffnet");
  expect(A.page.url().startsWith(BASE), "Seite ist weggesprungen");
  await closeDialog(A, "handoffDialog");
});

await step(A, "Einkauf: Abschnitte Kaufen/Auf Bring!/Vorrat, Liste kopieren", async () => {
  await goTab(A, "shop");
  await noHScroll(A, "Einkauf");
  // Kaufen = Zeilen aus dem Plan + knapper Vorrat; Vorrat = Zeilen der drei Listen (ohne «Alles da»)
  const rowsOf = { toBuy: "#shopList [data-shop], #shopList [data-vitem]", onBring: "#shopList [data-shop]", staples: "#shopList .vsec [data-vleer]" };
  for (const f of ["onBring", "staples", "toBuy"]) {
    await tap(A, `#tab-shop .seg [data-filter="${f}"]`);
    await until(A, f => document.querySelector(`#tab-shop .seg [data-filter="${f}"]`).getAttribute("aria-pressed") === "true", `Abschnitt ${f} nicht aktiv`, f);
    const rows = await count(A, rowsOf[f]);
    const n = +(await text(A, `#cnt${f[0].toUpperCase()}${f.slice(1)}`));
    expect(rows === n, `${f}: ${rows} Zeilen, Zähler ${n}`);
  }
  await shot(A, "08-einkauf");
  await tap(A, "#copyListBtn");
  const t = await toastIs(A, /Artikel kopiert/);
  expect((await clip(A)).split("\n").length === parseInt(t, 10), "kopierte Zeilen ≠ Anzahl");
});

await step(A, "Einkauf: Chip «Markt» (nicht im Vorrat) → Hofläden & Märkte nach Art: Karten, Spezialmärkte, Umkreis, «Alle zeigen», Wochenzeiten pro Ort, Google-Suche, Route, Lieblingsstern, Standort", async () => {
  await tap(A, '#tab-shop .seg [data-filter="staples"]');
  await until(A, () => document.getElementById("hofBtn").hidden, "Markt-Chip im Vorrat sichtbar");
  await tap(A, '#tab-shop .seg [data-filter="toBuy"]');
  await until(A, () => !document.getElementById("hofBtn").hidden, "Markt-Chip bei Kaufen nicht sichtbar");
  await tap(A, "#hofBtn");
  await until(A, () => document.getElementById("hofDialog").open && document.querySelectorAll("#hofGroups .hofgroup").length >= 3, "Blatt mit Abschnitten nach Art nicht offen");
  expect(await A.page.$eval("#hofSub", e => /ab Rapperswil-Jona/.test(e.textContent)), "ohne Standort muss «ab Rapperswil-Jona» stehen");
  expect(await A.page.$$eval("#hofCards .hofcard", c => c.length === 2 && /Am nächsten/.test(c[0].textContent) && /Lieblings/.test(c[1].textContent)), "zwei Karten «Am nächsten» / «Lieblings»");
  expect(await A.page.$$eval("#hofCards .hofcard:first-child .hofroute", a => { const ios = document.documentElement.classList.contains("glass"); return a.length > 0 && (ios ? /^https:\/\/maps\.apple\.com\/\?ll=47\.\d+,8\.\d+&q=/ : /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=47\.\d+,8\.\d+$/).test(a[0].href); }), "Route: Apple Karten (iPhone) bzw. Google Maps (Android) über Koordinaten, keine Textsuche");
  expect(await A.page.$$eval("#hofDialog a[href]", a => a.filter(x => /maps\/search\/(Hofladen|Wochenmarkt)/.test(x.href)).every(x => x.closest("#hofGoogle"))), "freie Google-Suche nur als kleiner Zusatz-Knopf unten");
  expect(await A.page.$$eval("#hofGoogle a", a => a.length === 2 && /\/maps\/search\/Hofladen\/@47\.2267,8\.8184,12z$/.test(a[0].href) && /Wochenmarkt/.test(a[1].href)), "Google-Suche Hofladen/Wochenmarkt ab Rapperswil fehlt");
  const heads = await A.page.$$eval("#hofGroups .hofgroup h3", h => h.map(x => x.firstChild.textContent.trim()));
  expect(heads[0] === "Wochenmärkte" && heads.includes("Hofläden") && heads.includes("Hofautomaten"), `Abschnitte nach Art: ${heads}`);
  expect(await A.page.$$eval("#hofGroups .hofgroup", g => g.every(x => x.querySelectorAll(".hofit").length <= 6)), "mehr als 6 Orte je Abschnitt vor «Alle zeigen»");
  const more = await A.page.$eval('#hofGroups [data-more="hof"]', b => +b.textContent.match(/\d+/)[0]);
  await tap(A, '#hofGroups [data-more="hof"]');
  await until(A, n => document.querySelectorAll('#hofGroups [data-group="hof"] .hofit').length === n, "«Alle zeigen» klappt nicht auf", more);
  await tap(A, '#hofKm [data-km="15"]');
  await until(A, n => document.querySelectorAll('#hofGroups [data-group="hof"] .hofit').length < n, "Umkreis 15 km zeigt nicht weniger Hofläden", more);
  expect(await A.page.$$eval("#hofGroups .hofit small:nth-of-type(2)", s => s.every(x => { const m = x.textContent.match(/([\d,]+) (k?m)$/); return m && (m[2] === "m" || parseFloat(m[1].replace(",", ".")) <= 15); })), "Orte ausserhalb 15 km sichtbar");
  await tap(A, '#hofKm [data-km="60"]');
  // Google «Meine Karten»: ohne Link Anleitung + Export; mit Link in den WG-Einstellungen «Alle in Google Maps»
  expect(await A.page.$eval("#hofAll", e => !!e.querySelector(".hof-how") && !!e.querySelector("#hofKml") && !e.querySelector("a.btn")), "ohne Link: Anleitung und Export-Knopf, kein «Alle in Google Maps»");
  await tap(A, "#hofAll .hof-how"); // Knopf statt <details> (App-Prüfung 6)
  expect(await A.page.$$eval("#hofAll [data-kml]", b => b.length >= 4 && b.length < 10), "Export: je Art eine Zeile (4–9 Ebenen)");
  await A.page.evaluate(() => { window.__kml = []; navigator.canShare = () => false; const o = URL.createObjectURL; URL.createObjectURL = f => { f.text().then(t => { window.__kml.push([f.name, t]); }); return o.call(URL, f); }; });
  await tap(A, '#hofAll [data-kml="markt"]');
  await until(A, () => window.__kml.length === 1 && window.__kml[0][0] === "BringFresh – Wochenmärkte.kml" && window.__kml[0][1].includes("Rapperswiler Freitagsmarkt"), "Export einer Art fehlt");
  await tap(A, "#hofKml");
  await until(A, () => window.__kml.length >= 5 && window.__kml.some(k => k[0] === "BringFresh – Spezialmärkte.kml" && k[1].includes("Zibelemärit") && /<coordinates>\d+\.\d+,\d+\.\d+,0<\/coordinates>/.test(k[1])), "Export aller Arten fehlt oder ist leer");
  await A.page.evaluate(() => { localStorage.setItem("bringfrisch_markets_map_url", JSON.stringify("https://www.google.com/maps/d/viewer?mid=test123")); window.BF_APP.renderHof(); });
  await until(A, () => document.querySelector("#hofAll a.btn")?.href === "https://www.google.com/maps/d/viewer?mid=test123", "«Alle in Google Maps» fehlt trotz Link");
  await A.page.evaluate(() => { localStorage.removeItem("bringfrisch_markets_map_url"); window.BF_APP.renderHof(); });
  expect(await A.page.$$eval("#hofGroups .hofit", r => r.some(x => /(Mo|Di|Mi|Do|Fr|Sa|So|täglich)[^·]* \d+:\d\d–\d/.test(x.textContent))), "keine Wochenzeiten pro Ort");
  expect(await A.page.$$eval("#hofSpecial .hofsp", r => r.some(x => /Zibelemärit/.test(x.textContent) && /23\.11\./.test(x.textContent))), "Zibelemärit (23.11.) fehlt bei den besonderen Märkten");
  expect(await A.page.$$eval("#hofSpecial .hofsp", r => r.some(x => /Datum prüfen/.test(x.textContent))), "«Datum prüfen» fehlt");
  expect(await A.page.$eval("#hofSeason", e => /Jetzt Saison:/.test(e.textContent) && /Lauch|Kürbis|Rosenkohl|Wirsing|Karotten|Kartoffeln/.test(e.textContent) && /kann abweichen/.test(e.textContent) && !!e.querySelector('a[href="https://www.gemuese.ch/"]')), "Saison-Zeile (November) mit Quelle gemuese.ch fehlt");
  // Lieblingsstern: Karte «Lieblings» zeigt den Ort, Stern wird mit den WG-Einstellungen gespeichert
  const name = await A.page.$eval("#hofGroups .hofit b", e => e.textContent);
  await tap(A, "#hofGroups .hofit .hofstar");
  await until(A, (n) => document.querySelector("#hofCards .hofcard:nth-child(2) b")?.textContent === n, "Lieblings-Karte zeigt den Favoriten nicht", name);
  expect(await A.page.$eval("#hofCards .hofcard:nth-child(2) .hofstar", b => b.getAttribute("aria-pressed") === "true"), "Stern nicht gesetzt");
  expect(await A.page.evaluate(() => JSON.parse(localStorage.getItem("bringfrisch_fav_markets") || "[]").length === 1), "Favorit nicht gespeichert");
  // Standort: nur nach Knopfdruck (Attrappe: Zürich HB)
  await A.page.evaluate(() => { navigator.geolocation.getCurrentPosition = ok => ok({ coords: { latitude: 47.3779, longitude: 8.5403 } }); });
  await tap(A, "#hofLocate");
  await until(A, () => /ab deinem Standort/.test(document.getElementById("hofSub").textContent) && document.getElementById("hofGeo").hidden, "Standort nicht übernommen");
  expect(await A.page.evaluate(() => !Object.values(localStorage).some(v => /47\.3779/.test(v))), "Standort darf nicht gespeichert werden");
  await shot(A, "08b-hoflaeden");
  await noHScroll(A, "Hofläden");
  await tap(A, "#hofDialog [data-close]");
  await until(A, () => !document.getElementById("hofDialog").open, "Blatt geht nicht zu");
});

await step(A, "Einkauf: Umschalter Rezept / Kategorie (Kaufen und Vorrat), Liste ohne Kasten", async () => {
  await tap(A, '#tab-shop .seg [data-filter="toBuy"]');
  expect(await A.page.$eval("#shopList", e => getComputedStyle(e).borderTopWidth === "0px"), "Liste hat noch einen Kasten");
  await tap(A, '#shopSort [data-sort="kat"]');
  await until(A, () => [...document.querySelectorAll("#shopList .aisle h3")].some(h => /Gemüse|Milch|Käse/.test(h.textContent)), "nach Kategorie: keine Bring!-Abteilungen");
  expect(JSON.parse(await A.page.evaluate(() => localStorage.getItem("bringfrisch_shop_sort"))) === "kat", "Sortierung nicht gemerkt");
  await tap(A, '#tab-shop .seg [data-filter="staples"]');
  await until(A, () => document.querySelector("#shopList .vsec.kat") || document.querySelector("#shopList .vnone"), "Vorrat nicht nach Kategorie");
  await shot(A, "08a-einkauf-kategorie");
  await tap(A, '#shopSort [data-sort="rezept"]');
  await tap(A, '#tab-shop .seg [data-filter="toBuy"]');
  await until(A, () => document.querySelector("#shopList .aisle.dish h3 .dd-day"), "zurück nach Rezept klappt nicht");
});

await step(A, "Kaufen: Zeile antippen = vorgemerkt (durchgestrichen, bleibt stehen), nochmals = nicht mehr", async () => {
  await tap(A, '#tab-shop .seg [data-filter="toBuy"]');
  await clearToasts(A);
  const rowName = await A.page.$eval("#shopList [data-shop]", b => b.dataset.shop);
  await tap(A, `#shopList [data-shop="${rowName}"]`);
  await toastIs(A, /vorgemerkt/);
  await until(A, n => document.querySelector(`#shopList [data-shop="${n}"]`).classList.contains("marked"), "Zeile nicht durchgestrichen / verschwunden", rowName);
  expect(+(await text(A, "#shopFabN")) >= 1, "Knopf zählt die Vorgemerkte nicht");
  await tap(A, `#shopList [data-shop="${rowName}"]`);
  await until(A, n => !document.querySelector(`#shopList [data-shop="${n}"]`).classList.contains("marked"), "Vormerkung lässt sich nicht aufheben", rowName);
  // Zwei Zeilen mit demselben Bring!-Namen (z.B. Grillkäse + Gruyère = «Käse»): antippen merkt nur die eine vor (Joshua 27.11.)
  const pair = await A.page.evaluate(() => {
    const C = window.BF_CORE, by = new Map();
    for (const it of window.BF_APP.state.shopping.filter(x => !x.isStaple && document.querySelector(`#shopList [data-shop="${CSS.escape(x.name)}"]`))) {
      const k = C.bringPayload([it])[0].name, l = by.get(k) || by.set(k, []).get(k);
      if (!l.includes(it.name)) l.push(it.name); // gleiche Zeile kann unter mehreren Gerichten stehen
    }
    return [...by.values()].find(l => l.length > 1) || null;
  });
  if (pair) {
    await tap(A, `#shopList [data-shop="${pair[0]}"]`);
    await until(A, n => document.querySelector(`#shopList [data-shop="${n}"]`).classList.contains("marked"), "Zeile nicht vorgemerkt", pair[0]);
    expect(!(await A.page.$eval(`#shopList [data-shop="${pair[1]}"]`, b => b.classList.contains("marked"))), `«${pair[0]}» merkt auch «${pair[1]}» vor (gleicher Bring!-Name)`);
    await tap(A, `#shopList [data-shop="${pair[0]}"]`);
    await until(A, n => !document.querySelector(`#shopList [data-shop="${n}"]`).classList.contains("marked"), "Vormerkung lässt sich nicht aufheben", pair[0]);
  }
});

// Der Bring!-Knopf ist nach dem Senden 10 s lang «Rückgängig» – zum Öffnen der Gegenüberstellung das abwarten
async function openFab(P) {
  await until(P, () => !document.getElementById("shopFab").classList.contains("undoing"), "Bring!-Knopf bleibt «Rückgängig»", undefined, 13000);
  await tap(P, "#shopFab");
}
let leerIdx = "", leerName = "", fab0 = 0; // fab0 = Zahl im Bring!-Knopf vor dem Leer-Melden
// Vorrat-Zeile antippen öffnet das Blatt zum Artikel; dort «Leer» (erste Stufe) oder «Voll» (letzte Stufe), dann zu
async function setLevel(P, sel, which) {
  await tap(P, sel);
  await until(P, () => document.getElementById("stapleItemDialog").open, "Blatt zum Artikel geht nicht auf");
  await tap(P, which === "leer" ? '#vBody [data-v="set"]:first-child' : '#vBody [data-v="set"]:last-child');
  await closeDialog(P, "stapleItemDialog");
}
await step(A, "Einkauf «Vorrat»: Zeile antippen = Blatt, dort «Leer» (nichts geht auf Bring!), steht unter «Kaufen» als knapp, Leiste «Für Bring!»", async () => {
  await tap(A, '#tab-shop .seg [data-filter="staples"]');
  await until(A, () => document.getElementById("cookSw"), "Vorrat-Liste fehlt");
  fab0 = +(await text(A, "#shopFabN"));
  await tap(A, "#vAll .fold"); // Knopf statt <details> (App-Prüfung 6: ging auf dem iPhone nicht auf)
  await until(A, () => document.querySelector("#vAll .fold").getAttribute("aria-expanded") === "true" && !document.querySelector("#vAll .fold + div").hidden, "«Alles da» geht nicht auf");
  leerIdx = await A.page.$eval("#vAll [data-vleer]", b => b.dataset.vleer);
  leerName = await A.page.$eval(`#vAll [data-vleer="${leerIdx}"] .l`, e => e.textContent.trim());
  await setLevel(A, `#vAll [data-vleer="${leerIdx}"]`, "leer");
  await until(A, i => { const r = document.querySelector(`#shopList .vsec [data-vleer="${i}"]`); return r && r.getAttribute("aria-pressed") === "true" && r.classList.contains("zero"); }, "Zeile nicht leer / nicht unter «Sonst knapp»", leerIdx);
  await until(A, n => +document.getElementById("shopFabN").textContent === n + 1, "Knopf «Auf Bring!» zählt den leeren Artikel nicht", fab0);
  expect((await ls(A, "bringfrisch_user_staples"))[+leerIdx].in_stock === false, "leer nicht gespeichert");
  await tap(A, '#tab-shop .seg [data-filter="toBuy"]');
  await until(A, i => document.querySelector(`#shopList [data-vitem="${i}"]`), "knapper Vorrat nicht unter «Kaufen»", leerIdx);
  // Antippen = für Bring! vormerken (durchgestrichen, bleibt stehen), nochmals = nicht mehr
  await tap(A, `#shopList [data-vitem="${leerIdx}"]`);
  await until(A, i => document.querySelector(`#shopList [data-vitem="${i}"]`).classList.contains("marked"), "Vorrat-Zeile in «Kaufen» nicht vorgemerkt", leerIdx);
  await tap(A, `#shopList [data-vitem="${leerIdx}"]`);
  await until(A, i => !document.querySelector(`#shopList [data-vitem="${i}"]`).classList.contains("marked"), "Vormerkung lässt sich nicht aufheben", leerIdx);
  await shot(A, "08b-einkauf-knapp");
});

await step(A, "Vorrat: Name antippen = für Bring! vormerken (Knopf zählt mit), Name lange drücken = Blatt, Zeile = Blatt", async () => {
  await tap(A, '#tab-shop .seg [data-filter="staples"]');
  await until(A, () => document.getElementById("vAll"), "Vorrat-Liste fehlt");
  if (!(await A.page.$eval("#vAll .fold", b => b.getAttribute("aria-expanded") === "true"))) await tap(A, "#vAll .fold");
  const i = await A.page.evaluate(() => { const r = [...document.querySelectorAll("#vAll [data-vleer]")].find(b => !b.querySelector(".vcart")); r.scrollIntoView({ block: "center" }); return r.dataset.vleer; });
  const n0 = +(await text(A, "#shopFabN"));
  await clearToasts(A);
  await tap(A, `#shopList [data-vname="${i}"]`);
  await until(A, i => document.querySelector(`#shopList [data-vleer="${i}"]`).classList.contains("marked"), "Name antippen merkt nicht vor", i);
  await toastIs(A, /vorgemerkt/);
  expect(!(await A.page.$eval("#stapleItemDialog", d => d.open)), "Name antippen öffnet das Blatt");
  expect(+(await text(A, "#shopFabN")) >= 1 && +(await text(A, "#shopFabN")) <= n0 + 1, "Knopf zählt das Vorgemerkte nicht");
  await tap(A, `#shopList [data-vname="${i}"]`);
  await until(A, i => !document.querySelector(`#shopList [data-vleer="${i}"]`).classList.contains("marked"), "Vormerkung lässt sich nicht aufheben", i);
  // lange drücken auf den Namen = Blatt
  const box = await A.page.$eval(`#shopList [data-vname="${i}"]`, e => { const r = e.getBoundingClientRect(); return { x: r.left + Math.min(20, r.width / 2), y: r.top + r.height / 2 }; });
  await A.page.mouse.move(box.x, box.y);
  await A.page.mouse.down();
  await sleep(700);
  await A.page.mouse.up();
  await until(A, () => document.getElementById("stapleItemDialog").open, "lange drücken öffnet das Blatt nicht");
  await closeDialog(A, "stapleItemDialog");
  expect(!(await A.page.$eval(`#shopList [data-vleer="${i}"]`, r => r.classList.contains("marked"))), "lange drücken hat auch vorgemerkt");
  // Zeile rechts antippen = Blatt
  await tap(A, `#shopList [data-vleer="${i}"] .r`);
  await until(A, () => document.getElementById("stapleItemDialog").open, "Zeile antippen öffnet das Blatt nicht");
  await closeDialog(A, "stapleItemDialog");
});

await step(A, "Schalter «Woche gekocht»: bucht ab, was der Plan braucht; zurück = rückgängig", async () => {
  await tap(A, '#tab-shop .seg [data-filter="staples"]');
  const used = await count(A, "#shopList .vsec.woche [data-vleer]");
  expect(used > 0, "der Plan braucht nichts aus dem Vorrat");
  const qtys = () => A.page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem("bringfrisch_user_staples")).map(window.BF_CORE.vQty)));
  const before = await qtys();
  await clearToasts(A);
  await tap(A, "#cookSw");
  await toastIs(A, /Woche gekocht: \d+ Artikel abgebucht/);
  await until(A, () => document.getElementById("cookSw").getAttribute("aria-checked") === "true" && /abgebucht/.test(document.querySelector("#shopList .vfoot").textContent), "Schalter nicht an");
  expect(await A.page.$eval("#cookSw", b => !!b.closest(".shophead")), "«Woche gekocht» steht nicht oben in der Kopfzeile");
  expect((await ls(A, "bringfrisch_user_staples")).some(s => s.booked), "nichts abgebucht");
  await clearToasts(A);
  await tap(A, "#cookSw");
  await toastIs(A, /Abbuchen rückgängig gemacht/);
  await until(A, () => document.getElementById("cookSw").getAttribute("aria-checked") === "false", "Schalter nicht aus");
  const after = await ls(A, "bringfrisch_user_staples");
  expect((await qtys()) === before && !after.some(s => s.booked), "Rückgängig stellt die Mengen nicht her");
});

await step(A, "«Prüfen»: Gegenüberstellung Kaufen | Vorrat, antippen = wählen, ohne WG-Server = kopieren; Zeile nochmals = wieder da", async () => {
  await openFab(A);
  await until(A, () => document.getElementById("compareDialog").open, "Gegenüberstellung geht nicht auf");
  const key = `v:${leerIdx}`;
  expect(await A.page.$eval(`[data-cmp="${key}"]`, b => b.getAttribute("aria-pressed") === "true"), "knapper Vorrat nicht vorausgewählt");
  expect((await count(A, '#compareCols [data-cmp^="p:"]')) > 3, "links fehlt «Kaufen» aus dem Plan");
  await shot(A, "08c-gegenueberstellung");
  await dialogNoHScroll(A, "compareDialog");
  // ganz unten «Alle auswählen» / «Alle abwählen»
  // anfangs ist meist schon alles gewählt: eine Zeile abwählen, dann «Alle auswählen»
  if ((await text(A, "#compareAllBtn")) === "Alle abwählen") await tap(A, `[data-cmp="${key}"]`);
  await until(A, () => document.getElementById("compareAllBtn").textContent === "Alle auswählen", "Knopf zeigt nicht «Alle auswählen»");
  await tap(A, "#compareAllBtn");
  await until(A, () => document.getElementById("compareAllBtn").textContent === "Alle abwählen" && ![...document.querySelectorAll("#compareCols [data-cmp]:not([disabled])")].some(b => b.getAttribute("aria-pressed") !== "true"), "«Alle auswählen» wählt nicht alles");
  await tap(A, "#compareAllBtn");
  await until(A, () => document.getElementById("compareSendBtn").textContent === "Nichts gewählt", "«Alle abwählen» wählt nicht alles ab");
  await closeDialog(A, "compareDialog");
  await openFab(A);
  await until(A, () => document.getElementById("compareDialog").open, "Gegenüberstellung geht nicht wieder auf");
  const n0 = parseInt(await text(A, "#compareSendBtn"), 10);
  await tap(A, `[data-cmp="${key}"]`);
  await until(A, n => parseInt(document.getElementById("compareSendBtn").textContent, 10) === n - 1, "Abwählen zählt nicht", n0);
  await tap(A, `[data-cmp="${key}"]`);
  await clearToasts(A);
  await tap(A, "#compareSendBtn");
  await toastIs(A, /Artikel kopiert – in Bring! einfügen/);
  expect((await clip(A)).includes(leerName) && (await clip(A)).split("\n").length === n0, "kopierte Liste falsch");
  await until(A, () => !document.getElementById("compareDialog").open, "Gegenüberstellung bleibt offen");
  await tap(A, '#tab-shop .seg [data-filter="staples"]');
  await setLevel(A, `#shopList .vsec [data-vleer="${leerIdx}"]`, "voll");
  await until(A, n => +document.getElementById("shopFabN").textContent === n, "nach «Voll» noch knapp", fab0);
});

await step(A, "Grundvorrat (ohne Server): Kacheln, lange drücken = Blatt (Menge, Leer…Voll, Einheit), antippen = − + und ✕ (links) / «leer» (rechts) mit Rückgängig, Dringend, hinzufügen mit Vorschlag, Inventur", async () => {
  await tap(A, "#openStaplesBtn");
  await until(A, () => document.getElementById("staplesDialog").open && document.querySelectorAll("#staplesList .qt[data-staple]").length > 5, "Grundvorrat geht nicht auf");
  expect((await text(A, "#staplesHint")).startsWith("Antippen = − + und ✕"), "Hinweis falsch");
  expect(/Artikel · \d+ knapp/.test(await text(A, "#stapleSum")), "Übersicht in einer Zeile fehlt");
  const idx = await A.page.$eval("#staplesList .qt[data-staple]:not(.zero):not(.low)", b => b.dataset.staple);
  const sel = `#staplesList [data-staple="${idx}"]`;
  // Lange drücken = Blatt
  const hold = async () => { const bx = await (await A.page.$(sel)).boundingBox(); await A.page.touchscreen.touchStart(bx.x + bx.width / 2, bx.y + bx.height / 2); await sleep(750); await A.page.touchscreen.touchEnd(); };
  await hold();
  await until(A, () => document.getElementById("stapleItemDialog").open, "Blatt geht nicht auf (lange drücken)");
  await tap(A, '#vBody [data-v="set"][data-n="1"]');
  await until(A, i => JSON.parse(localStorage.getItem("bringfrisch_user_staples"))[i].qty === 1, "«Fast leer» setzt nicht 1", +idx);
  await tap(A, '#vBody [data-v="q+"]');
  await until(A, i => JSON.parse(localStorage.getItem("bringfrisch_user_staples"))[i].qty === 2, "+ zählt nicht", +idx);
  await tap(A, '#vBody [data-v="unit"][data-u="Stk"]');
  await until(A, () => document.getElementById("vSize"), "«1 Stück =» fehlt bei Stück");
  await tap(A, '#vBody [data-v="unit"][data-u="Znacht"]');
  await tap(A, '#vBody [data-v="set"]:last-child');
  await until(A, i => JSON.parse(localStorage.getItem("bringfrisch_user_staples"))[i].in_stock === true, "«Voll» nicht gespeichert", +idx);
  await shot(A, "09a-grundvorrat-blatt");
  await dialogNoHScroll(A, "stapleItemDialog");
  await closeDialog(A, "stapleItemDialog");
  // Antippen: Karte dreht sich (✕ links, «leer» rechts, − +)
  const n0 = await count(A, "#staplesList .qt[data-staple]");
  await tap(A, sel);
  await until(A, i => document.querySelector(`#staplesList .qt.back[data-back="${i}"]`), "Karte dreht sich nicht", idx);
  const q0 = +(await text(A, "#staplesList .qt.back output"));
  await tap(A, '#staplesList .qt.back [data-step="1"]');
  await until(A, q => +document.querySelector("#staplesList .qt.back output").textContent === q + 1, "+ auf der Karte zählt nicht", q0);
  await tap(A, "#staplesList .qt.back [data-leer]");
  await until(A, () => +document.querySelector("#staplesList .qt.back output").textContent === 0, "«leer» auf der Karte setzt nicht 0");
  await tap(A, "#staplesList .qt.back [data-leer]");
  await until(A, () => +document.querySelector("#staplesList .qt.back output").textContent > 0, "«leer» nochmals bringt die Menge nicht zurück");
  await shot(A, "09b-grundvorrat-karte");
  await clearToasts(A);
  await tap(A, "#staplesList .qt.back .xs");
  await toastIs(A, /weggenommen/);
  await until(A, n => document.querySelectorAll("#staplesList .qt[data-staple]").length === n - 1, "✕ nimmt nicht weg", n0);
  await tap(A, ".toast button");
  await until(A, n => document.querySelectorAll("#staplesList .qt[data-staple]").length === n, "Rückgängig bringt den Artikel nicht zurück", n0);
  // Aufteilung Dringend
  await tap(A, '#staplesDialog [data-grp="dringend"]');
  await until(A, () => /Knapp/.test(document.querySelector("#staplesList .bsec h3").textContent), "Aufteilung «Dringend» fehlt");
  await tap(A, '#staplesDialog [data-grp="abteilung"]');
  // Hinzufügen: Vorschlag aus Bring!, schon da wird erkannt; Unbekanntes als eigener Artikel
  await typeInto(A, "#newStaple", "Olivenoel");
  await until(A, () => /Olivenöl/.test(document.getElementById("stapleSugg").textContent) && /ist schon da/.test(document.getElementById("stapleSugg").textContent), "Vorschlag «Olivenöl – ist schon da» fehlt");
  await typeInto(A, "#newStaple", "Testsenf");
  await until(A, () => /Eigener Artikel/.test(document.getElementById("stapleSugg").textContent), "eigener Artikel wird nicht angeboten");
  await tap(A, '#addStapleForm button[type="submit"]');
  await until(A, () => document.querySelector('#staplesList .qt[title="Testsenf"]'), "eigener Artikel fehlt");
  // Inventur
  await tap(A, "#invBtn");
  await until(A, () => document.getElementById("invDialog").open && /Inventur · 1 von/.test(document.getElementById("invTitle").textContent), "Inventur geht nicht auf");
  await tap(A, "#invSkip");
  await until(A, () => /Inventur · 2 von/.test(document.getElementById("invTitle").textContent), "«Stimmt so» geht nicht weiter");
  await tap(A, '#invBody [data-inv]:last-child');
  await until(A, () => /Inventur · 3 von/.test(document.getElementById("invTitle").textContent), "Inventur-Knopf geht nicht weiter");
  await closeDialog(A, "invDialog");
  await until(A, () => /Letzte:/.test(document.getElementById("invCard").textContent), "Inventur nicht vermerkt");
  await shot(A, "09-grundvorrat");
  await dialogNoHScroll(A, "staplesDialog");
  await closeDialog(A, "staplesDialog");
});

await step(A, "Rezepte & Saison: Monat wechseln zeigt andere Saison", async () => {
  await goTab(A, "season");
  await noHScroll(A, "Saison");
  expect(await A.page.$eval("#monthSelect", s => s.value) === "11", "nicht November");
  const nov = await text(A, "#fieldGrid");
  const head = await text(A, "#newsHeadline");
  await choose(A, "#monthSelect", "6");
  await until(A, ([n, h]) => document.getElementById("fieldGrid").textContent.trim() !== n && document.getElementById("newsHeadline").textContent.trim() !== h, "Juni zeigt dasselbe", [nov, head]);
  await shot(A, "10-saison-juni");
  await choose(A, "#monthSelect", "11");
});

await step(A, "Beim Scrollen: Leiste oben klein, Filter der Rezepte bleiben darunter stehen; ganz oben wieder gross (Issue #82)", async () => {
  await goTab(A, "season");
  const h = () => A.page.$eval("#appbar", b => Math.round(b.getBoundingClientRect().height));
  const big = await h();
  await A.page.evaluate(() => { document.getElementById("scroller").scrollTop = 600; });
  await sleep(400);
  const m = await A.page.evaluate(() => ({ bar: document.getElementById("appbar").getBoundingClientRect().bottom, top: document.querySelector("#recipeFilters button").getBoundingClientRect().top }));
  expect((await h()) < big - 10, "Leiste wird nicht kleiner");
  expect(m.top >= m.bar && m.top < m.bar + 80, `Filter nicht oben angeheftet: ${JSON.stringify(m)}`);
  await A.page.evaluate(() => { document.getElementById("scroller").scrollTop = 0; });
  await sleep(400);
  expect((await h()) === big, "Leiste oben nicht wieder gross");
});

await step(A, "Rezepte = Alle Rezepte: Einfach im November oben, 3 pro Zeile, 6 + «Alle zeigen», zuklappen, Tag wählen = einplanen, Rückgängig, Suche", async () => {
  await goTab(A, "season");
  await noHScroll(A, "Rezepte");
  const heads = await A.page.$$eval("#allList .asec-h", l => l.map(h => h.firstChild.textContent.trim()));
  expect(heads[0] === "Einfach im November", `erster Abschnitt: ${heads[0]}`);
  const web = heads.filter(g => !/^Einfach|^Eigene Rezepte|^Andere WGs/.test(g));
  expect(web[0] === "Swissmilk" && web.includes("Fooby") && web.indexOf("Klassiker") === web.length - 1, `Herkunft-Reihenfolge: ${heads.join(", ")}`);
  expect(await A.page.$$eval("#allList .asec", l => l.every(x => x.querySelectorAll(".acard").length <= 6)), "mehr als 6 Karten in einem Abschnitt");
  const sw = '#allList .asec[data-src="swissmilk"]';
  const rows = await A.page.$$eval(`${sw} .acard`, l => new Set(l.map(c => Math.round(c.getBoundingClientRect().top))).size);
  expect(rows === 2, `3 Karten pro Zeile: ${rows} Zeilen für 6 Karten`);
  await tap(A, `${sw} .amore`);
  await until(A, x => document.querySelectorAll(`${x} .acard`).length > 6, "«Alle zeigen» klappt nicht", sw);
  await tap(A, `${sw} .asec-h`);
  await until(A, x => document.querySelector(x).dataset.open === "false" && !document.querySelector(`${x} .acard`), "Abschnitt klappt nicht zu", sw);
  await tap(A, `${sw} .asec-h`);
  await until(A, x => document.querySelectorAll(`${x} .acard`).length > 0, "Abschnitt klappt nicht auf", sw);
  const before = await text(A, '.prow[data-i="2"] .t');
  const rid = await A.page.$eval(`${sw} .acard`, c => c.dataset.id);
  const card = `#allList .acard[data-id="${rid}"]`;
  const title = await A.page.$eval(`${card} .vbt`, e => e.textContent);
  await tap(A, `${card} .vfront`);
  await until(A, c => document.querySelector(c)?.classList.contains("open"), "Karte dreht nicht um", card);
  await clearToasts(A);
  await tap(A, `${card} [data-day="2"]`);
  await until(A, t => document.querySelector('.prow[data-i="2"] .t').textContent === t, "nicht am Mittwoch eingeplant", title);
  await toastIs(A, /^Mi: /);
  expect(await A.page.$eval(`${card} .vwish`, e => e.textContent.includes("Mi")), "Karte zeigt den Tag nicht");
  await tap(A, ".toast button");
  await until(A, t => document.querySelector('.prow[data-i="2"] .t').textContent === t, "Rückgängig klappt nicht", before);
  // Karte bleibt offen: weitere Tage wählen, aus Versehen gewählten Tag nochmals antippen = abwählen, Tag ist offen
  await until(A, c => document.querySelector(c)?.classList.contains("open"), "Karte bleibt nach dem Wählen nicht offen", card);
  await tap(A, `${card} [data-day="3"]`);
  await until(A, c => document.querySelector(`${c} .vwish`)?.textContent.includes("Do"), "Do nicht eingeplant", card);
  await until(A, c => document.querySelector(`${c} [data-day="3"]`)?.getAttribute("aria-pressed") === "true", "Do nicht als gewählt markiert", card);
  await clearToasts(A);
  await tap(A, `${card} [data-day="3"]`);
  await toastIs(A, /abgewählt/);
  await until(A, c => !(document.querySelector(`${c} .vwish`)?.textContent || "").includes("Do") && window.BF_APP.state.plan[3].empty === true, "Abwählen klappt nicht", card);
  await tap(A, ".toast button");
  await until(A, c => document.querySelector(`${c} .vwish`)?.textContent.includes("Do"), "Rückgängig nach Abwählen klappt nicht", card);
  await typeInto(A, "#allSearch", "Kürbis");
  await until(A, () => { const c = [...document.querySelectorAll("#allList .acard")]; return c.length > 0 && c.length < 40; }, "Suche filtert nicht");
  expect(await A.page.$$eval('.websearch[data-ws="allSearch"] a', a => a.length >= 2 && a.some(x => /google\.com/.test(x.href))), "«Im Web suchen» bei Rezepte fehlt");
  await shot(A, "10b-alle-rezepte");
  await A.page.$eval("#allSearch", e => { e.value = ""; e.dispatchEvent(new Event("input", { bubbles: true })); });
});

await step(A, "Rezepte bleiben Rezepte: Grundrezept = eine Karte, Add-on Saison wechselt das Gemüse, im Plan änderbar", async () => {
  await goTab(A, "season");
  const day0 = await A.page.evaluate(() => JSON.stringify(window.BF_APP.state.plan[0]));
  expect((await A.page.$$eval('#allList .acard[data-id^="b-hoernli"]', l => l.length)) === 1, "Hörnli steht mehr als einmal da");
  const ho = '#allList .acard[data-id="b-hoernli"]';
  expect((await A.page.$eval(`${ho} .vbt`, e => e.textContent)) === "Hörnli & Ghacktes", "Titel ohne Gemüse erwartet");
  await tap(A, '#allList .asec[data-src="einfach"] .amore');
  await until(A, () => !!document.querySelector('#allList .acard[data-id="b-ofen"]'), "«Alle 9 zeigen» bei Einfach fehlt");
  expect(/\d Zutaten · 15′ · 55′ total/.test(await A.page.$eval('#allList .acard[data-id="b-ofen"] .vbm', e => e.textContent)), "Zutatenzahl + aktive + totale Zeit fehlt beim Ofengemüse");
  await tap(A, `${ho} .vfront`);
  await until(A, c => document.querySelector(c)?.classList.contains("open"), "Karte dreht nicht um", ho);
  const addon0 = await text(A, `${ho} .ab-addon`);
  expect(/^🥬 \+ /.test(addon0) && !/Zucchetti/.test(addon0), `Add-on Saison: ${addon0}`);
  await tap(A, `${ho} .ab-addon`);
  await until(A, ([c, a]) => document.querySelector(`${c} .ab-addon`).textContent !== a, "Gemüse wechselt nicht", [ho, addon0]);
  const veg = (await text(A, `${ho} .ab-addon`)).replace("🥬 + ", "");
  await clearToasts(A);
  await tap(A, `${ho} [data-day="0"]`);
  await toastIs(A, new RegExp(`^Mo: Hörnli & Ghacktes mit ${veg}`));
  expect(await A.page.evaluate(v => { const d = window.BF_APP.state.plan[0]; return d.id === "b-hoernli" && d.season_label === v; }, veg), "Montag nicht mit dem Gemüse eingeplant");
  await goTab(A, "plan");
  // Joshua 27.11.: Gemüse direkt im aufgeklappten Plan-Tag, mehrere zugleich («Rüebli noch drauf tun»)
  if (!(await A.page.$eval('.prow[data-i="0"]', r => r.classList.contains("open")))) await tap(A, '.prow[data-i="0"] .pday');
  await until(A, () => document.querySelectorAll('.prow[data-i="0"] .vegpick [data-veg]').length > 1, "Gemüse-Wahl im Plan-Tag fehlt");
  const cur = await A.page.evaluate(() => window.BF_APP.state.plan[0].season_key);
  const other = await A.page.$eval('.prow[data-i="0"] .vegpick [aria-pressed="false"]', b => b.dataset.veg);
  await clearToasts(A);
  await tap(A, `.prow[data-i="0"] .vegpick [data-veg="${other}"]`);
  await until(A, k => { const d = window.BF_APP.state.plan[0]; return d.season_key === k && d.id === "b-hoernli" && / & /.test(d.title); }, "zweites Gemüse nicht dazugekommen", `${cur}+${other}`);
  expect(await A.page.$eval('.prow[data-i="0"]', r => r.querySelectorAll('.vegpick [aria-pressed="true"]').length === 2 && r.querySelectorAll(".ing li").length >= 8), "beide Gemüse in den Zutaten des Tages");
  await tap(A, ".toast button");
  await until(A, v => window.BF_APP.state.plan[0].season_label === v, "Rückgängig (Gemüse) klappt nicht", veg);
  // im Menü-Blatt dieselbe Wahl
  await openMenu(A, 0);
  await until(A, () => !document.getElementById("mseason").hidden, "Gemüse-Wahl im Menü-Blatt fehlt");
  await tap(A, "#msheetClose");
  await until(A, () => !document.getElementById("msheet").classList.contains("show"), "Menü-Blatt schliesst nicht");
  await A.page.evaluate(d => { const app = window.BF_APP; app.state.plan[0] = JSON.parse(d); app.savePlan(); app.refresh(); }, day0);
});

await step(A, "Rezepte ordnen: Hauptgemüse, Schnell, gemerkt; «+ Einfügen» mit Link, Rezeptseiten, Text, von Hand", async () => {
  await goTab(A, "season");
  await choose(A, "#recipeSort", "schnell");
  await until(A, () => document.querySelector("#allList .asec-h")?.firstChild.textContent.trim() === "≤ 15 Min. aktiv", "Schnell: erster Abschnitt nicht ≤ 15 Min.");
  expect(await A.page.evaluate(() => /schnell/.test(localStorage.getItem("bringfrisch_recipe_sort"))), "Ordnen nicht gemerkt");
  await choose(A, "#recipeSort", "gemuese");
  await until(A, () => { const h = [...document.querySelectorAll("#allList .asec-h")].map(x => x.firstChild.textContent.trim()); return h.length >= 3 && !h.includes("Swissmilk"); }, "Hauptgemüse: keine Gemüse-Abschnitte");
  await shot(A, "10c-rezepte-gemuese");
  await choose(A, "#recipeSort", "herkunft");
  await until(A, () => document.querySelector("#allList .asec-h")?.firstChild.textContent.trim() === "Einfach im November", "zurück zu Herkunft klappt nicht");
  // Rezept ohne eigenen Link (Grundrezept): «Rezept» sucht den Titel direkt bei Google (Joshua 27.11.)
  await shot(A, "10-karte-bleistift");
  expect(await A.page.$eval('#allList .acard[data-id="b-hoernli"] .vback .ab-edit', b => /anpassen/.test(b.getAttribute("aria-label"))), "Bleistift auf der Rückseite fehlt");
  expect(/^https:\/\/www\.google\.com\/search\?q=H%C3%B6rnli/.test(await A.page.$eval('#allList .acard[data-id="b-hoernli"] .ab-go', a => a.href)), "Rezept ohne Link sucht nicht bei Google");
  // feiner filtern: «vegi» + Hauptgemüse, mit jeder Ordnung kombinierbar
  const n0 = parseInt(await text(A, "#allCount"), 10);
  await tap(A, '#recipeFilters [data-filter="vegi"]');
  await until(A, n => parseInt(document.getElementById("allCount").textContent, 10) < n && !document.querySelector('#allList .acard[data-id="b-hoernli"]'), "Filter vegi wirkt nicht", n0);
  const veg = await A.page.$eval("#recipeVeg option:nth-child(2)", o => o.value);
  await choose(A, "#recipeVeg", veg);
  await until(A, () => document.querySelector("#recipeFilters .rz-veg").classList.contains("on") && parseInt(document.getElementById("allCount").textContent, 10) > 0, "Gemüse-Filter wirkt nicht");
  // Issue #27: Ordnen + Filter brechen um statt seitlich zu scrollen, Chips zeigen die Wahl, «✕ Filter aus» schaltet alles aus
  expect(await A.page.evaluate(v => document.querySelector("#recipeFilters .rz-veg").textContent.includes(v) && document.getElementById("recipeSortLabel").textContent === "Herkunft"
    && [...document.querySelectorAll("#tab-season .rz-tools .rz-sort, #recipeFilters > *")].every(c => { const r = c.getBoundingClientRect(); return r.width > 0 && r.right <= innerWidth + 1; }), veg), "Ordnen/Filter: Chip abgeschnitten oder Wahl nicht sichtbar");
  await shot(A, "10e-rezepte-filter");
  await tap(A, "#recipeFilters [data-reset]");
  await until(A, n => parseInt(document.getElementById("allCount").textContent, 10) === n && !document.querySelector("#recipeFilters [data-reset]") && !document.querySelector(".rz-veg.on"), "Filter lassen sich nicht ausschalten", n0);
  // «+ Einfügen» angeheftet (Joshua 27.11.): auch weit unten sichtbar
  await A.page.evaluate(() => { document.querySelector("main").scrollTop = 99999; });
  await sleep(200);
  expect(await A.page.$eval("#addRecipeBtn", b => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && getComputedStyle(b).position === "fixed"; }), "«+ Einfügen» nicht angeheftet");
  await A.page.evaluate(() => { document.querySelector("main").scrollTop = 700; });
  await sleep(300);
  expect(await A.page.$eval(".all-sub", b => { const r = b.getBoundingClientRect(), m = document.querySelector("main").getBoundingClientRect(); return r.bottom > m.top && r.top < m.top + 200; }), "Woche (KW) bleibt beim Scrollen nicht oben");
  await A.page.evaluate(() => { document.querySelector("main").scrollTop = 0; });
  await tap(A, "#addRecipeBtn");
  await until(A, () => document.getElementById("addDialog").open, "«+ Einfügen» geht nicht auf");
  expect(await A.page.$eval("#addDialog #quickLink", e => !!e.offsetParent), "Link-Feld fehlt im Einfügen-Blatt");
  expect((await A.page.$$eval("#addDialog #recipeSites a.btile", a => a.length)) >= 4, "Rezeptseiten fehlen im Einfügen-Blatt");
  await dialogNoHScroll(A, "addDialog");
  await shot(A, "10d-einfuegen");
  // Zurück von der Rezeptseite: kopierter Link steht schon im Feld, nur noch «Holen» (Joshua 27.11.)
  const backFrom = (clipText, fail) => A.page.evaluate((t, f) => {
    navigator.clipboard.readText = async () => { if (f) throw new Error("NotAllowed"); return t; };
    const a = document.querySelector("#recipeSites a.btile");
    a.addEventListener("click", e => e.preventDefault(), { once: true }); // nicht wirklich wegnavigieren
    a.click();
    window.dispatchEvent(new Event("focus"));
  }, clipText, fail);
  await backFrom("Schau mal https://www.bettybossi.ch/de/rezepte/rezept/kuerbis-lasagne-10001234/ 😋");
  await until(A, () => document.getElementById("quickLink").value === "https://www.bettybossi.ch/de/rezepte/rezept/kuerbis-lasagne-10001234/" && !document.getElementById("quickLinkHint").hidden, "kopierter Link nicht ins Feld übernommen");
  await A.page.evaluate(() => { document.getElementById("quickLink").value = ""; });
  await backFrom("", true); // iPhone: Lesen nur nach Antippen → Knopf «Kopierten Link einfügen & holen»
  await until(A, () => !document.getElementById("quickPasteBtn").hidden, "Knopf «Kopierten Link einfügen» fehlt, wenn das Handy nicht lesen darf");
  await tap(A, "#addHandBtn");
  await until(A, () => document.getElementById("recipeDialog").open && !document.getElementById("addDialog").open, "Von Hand öffnet das Formular nicht");
  await closeDialog(A, "recipeDialog");
});

await step(A, "Foto mit KI: Anweisung kopiert, Antwort eingefügt, geprüft, gespeichert, Zubereitung lesbar; Text einfügen; Instagram-Link", async () => {
  await goTab(A, "season");
  await tap(A, "#addRecipeBtn");
  await tap(A, "#addPhotoBtn");
  await until(A, () => !!document.getElementById("aiOpenBtn").offsetParent && !document.getElementById("quickLink").offsetParent, "Foto-Schritte fehlen");
  await A.page.evaluate(() => { window.__clip = ""; document.getElementById("aiOpenBtn").addEventListener("click", e => e.preventDefault(), { once: true }); }); // nicht wirklich zur KI
  await tap(A, "#aiOpenBtn");
  await until(A, () => /OBSONARE-REZEPT/.test(window.__clip), "Anweisung nicht kopiert");
  await shot(A, "10g-foto-ki");
  await dialogNoHScroll(A, "addDialog");
  // iPhone lädt Obsonare inzwischen neu: das Blatt geht von selbst wieder auf
  await A.page.reload({ waitUntil: "load" });
  await until(A, () => document.getElementById("addDialog").open && !!document.getElementById("aiOpenBtn").offsetParent, "Blatt nach dem Neuladen nicht wieder offen");
  await A.page.evaluate(() => { navigator.clipboard.readText = async () => "OBSONARE-REZEPT\nTitel: Grosis Rösti\nPortionen: 4\nZeit aktiv: 25 Min.\nZeit total: 40 Min.\nErnährung: Vegi\nZutaten:\n1 kg Kartoffeln\n2 EL Butter\nSalz\nSchritte:\n1. Kartoffeln reiben.\n2. Beidseitig braten."; });
  await tap(A, "#pasteBtn");
  await until(A, () => document.getElementById("recipeDialog").open && document.getElementById("recipeTitle").value === "Grosis Rösti" && document.getElementById("recipeActive").value === "25", "Formular nicht ausgefüllt");
  await shot(A, "10h-foto-pruefen");
  await dialogNoHScroll(A, "recipeDialog");
  // eigenes Foto und Link zum Original, beides freiwillig
  await (await A.page.$("#recipeFoto input:not([capture])")).uploadFile(path.join(here, "..", "static", "icon-512.png"));
  await until(A, () => !document.querySelector("#recipeFoto [data-foto-prev]").hidden, "Vorschau vom Foto fehlt");
  await typeInto(A, "#recipeUrl", "https://example.org/roesti");
  await dialogNoHScroll(A, "recipeDialog");
  await A.page.$eval("#recipeUrl", e => e.scrollIntoView({ block: "end" }));
  await shot(A, "10h2-foto-link");
  await clearToasts(A);
  await tap(A, "#recipeSubmitBtn");
  await toastIs(A, /Grosis Rösti gespeichert/);
  // noch ohne WG: das Foto liegt auf dem Handy und zeigt sich auf der Karte (hoch geht es nach dem Verbinden, siehe «WG-PIN»)
  await goTab(A, "season"); // nach dem Neuladen steht die App auf dem Plan
  await clearToasts(A);
  await typeInto(A, "#allSearch", "Grosis");
  await until(A, () => !!document.querySelector('#allList [data-img^="foto:custom-"]'), "Karte vom neuen Rezept kennt das Foto nicht");
  await A.page.$eval('#allList [data-img^="foto:custom-"]', e => e.scrollIntoView({ block: "center" })); // Bilder laden erst, wenn sie sichtbar sind
  await until(A, () => [...document.querySelectorAll('#allList [data-img^="foto:custom-"]')].some(e => e.classList.contains("ok") && /blob:/.test(e.style.backgroundImage)), "Foto fehlt auf der Rezeptkarte");
  await shot(A, "10h3-foto-karte");
  // Bleistift unten am Rand der eigenen Karte
  await tap(A, '#allList .vfront [data-edit^="custom-"]');
  await until(A, () => document.getElementById("recipeDialog").open && document.getElementById("recipeTitle").value === "Grosis Rösti" && document.getElementById("recipeFormTitle").textContent === "Rezept bearbeiten", "Bleistift öffnet das Rezept nicht");
  await closeDialog(A, "recipeDialog");
  await A.page.$eval("#allSearch", e => { e.value = ""; e.dispatchEvent(new Event("input")); });
  expect(await A.page.evaluate(() => JSON.parse(localStorage.getItem("bringfrisch_custom_recipes")).find(r => r.title === "Grosis Rösti").source_url === "https://example.org/roesti"), "Link zum Original nicht gespeichert");
  await A.page.evaluate(() => { const a = document.createElement("a"); a.href = "#rezept=" + JSON.parse(localStorage.getItem("bringfrisch_custom_recipes")).find(r => r.title === "Grosis Rösti").id; document.body.append(a); a.click(); a.remove(); });
  await until(A, () => document.getElementById("readDialog").open && /reiben/.test(document.getElementById("readSteps").textContent), "Zubereitung nicht lesbar");
  await shot(A, "10i-rezept-lesen");
  await dialogNoHScroll(A, "readDialog");
  await closeDialog(A, "readDialog");
  // Text aus WhatsApp (nach dem Neuladen steht die App auf dem Plan)
  await goTab(A, "season");
  await tap(A, "#addRecipeBtn");
  await tap(A, "#addTextBtn");
  await A.page.$eval("#pasteText", e => { e.value = "Rüeblisuppe\nfür 2 Personen\n500g Rüebli\n1 Zwiebel"; });
  await tap(A, "#pasteBtn");
  await until(A, () => document.getElementById("recipeDialog").open && document.getElementById("recipeTitle").value === "Rüeblisuppe" && document.getElementById("recipeServings").value === "2", "Text nicht gelesen");
  await closeDialog(A, "recipeDialog");
  // Instagram-Link: statt Fehlermeldung der Weg über Screenshots, Link bleibt
  await tap(A, "#addRecipeBtn");
  await typeInto(A, "#quickLink", "https://www.instagram.com/reel/abc/");
  await tap(A, "#quickLinkBtn");
  await until(A, () => !!document.getElementById("photoNote").offsetParent && /Screenshots/.test(document.getElementById("photoNote").textContent), "Instagram: Weg über Screenshots fehlt");
  await A.page.$eval("#pasteText", e => { e.value = "Pasta\n500 g Spaghetti"; });
  await tap(A, "#pasteBtn");
  await until(A, () => document.getElementById("recipeDialog").open && document.getElementById("recipeUrl").value === "https://www.instagram.com/reel/abc/", "Instagram-Link nicht am Rezept");
  await closeDialog(A, "recipeDialog");
});

await step(A, "Saison: Bilder, Hochdeutsch; Gemüse antippen = «… Rezept» kopiert, ergänzen, Suchen-Link", async () => {
  await goTab(A, "season");
  const names = await A.page.$$eval("#fieldGrid .veg b", l => l.map(b => b.textContent));
  expect(names.length > 5 && names.every(n => !/^Schweizer /.test(n)), `«Schweizer» noch im Namen: ${names.join(", ")}`);
  expect(names.includes("Feldsalat") && !names.some(n => /Nüsslisalat|Rüebli|Randen|Kabis/.test(n)), `Schweizer Begriffe: ${names.join(", ")}`);
  expect(await A.page.$$eval("#fieldGrid .veg .vemoji", l => l.every(e => e.textContent.trim().length > 0)), "Bild (Emoji) fehlt");
  await A.page.evaluate(() => { const b = [...document.querySelectorAll("#fieldGrid .veg")].find(x => x.dataset.veg === "Spinat"); b.id = "vegSpinat"; });
  await clearToasts(A);
  await tap(A, "#vegSpinat");
  await toastIs(A, /Spinat Rezept.*kopiert/);
  expect((await clip(A)) === "Spinat Rezept", `kopiert: «${await clip(A)}»`);
  expect((await A.page.$eval("#recipeSearchQ", e => e.value)) === "Spinat Rezept ", "Suchfeld nicht gefüllt");
  await A.page.keyboard.type("Risotto");
  // Standard: Suche auf Swissmilk (ohne das Wort «Rezept»), umschaltbar wie die Suchmaschine im Browser
  await until(A, () => document.getElementById("recipeSearchGo").href === "https://www.swissmilk.ch/de/suche/?query=Spinat%20Risotto", "Suchen-Link nicht ergänzt (Swissmilk)");
  expect(await A.page.$eval("#recipeSearchGo", a => a.target === "_blank"), "Suche öffnet nicht in neuem Tab");
  expect((await A.page.$eval("#searchSite", s => s.value)) === "swissmilk", "Standard ist nicht Swissmilk");
  await A.page.evaluate(v => { const s = document.getElementById("searchSite"); s.value = v; s.dispatchEvent(new Event("change")); }, "google");
  await until(A, () => document.getElementById("recipeSearchGo").href.endsWith("google.com/search?q=Spinat%20Risotto%20Rezept"), "Umschalten auf Google wirkt nicht");
  expect(await A.page.evaluate(() => localStorage.getItem("bringfrisch_search_site")) === '"google"', "Wahl nicht gespeichert");
  await A.page.evaluate(v => { const s = document.getElementById("searchSite"); s.value = v; s.dispatchEvent(new Event("change")); }, "swissmilk");
  await noHScroll(A, "Saison mit Suche");
  await shot(A, "10-saison-suche");
});

await step(A, "Einstellungen: Über BringFresh (Version, GitHub, Impressum)", async () => {
  await goTab(A, "wg");
  expect(/^\d+\.\d+\.\d+$/.test(await text(A, "#appVersionTop")), "Version fehlt");
  expect((await A.page.$eval("#repoLink", a => a.href)) === "https://github.com/jodbaer/BringFresch" && /Impressum/.test(await text(A, "#tab-wg")), "GitHub-Link/Impressum fehlt");
  const issue = await A.page.evaluate(() => {
    const a = document.getElementById("issueLink"), u = new URL(a.href), i = a.getBoundingClientRect(), o = document.getElementById("repoLink").getBoundingClientRect();
    return { path: u.origin + u.pathname, body: u.searchParams.get("body"), beside: i.width > 0 && Math.abs(i.top - o.top) < 2 && i.right <= o.left };
  });
  expect(issue.path === "https://github.com/jodbaer/BringFresch/issues/new" && /BringFresh \d+\.\d+\.\d+$/.test(issue.body) && issue.beside, `Issue-Knopf neben «Öffnen» fehlt: ${JSON.stringify(issue)}`);
});

await step(A, "Über BringFresh: Version + «Aktualisieren» in einer Zeile, gleicht ab und prüft die Version; Statusleiste im Design", async () => {
  await goTab(A, "wg");
  const top = await A.page.evaluate(() => { const c = document.getElementById("versionCard"); return { inAbout: !!c.closest(".card") && c.closest(".card").previousElementSibling.textContent.includes("Über BringFresh"), btn: !!c.querySelector("#updateBtn"), v: document.getElementById("appVersionTop").textContent, repo: document.getElementById("repoLinkTop").href }; });
  expect(top.inAbout && top.btn && /^\d+\.\d+\.\d+$/.test(top.v) && top.repo === "https://bringfrisch-test.bringfrisch-worker.workers.dev/", `Version/Aktualisieren nicht unter «Über»: ${JSON.stringify(top)}`);
  await clearToasts(A);
  await tap(A, "#updateBtn");
  await toastIs(A, /Alles aktuell|Neueste Version/);
  expect(/Neueste Version ✓/.test(await text(A, "#updateState")), "Status nach Aktualisieren fehlt");
  const tc = await A.page.evaluate(() => ({ meta: document.getElementById("themeColor").getAttribute("content"), bg: getComputedStyle(document.documentElement).getPropertyValue("--bg").trim(), sb: document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]').content }));
  expect(tc.meta && tc.meta === tc.bg && tc.sb === "default", `Statusleiste nicht im Design: ${JSON.stringify(tc)}`);
});

await step(A, "Einstellungen über ⋮: nicht verbunden, «Mehr» offen", async () => {
  await goTab(A, "wg");
  await noHScroll(A, "Einstellungen");
  expect((await text(A, "#syncStatus")).startsWith("Nicht verbunden"), "Status");
  expect(await A.page.$eval("#setMore", d => !d.hidden), "«Mehr» zu");
  expect((await text(A, "#syncNowBtn")) === "Verbinden", "oben fehlt «Verbinden»");
  expect(await A.page.$eval("#bringListField", d => d.hidden), "Listenauswahl ohne Server sichtbar");
  await shot(A, "11-einstellungen");
});

await step(A, "Einstellungen → Standort: an (aus den Hofläden), «Ausschalten» = aus, Hofläden messen wieder ab Rapperswil-Jona", async () => {
  expect(/^an/.test(await text(A, "#geoState")), "Standort sollte an sein (Hofläden-Schritt)");
  await tap(A, "#geoOff");
  await toastIs(A, /Standort aus/);
  expect(/^aus/.test(await text(A, "#geoState")) && await A.page.$eval("#geoOff", b => b.hidden), "Standort nicht aus");
  expect(await A.page.evaluate(() => localStorage.getItem("bringfrisch_hof_geo") === "false"), "Zustimmung nicht zurückgenommen");
});

await step(A, "Du: Lieblings-KI wählen (pro Handy)", async () => {
  expect(await A.page.$eval('#aiPick [aria-pressed="true"]', b => b.dataset.ai) === "chatgpt", "Standard sollte ChatGPT sein");
  await tap(A, '#aiPick [data-ai="claude"]');
  await until(A, () => localStorage.getItem("bringfrisch_fav_ai") === '"claude"' && document.querySelector('#aiPick [data-ai="claude"]').getAttribute("aria-pressed") === "true", "Lieblings-KI nicht gespeichert");
});

await step(A, "Mitbewohner kompakt: hinzufügen (Vegi), Bubbles Vegan + proteinreich + leicht, Namen antippen = umbenennen, entfernen", async () => {
  await typeInto(A, "#newMemberName", "Mia");
  await choose(A, "#newMemberDiet", "vegi");
  await tap(A, '#addMemberForm button[type="submit"]');
  await until(A, () => document.querySelectorAll("#members .member").length === 5 && document.querySelectorAll('.prow[data-i="0"] .av').length === 5, "Mia fehlt im Plan");
  expect(await A.page.$eval('.prow[data-i="0"] .who', w => w.classList.contains("many")), "5 Personen: kompakte Kreise fehlen");
  await tap(A, '#members .member:last-child [data-diet][data-val="vegan"]');
  await until(A, () => (JSON.parse(localStorage.getItem("bringfrisch_members")).find(m => m.name === "Mia") || {}).diet === "vegan", "Ernährung nicht gespeichert");
  await tap(A, '#members .member:last-child [data-goal][data-val="kcal"]');
  await tap(A, '#members .member:last-child [data-goal][data-val="protein"]');
  await until(A, () => { const m = JSON.parse(localStorage.getItem("bringfrisch_members")).find(m => m.name === "Mia") || {}; return m.diet === "vegan" && m.goal === "protein kcal"; }, "«Vegan» + proteinreich + leicht nicht gespeichert");
  expect(await A.page.$$eval('#members .member:last-child [aria-pressed="true"]', l => l.map(b => b.title + b.textContent).join()) === "Vegan🌱,Proteinreich💪,Leicht🪶", "Bubbles zeigen die Wahl nicht");
  expect(await A.page.$$eval("#members .member", rows => rows.every(r => r.scrollWidth <= r.clientWidth + 1)), "Mitbewohner-Zeile ist zu breit");
  // kompakt: eine Zeile pro Person (Kreis, Name, Bubbles nebeneinander)
  expect(await A.page.$$eval("#members .member", rows => rows.every(r => r.getBoundingClientRect().height < 60)), "Mitbewohner-Zeile ist nicht kompakt");
  // Namen antippen = umbenennen
  await tap(A, "#members .member:last-child [data-edit]");
  await until(A, () => document.querySelector("#members .member:last-child .medit input"), "Bearbeiten geht nicht auf");
  await typeInto(A, "#members .member:last-child .medit input", "Mia R.");
  await tap(A, '#members .member:last-child .medit button[type="submit"]');
  await until(A, () => JSON.parse(localStorage.getItem("bringfrisch_members")).some(m => m.name === "Mia R.") && !document.querySelector("#members .medit"), "Umbenennen nicht gespeichert");
  // entfernen: Namen antippen → «Entfernen» → «Entfernen?»
  await tap(A, "#members .member:last-child [data-edit]");
  await until(A, () => document.querySelector("#members .member:last-child [data-remove]"), "«Entfernen» fehlt");
  await tap(A, "#members .member:last-child [data-remove]");
  await until(A, () => document.querySelector("#members .member:last-child [data-remove]").textContent === "Entfernen?", "Nachfrage fehlt");
  await tap(A, "#members .member:last-child [data-remove]");
  await until(A, () => document.querySelectorAll("#members .member").length === 4 && document.querySelectorAll('.prow[data-i="0"] .av').length === 4, "Mia nicht entfernt");
});

await step(A, "Wer isst wann: Person an einem Tag ab/an, Gäste +1 … zurück auf 0", async () => {
  const num0 = await dayNum(A, 0);
  await tap(A, '#attendance [data-day="0"][data-member="joshua"]');
  await until(A, () => document.querySelector('#attendance [data-day="0"][data-member="joshua"]').getAttribute("aria-pressed") === "false" && document.querySelector('.prow[data-i="0"] .av[data-member="joshua"]').classList.contains("off"), "Joshua am Montag nicht ab");
  await tap(A, '#attendance [data-day="0"][data-member="joshua"]');
  await until(A, () => document.querySelector('#attendance [data-day="0"][data-member="joshua"]').getAttribute("aria-pressed") === "true", "Joshua nicht zurück");
  for (let g = 1; g <= 5; g++) {
    await tap(A, '#attendance [data-guests="0"]');
    await until(A, ([g, n]) => document.querySelector('#attendance [data-guests="0"]').textContent === String(g % 5) && +document.querySelector('.prow[data-i="0"] .num').textContent === n + (g % 5)
      && (g % 5 ? (document.querySelector('.prow[data-i="0"] .who .av.guest') || {}).textContent === (g % 5 > 1 ? `G${g % 5}` : "G") : !document.querySelector('.prow[data-i="0"] .av.guest')), `Gäste ${g % 5} (Kreis «G»)`, [g, num0]);
  }
  // Gäste an allen 7 Tagen eintragbar (Issue #42)
  expect((await A.page.$$eval("#attendance [data-guests]", l => l.length)) === 7, "Gäste-Feld nicht an allen 7 Tagen");
});

await step(A, "Ohne Server: Kalender und Abgleichen sagen, was fehlt", async () => {
  await clearToasts(A);
  await tap(A, "#calendarBtn");
  await toastIs(A, /Zuerst mit dem WG-Server verbinden/);
  // oben «Verbinden» statt «Abgleichen» (Issue #36): antippen = «Mehr» auf, gleich ins Feld WG-PIN
  expect((await text(A, "#syncNowBtn")) === "Verbinden", "oben fehlt «Verbinden»");
  await A.page.evaluate(() => { document.getElementById("setMore").hidden = true; });
  await tap(A, "#syncNowBtn");
  await until(A, () => !document.getElementById("setMore").hidden && document.activeElement === document.getElementById("syncPin"), "«Verbinden» führt nicht zum WG-PIN");
});

let planLink = "";
await step(A, "Plan-Link teilen (ohne Teilen-Blatt → kopiert)", async () => {
  await clearToasts(A);
  await tap(A, "#sharePlanBtn");
  await toastIs(A, /Plan-Link kopiert/);
  planLink = await clip(A);
  expect(planLink.startsWith(BASE) && planLink.includes("#plan="), `Link: ${planLink.slice(0, 60)}`);
});

await step(A, "Znacht-Zeit 19:15 (Zeitwähler) wird gespeichert", async () => {
  await pickNative(A, "#dinnerTime", "19:15");
  expect((await ls(A, "bringfrisch_dinner_time")) === "19:15", "Zeit nicht gespeichert");
});

await step(A, "Stil umschalten: iPhone ↔ Android", async () => {
  expect((await text(A, "#setOsBtn")) === "iPhone", "Knopf zeigt nicht iPhone");
  await tap(A, "#setOsBtn");
  await until(A, () => document.documentElement.classList.contains("m3") && document.getElementById("setOsBtn").textContent === "Android", "kein Android-Stil");
  await shot(A, "12-android-stil");
  await sleep(400); // Stilwechsel baut die Seite um (Rundungen, Abstände): erst tippen, wenn sie stillsteht
  await tap(A, "#setOsBtn");
  await until(A, () => document.documentElement.classList.contains("glass") && localStorage.getItem("bf-os") === "glass", "nicht zurück auf iPhone");
});

await step(A, "Hell / Dunkel / Automatisch: Schalter unter Stil (pro Handy)", async () => {
  const bg = () => A.page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
  const light = await bg();
  await choose(A, "#modeSelect", "dark");
  await until(A, () => document.documentElement.classList.contains("dark") && localStorage.getItem("bf-mode") === "dark", "nicht dunkel");
  expect((await bg()) !== light, `Hintergrund bleibt hell (${light})`);
  await shot(A, "12b-dunkel");
  await choose(A, "#modeSelect", "auto");
  await until(A, () => !document.documentElement.classList.contains("dark") && localStorage.getItem("bf-mode") === null, "Automatisch (System hell) nicht hell");
});

await step(A, "Akzentfarbe: Pistazie, Himmelblau, eigene Farbe, «Hellgrün» = Standard", async () => {
  const prim = () => A.page.evaluate(() => document.documentElement.style.getPropertyValue("--primary"));
  for (const v of ["#93c572", "#8ecae6"]) {
    await tap(A, `#accentPick button[data-accent="${v}"]`);
    await until(A, v => document.querySelector(`#accentPick button[data-accent="${v}"]`).getAttribute("aria-pressed") === "true" && document.documentElement.style.getPropertyValue("--primary"), `Akzent ${v} wirkt nicht`, v);
  }
  const blue = await prim();
  await pickNative(A, '#accentPick input[type="color"]', "#ff8800");
  await until(A, b => document.querySelector("#accentPick .custom").getAttribute("aria-pressed") === "true" && document.documentElement.style.getPropertyValue("--primary") !== b, "eigene Akzentfarbe wirkt nicht", blue);
  // Code sichtbar und eintippbar (Joshua 27.11.): dunkler Code wird aufgehellt, der echte Code steht im Feld
  expect(/^#[0-9a-f]{6}$/.test(await A.page.$eval("#accentHex", i => i.value)), "Farbcode der Akzentfarbe nicht sichtbar");
  await A.page.$eval("#accentHex", i => { i.value = ""; });
  await typeInto(A, "#accentHex", "#203040");
  await A.page.$eval("#accentHexForm", f => f.requestSubmit());
  await until(A, () => { const v = JSON.parse(localStorage.getItem("bf-theme")).accent; return v !== "#203040" && /^#[0-9a-f]{6}$/.test(v) && document.getElementById("accentHex").value === v; }, "eingetippter dunkler Code nicht aufgehellt / nicht angezeigt");
  await toastIs(A, /Aufgehellt auf #/);
  await shot(A, "13-akzent-eigen");
  await tap(A, '#accentPick button[data-accent=""]');
  await until(A, () => !document.documentElement.style.getPropertyValue("--primary") && document.querySelector('#accentPick button[data-accent=""]').getAttribute("aria-pressed") === "true", "Standard-Akzent nicht zurück");
});

await step(A, "Hintergrund: Weiss, Sand (keine eigene Farbe), «Standard» setzt zurück", async () => {
  for (const v of ["#f7f7f5", "#f4ede1"]) {
    await tap(A, `#bgPick button[data-bg="${v}"]`);
    await until(A, v => document.querySelector(`#bgPick button[data-bg="${v}"]`).getAttribute("aria-pressed") === "true" && document.documentElement.style.getPropertyValue("--bg"), `Hintergrund ${v} wirkt nicht`, v);
  }
  expect(!(await A.page.$('#bgPick input[type="color"]')), "Hintergrund hat noch eine eigene Farbe (entfernt, Issue 27.11.)");
  await tap(A, '#bgPick button[data-bg=""]');
  await until(A, () => !document.documentElement.style.getPropertyValue("--bg") && JSON.parse(localStorage.getItem("bf-theme")).bg === "", "Standard-Hintergrund nicht zurück");
});

await step(A, "WG-PIN: falscher PIN zeigt Fehler, richtiger PIN verbindet", async () => {
  A.allow.push(/status of 401/);
  await typeInto(A, "#syncPin", "0000");
  await tap(A, '#syncForm button[type="submit"]');
  await until(A, () => document.getElementById("syncStatus").textContent === "Falscher WG-PIN", "Fehler bei falschem PIN fehlt");
  // die übrigen Anfragen mit dem falschen PIN (Plan, Vorrat, Einstellungen …) antworten auch 401 – abwarten, sonst zählen sie als Fehler
  await A.page.waitForNetworkIdle({ idleTime: 400, timeout: 5000 }).catch(() => {});
  A.allow.pop();
  await typeInto(A, "#syncPin", PIN);
  await tap(A, '#syncForm button[type="submit"]');
  await until(A, () => document.getElementById("syncStatus").textContent === "Verbunden ✓", "nicht verbunden");
  await until(A, () => !document.getElementById("bringListField").hidden && document.getElementById("bringListSelect").options.length === 2 && document.getElementById("bringListName").textContent === "WG", "Bring!-Listen fehlen");
  await waitPushed(A);
  expect(kvJson("plan") && kvJson("plan").dinnerTime === "19:15", "Plan (mit Znacht-Zeit) nicht beim WG-Server");
  expect(kvJson("vorrat") && kvJson("vorrat").staples.some(s => s.name === "Testsenf"), "Grundvorrat nicht beim WG-Server");
  await shot(A, "14-verbunden");
  await waitFor(() => [...kv.keys()].some(k => k.startsWith("foto:custom-")), "Foto von vorher geht nach dem Verbinden nicht hoch");
  expect(new Uint8Array([...kv].find(([k]) => k.startsWith("foto:custom-"))[1])[0] === 0xff, "Foto ist kein JPEG");
});

await step(A, "Bring!-Liste wählen: «Ferien», dann zurück auf «WG»; «Home-test» nicht wählbar", async () => {
  const opts = await A.page.$$eval("#bringListSelect option", os => os.map(o => o.textContent));
  expect(!opts.includes("Home-test") && opts.includes("Ferien"), `Auswahl zeigt: ${opts.join(", ")}`);
  await clearToasts(A);
  await choose(A, "#bringListSelect", "H");
  await toastIs(A, /Bring!-Liste: Ferien ✓/);
  expect(kv.get("bringList") === "H" && (await text(A, "#bringListName")) === "Ferien", "Ferien nicht gewählt");
  await clearToasts(A);
  await choose(A, "#bringListSelect", "L");
  await toastIs(A, /Bring!-Liste: WG ✓/);
  expect(kv.get("bringList") === "L", "WG nicht gewählt");
});

await step(A, "Abgleichen", async () => {
  await clearToasts(A);
  await tap(A, "#syncNowBtn");
  await toastIs(A, /^Synchronisiert ✓/);
});

await step(A, "Kalender abonnieren (iPhone): persönlicher Link, Kalender-App öffnet, Abo enthält den Plan um 19:15", async () => {
  // webcal:// öffnet headless nichts; geprüft wird der kopierte Link und was ein Kalender dort abholt
  await clearToasts(A);
  await tap(A, "#calendarBtn");
  await toastIs(A, /Kalender öffnet sich – «Abonnieren» tippen/);
  const link = await clip(A);
  const me = await A.page.evaluate(() => JSON.parse(localStorage.getItem("bringfrisch_me")) || JSON.parse(localStorage.getItem("bringfrisch_members"))[0].id);
  expect(link === `${WORKER}/cal/cal-test.ics?me=${me}`, `Link ${link}`);
  await until(A, () => /webcal:/.test(window.__nav || ""), "Kalender-App wird nicht geöffnet");
  const ics = await (await worker.fetch(new Request(link), env)).text();
  const plan = await titles(A);
  expect(ics.includes("DTSTART;TZID=Europe/Zurich:20261109T191500") && ics.includes(`SUMMARY:🍲 ${plan[0].replace(/,/g, "\\,")}`), "Kalender ohne Montag 19:15 / Gericht");
  expect(A.page.url().startsWith(BASE), "Seite ist weggesprungen");
});

await step(A, "Einstellungen: direkt die Seite (kein Pop-up); «Abgleichen»", async () => {
  await goTab(A, "wg");
  expect(!(await A.page.$("#navMenu")), "altes ⋮-Menü ist noch da");
  expect(await A.page.$eval("#tab-wg", t => !t.hidden && t.querySelector(".set-hero").getBoundingClientRect().height > 40), "Einstellungen nicht direkt sichtbar");
  await shot(A, "15-einstellungen");
  await clearToasts(A);
  await tap(A, "#syncNowBtn"); // «Abgleichen» steht oben neben der Bring!-Liste (Issue #36)
  await toastIs(A, /^Synchronisiert ✓/);
});

await step(A, "Einstellungen: Wochenwahl öffnen → «Einfach zufällig planen» → «Rückgängig»", async () => {
  await goTab(A, "plan");
  const before = await titles(A);
  await goTab(A, "wg");
  await A.page.evaluate(() => { document.getElementById("setMore").hidden = false; });
  await tap(A, "#setVoteBtn");
  await until(A, () => document.getElementById("voteDialog").open && document.querySelectorAll("#voteGrid .vcard").length === 14, "Wochenwahl geht nicht auf");
  // «＋ Neues Rezept» öffnet das Formular direkt; Schliessen ohne Speichern führt zurück in die Wochenwahl
  await tap(A, "#voteNewBtn");
  await until(A, () => document.getElementById("recipeDialog").open && !document.getElementById("voteDialog").open, "Rezept-Formular aus der Wochenwahl geht nicht auf");
  expect((await text(A, "#recipeSubmitBtn")) === "Speichern & zur Wochenwahl", `Knopf: ${await text(A, "#recipeSubmitBtn")}`);
  await closeDialog(A, "recipeDialog");
  await until(A, () => document.getElementById("voteDialog").open, "nach dem Schliessen nicht zurück in der Wochenwahl");
  await clearToasts(A);
  await tap(A, "#voteRandomBtn");
  await toastIs(A, /Neue Woche geplant/);
  expect(!(await isOpen(A, "voteDialog")), "Wochenwahl bleibt offen");
  expect((await titles(A)).join() !== before.join(), "Plan unverändert");
  await tap(A, ".toast button");
  await until(A, b => [...document.querySelectorAll("#days .t")].map(e => e.textContent).join() === b, "Rückgängig stellt Plan nicht her", before.join());
});

await step(A, "Plan: Knopf «Wechseln» sieht aus wie ein Knopf (Text drin, nicht darüber)", async () => {
  await goTab(A, "plan");
  await tap(A, '.prow[data-i="1"] .pday');
  await until(A, () => !!document.querySelector('.prow[data-i="1"].open .links [data-pick]'), "Tag geht nicht auf");
  const r = await A.page.evaluate(() => {
    const b = document.querySelector('.prow[data-i="1"] .links [data-pick]'), br = b.getBoundingClientRect();
    const range = document.createRange(); range.selectNodeContents(b); const tr = range.getBoundingClientRect();
    return { h: br.height, w: br.width, inside: tr.top >= br.top - 1 && tr.bottom <= br.bottom + 1 && tr.left >= br.left - 1 && tr.right <= br.right + 1, fs: parseFloat(getComputedStyle(b).fontSize) };
  });
  expect(r.h >= 30 && r.w >= 70 && r.inside && r.fs >= 13, `«Wechseln» kaputt: ${JSON.stringify(r)}`);
  await tap(A, '.prow[data-i="1"] .pday');
});

await step(A, "Plan: Rezept-Link öffnet in neuem Tab – Original-Seite oder «Rezept suchen» auf Fooby", async () => {
  await goTab(A, "plan");
  const links = await A.page.evaluate(() => [...document.querySelectorAll("#days .prow:not(.unplanned)")]
    .filter(r => !/schnell|Reste/.test(r.querySelector(".meta").textContent))
    .map(r => { const a = r.querySelector(".links a"); return { title: r.querySelector(".t").textContent, href: a && a.href, text: a && a.textContent, target: a && a.target }; }));
  expect(links.length > 0, "keine geplanten Menüs");
  for (const l of links) {
    expect(l.href && l.href.startsWith("https://") && l.target === "_blank", `${l.title}: kein Rezept-Link (${JSON.stringify(l)})`);
    const search = /fooby\.ch\/de\/suche/.test(l.href);
    expect(search === /Rezept suchen/.test(l.text), `${l.title}: Linktext passt nicht (${l.text})`);
    if (search) expect(decodeURIComponent(l.href).includes(l.title), `${l.title}: Suche ohne Menü-Namen (${l.href})`);
  }
});

await step(A, "Navigation: jeder Tab, kein seitliches Scrollen", async () => {
  for (const t of ["plan", "shop", "season", "wg", "plan"]) {
    await goTab(A, t);
    await noHScroll(A, t);
  }
  expect((await A.page.$eval('.bnav [data-tab="plan"]', b => b.getAttribute("aria-current"))) === "page", "Plan nicht markiert");
});

await step(A, "keine JS-Fehler, nichts ins Internet", async () => {
  expect(A.errors.length === 0, A.errors.join(" | "));
  expect(A.blocked.length === 0, `ins Internet: ${A.blocked.join(", ")}`);
});

// Plan-Link auf einem zweiten Handy (iPhone, dunkel) öffnen
const A2 = await phone({ name: "A2-iphone-dunkel", os: "ios", scheme: "dark", now: "2026-11-10T12:00:00", url: planLink });
await step(A2, "Plan-Link öffnen: Plan übernommen, dunkel", async () => {
  await toastIs(A2, /Wochenplan aus Link übernommen/);
  expect((await titles(A2)).join() === (await titles(A)).join(), "anderer Plan als auf Handy A");
  expect((await background(A2)) < 0.3, "Hintergrund nicht dunkel");
  await until(A2, () => !document.getElementById("openVoteBtn").hidden, "Kalender-Knopf fehlt");
  await shot(A2, "01-plan-dunkel");
  for (const t of ["shop", "season", "wg"]) { await goTab(A2, t); await noHScroll(A2, t); await shot(A2, `02-${t}`); }
  expect(A2.errors.length === 0, A2.errors.join(" | "));
});
await A2.context.close();

// ---------------------------------------------------------------------------------------------
// Ablauf B: Android, dunkel, Dienstag, verbunden (PIN schon eingegeben) – Wochenwahl und Bring!
// ---------------------------------------------------------------------------------------------
const B = await phone({
  name: "B-android-dunkel", os: "android", scheme: "dark", now: "2026-11-10T12:00:00",
  preset: { bringfrisch_sync: JSON.stringify({ url: WORKER, pin: PIN }), bringfrisch_me: JSON.stringify("lukas") },
});

await step(B, "Start verbunden: WG-Plan geladen, Android-Stil, dunkel", async () => {
  await until(B, () => document.getElementById("syncStatus").textContent === "Verbunden ✓", "nicht verbunden");
  expect((await titles(B)).join() === (await titles(A)).join(), "WG-Plan von Handy A nicht übernommen");
  expect(await B.page.$eval("html", h => h.classList.contains("m3")), "nicht Android-Stil");
  expect((await background(B)) < 0.3, "nicht dunkel");
  await until(B, () => document.getElementById("openVoteKw").textContent === "46" && document.getElementById("openVoteBtn").classList.contains("due"), "Kalender «KW 46» mit Punkt fehlt");
  await shot(B, "01-start-karte");
});
await step(B, "Android «Zurück»: Reiter → Plan, Menü-Blatt zu, App bleibt offen (Issue #76)", async () => {
  await tap(B, '[data-tab="shop"]');
  await tap(B, '[data-tab="season"]');
  await B.page.goBack();
  await until(B, () => !document.getElementById("tab-plan").hidden && document.getElementById("tab-season").hidden, "Zurück führt nicht zum Plan");
  await B.page.evaluate(() => window.BF_APP.openMenuSheet(0));
  await until(B, () => document.getElementById("msheet").classList.contains("show"), "Menü-Blatt geht nicht auf");
  await B.page.evaluate(() => document.activeElement.blur()); // Escape = dasselbe Schliess-Signal wie die Zurück-Geste (CloseWatcher)
  await B.page.keyboard.press("Escape");
  await until(B, () => !document.getElementById("msheet").classList.contains("show") && !document.getElementById("tab-plan").hidden, "Zurück schliesst das Menü-Blatt nicht");
});

let cand = [];
await step(B, "Kalender unten links öffnet die Wochenwahl mit 14 Gerichten in 2 Spalten", async () => {
  await tap(B, "#openVoteBtn");
  await until(B, () => document.getElementById("voteDialog").open && document.querySelectorAll("#voteGrid .vcard").length === 14, "Wochenwahl geht nicht auf");
  expect((await text(B, "#voteSubtitle")).startsWith("KW 46 ·"), "Untertitel");
  cand = await B.page.$$eval("#voteGrid .vt", l => l.map(e => e.textContent));
  expect(await B.page.$eval("#voteGrid", g => getComputedStyle(g).gridTemplateColumns.split(" ").length === 2), "nicht 2 Spalten");
  await shot(B, "02-wochenwahl");
  await dialogNoHScroll(B, "voteDialog");
});

const card = k => `#voteGrid .vcard:nth-child(${k + 1})`;
// Memory-Karte: Bild antippen = umdrehen = wählen; Rückseite mit Wunschtag und «Abwählen»
const isLiked = (P, k) => P.page.$eval(`${card(k)} [data-like]`, b => b.getAttribute("aria-pressed") === "true");
async function flipOpen(P, k) {
  if (await P.page.$eval(card(k), c => c.classList.contains("open"))) return;
  await tap(P, `${card(k)} .vfront`);
  await until(P, s => document.querySelector(s).classList.contains("open"), `Karte ${k} dreht nicht um`, card(k));
}
async function likeCard(P, k) {
  if (await P.page.$eval(card(k), c => c.classList.contains("open"))) { if (!(await isLiked(P, k))) await tap(P, `${card(k)} [data-like]`); }
  else await flipOpen(P, k);
  await until(P, s => document.querySelector(`${s} [data-like]`).getAttribute("aria-pressed") === "true", `Gericht ${k} nicht gewählt`, card(k));
}
async function unlikeCard(P, k) { await flipOpen(P, k); await tap(P, `${card(k)} [data-like]`); }
await step(B, "Wochenwahl als Leonie (Memory: Umdrehen = wählen): 3 Gerichte, Wunschtag Mi, «egal», Titel + 🌐 vorne und hinten, zurückdrehen bleibt gewählt, eines abwählen", async () => {
  await choose(B, "#voteMe", "leonie");
  for (const k of [0, 1, 2]) await likeCard(B, k);
  expect((await text(B, "#voteMine")) === "3 gewählt", "Zähler");
  await flipOpen(B, 0);
  await tap(B, `${card(0)} [data-wish][data-day="2"]`);
  await until(B, s => document.querySelector(`${s} [data-wish][data-day="2"]`).getAttribute("aria-pressed") === "true", "Wunschtag nicht gesetzt", card(0));
  expect((await text(B, `${card(0)} .vwish`)) === "Mi", "Wunschtag fehlt vorne auf dem Bild");
  await tap(B, `${card(0)} [data-wish][data-day="-1"]`); // «egal» = kein Wunschtag
  await until(B, s => document.querySelector(`${s} .egal`).getAttribute("aria-pressed") === "true" && !document.querySelector(`${s} [data-day="2"][aria-pressed="true"]`), "«egal» setzt den Wunschtag nicht zurück", card(0));
  await tap(B, `${card(0)} [data-wish][data-day="2"]`);
  await until(B, s => document.querySelector(`${s} [data-wish][data-day="2"]`).getAttribute("aria-pressed") === "true", "Wunschtag nicht wieder gesetzt", card(0));
  const links = await B.page.$$eval(`${card(0)} .vgo`, l => l.map(a => ({ href: a.href, label: a.getAttribute("aria-label"), target: a.target, w: a.getBoundingClientRect().width })));
  expect(links.length === 2 && links.every(a => a.href.startsWith("https://") && a.target === "_blank" && a.w >= 32 && /^(Rezept auf .+|Auf .+ suchen) ↗$/.test(a.label)), `🌐-Link zum Rezept vorne und hinten (${JSON.stringify(links)})`);
  const bands = await B.page.$$eval(`${card(0)} .vband`, l => l.map(b => b.textContent));
  expect(bands.length === 2 && bands[0] === bands[1] && /Min\./.test(bands[0]), `Titel und Beschreibung vorne und hinten gleich (${JSON.stringify(bands)})`);
  await shot(B, "02a-wochenwahl-rueckseite");
  await tap(B, `${card(0)} .vback .vbt`); // irgendwo auf die Rückseite tippen = zurück aufs Bild
  await until(B, s => !document.querySelector(s).classList.contains("open"), "Antippen dreht nicht zurück aufs Bild", card(0));
  expect(await isLiked(B, 0), "zurückdrehen hat abgewählt");
  await unlikeCard(B, 2);
  await until(B, () => document.getElementById("voteMine").textContent === "2 gewählt", "Abwählen klappt nicht");
  expect((await text(B, "#voteWho")) === "1 von 4 haben gewählt", await text(B, "#voteWho"));
});

await step(B, "Wochenwahl: Bilder von der Rezeptseite (WG-Server legt sie ab, Handy merkt sie sich)", async () => {
  await until(B, () => document.querySelectorAll("#voteGrid .vimg.ok").length > 0 && [...document.querySelectorAll("#voteGrid .vimg.ok")].every(e => /blob:/.test(e.style.backgroundImage)), "keine Bilder in der Wochenwahl", null, 15000);
  expect([...kv.keys()].some(k => k.startsWith("img:")), "Bild nicht im WG-Server abgelegt");
  expect(await B.page.evaluate(async () => (await (await caches.open("bf-img-s")).keys()).length > 0), "Bild nicht im Handy-Cache (verkleinerte Ablage «bf-img-s»)");
  await shot(B, "02b-wochenwahl-bilder");
});

await step(B, "Wochenwahl als Jo (gleiches Handy, sofort gewechselt): 2 Gerichte; beide Stimmen kommen beim WG-Server an", async () => {
  await choose(B, "#voteMe", "jo"); // innerhalb von 0.5 s nach Leonies letzter Wahl (Regression: Stimme ging verloren)
  for (const k of [1, 3]) await likeCard(B, k);
  await until(B, () => document.getElementById("voteMine").textContent === "2 gewählt", "Jo: 2 gewählt fehlt");
  await until(B, s => document.querySelectorAll(`${s} .mini`).length === 2, "Gericht 2 hat nicht 2 Stimmen", card(1));
  expect((await text(B, "#voteRank .rank-row .t")) === cand[1], "Ranking: Gericht mit 2 Stimmen nicht zuoberst");
  await sleep(900);
  const lv = kvJson("week:2026-W46:vote:leonie"), jv = kvJson("week:2026-W46:vote:jo");
  expect(lv && lv.likes.length === 2 && lv.days && Object.values(lv.days)[0] === 2, `Leonies Stimme beim Server: ${JSON.stringify(lv)}`);
  expect(jv && jv.likes.length === 2, `Jos Stimme beim Server: ${JSON.stringify(jv)}`);
});

await step(B, "«Neu mischeln»: Gerichte ohne Stimme werden ersetzt, gewählte bleiben", async () => {
  await clearToasts(B);
  await tap(B, "#voteShuffleBtn");
  await toastIs(B, /neu gemischelt/);
  const now = await B.page.$$eval("#voteGrid .vt", l => l.map(e => e.textContent));
  expect(now[0] === cand[0] && now[1] === cand[1] && now[3] === cand[3], "gewählte Gerichte haben gewechselt");
  expect(now.some((t, k) => ![0, 1, 3].includes(k) && t !== cand[k]), "nichts neu gemischelt");
  cand = now;
});

await step(B, "Darunter «Rezepte» wie der Reiter (3 Spalten): Karte umdrehen, «Wählen» → 15 Gerichte, «↑ Wochenwahl» zurück", async () => {
  await until(B, () => document.querySelectorAll("#voteMore .asec").length > 1, "keine Abschnitte unter der Wahl");
  expect(await B.page.$eval("#voteMore .agrid", g => getComputedStyle(g).gridTemplateColumns.split(" ").length === 3), "nicht 3 Spalten");
  const k = await B.page.evaluate(c => [...document.querySelectorAll("#voteMore .acard")].findIndex(r => !c.includes(r.querySelector(".vbt").textContent)), cand);
  expect(k >= 0, "keine weiteren Rezepte");
  const title = await B.page.evaluate(k => { const c = document.querySelectorAll("#voteMore .acard")[k]; c.setAttribute("data-e2e", "pick"); c.scrollIntoView({ block: "center" }); return c.querySelector(".vbt").textContent; }, k);
  await clearToasts(B);
  await tap(B, '#voteMore .acard[data-e2e="pick"] .vfront');
  await until(B, () => document.querySelector('#voteMore .acard[data-e2e="pick"]').classList.contains("open"), "Karte dreht nicht um");
  await new Promise(r => setTimeout(r, 400));
  await tap(B, '#voteMore .acard[data-e2e="pick"] [data-addvote]');
  await until(B, () => document.querySelectorAll("#voteGrid .vcard").length === 15, "nicht 15 Gerichte");
  await toastIs(B, /ist in der Wochenwahl/);
  expect((await text(B, "#voteGrid .vcard:last-child .vt")) === title, "neues Gericht fehlt");
  expect(await B.page.$eval("#voteGrid .vcard:last-child", c => c.classList.contains("on")), "neues Gericht nicht gleich gewählt");
  await tap(B, "#voteBackBtn");
  await until(B, () => document.querySelector("#voteDialog .sheet-body").scrollTop < 5, "«↑ Wochenwahl» springt nicht nach oben");
});

await step(B, "Titel der Wochenwahl bleibt beim Scrollen stehen, «Rezepte» klebt ohne Lücke darunter (Issue #82, #84, #91)", async () => {
  await B.page.evaluate(() => { document.querySelector("#voteDialog .sheet-body").scrollTop = document.getElementById("voteMore").offsetTop + 300; });
  for (const dy of [200, -60]) {
    await B.page.evaluate(dy => document.querySelector("#voteDialog .sheet-body").scrollBy({ top: dy, behavior: "instant" }), dy);
    await sleep(300);
    const m = await B.page.evaluate(() => { const h = document.querySelector("#voteDialog .sheet-head").getBoundingClientRect(); return { top: h.top, gap: document.getElementById("voteRzHead").getBoundingClientRect().top - h.bottom }; });
    expect(Math.abs(m.top) <= 1 && Math.abs(m.gap) <= 1, `Titel oder «Rezepte» falsch: ${JSON.stringify(m)}`);
  }
  await B.page.evaluate(() => { document.querySelector("#voteDialog .sheet-body").scrollTop = 0; });
});

await step(B, "WG-Ranking: Tag pro Gericht (Vorschlag Mi ★), antippen = Mo–So, belegter Tag tauscht, zurück auf Mi", async () => {
  const chipOf = t => B.page.evaluate(t => { const row = [...document.querySelectorAll("#voteRank .rank-row")].find(r => r.querySelector(".t").textContent.startsWith(t)); const c = row && row.querySelector(".rday"); return c ? { id: c.dataset.rday, txt: c.textContent } : null; }, t);
  const c0 = await chipOf(cand[0]);
  expect(c0 && /^Mi★/.test(c0.txt), `Vorschlag Mittwoch mit ★ fehlt (${JSON.stringify(c0)})`);
  await tap(B, `#voteRank [data-rday="${c0.id}"]`);
  await until(B, () => document.querySelectorAll("#voteRank .rpick button").length === 7, "Mo–So geht nicht auf");
  const friday = await B.page.$eval(`#voteRank [data-rpick][data-day="4"] small`, s => s.textContent);
  await clearToasts(B);
  await tap(B, `#voteRank [data-rpick="${c0.id}"][data-day="4"]`);
  await toastIs(B, /→ Freitag/);
  expect(/^Fr/.test((await chipOf(cand[0])).txt), "nicht auf Freitag");
  if (friday !== "frei") expect(await B.page.evaluate(() => [...document.querySelectorAll("#voteRank .rday")].some(c => /^Mi/.test(c.textContent))), "kein Tausch: Mittwoch leer");
  await tap(B, `#voteRank [data-rday="${c0.id}"]`);
  await tap(B, `#voteRank [data-rpick="${c0.id}"][data-day="2"]`);
  expect(/^Mi/.test((await chipOf(cand[0])).txt), "nicht zurück auf Mittwoch");
});

await step(B, "7 Gerichte übernehmen: Wunschtag Mi, Plan geändert, roter Punkt weg", async () => {
  await clearToasts(B);
  await tap(B, "#voteApplyBtn");
  await toastIs(B, /Plan übernommen/);
  expect(!(await isOpen(B, "voteDialog")), "Wochenwahl bleibt offen");
  // Grundrezept steht im Plan mit Gemüse («Gnocchi mit Rosenkohl …»), in der Wahl mit Rezept-Titel → Titel aus dem Katalog
  const plan = await B.page.evaluate(() => window.BF_APP.state.plan.map(d => (window.BF_APP.recipeById(d.id) || d).title));
  expect(plan[2] === cand[0], `Mittwoch: ${plan[2]} statt ${cand[0]}`);
  expect([cand[1], cand[3]].every(t => plan.includes(t)), "gewählte Gerichte fehlen im Plan");
  expect(!(await B.page.$eval("#openVoteBtn", b => b.classList.contains("due"))), "roter Punkt noch da");
  await shot(B, "03-plan-nach-wahl");
});

// Benachrichtigungen (Joshua 19.11.): Push im Browser nachgebaut (PushManager, Erlaubnis), Versand zählt der Test
await step(B, "Benachrichtigungen: Einschalten (pro Handy), Markt/Hof suchen (Ortschaft), Tag + Zeitpunkt, Kurzbefehl-Adresse", async () => {
  const sub = await fakePushSub("jo");
  await B.page.evaluate(s => {
    Notification.requestPermission = async () => "granted";
    let has = null;
    const fake = { endpoint: s.endpoint, toJSON: () => s, unsubscribe: async () => { has = null; return true; } };
    const pm = { getSubscription: async () => has, subscribe: async o => { if (!o.applicationServerKey || o.applicationServerKey.length !== 65) throw new Error("Schlüssel fehlt"); has = fake; return fake; } };
    Object.defineProperty(navigator.serviceWorker, "ready", { get: () => Promise.resolve({ pushManager: pm }), configurable: true });
  }, sub);
  await goTab(B, "wg"); // Benachrichtigungen liegen unter «Mehr»
  await until(B, () => !document.getElementById("tab-wg").hidden && document.getElementById("pushToggle").textContent === "Einschalten", "Karte Benachrichtigungen fehlt");
  await tap(B, "#pushToggle");
  await until(B, () => document.getElementById("pushState").textContent === "an · für dich", "nicht eingeschaltet");
  const subs = () => (kvJson("push") || { subs: [] }).subs;
  expect(subs().length === 1 && subs()[0].member === "jo" && subs()[0].endpoint === sub.endpoint, "Abo nicht beim WG-Server");
  await tap(B, "#pushNudge");
  await tap(B, "#pushMarketOn");
  await until(B, () => !document.getElementById("pushMarket").hidden, "Markt-Teil geht nicht auf");
  await B.page.type("#pushPlaceQ", "wetzikon robenhausen");
  await until(B, () => document.querySelector("#pushHits [data-hit]") && /Wochenmarkt Robenhausen/.test(document.querySelector("#pushHits [data-hit]").textContent), "Suche nach Ortschaft findet den Markt nicht");
  await tap(B, "#pushHits [data-hit]");
  await until(B, () => /Wochenmarkt Robenhausen/.test(document.getElementById("pushSel").textContent), "Ort nicht gewählt");
  expect((await B.page.$$eval("#pushDay option", o => o.map(x => x.textContent))).join() === "Samstag", "nur Samstag wählbar (Markt hat nur dann offen)");
  expect(/Freitag 19:00/.test(await text(B, "#pushPreview")), "Vorschau Vorabend");
  await tap(B, '#pushWhen [data-w="fix"]');
  await until(B, () => !document.getElementById("pushTimeRow").hidden && /Samstag 09:00/.test(document.getElementById("pushPreview").textContent), "fester Zeitpunkt");
  await new Promise(r => setTimeout(r, 900));
  const pr = subs()[0].prefs;
  expect(pr.nudge === false && pr.market && pr.market.name === "Wochenmarkt Robenhausen" && pr.market.day === 5 && pr.market.when === "fix", `Schalter nicht beim WG-Server: ${JSON.stringify(pr)}`);
  // selbst eintragen (Bauer nicht in der Liste)
  await tap(B, "#pushSelClear");
  await tap(B, "#pushOwnBtn");
  await B.page.type("#pushOwnName", "Hof Meier");
  await choose(B, "#pushDay", "2");
  await until(B, () => /Dienstag 19:00: «Morgen Hof Meier»/.test(document.getElementById("pushPreview").textContent), "eigener Ort (Mittwoch, Vorabend = Dienstag 19:00)");
  await tap(B, "#pushKbBtn"); // Knopf statt <details> (App-Prüfung 6)
  await tap(B, "#pushRemindBtn");
  await until(B, () => /\/erinnerung\/[\w-]{16,}$/.test(document.getElementById("pushRemindUrl").textContent), "Kurzbefehl-Adresse fehlt");
  await shot(B, "04-benachrichtigungen");
  await new Promise(r => setTimeout(r, 900));
  const m = subs()[0].prefs.market;
  expect(m && m.name === "Hof Meier" && m.day === 2, "eigener Ort nicht beim WG-Server");
  await tap(B, '.bnav [data-tab="plan"]');
});

await step(B, "Wochenwahl: «Noch offen», «👋 Lukas anstupsen» (Lukas hat Meldungen, Joshua nicht), danach «Heute angestupst»", async () => {
  await workerCall("/push", { method: "PUT", body: JSON.stringify({ id: "phone-lukas-ui", member: "lukas", sub: await fakePushSub("lukas"), prefs: {} }) });
  const before = pushSent.length;
  await B.page.evaluate(() => window.BF_APP.openVoteFor());
  await until(B, () => document.getElementById("nudgeBtn") && /Lukas anstupsen/.test(document.getElementById("nudgeBtn").textContent), "Knopf «Lukas anstupsen» fehlt");
  expect(/Noch offen: Joshua, Lukas/.test(await text(B, "#voteNudge")) && /Ohne Benachrichtigungen: Joshua/.test(await text(B, "#voteNudge")), "wer fehlt / ohne Meldungen");
  await clearToasts(B);
  await tap(B, "#nudgeBtn");
  await toastIs(B, /Lukas angestupst/);
  expect(pushSent.slice(before).some(u => u.endsWith("/ui-lukas")), "keine Meldung an Lukas");
  await until(B, () => !document.getElementById("nudgeBtn") && /Heute angestupst: Lukas/.test(document.getElementById("voteNudge").textContent), "nach dem Anstupsen");
  await B.page.evaluate(() => document.getElementById("voteDialog").close());
});

await step(B, "Wochenwahl: alle haben gewählt → beim Öffnen direkt beim WG-Ranking", async () => {
  await B.page.evaluate(() => window.BF_APP.openVoteFor());
  for (const who of ["joshua", "lukas"]) { await choose(B, "#voteMe", who); await likeCard(B, 1); }
  await until(B, () => document.getElementById("voteWho").textContent === "4 von 4 haben gewählt", "nicht alle gewählt");
  await choose(B, "#voteMe", "jo");
  await B.page.evaluate(() => document.getElementById("voteDialog").close());
  await B.page.evaluate(() => window.BF_APP.openVoteFor());
  await until(B, () => { const t = document.getElementById("voteRankLabel").getBoundingClientRect().top; return t >= 0 && t < 220; }, "springt nicht zum WG-Ranking", null, 5000);
  await B.page.evaluate(() => document.getElementById("voteDialog").close());
});

let n0 = 0, shopNames = [];
await step(B, "Bring! füllen: alle Artikel landen in Bring! «WG», Chip «✓ in Bring!»", async () => {
  await waitPushed(B);
  n0 = await ctaCount(B);
  shopNames = await B.page.$$eval("#shopList [data-shop]", l => l.map(b => b.dataset.shop)); // Einkaufszeilen (Abschnitt «Kaufen»)
  expect(n0 > 5 && wg().length === 0, `Chip ${n0}, Bring! hat schon ${wg().length}`);
  await clearToasts(B);
  await B.page.$eval("#syncBtn", b => b.click()); // Chip oben ist weg (Joshua 16.12.), «Bring! füllen» läuft über denselben Knopf
  await toastIs(B, new RegExp(`^${n0} Artikel in Bring! ✓`));
  expect(wg().length === n0 && bring.H.items.length === 0, `Bring! WG ${wg().length}, Ferien ${bring.H.items.length}`);
  await until(B, () => document.getElementById("ctaCount").textContent === "✓ in Bring!", "Chip zeigt nicht ✓");
  await shot(B, "04-bring-gefuellt");
});

await step(B, "«Rückgängig» nach dem Füllen: neue Artikel wieder weg; nochmals füllen", async () => {
  await tap(B, ".toast button");
  await toastIs(B, /Rückgängig gemacht/);
  expect(wg().length === 0, `noch ${wg().length} auf Bring!`);
  await until(B, n => parseInt(document.getElementById("ctaCount").textContent, 10) === n, "Chip zählt nicht wieder", n0);
  await clearToasts(B);
  await B.page.$eval("#syncBtn", b => b.click()); // Chip oben ist weg (Joshua 16.12.), «Bring! füllen» läuft über denselben Knopf
  await toastIs(B, /Artikel in Bring! ✓/);
  expect(wg().length === n0, "nicht wieder gefüllt");
});

await step(B, "Nochmals füllen ohne Änderung: fragt nichts", async () => {
  await clearToasts(B);
  await B.page.$eval("#syncBtn", b => b.click()); // Chip oben ist weg (Joshua 16.12.), «Bring! füllen» läuft über denselben Knopf
  await toastIs(B, /Alles schon auf Bring! ✓/);
  expect(!(await isOpen(B, "dupDialog")), "Nachfrage offen");
});

let foreign = "";
await step(B, "Plan ändert sich + fremder Eintrag: Nachfrage mit Vorauswahl (Bot-Artikel an, fremde aus), «Abbrechen» sendet nichts", async () => {
  // Jemand hat den Artikel selbst in Bring! eingetragen -> gehört ihm, nicht dem Bot
  const fi = wg().findIndex(x => shopNames.includes(x.name)); // ein Artikel, der in der Einkaufsliste genau so heisst
  expect(fi >= 0, "kein passender Artikel");
  foreign = wg()[fi].name;
  wg().splice(fi, 1);
  for (const k of [...kv.keys()].filter(x => x.startsWith("bot:"))) { const o = kvJson(k); delete o[foreign.toLowerCase()]; kv.set(k, JSON.stringify(o)); }
  wg().push({ name: foreign, specification: "1 Packung" });
  await choose(B, '.prow[data-i="0"] select.buf', "6");
  await until(B, () => /mehr/.test(document.getElementById("ctaCount").textContent), "Chip zeigt keine Mehrmenge");
  const snap = wgSnap();
  await B.page.$eval("#syncBtn", b => b.click()); // Chip oben ist weg (Joshua 16.12.), «Bring! füllen» läuft über denselben Knopf
  await until(B, () => document.getElementById("dupDialog").open, "Nachfrage erscheint nicht");
  const rows = await B.page.$$eval("#dupList .duprow", l => l.map(r => ({ name: r.querySelector("b").textContent, on: r.querySelector("input").checked, foreign: r.textContent.includes("von jemand anderem") })));
  const f = rows.find(r => r.name === foreign);
  expect(f && f.foreign && !f.on, `fremder Eintrag ${foreign}: ${JSON.stringify(f)}`);
  expect(rows.filter(r => !r.foreign).length > 0 && rows.filter(r => !r.foreign).every(r => r.on), "Bot-Artikel nicht vorausgewählt");
  await shot(B, "05-nachfrage");
  await dialogNoHScroll(B, "dupDialog");
  await tap(B, "#dupCancelBtn");
  await until(B, () => !document.getElementById("dupDialog").open, "Nachfrage bleibt offen");
  await sleep(300);
  expect(wgSnap() === snap, "trotz Abbrechen gesendet");
});

await step(B, "Nachfrage: fremden Eintrag dazu ankreuzen, «Senden», dann «Rückgängig» = alte Mengen", async () => {
  const snap = wgSnap();
  await clearToasts(B);
  await B.page.$eval("#syncBtn", b => b.click()); // Chip oben ist weg (Joshua 16.12.), «Bring! füllen» läuft über denselben Knopf
  await until(B, () => document.getElementById("dupDialog").open, "Nachfrage erscheint nicht");
  const i = await B.page.$$eval("#dupList .duprow", (l, n) => l.findIndex(r => r.querySelector("b").textContent === n), foreign);
  await tap(B, `#dupList [data-dup="${i}"]`);
  await until(B, i => document.querySelector(`#dupList [data-dup="${i}"]`).checked, "Ankreuzen klappt nicht", i);
  await tap(B, "#dupSendBtn");
  await toastIs(B, /Artikel in Bring! ✓/);
  const spec = wg().find(x => x.name === foreign).specification;
  expect(spec.startsWith("1 Packung + "), `fremde Menge nicht ergänzt: ${spec}`);
  expect(wgSnap() !== snap && wg().length === n0, "Mengen nicht geändert / Artikel dazu");
  await tap(B, ".toast button");
  await toastIs(B, /Rückgängig gemacht/);
  expect(wgSnap() === snap, "Rückgängig stellt die alten Mengen nicht her");
  await choose(B, '.prow[data-i="0"] select.buf', "2");
});

await step(B, "Einkauf verbunden: Zeile «Auf Bring!» antippen = weg, in «Kaufen» antippen = wieder drauf; fremder Eintrag bleibt", async () => {
  await goTab(B, "shop");
  await tap(B, '#tab-shop .seg [data-filter="onBring"]');
  await until(B, () => document.querySelectorAll("#shopList [data-shop]").length > 0, "nichts auf Bring!");
  const names = await B.page.$$eval("#shopList [data-shop]", l => l.map(b => b.dataset.shop));
  const pick = names.find(n => wg().some(x => x.name === n) && wg().filter(x => x.name.toLowerCase().includes(n.toLowerCase()) || n.toLowerCase().includes(x.name.toLowerCase())).length === 1 && n !== foreign);
  expect(pick, "keine eindeutige Zeile gefunden");
  const len = wg().length;
  await clearToasts(B);
  await tap(B, `#shopList [data-shop="${pick}"]`);
  await toastIs(B, /von Bring! genommen/);
  expect(wg().length === len - 1 && !wg().some(x => x.name === pick), `${pick} noch auf Bring!`);
  await tap(B, '#tab-shop .seg [data-filter="toBuy"]');
  await clearToasts(B);
  await tap(B, `#shopList [data-shop="${pick}"]`); // vormerken: durchgestrichen, noch nicht auf Bring!
  await until(B, p => document.querySelector(`#shopList [data-shop="${p}"]`).classList.contains("marked"), "nicht durchgestrichen", pick);
  expect(wg().length === len - 1, `${pick} schon ohne «Auf Bring!» gesendet`);
  await openFab(B); // Gegenüberstellung: nur das Vorgemerkte aus dem Plan
  await until(B, () => document.getElementById("compareDialog").open, "Gegenüberstellung geht nicht auf");
  await clearToasts(B);
  await tap(B, "#compareSendBtn");
  await toastIs(B, /auf Bring! ✓/);
  expect(wg().some(x => x.name === pick), `${pick} nicht wieder drauf`);
  await until(B, p => !document.querySelector(`#shopList [data-shop="${p}"]`), "nach dem Senden noch in «Kaufen»", pick);
  // fremder Eintrag: Bot nimmt ihn nicht weg
  // fremder Eintrag: «Auf Bring!» antippen -> Bot nimmt ihn nicht weg, sagt wer ihn abhaken muss
  await tap(B, '#tab-shop .seg [data-filter="onBring"]');
  await clearToasts(B);
  await tap(B, `#shopList [data-shop="${foreign}"]`);
  await toastIs(B, /hat jemand anderes auf Bring! gesetzt/);
  expect(wg().some(x => x.name === foreign), "fremder Eintrag wurde gelöscht");
  await shot(B, "06-einkauf");
  await noHScroll(B, "Einkauf");
});

await step(B, "Grundvorrat verbunden: «leer» merkt nur, «Prüfen» → Gegenüberstellung → auf Bring! mit Vermerk «Vorrat», Rückgängig; in Bring! gekauft = eine Packung dazu (Herunterziehen)", async () => {
  await tap(B, '#tab-shop .seg [data-filter="staples"]');
  await until(B, () => document.getElementById("vAll"), "Vorrat-Liste fehlt");
  if (!(await B.page.$eval("#vAll .fold", b => b.getAttribute("aria-expanded") === "true"))) await tap(B, "#vAll .fold");
  // ein Artikel, der noch nicht auf Bring! steht und im Bild ist
  const idx = await B.page.evaluate(() => {
    const free = [...document.querySelectorAll("#vAll [data-vleer]")].filter(b => !b.querySelector(".vcart"));
    free[0].scrollIntoView({ block: "center" });
    return free[0].dataset.vleer;
  });
  const before = wgNames();
  await setLevel(B, `#vAll [data-vleer="${idx}"]`, "leer");
  await until(B, i => { const r = document.querySelector(`#shopList .vsec [data-vleer="${i}"]`); return r && r.getAttribute("aria-pressed") === "true"; }, "nicht leer gemeldet", idx);
  await sleep(300);
  expect(wgNames().join() === before.join(), "«leer» hat schon etwas auf Bring! gesetzt");
  const send = async () => {
    await openFab(B);
    await until(B, () => document.getElementById("compareDialog").open, "Gegenüberstellung geht nicht auf");
    // nur den Vorrat senden: Plan-Artikel abwählen
    // nur den eben geleerten Artikel senden: alles andere abwählen (Plan und anderer knapper Vorrat)
    for (const k of await B.page.$$eval('#compareCols [data-cmp][aria-pressed="true"]:not([disabled])', (l, i) => l.map(b => b.dataset.cmp).filter(k => k !== `v:${i}`), idx)) await tap(B, `#compareCols [data-cmp="${k}"]`);
    expect(await B.page.$eval(`[data-cmp="v:${idx}"]`, b => b.getAttribute("aria-pressed") === "true"), "leerer Artikel nicht vorausgewählt");
    await clearToasts(B);
    await tap(B, "#compareSendBtn");
    await toastIs(B, /auf Bring! ✓/);
  };
  await send();
  expect((await text(B, "#shopFabL")).startsWith("Rückgängig"), "Knopf zeigt nach dem Senden kein «Rückgängig · 10»");
  const added = wgNames().filter(n => !before.includes(n));
  expect(added.length === 1 && /^Vorrat · /.test(wg().find(x => x.name === added[0]).specification), `nicht genau 1 Vorrat-Artikel mit Vermerk: ${added}`);
  await tap(B, ".toast button");
  await toastIs(B, /Rückgängig gemacht/);
  expect(!wgNames().includes(added[0]), "Rückgängig nimmt ihn nicht weg");
  await send();
  expect(wgNames().includes(added[0]), "nicht wieder auf Bring!");
  await until(B, i => document.querySelector(`#shopList .vsec [data-vleer="${i}"] .vcart`), "Einkaufswagen am Artikel fehlt", idx);
  // Issue #37: was aus dem Vorrat auf Bring! steht, zeigt auch der Reiter «Auf Bring!» (und zählt es mit)
  const cntBefore = +(await text(B, "#cntOnBring"));
  await tap(B, '#tab-shop .seg [data-filter="onBring"]');
  await until(B, i => document.querySelector(`#shopList .vsec.onbring [data-vleer="${i}"]`), "Vorrat auf Bring! fehlt im Reiter «Auf Bring!»", idx);
  expect(cntBefore === wg().length, `Zahl «Auf Bring!» ${cntBefore}, auf der Liste stehen ${wg().length}`);
  await tap(B, '#tab-shop .seg [data-filter="staples"]');
  await until(B, () => document.getElementById("vAll"), "Vorrat-Liste fehlt");
  await shot(B, "07-grundvorrat");
  // In Bring! abgehakt (gekauft)
  wg().splice(wg().findIndex(x => x.name === added[0]), 1);
  await goTab(B, "plan");
  await clearToasts(B);
  await pullDown(B);
  await toastIs(B, /Synchronisiert ✓/);
  await goTab(B, "shop");
  const st = (await ls(B, "bringfrisch_user_staples"))[+idx];
  expect(st.in_stock === true && st.qty > 0 && !st.sent && st.since === "2026-11", `gekaufter Vorrat nicht wieder da: ${JSON.stringify(st)}`);
  await waitPushed(B);
  expect(kvJson("vorrat").staples[+idx].qty === st.qty, "WG-Server kennt die neue Menge nicht");
});

await step(B, "Direkt in Bring! eingetragen: Reiter «Auf Bring!» lädt beim Öffnen neu und zeigt es unter «Sonst noch auf Bring!» (nur anschauen), in Bring! abgehakt = weg", async () => {
  const openLater = async () => { // der letzte Stand ist älter als 15 s
    await goTab(B, "plan");
    await B.page.evaluate(() => { const real = Date.now; Date.now = () => real() + 20000; });
    await goTab(B, "shop");
    await tap(B, '#tab-shop .seg [data-filter="onBring"]');
  };
  wg().push({ name: "WC-Papier", specification: "3-lagig" });
  await openLater();
  await until(B, () => /3-lagig/.test((document.querySelector('#shopList .vsec.other [data-other="WC-Papier"]') || {}).textContent || ""), "WC-Papier fehlt unter «Sonst noch auf Bring!»");
  expect(+(await text(B, "#cntOnBring")) === wg().length, "Zahl «Auf Bring!» ist nicht die Zahl der Einträge");
  const len = wg().length;
  await tap(B, '#shopList [data-other="WC-Papier"]');
  await sleep(200);
  expect(wg().length === len && !(await B.page.$("dialog[open]")), "Antippen darf nichts ändern");
  await shot(B, "06b-auf-bring-ganz");
  wg().splice(wg().findIndex(x => x.name === "WC-Papier"), 1);
  await openLater();
  await until(B, () => !document.querySelector('#shopList [data-other="WC-Papier"]'), "in Bring! Abgehaktes steht noch da");
});

await step(B, "Nach dem Einkauf: in Bring! abgehakt = «Gekauft» (nicht nochmals «Kaufen»), mehr nötig = neue Menge, Gericht weg = «Wegnehmen» + Rückgängig (Issues #93–#95)", async () => {
  await goTab(B, "shop");
  await tap(B, '#tab-shop .seg [data-filter="toBuy"]');
  const keep = JSON.stringify(wg()), keepPlan = await B.page.evaluate(() => JSON.stringify(window.BF_APP.state.plan));
  // eigene kleine Woche: 1 Gericht am Montag
  const setDay = (name, amount) => B.page.evaluate(([n, a]) => {
    const app = window.BF_APP, s = app.state;
    s.plan = s.plan.map((d, i) => (i ? { ...d, empty: true } : { ...d, empty: false, is_leftovers: false, title: `Test ${n}`, servings: 2, eaters: s.members.slice(0, 2).map(m => m.id), leftover_buffer: 0, extra_guests: 0, no_addons: true, no_salad: true, ingredients: [{ name: n, amount: String(a), unit: "Stk" }] }));
    app.refresh();
  }, [name, amount]);
  const load = () => B.page.evaluate(async () => { const a = window.BF_APP; a.setBringList(await a.api("/bring/list")); a.refresh(); });
  const send = async () => {
    await B.page.evaluate(() => window.BF_APP.openCompare());
    const t = await text(B, "#compareCols");
    await B.page.evaluate(() => document.querySelectorAll('#compareCols [data-cmp^="v:"][aria-pressed="true"]:not([disabled])').forEach(b => b.click())); // nur der Plan
    await tap(B, "#compareSendBtn");
    await until(B, () => !document.getElementById("compareDialog").open, "nicht gesendet");
    return t;
  };
  const spec = n => (wg().find(x => x.name === n) || {}).specification;
  await setDay("Sternfrucht", 6);
  await send();
  expect(spec("Sternfrucht") === "6 Stk", `Bring!: ${spec("Sternfrucht")}`);
  await setDay("Sternfrucht", 9);
  expect(/auf Bring! erst 6 Stk/.test(await text(B, "#shopList")), "höhere Menge fehlt unter «Kaufen»");
  expect(/9 Stk · bisher 6 Stk/.test(await send()) && spec("Sternfrucht") === "9 Stk", `neue Menge nicht gesendet (${spec("Sternfrucht")})`);
  await setDay("Topinambur", 2);
  await clearToasts(B);
  await tap(B, "#shopList [data-unneeded]");
  await toastIs(B, /von Bring! genommen/);
  expect(spec("Sternfrucht") === undefined, "nicht weggenommen");
  await tap(B, ".toast button");
  await until(B, () => /nicht mehr im Plan/i.test(document.getElementById("shopList").textContent), "Rückgängig stellt nicht wieder her");
  expect(spec("Sternfrucht") === "9 Stk", "Rückgängig: Menge falsch");
  await setDay("Sternfrucht", 9);
  // zwei Minuten später in der Bring!-App abgehakt
  for (const k of [...kv.keys()].filter(x => x.startsWith("bot:"))) kv.set(k, JSON.stringify(Object.fromEntries(Object.entries(kvJson(k)).map(([n, o]) => [n, { ...o, t: o.t - 120000 }]))));
  wg().splice(wg().findIndex(x => x.name === "Sternfrucht"), 1);
  await load();
  expect(!(await B.page.$('#shopList [data-shop="Sternfrucht"]')), "Gekauftes steht wieder unter «Kaufen»");
  await tap(B, '#shopList [data-fold="bought"]');
  await shot(B, "06c-gekauft");
  await tap(B, '#shopList [data-unbuy="Sternfrucht"]');
  await until(B, () => !!document.querySelector('#shopList [data-shop="Sternfrucht"]'), "«doch noch kaufen» bringt es nicht zurück");
  wg().splice(0, wg().length, ...JSON.parse(keep));
  await B.page.evaluate(p => { const a = window.BF_APP; a.state.plan = JSON.parse(p); a.setCurrentPlan && a.setCurrentPlan(a.state.plan); }, keepPlan);
  await load();
});

await step(B, "Herunterziehen holt den neueren Plan eines anderen Handys", async () => {
  await goTab(B, "plan");
  await waitPushed(B);
  const doc = kvJson("plan");
  doc.plan[6] = { ...doc.plan[6], id: "remote-1", title: "Fondue vom anderen Handy", ingredients: [] };
  await workerCall("/plan", { method: "PUT", body: JSON.stringify({ week: doc.week, plan: doc.plan, members: doc.members, dinnerTime: doc.dinnerTime }) });
  await clearToasts(B);
  await pullDown(B);
  await toastIs(B, /Synchronisiert ✓/);
  await until(B, () => document.querySelector('.prow[data-i="6"] .t').textContent === "Fondue vom anderen Handy", "neuer Plan nicht geladen");
});

await step(B, "WG-Server nicht erreichbar: «Bring! füllen» zeigt Fehler und die Übergabe (Teilen/Kopieren)", async () => {
  await choose(B, '.prow[data-i="1"] select.buf', "4");
  B.offline = true;
  B.allow.push(/net::ERR|Failed to load resource|Failed to fetch/);
  await clearToasts(B);
  await B.page.$eval("#syncBtn", b => b.click()); // Chip oben ist weg (Joshua 16.12.), «Bring! füllen» läuft über denselben Knopf
  await toastIs(B, /^Bring!: /);
  await until(B, () => document.getElementById("handoffDialog").open, "Übergabe erscheint nicht");
  await shot(B, "08-offline-uebergabe");
  await tap(B, "#copyOnlyBtn");
  await toastIs(B, /Artikel kopiert/);
  await closeDialog(B, "handoffDialog");
  B.offline = false;
  await waitPushed(B); // Plan-Änderung geht beim nächsten Mal mit
  await choose(B, '.prow[data-i="1"] select.buf', "2");
  await waitPushed(B);
  B.allow.pop();
});

await step(B, "Rezept-Link importieren (WG-Server holt Titel, Portionen, Zutaten), einplanen, löschen", async () => {
  await openMenu(B, 5);
  await sheetCatalog(B);
  await until(B, () => document.getElementById("catalogDialog").open, "Katalog geht nicht auf");
  await tap(B, "#newRecipeBtn");
  await until(B, () => document.getElementById("recipeDialog").open, "Formular geht nicht auf");
  await clearToasts(B);
  await typeInto(B, "#recipeUrl", RECIPE_URL);
  await tap(B, "#recipeInstructions");
  await toastIs(B, /3 Zutaten übernommen/);
  expect((await B.page.$eval("#recipeTitle", e => e.value)) === "Kürbis-Lasagne" && (await B.page.$eval("#recipeServings", e => e.value)) === "6", "Titel/Portionen nicht übernommen");
  expect((await B.page.$eval("#recipeIngredients", e => e.value)).split("\n").length === 3, "Zutaten nicht übernommen");
  expect((await B.page.$eval("#recipeDiet", e => e.value)) === "vegi", "Kürbis-Lasagne fälschlich als Fleisch erkannt");
  // Fleisch im Titel -> «Fleisch» vorgewählt (z.B. «Wirzwickel mit Hackfleisch»)
  await B.page.$eval("#recipeTitle", e => { e.value = "Wirzwickel mit Hackfleisch"; });
  await B.page.$eval("#recipeIngredients", e => { e.value = ""; });
  await B.page.$eval("#recipeUrl", e => { e.value = ""; });
  await typeInto(B, "#recipeUrl", RECIPE_URL + "?2");
  await tap(B, "#recipeInstructions");
  await until(B, () => document.getElementById("recipeDiet").value === "fleisch", "Hackfleisch nicht als Fleisch erkannt");
  await B.page.$eval("#recipeTitle", e => { e.value = "Kürbis-Lasagne"; });
  await B.page.$eval("#recipeDiet", e => { e.value = "vegi"; });
  await B.page.$eval("#recipeUrl", (e, u) => { e.value = u; }, RECIPE_URL);
  await shot(B, "09-rezept-link");
  await tap(B, '#recipeForm button[type="submit"]');
  await until(B, () => document.querySelector('.prow[data-i="5"] .t').textContent === "Kürbis-Lasagne", "nicht eingeplant");
  // Seite ohne Rezeptdaten: WG-Server meldet es, Titel kommt aus dem Link
  await openMenu(B, 4);
  await sheetCatalog(B);
  await until(B, () => document.getElementById("catalogDialog").open, "Katalog geht nicht auf");
  await tap(B, "#newRecipeBtn");
  B.allow.push(/status of 4\d\d|status of 5\d\d/);
  await clearToasts(B);
  await typeInto(B, "#recipeUrl", "https://example.com/rezepte/gute-suppe");
  await tap(B, "#recipeInstructions");
  await toastIs(B, /Zutaten von Hand einfügen|nicht erreichbar|Keine Rezeptdaten/);
  await until(B, () => document.getElementById("recipeTitle").value === "Gute Suppe", "Titel aus Link fehlt");
  B.allow.pop();
  await closeDialog(B, "recipeDialog");
  // Link direkt ins Suchfeld des Menüs einfügen (wie aus dem Teilen-Menü: Text + Link) -> «Rezept von diesem Link holen»
  await openMenu(B, 6);
  await typeInto(B, "#msearch", `Schau mal: ${RECIPE_URL}?utm_source=whatsapp 😋`); // gleicher Link als Variante (Teilen aus einer App)
  await until(B, () => !!document.querySelector("#mlist [data-link]"), "Link-Option in der Menü-Suche fehlt");
  await clearToasts(B);
  await tap(B, "#mlist [data-link]");
  await until(B, () => document.getElementById("recipeDialog").open, "Formular geht nach Link nicht auf");
  await toastIs(B, /3 Zutaten übernommen/);
  expect((await B.page.$eval("#recipeUrl", e => e.value)).startsWith(RECIPE_URL), "Link nicht aus dem Text gelöst");
  await tap(B, '#recipeForm button[type="submit"]');
  await until(B, () => document.querySelector('.prow[data-i="6"] .t').textContent === "Kürbis-Lasagne", "Link-Rezept nicht am Sonntag eingeplant");
  await openMenu(B, 4);
  await sheetCatalog(B);
  await until(B, () => document.getElementById("catalogDialog").open, "Katalog geht nicht auf");
  await tap(B, '#catalogFilters [data-filter="custom"]');
  // eigene Rezepte reisen jetzt mit den WG-Einstellungen: es können auch die von Handy A dabei sein
  const lasagne = () => [...document.querySelectorAll("#catalogList .recipe")].filter(c => c.querySelector("b").textContent === "Kürbis-Lasagne");
  await until(B, () => [...document.querySelectorAll("#catalogList .recipe")].filter(c => c.querySelector("b").textContent === "Kürbis-Lasagne").length === 1, "eigenes Rezept fehlt oder doppelt (gleicher Link, auch mit ?utm_source, = ein Rezept)");
  await B.page.evaluate(() => { const c = [...document.querySelectorAll("#catalogList .recipe")].find(c => c.querySelector("b").textContent === "Kürbis-Lasagne"); c.querySelector("[data-delete]").id = "delLasagne"; });
  await tap(B, "#delLasagne");
  await tap(B, "#delLasagne");
  await toastIs(B, /Rezept gelöscht/);
  await until(B, () => ![...document.querySelectorAll("#catalogList .recipe b")].some(b => b.textContent === "Kürbis-Lasagne"), "nicht gelöscht");
  void lasagne;
  await closeDialog(B, "catalogDialog");
});

await step(B, "Rezepte-Tab: «+ Einfügen» zeigt Webseiten zum Stöbern, eigene Webseite hinzufügen/entfernen", async () => {
  await goTab(B, "season");
  await tap(B, "#addRecipeBtn");
  await until(B, () => document.getElementById("addDialog").open, "«+ Einfügen» geht nicht auf");
  const n = await B.page.$$eval("#recipeSites a.btile", a => a.length);
  expect(n >= 5, `nur ${n} Rezept-Webseiten`);
  expect(await B.page.$eval("#recipeSites a.btile", a => a.target === "_blank" && a.href.startsWith("https://")), "Webseite öffnet nicht in neuem Tab");
  await tap(B, "#siteAddBtn");
  await typeInto(B, "#siteName", "Meine Seite");
  await typeInto(B, "#siteUrl", "kochblog.example.ch/rezepte");
  await tap(B, '#siteForm button[type="submit"]');
  await until(B, () => [...document.querySelectorAll("#recipeSites .btile")].some(b => /Meine Seite/.test(b.textContent)), "eigene Webseite fehlt");
  expect(await B.page.$eval("#recipeSites [data-site-del]", b => b.previousElementSibling.href === "https://kochblog.example.ch/rezepte"), "https:// nicht ergänzt");
  await tap(B, "#recipeSites [data-site-del]");
  await until(B, () => !document.querySelector("#recipeSites [data-site-del]"), "eigene Webseite nicht entfernt");
  await closeDialog(B, "addDialog");
});

await step(B, "Rezepte-Tab: Link einfügen → Zutaten geholt, Personen anpassen, nur speichern; dann bearbeiten (Plan rechnet neu)", async () => {
  await goTab(B, "season");
  await clearToasts(B);
  await tap(B, "#addRecipeBtn");
  await until(B, () => document.getElementById("addDialog").open, "«+ Einfügen» geht nicht auf");
  await typeInto(B, "#quickLink", RECIPE_URL);
  await tap(B, "#quickLinkBtn");
  await until(B, () => document.getElementById("recipeDialog").open, "Formular geht nicht auf");
  await toastIs(B, /3 Zutaten übernommen/);
  expect(/Laut Webseite für 6/.test(await text(B, "#recipeServingsHint")), "Personen-Hinweis fehlt");
  expect((await text(B, "#recipeSubmitBtn")) === "Speichern", "Knopf sollte nur speichern");
  await B.page.$eval("#recipeServings", e => { e.value = "4"; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); });
  const planBefore = await titles(B);
  await tap(B, "#recipeSubmitBtn");
  await toastIs(B, /gespeichert/);
  expect((await titles(B)).join() === planBefore.join(), "nur speichern hat den Plan geändert");
  await until(B, () => /für 4 Personen/.test(document.getElementById("myRecipes").textContent), "Meine Rezepte: Personen falsch");
  // einplanen, dann Personen ändern -> Plan und Einkaufsliste rechnen neu
  await goTab(B, "plan");
  await openMenu(B, 3);
  await typeInto(B, "#msearch", "Kürbis-Lasagne");
  await until(B, () => !!document.querySelector("#mlist [data-id^='custom-']"), "eigenes Rezept nicht in der Suche");
  await tap(B, "#mlist [data-id^='custom-']");
  const ctaBefore = await ctaCount(B);
  const amt = () => document.querySelector('.prow[data-i="3"] .ing b') ? document.querySelector('.prow[data-i="3"] .ing b').textContent : "";
  await tap(B, '.prow[data-i="3"] .pday');
  const a1 = await B.page.evaluate(amt);
  await tap(B, '.prow[data-i="3"] .pday');
  await goTab(B, "season");
  await B.page.evaluate(() => { const row = [...document.querySelectorAll("#myRecipes .myrec")].find(r => r.querySelector("b").textContent === "Kürbis-Lasagne"); row.querySelector("[data-my-edit]").id = "editLasagne"; });
  await tap(B, "#editLasagne");
  await until(B, () => document.getElementById("recipeDialog").open && document.getElementById("recipeFormTitle").textContent === "Rezept bearbeiten", "Bearbeiten geht nicht auf");
  expect((await B.page.$eval("#recipeIngredients", e => e.value)).split("\n").length === 3, "Zutaten nicht im Formular");
  await B.page.$eval("#recipeServings", e => { e.value = "8"; e.dispatchEvent(new Event("change", { bubbles: true })); });
  await tap(B, "#recipeSubmitBtn");
  await toastIs(B, /gespeichert/);
  await goTab(B, "plan");
  await tap(B, '.prow[data-i="3"] .pday');
  const a2 = await B.page.evaluate(amt);
  await tap(B, '.prow[data-i="3"] .pday');
  expect(a1 && a2 && a1 !== a2, `Menge im Plan nicht neu gerechnet (${a1} → ${a2})`);
  void ctaBefore;
});

await step(B, "Katalog: «Anpassen» macht eine eigene Kopie (z.B. andere Personenzahl)", async () => {
  await openMenu(B, 2);
  await sheetCatalog(B);
  await until(B, () => document.getElementById("catalogDialog").open, "Katalog geht nicht auf");
  await tap(B, '#catalogFilters [data-filter="all"]');
  const title = await B.page.$eval("#catalogList [data-edit]", b => b.closest(".recipe").querySelector("b").textContent);
  expect((await B.page.$eval("#catalogList [data-edit]", b => b.textContent)) === "Anpassen", "Katalog-Rezept: «Anpassen» fehlt");
  await tap(B, "#catalogList [data-edit]");
  await until(B, () => document.getElementById("recipeDialog").open && /eigene Kopie/.test(document.getElementById("recipeFormTitle").textContent), "Anpassen geht nicht auf");
  expect((await B.page.$eval("#recipeTitle", e => e.value)) === title && (await B.page.$eval("#recipeIngredients", e => e.value)).trim().length > 0, "Kopie nicht vorausgefüllt");
  await B.page.$eval("#recipeServings", e => { e.value = "2"; e.dispatchEvent(new Event("change", { bubbles: true })); });
  await tap(B, "#recipeSubmitBtn");
  await until(B, t => document.querySelector('.prow[data-i="2"] .t').textContent === t, "Kopie nicht eingeplant", title);
  const mine = await ls(B, "bringfrisch_custom_recipes");
  expect(mine.some(r => r.title === title && r.servings === 2), "Kopie mit 2 Personen nicht gespeichert");
});

await step(B, "Geteilte Rezepte: eigene gehen standardmässig an alle WGs, Rezepte einer anderen WG im Katalog («Andere WGs»)", async () => {
  // eigene Rezepte dieser WG liegen nach dem Speichern der Einstellungen im gemeinsamen Bestand
  for (let i = 0; i < 50 && !(kvJson("shared:wg1") || { recipes: [] }).recipes.length; i++) await new Promise(r => setTimeout(r, 100));
  const mine = kvJson("shared:wg1");
  expect(mine && mine.recipes.length > 0 && (kvJson("shared:index") || []).includes("wg1"), `eigene Rezepte nicht geteilt: ${JSON.stringify(mine)}`);
  // eine andere WG hat ein Rezept geteilt
  kv.set("shared:index", JSON.stringify([...(kvJson("shared:index") || []), "sonnenhof"]));
  kv.set("shared:sonnenhof", JSON.stringify({ name: "Sonnenhof", updated: 1, recipes: [{ id: "custom-9", title: "Sonnenhof-Curry", diet: "vegi", servings: 4, prep_time_min: 30, ingredients: [{ name: "Kichererbsen", amount: "400", unit: "g" }], season_months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] }] }));
  await goTab(B, "wg");
  await tap(B, "#syncNowBtn");
  await until(B, () => (JSON.parse(localStorage.getItem("bringfrisch_shared_recipes") || "[]")).some(r => r.title === "Sonnenhof-Curry"), "geteiltes Rezept nicht abgeholt");
  await goTab(B, "plan");
  await openMenu(B, 3);
  await sheetCatalog(B);
  await until(B, () => document.getElementById("catalogDialog").open, "Katalog geht nicht auf");
  await tap(B, '#catalogFilters [data-filter="shared"]');
  await until(B, () => { const r = [...document.querySelectorAll("#catalogList .recipe")]; return r.length === 1 && r[0].querySelector("b").textContent === "Sonnenhof-Curry" && /geteilt/.test(r[0].querySelector("small").textContent); }, "Filter «Andere WGs» zeigt das Rezept der anderen WG nicht");
  expect((await B.page.$eval("#catalogList [data-edit]", b => b.textContent)) === "Anpassen", "Rezept einer anderen WG: nur «Anpassen» (eigene Kopie), nicht bearbeiten");
  await tap(B, "#catalogList [data-assign]");
  await until(B, () => document.querySelector('.prow[data-i="3"] .t').textContent === "Sonnenhof-Curry", "Rezept der anderen WG nicht eingeplant");
  // neues eigenes Rezept: «Mit allen WGs teilen» ist vorgewählt
  await openMenu(B, 3);
  await sheetCatalog(B);
  await until(B, () => document.getElementById("catalogDialog").open, "Katalog geht nicht auf");
  await tap(B, '#catalogFilters [data-filter="all"]');
  await tap(B, "#newRecipeBtn");
  await until(B, () => document.getElementById("recipeDialog").open && document.getElementById("recipeShared").checked, "«Mit allen WGs teilen» nicht vorgewählt");
  await shot(B, "09b-rezept-teilen");
  await closeDialog(B, "recipeDialog");
});

await step(B, "Plan verschieben: Gericht lange drücken (hebt sich, wackelt), auf anderen Tag ziehen = tauschen, Esser bleiben; «Rückgängig»", async () => {
  await goTab(B, "plan");
  const t2 = await text(B, '.prow[data-i="2"] .t'), t4 = await text(B, '.prow[data-i="4"] .t');
  const eaters = () => B.page.$$eval("#days .prow", rows => rows.map(r => [...r.querySelectorAll(".av")].map(a => a.getAttribute("aria-pressed")).join("")).join("|"));
  const e0 = await eaters();
  const box = async sel => { const b = await (await B.page.$(sel)).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const [x1, y1] = await box('.prow[data-i="2"] .t');
  const [x2, y2] = await box('.prow[data-i="4"] .t');
  const t = B.page.touchscreen;
  await t.touchStart(x1, y1);
  await sleep(650);
  expect(await B.page.$eval('.prow[data-i="2"]', r => r.classList.contains("lift") && getComputedStyle(r).animationName === "bf-wiggle"), "Gericht hebt sich nicht / wackelt nicht");
  for (let k = 1; k <= 10; k++) { await t.touchMove(x1 + (x2 - x1) * k / 10, y1 + (y2 - y1) * k / 10); await sleep(15); }
  expect(await B.page.$eval('.prow[data-i="4"]', r => r.classList.contains("over")), "Ziel-Tag nicht markiert");
  await t.touchEnd();
  // Issue #29: nach unten ziehen ist hier kein «Herunterziehen = aktualisieren»
  expect(!(await B.page.$eval("#ptr", p => p.classList.contains("spin") || +(p.style.opacity || 0) > 0.05)), "Ziehen nach unten löst Aktualisieren aus");
  await until(B, ([a, b]) => document.querySelector('.prow[data-i="2"] .t').textContent.trim() === b && document.querySelector('.prow[data-i="4"] .t').textContent.trim() === a && !document.querySelector("#days .lift, #days .over"), "Mi ↔ Fr nicht getauscht", [t2, t4]);
  expect(!(await B.page.$eval("#msheet", m => m.classList.contains("show"))), "Menü-Blatt nach dem Ziehen offen");
  expect((await eaters()) === e0, "Esser sind mitgewandert");
  await toastIs(B, /Mi ↔ Fr getauscht/);
  await tap(B, ".toast button");
  await until(B, ([a, b]) => document.querySelector('.prow[data-i="2"] .t').textContent.trim() === a && document.querySelector('.prow[data-i="4"] .t').textContent.trim() === b, "Rückgängig stellt nicht her", [t2, t4]);
  // daneben loslassen = nichts
  await t.touchStart(x1, y1);
  await sleep(650);
  await t.touchMove(x1, 4);
  await t.touchEnd();
  await sleep(150);
  expect((await text(B, '.prow[data-i="2"] .t')) === t2, "Loslassen daneben hat etwas geändert");
  // Issue #29: aufgeklappten Tag nach links wischen = Menü wechseln
  if (!(await B.page.$eval('.prow[data-i="3"]', r => r.classList.contains("open")))) await tap(B, '.prow[data-i="3"] .pday');
  await until(B, () => document.querySelector('.prow[data-i="3"]').classList.contains("open"), "Tag 3 geht nicht auf");
  const [x3, y3] = await box('.prow[data-i="3"] .t');
  await t.touchStart(x3 + 60, y3);
  for (let k = 1; k <= 6; k++) { await t.touchMove(x3 + 60 - k * 25, y3 + 2); await sleep(15); }
  await t.touchEnd();
  await until(B, () => document.getElementById("msheet").classList.contains("show") && /^Do: Menü wechseln/.test(document.getElementById("msheetTitle").textContent), "nach links wischen öffnet «Menü wechseln» nicht");
  await tap(B, "#msheetClose");
  await until(B, () => !document.getElementById("msheet").classList.contains("show"), "✕ schliesst nicht");
});

await step(B, "Kochseite: Zutaten abhaken, Link; heute nach rechts wischen = gekocht (Zeile hängt am Finger, Feld «Gekocht»), nach links = zurück, nach links offen = Menü", async () => {
  await goTab(B, "plan");
  const today = await B.page.evaluate(() => (new Date().getDay() + 6) % 7);
  const row = `.prow[data-i="${today}"]`;
  if (!(await B.page.$eval(row, r => r.classList.contains("open")))) await tap(B, `${row} .pday`);
  await tap(B, `${row} .cook`);
  await until(B, () => document.getElementById("cookDialog").open, "Kochseite geht nicht auf");
  await tap(B, ".cook-i");
  expect((await B.page.$eval(".cook-i", b => b.getAttribute("aria-pressed"))) === "true", "Zutat nicht abgehakt");
  // Reiter wie in Paprika; ein Rezept mit Anleitung und Zeit: Schritte führen, Zeit antippen = Timer
  await tap(B, "#cookTab1");
  await until(B, () => document.getElementById("cookTab1").getAttribute("aria-selected") === "true" && document.getElementById("cookPane1").getBoundingClientRect().left < 2, "Reiter Anleitung kommt nicht");
  await tap(B, "#cookDialog [data-close]");
  const before = await B.page.evaluate(i => {
    const a = window.BF_APP, old = JSON.stringify(a.state.plan[i]);
    a.state.plan[i] = a.makeDay(a.allRecipes().find(r => /\d Min\./.test(r.instructions || "") && !r.is_leftovers), i, a.state.plan[i]);
    a.refresh();
    return old;
  }, today);
  await tap(B, `${row} .cook`);
  await until(B, () => document.getElementById("cookDialog").open, "Kochseite geht nicht auf (Rezept mit Anleitung)");
  await tap(B, "#cookTab1");
  await until(B, () => document.getElementById("cookPane1").getBoundingClientRect().left < 2, "Anleitung rastet nicht ein");
  await tap(B, "#cookGo");
  await until(B, () => /^Schritt 1 von/.test(document.getElementById("cookPill").textContent) && document.querySelector(".cook-steps li.on"), "«Kochen starten» führt nicht zum ersten Schritt");
  await settle(B);
  await tap(B, ".cook-steps [data-sec]");
  await until(B, () => /^\d+:\d\d$/.test((document.querySelector(".cook-tm b") || {}).textContent || ""), "Timer startet nicht");
  await tap(B, ".cook-tm button");
  await until(B, () => !document.querySelector(".cook-tm"), "Timer lässt sich nicht stoppen");
  await tap(B, "#cookStop");
  await until(B, () => document.getElementById("cookBar").hidden, "✕ beendet die Schritte nicht");
  await B.page.evaluate((i, old) => { const a = window.BF_APP; a.state.plan[i] = JSON.parse(old); a.refresh(); }, today, before);
  await tap(B, "#cookDialog [data-close]");
  await until(B, () => !document.getElementById("cookDialog").open, "Kochseite schliesst nicht");
  await tap(B, `${row} .pday`); // zu: heute geht es auch zugeklappt
  await settle(B);
  const y = await B.page.$eval(`${row} .t`, t => { const b = t.getBoundingClientRect(); return b.top + b.height / 2; });
  // langsam ziehen: die Zeile hängt am Finger, das Feld «Gekocht» wird ab 88 px scharf; zurückgezogen passiert nichts
  const t = B.page.touchscreen;
  // Berührungen kommen erst mit dem nächsten Bild an, darum warten statt sofort prüfen
  const pulled = (want, msg) => until(B, ([s, w]) => { const r = document.querySelector(s), f = r.querySelector(".swfield"); return !!f && [r.style.transform, f.className, f.textContent].join("|") === w; }, msg, [row, want]);
  await t.touchStart(90, y);
  for (const x of [110, 150, 200]) await t.touchMove(x, y);
  await pulled("translateX(96px)|swfield cook armed|Gekocht", "Zeile hängt nicht am Finger");
  await t.touchMove(130, y);
  await pulled("translateX(26px)|swfield cook|Gekocht", "zurückziehen löst nicht");
  await t.touchEnd();
  await until(B, s => !document.querySelector(".swfield") && !document.querySelector(s).classList.contains("cooked"), "abgebrochenes Wischen räumt nicht auf", row);
  await swipe(B, 90, y, 230, y);
  await until(B, s => document.querySelector(s).classList.contains("cooked"), "durchstreichen hakt nicht ab", row);
  // Foto nach dem Kochen: Pop-up, freiwillig, erscheint danach auf der Karte
  const popup = () => until(B, () => document.getElementById("fotoDialog").open && /Gekocht/.test(document.getElementById("fotoTitle").textContent), "Pop-up «Foto dazu?» fehlt");
  await popup();
  await tap(B, "#fotoUndo");
  await until(B, s => !document.querySelector(s).classList.contains("cooked"), "«Doch nicht gekocht» nimmt es nicht zurück", row);
  await clearToasts(B);
  await swipe(B, 90, y, 230, y);
  await popup();
  await shot(B, "kochen-foto-blatt");
  await dialogNoHScroll(B, "fotoDialog");
  // Kamera nicht erlaubt: sagen warum, Kamera-App als zweiter Weg
  await B.page.evaluate(() => { const m = navigator.mediaDevices; window.__gum = m.getUserMedia; m.getUserMedia = async () => { throw new DOMException("nein", "NotAllowedError"); }; });
  await tap(B, "#fotoBox label:has([capture])");
  await until(B, () => document.getElementById("camDialog").open && /nicht erlaubt/.test(document.getElementById("camErrText").textContent) && !!document.getElementById("camNative").offsetParent, "Hinweis bei gesperrter Kamera fehlt");
  await shot(B, "kochen-kamera-gesperrt");
  const [chooser] = await Promise.all([B.page.waitForFileChooser({ timeout: 4000 }), tap(B, "#camNative")]);
  await chooser.cancel();
  await B.page.evaluate(() => { navigator.mediaDevices.getUserMedia = window.__gum; });
  // Kamera in der App (Bild von Chromes Testkamera)
  await tap(B, "#fotoBox label:has([capture])");
  await until(B, () => !document.getElementById("camShot").disabled && document.getElementById("camVideo").videoWidth > 0, "Kamera startet nicht");
  await shot(B, "kochen-kamera");
  await tap(B, "#camShot");
  await toastIs(B, /Foto gespeichert/);
  expect(await B.page.evaluate(() => !document.getElementById("camDialog").open && !document.getElementById("camVideo").srcObject), "Kamera bleibt an");
  const cookedId = await B.page.evaluate(i => String(window.BF_APP.state.plan[i].id), today);
  await waitFor(() => kv.has("foto:" + cookedId), "Foto vom Gericht nicht auf dem WG-Server");
  expect(await B.page.evaluate(i => /data-img="foto:/.test(window.BF_APP.imgSpan(window.BF_APP.state.plan[i])), today), "eigenes Foto geht dem Bild der Rezeptseite nicht vor");
  await clearToasts(B);
  await swipe(B, 230, y, 90, y);
  await until(B, s => !document.querySelector(s).classList.contains("cooked"), "nach links nimmt es nicht zurück", row);
  expect((await text(B, "#secTitle")) === "Wochenplan", "Woche hat gewechselt");
});

await step(B, "Menü tauschen (Blatt «Tauschen mit»), Einkauf nach Gericht, Katalog nach Beliebtheit", async () => {
  await goTab(B, "plan");
  const t0 = await text(B, '.prow[data-i="0"] .t'), t1 = await text(B, '.prow[data-i="1"] .t');
  await openMenu(B, 0);
  await until(B, () => document.getElementById("msheet").classList.contains("show") && document.querySelectorAll("#mswap [data-swap]").length === 6, "«Tauschen mit» fehlt im Blatt");
  await tap(B, '#mswap [data-swap="1"]');
  await until(B, ([a, b]) => document.querySelector('.prow[data-i="0"] .t').textContent.trim() === b && document.querySelector('.prow[data-i="1"] .t').textContent.trim() === a, "Mo ↔ Di nicht getauscht", [t0, t1]);
  await toastIs(B, /getauscht/);
  await goTab(B, "shop");
  // dieses Handy hat schon alles auf Bring! gefüllt -> «Auf Bring!» zeigt die Gerichte
  await tap(B, '#tab-shop .seg [data-filter="onBring"]');
  await until(B, () => { const h = [...document.querySelectorAll("#shopList .aisle.dish h3")].map(x => x.textContent); return h.length > 1 && !h.some(x => /Obst & Gemüse|Milch & Käse|Fleisch & Fisch/.test(x)); }, "Einkauf nicht nach Gericht");
  await tap(B, '#tab-shop .seg [data-filter="toBuy"]');
  await shot(B, "09c-einkauf-nach-gericht");
  await goTab(B, "plan");
  // Beliebtheit: Stimmen der Wochenwahl dieser WG (vom WG-Server) sortieren den Katalog
  const pop = await B.page.evaluate(() => JSON.parse(localStorage.getItem("bringfrisch_popular") || "null"));
  expect(pop && Object.keys(pop.weeks || {}).length > 0, `Beliebtheit nicht vom WG-Server geholt: ${JSON.stringify(pop)}`);
  await openMenu(B, 2);
  await sheetCatalog(B);
  await until(B, () => document.getElementById("catalogDialog").open, "Katalog geht nicht auf");
  await tap(B, '#catalogFilters [data-filter="all"]');
  await until(B, () => /♥ \d/.test((document.querySelector("#catalogList .recipe .likes") || {}).textContent || "") && document.querySelector("#catalogList .recipe").querySelector(".likes"), "gewähltes Gericht steht nicht oben mit ♥");
  await closeDialog(B, "catalogDialog");
});

let inviteLink = "";
await step(B, "Mitbewohner einladen: Link erstellen (PIN nur verschlüsselt beim WG-Server), WhatsApp + Kopieren", async () => {
  await goTab(B, "wg");
  await tap(B, "#inviteBtn");
  await until(B, () => document.getElementById("inviteDialog").open && /#join=/.test(document.getElementById("inviteLink").textContent) && !document.getElementById("inviteActions").hidden, "Einladungslink wird nicht erstellt");
  inviteLink = await text(B, "#inviteLink");
  const invKeys = [...kv.keys()].filter(k => k.startsWith("inv:"));
  expect(invKeys.length === 1 && !kv.get(invKeys[0]).includes(PIN), "Einladung beim WG-Server fehlt oder enthält den PIN");
  expect(/^https:\/\/wa\.me\/\?text=/.test(await B.page.$eval("#inviteWa", a => a.href)) && decodeURIComponent(await B.page.$eval("#inviteWa", a => a.href)).includes(inviteLink), "WhatsApp-Link enthält die Einladung nicht");
  await tap(B, "#inviteCopy");
  await until(B, l => window.__clip === l, "Link nicht kopiert", inviteLink);
  await shot(B, "12-einladen");
  await closeDialog(B, "inviteDialog");
});

await step(B, "Navigation: jeder Tab, kein seitliches Scrollen; keine JS-Fehler, nichts ins Internet", async () => {
  for (const t of ["shop", "season", "wg", "plan"]) { await goTab(B, t); await noHScroll(B, t); await shot(B, `10-${t}`); }
  expect(B.errors.length === 0, B.errors.join(" | "));
  expect(B.blocked.length === 0, `ins Internet: ${B.blocked.join(", ")}`);
});
await B.context.close();

// ---------------------------------------------------------------------------------------------
// Ablauf C: Android, hell, Donnerstag – nächste Woche planen; Montag: geplante Woche wird zur laufenden
// ---------------------------------------------------------------------------------------------
const C = await phone({
  name: "C-android-donnerstag", os: "android", scheme: "light", now: "2026-11-12T12:00:00",
  preset: { bringfrisch_sync: JSON.stringify({ url: WORKER, pin: PIN }), bringfrisch_me: JSON.stringify("joshua") },
});
let cur = [];
await step(C, "Donnerstag: Kalender «KW 47» unten links, Chip «KW 47 →»", async () => {
  await until(C, () => document.getElementById("syncStatus").textContent === "Verbunden ✓", "nicht verbunden");
  await until(C, () => document.getElementById("openVoteKw").textContent === "47", "Kalender nennt nicht KW 47");
  expect(await C.page.$eval("#openVoteBtn", b => b.classList.contains("due")), "roter Punkt fehlt");
  expect((await text(C, "#weekChip")) === "KW 47 →", `Chip ${await text(C, "#weekChip")}`);
  cur = await titles(C);
  await shot(C, "01-donnerstag");
});

await step(C, "Chip → nächste Woche: 7 Tage «noch offen», nichts einzukaufen", async () => {
  await tap(C, "#weekChip");
  await until(C, () => document.getElementById("secTitle").textContent === "Nächste Woche" && document.querySelectorAll("#days .prow.unplanned").length === 7, "nächste Woche nicht offen");
  expect((await text(C, "#weekLabel")) === "KW 47 · nächste Woche" && (await text(C, "#weekChip")) === "← KW 46", "Beschriftung");
  expect((await titles(C)).every(t => t === "noch offen"), "Titel nicht «noch offen»");
  expect((await count(C, "#shopList [data-shop]")) === 0, "offene Woche kauft etwas ein");
  await tap(C, '.prow[data-i="0"] .pday');
  await until(C, () => /Noch kein Menü/.test(document.querySelector('.prow[data-i="0"] .ing').textContent), "Hinweis im offenen Tag fehlt");
  await tap(C, '.prow[data-i="0"] .pday');
  await shot(C, "02-naechste-woche");
  await noHScroll(C, "nächste Woche");
});

await step(C, "Offenen Tag planen: Gericht wählen, Plan der KW 47 beim WG-Server, Kalender nur für geplante Tage", async () => {
  await openMenu(C, 0);
  await until(C, () => document.getElementById("msheet").classList.contains("show"), "Blatt geht nicht auf");
  const pid = await C.page.$eval("#mlist .mcard[data-id]", e => e.dataset.id);
  await tap(C, "#mlist .mcard[data-id]");
  // über die Id: ein Grundrezept heisst im Plan «… mit Lauch» (Add-on Saison)
  await until(C, pid => String(window.BF_APP.state.plan[0].id) === pid && !document.querySelector('.prow[data-i="0"]').classList.contains("unplanned"), "Tag nicht geplant", pid);
  const t = await text(C, '.prow[data-i="0"] .t');
  await until(C, () => window.BF_APP.state.shopping.length > 0, "Einkauf zählt den geplanten Tag nicht");
  await waitPushed(C);
  const doc = kvJson("plan:2026-W47");
  expect(doc && doc.plan[0].title === t && doc.plan.slice(1).every(d => d.empty), "KW 47 nicht beim Server");
  expect(kvJson("plan").plan.map(d => d.title).join() === cur.join(), "laufende Woche verändert");
  const ics = await (await worker.fetch(new Request(`${WORKER}/cal/cal-test.ics`), env)).text();
  expect(ics.includes(":20261116T") && !ics.includes(":20261117T"), "Kalender: offene Tage drin oder Montag fehlt");
});

await step(C, "Chip zurück, dann seitlich wischen: nächste Woche und zurück", async () => {
  await tap(C, "#weekChip");
  await until(C, c => document.getElementById("secTitle").textContent === "Wochenplan" && [...document.querySelectorAll("#days .t")].map(e => e.textContent).join() === c, "nicht zurück zur laufenden Woche", cur.join());
  const y = await C.page.$eval('.prow[data-i="3"]', r => { const b = r.getBoundingClientRect(); return b.top + b.height / 2; });
  await settle(C);
  await swipe(C, 340, y, 60, y);
  await until(C, () => document.getElementById("secTitle").textContent === "Nächste Woche", "Wischen nach links wechselt nicht");
  await settle(C);
  await swipe(C, 60, y, 340, y);
  await until(C, () => document.getElementById("secTitle").textContent === "Wochenplan", "Wischen nach rechts wechselt nicht");
  // auch neben den Tagen (Issue #90): über die Überschrift wischen
  await settle(C);
  const hy = await C.page.$eval("#secTitle", t => { const b = t.getBoundingClientRect(); return b.top + b.height / 2; });
  await swipe(C, 340, hy, 60, hy);
  await until(C, () => document.getElementById("secTitle").textContent === "Nächste Woche", "Wischen neben den Tagen wechselt nicht");
  await settle(C);
  await swipe(C, 60, hy, 340, hy);
  await until(C, () => document.getElementById("secTitle").textContent === "Wochenplan", "Zurückwischen neben den Tagen wechselt nicht");
});

let w47 = [];
await step(C, "Wochenwahl-Knopf unten links: Wochenwahl für KW 47, 1 Stimme, übernehmen → alle Tage geplant", async () => {
  await tap(C, "#openVoteBtn");
  await until(C, () => document.getElementById("voteDialog").open && document.querySelectorAll("#voteGrid .vcard").length === 14, "Wochenwahl geht nicht auf");
  expect((await text(C, "#voteSubtitle")).startsWith("KW 47 (nächste Woche)"), await text(C, "#voteSubtitle"));
  expect((await text(C, "#secTitle")) === "Nächste Woche", "Ansicht nicht auf nächster Woche");
  await likeCard(C, 4);
  await clearToasts(C);
  await tap(C, "#voteApplyBtn");
  await toastIs(C, /Plan übernommen \(6 ohne Stimme aufgefüllt\)/);
  expect((await count(C, "#days .prow.unplanned")) === 0, "noch offene Tage");
  expect(!(await C.page.$eval("#openVoteBtn", b => b.classList.contains("due"))), "roter Punkt noch da");
  w47 = await titles(C);
  await waitPushed(C);
  expect(kvJson("plan:2026-W47").plan.map(d => d.title).join() === w47.join(), "KW 47 nicht beim Server");
  await shot(C, "03-kw47-geplant");
  expect(C.errors.length === 0, C.errors.join(" | "));
});
await C.page.close();

const C2 = await phone({ name: "C2-android-montag", os: "android", scheme: "light", now: "2026-11-16T12:00:00", context: C.context });
await step(C2, "Montag: die geplante KW 47 ist jetzt die laufende Woche", async () => {
  expect((await text(C2, "#weekLabel")) === "KW 47 · November", await text(C2, "#weekLabel"));
  expect((await titles(C2)).join() === w47.join(), "Plan der KW 47 nicht übernommen");
  expect(await C2.page.$eval("#weekChip", c => c.hidden), "Chip am Montag sichtbar");
  await sleep(900);
  expect(await C2.page.$eval("#openVoteBtn", b => !b.hidden && !b.classList.contains("due")), "Kalender unten links fehlt oder hat Punkt, obwohl schon übernommen");
  await shot(C2, "01-montag");
  expect(C2.errors.length === 0 && C2.blocked.length === 0, [...C2.errors, ...C2.blocked].join(" | "));
});

// Neue Woche ohne Plan (Issue #96), ohne WG: offene Tage, «Letzte Woche übernehmen», Rückgängig
const W = await phone({ name: "W-iphone-leere-woche", os: "ios", scheme: "light", now: "2026-11-16T12:00:00", preset: {
  bringfrisch_plan_week: JSON.stringify("2026-W46"),
  bringfrisch_current_plan: JSON.stringify(w47.map(title => ({ id: null, title, ingredients: [{ name: "Lauch", amount: 1, unit: "Stk" }] }))),
} });
await step(W, "Montag ohne Plan: alle Tage offen, «Letzte Woche übernehmen» holt die Gerichte, Rückgängig", async () => {
  expect((await titles(W)).every(t => t === "noch offen"), (await titles(W)).join());
  expect(await W.page.$eval("#openWeek", e => !e.hidden), "Knöpfe der offenen Woche fehlen");
  await shot(W, "01-leere-woche");
  await tap(W, "#openWeekLast");
  expect((await titles(W)).join() === w47.join() && await W.page.$eval("#openWeek", e => e.hidden), "letzte Woche nicht übernommen");
  await tap(W, ".toast button");
  expect((await titles(W)).every(t => t === "noch offen"), "Rückgängig wirkt nicht");
  await tap(W, "#openWeekVote");
  await until(W, () => document.getElementById("voteDialog").open, "Wochenwahl öffnet nicht");
  expect(W.errors.length === 0, W.errors.join(" | "));
});
await W.page.close();

// ---------------------------------------------------------------------------------------------
// Ablauf D: iPhone, dunkel, ganz neues Handy – Willkommen (WG-Name + PIN), «Wer bist du?», Rechtliches
// ---------------------------------------------------------------------------------------------
const D = await phone({ name: "D-iphone-erster-start", os: "ios", scheme: "dark", now: "2026-11-10T12:00:00", preset: { bringfrisch_welcome: "false" } });
await step(D, "Erster Start: WG-Name + PIN, falscher PIN zeigt Fehler, dann «Wer bist du?» antippen", async () => {
  await until(D, () => document.getElementById("welcomeDialog").open && !document.getElementById("welcomeJoin").hidden, "Willkommen fehlt");
  expect((await count(D, "#welcomeJoin .legal a")) === 3, "Links Nutzungsbedingungen/Datenschutz/Cookies fehlen");
  await shot(D, "01-willkommen");
  D.allow.push(/status of 401/);
  await typeInto(D, "#welcomeWg", "WG1");
  await typeInto(D, "#welcomePin", "0000");
  await tap(D, '#welcomeJoin button[type="submit"]');
  await until(D, () => /Falscher/.test(document.getElementById("welcomeStatus").textContent), "Fehler bei falschem PIN fehlt");
  D.allow.pop();
  await typeInto(D, "#welcomePin", PIN);
  await tap(D, '#welcomeJoin button[type="submit"]');
  await until(D, () => !document.getElementById("welcomeWho").hidden && document.querySelectorAll("#welcomeMembers [data-me]").length > 1, "«Wer bist du?» fehlt");
  expect(await D.page.$$eval("#welcomeMembers .wtile", t => t.length > 2 && t.every(x => x.querySelector(".mav")) && t[t.length - 1].id === "welcomeNewBtn"), "Kacheln mit Kreis + «Ich bin neu» fehlen");
  await shot(D, "02-wer-bist-du");
  const id = await D.page.$$eval("#welcomeMembers [data-me]", b => b[b.length - 1].dataset.me);
  await tap(D, `#welcomeMembers [data-me="${id}"]`);
  // WG hat schon eine Liste: kein «Bring! verbinden», direkt «Hoi …» mit «Bring! ist verbunden ✓»
  await until(D, () => !document.getElementById("welcomeDone").hidden && /Bring! ist verbunden ✓/.test(document.getElementById("welcomeDoneOk").textContent), "Schritt «Hoi …» mit Bring! verbunden fehlt");
  expect(await D.page.$$eval("#welcomeDots i.on", d => d.length) === 3, "Fortschritt: 3 Punkte");
  await shot(D, "02b-erste-woche");
  await tap(D, "#welcomeDoneBtn");
  await until(D, () => !document.getElementById("welcomeDialog").open, "Willkommen bleibt offen");
  expect(await D.page.evaluate(() => JSON.parse(localStorage.getItem("bringfrisch_me"))) === id, "«Ich bin» nicht gespeichert");
  expect(await D.page.evaluate(() => JSON.parse(localStorage.getItem("bringfrisch_sync")).wg === "WG1" && !!JSON.parse(localStorage.getItem("bringfrisch_terms")).at), "WG-Name/Zustimmung nicht gemerkt");
  await until(D, () => document.getElementById("syncStatus").textContent === "Verbunden ✓", "nicht verbunden");
});
await step(D, "Du bist: eigener Kreis umrandet; Zeit pro Tag ändern gilt für alle (mit Name); Kalender nur meine Abende", async () => {
  // «Zum Plan»: kein Pop-up, der Kalender unten links ist fällig
  await sleep(600);
  expect(await D.page.evaluate(() => document.getElementById("openVoteBtn").classList.contains("due")), "nach «Zum Plan»: Wochenwahl-Knopf ohne Punkt");
  const me = await D.page.evaluate(() => JSON.parse(localStorage.getItem("bringfrisch_me")));
  expect((await count(D, '.prow[data-i="0"] .av.me')) === 1 && (await D.page.$eval('.prow[data-i="0"] .av.me', b => b.dataset.member)) === me, "eigener Kreis nicht umrandet");
  await tap(D, '.prow[data-i="0"] .pday');
  await until(D, () => document.querySelector('.prow[data-i="0"]').classList.contains("open"), "Tag geht nicht auf");
  await clearToasts(D);
  await pickNative(D, '.prow[data-i="0"] [data-time]', "20:15");
  await toastIs(D, /Montag: Znacht um 20:15 – gilt für alle/);
  const myName = await D.page.evaluate(id => JSON.parse(localStorage.getItem("bringfrisch_members")).find(m => m.id === id).name, me);
  expect((await text(D, '.prow[data-i="0"] .meta .by')) === `🕖 20:15 (${myName})`, "Zeit mit Name fehlt in der Zeile");
  await waitPushed(D);
  expect(kvJson("plan").plan[0].time === "20:15" && kvJson("plan").plan[0].time_by === myName, "Zeit nicht beim WG-Server");
  await shot(D, "03-zeit-pro-tag");
  await goTab(D, "wg");
  expect((await D.page.$eval("#meSelect", s => s.value)) === me, "«Du bist» zeigt nicht mich");
  // wie ein Android-Handy: Abo über Google Kalender
  await D.page.evaluate(() => { window.__opened = ""; Object.defineProperty(navigator, "userAgent", { configurable: true, get: () => "Mozilla/5.0 (Linux; Android 15; Pixel 8)" }); });
  await D.page.$eval("#setMore", d => { d.hidden = false; });
  await clearToasts(D);
  await tap(D, "#calendarBtn");
  await until(D, () => /calendar\.google\.com\/calendar\/r\?cid=webcal/.test(window.__opened), "Google Kalender öffnet nicht");
  const opened = decodeURIComponent(await D.page.evaluate(() => window.__opened));
  expect(opened.includes(`/cal/cal-test.ics?me=${me}`), `Abo nicht persönlich: ${opened}`);
  await shot(D, "04-kalender");
});
await step(D, "Einstellungen: kleine Links, Datenschutz öffnet die Seite Rechtliches", async () => {
  await tap(D, '[data-tab="wg"]');
  expect((await count(D, "#legalLinks a")) === 3, "Links in den Einstellungen fehlen");
  await D.page.$eval("#legalLinks", e => e.scrollIntoView());
  await Promise.all([D.page.waitForNavigation({ waitUntil: "load" }), tap(D, '#legalLinks a[href$="#datenschutz"]')]);
  expect(/Rechtliches/.test(await text(D, "h1")) && /keine Cookies/i.test(await text(D, "#cookies + p")), "Seite Rechtliches falsch");
  await shot(D, "05-rechtliches");
  expect(D.errors.length === 0, D.errors.join(" | "));
});
await D.context.close();

// ---------------------------------------------------------------------------------------------
// Ablauf E: Android, ganz neues Handy, öffnet den Einladungslink aus WhatsApp – kein WG-Name, kein PIN
// ---------------------------------------------------------------------------------------------
if (inviteLink) {
  const E = await phone({ name: "E-android-einladung", os: "android", scheme: "light", now: "2026-11-10T12:00:00", preset: { bringfrisch_welcome: "false" }, url: inviteLink.replace(/^https?:\/\/[^/]+\//, BASE) });
  await step(E, "Einladungslink öffnen: direkt «Wer bist du?» (Kacheln), Namen antippen, «Hoi …», verbunden; Link aus der Adresszeile weg", async () => {
    await until(E, () => document.getElementById("welcomeDialog").open && !document.getElementById("welcomeWho").hidden && document.querySelectorAll("#welcomeMembers [data-me]").length > 1, "Link führt nicht direkt zu «Wer bist du?»", null, 10000);
    expect(!(await E.page.evaluate(() => location.hash)), "#join bleibt in der Adresszeile");
    await shot(E, "01-einladung-wer-bist-du");
    await tap(E, "#welcomeMembers [data-me]");
    await until(E, () => !document.getElementById("welcomeDone").hidden, "Schritt «Hoi …» fehlt");
    await tap(E, "#welcomeDoneBtn");
    await until(E, () => !document.getElementById("welcomeDialog").open, "Willkommen bleibt offen");
    const sync = await E.page.evaluate(() => JSON.parse(localStorage.getItem("bringfrisch_sync")));
    expect(sync && sync.pin === PIN && !!(await E.page.evaluate(() => localStorage.getItem("bringfrisch_terms"))), "nicht verbunden oder Zustimmung fehlt");
    await until(E, () => document.getElementById("syncStatus").textContent === "Verbunden ✓", "nicht verbunden");
    expect(E.errors.length === 0, E.errors.join(" | "));
  });
  await E.context.close();
}

// ---------------------------------------------------------------------------------------------
// Neue WG gründen: eigene Seite mit eigenem Link (neue-wg.html), danach mit dem Einladungslink in die neue WG
// ---------------------------------------------------------------------------------------------
const N = await phone({ name: "D-neue-wg", os: "ios", scheme: "light", now: "2026-11-10T12:00:00", preset: { bringfrisch_welcome: "false" } });
await step(N, "Seite «Neue WG gründen»: falscher Freigabe-PIN, dann anlegen, Einladungslink öffnet die neue WG", async () => {
  await N.page.goto(BASE + "neue-wg.html", { waitUntil: "load" });
  await shot(N, "01-formular");
  await typeInto(N, "#name", "Neuhof");
  await typeInto(N, "#pin", "4711");
  await typeInto(N, "#ok", "0000");
  N.allow.push(/status of 401/);
  await tap(N, "#create");
  await until(N, () => /stimmt nicht/.test(document.getElementById("status").textContent), "Fehler bei falschem Freigabe-PIN fehlt");
  N.allow.pop();
  await typeInto(N, "#ok", PIN);
  await tap(N, "#create");
  await until(N, () => !document.getElementById("done").hidden && /«Neuhof» ist angelegt/.test(document.getElementById("doneTitle").textContent), "WG nicht angelegt").catch(async e => { throw new Error(`${e.message}: «${await text(N, "#status")}» (Knopf: ${await text(N, "#create")})`); });
  expect(kvJson("wgs:neuhof").name === "Neuhof" && !kv.get("wgs:neuhof").includes("4711"), "WG nicht (nur mit Hash) gespeichert");
  await shot(N, "02-angelegt");
  const link = await text(N, "#link");
  expect(/#join=neuhof\.[\w-]{16}$/.test(link), `Einladungslink falsch: ${link}`);
  await Promise.all([N.page.waitForNavigation({ waitUntil: "load" }), tap(N, "#open")]);
  await until(N, () => document.getElementById("welcomeDialog").open && !document.getElementById("welcomeWho").hidden, "Link führt nicht zu «Wer bist du?»", null, 10000);
  expect(N.errors.length === 0, N.errors.join(" | "));
});
await N.context.close();

await browser.close();
server.close();
if (CORE) console.log(`\nNur Kernabläufe (--core): ${skipped} weitere Schritte laufen vor dem Release`);
console.log(fails ? `\n${fails} FEHLER` : "\nALLES OK");
process.exit(fails ? 1 : 0);
