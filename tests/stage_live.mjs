// Live-Test gegen den TEST-Server (bringfrisch-test: Test-Seite und Test-Server in einem Worker) und das echte Bring! – nur die Liste «Home-test» des Bots.
// Die WG-Liste wird nie berührt: der Test-Server kann gar nicht in eine andere Liste schreiben (ONLY_LIST_NAME).
//
//   Lokal (fragt den Test-PIN verdeckt):  powershell -ExecutionPolicy Bypass -File tests\stage_live.ps1
//   GitHub Actions:                        Secret STAGE_PIN, siehe .github/workflows/stage.yml
//
// Ablauf: Server erreichbar -> nur «Home-test» sichtbar -> Artikel setzen/ändern/wegnehmen
//         -> Test-App (dist-stage) in jsdom: verbinden, «Bring! füllen», alles auf «Home-test»
//         -> von Hand in Bring! abgehakt = «Gekauft», eingetragen = «Sonst noch auf Bring!» -> aufräumen.
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
const require = createRequire(import.meta.url);
const { JSDOM, VirtualConsole } = require("jsdom");
const { fixWindow } = require("./determinism.js");
const { appHtml } = require("./app_html.js");

const here = path.dirname(fileURLToPath(import.meta.url));
const SERVER = process.env.STAGE_URL || "https://bringfrisch-test.bringfrisch-worker.workers.dev";
const ORIGIN = "https://bringfrisch-test.bringfrisch-worker.workers.dev";
const PIN = process.env.STAGE_PIN || "";
const LISTS = ["Home-test", "Home"]; // «Home» = alter Name, bis die Liste in Bring! umbenannt ist
let LIST = LISTS[0];
const RUN = process.env.GITHUB_RUN_ID || String(Date.now()).slice(-6);

let fails = 0;
const check = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) fails++; return c; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (cond, ms) => { const t0 = Date.now(); while (!cond() && Date.now() - t0 < ms) await wait(200); return cond(); };
const finish = () => { console.log(fails ? `\n${fails} FEHLER` : "\nALLES OK"); process.exit(fails ? 1 : 0); };

if (!PIN) { console.log("FAIL  kein Test-PIN (Umgebungsvariable STAGE_PIN)"); process.exit(1); }

const api = async (p, init = {}) => {
  const r = await fetch(SERVER + p, { ...init, headers: { Origin: ORIGIN, "X-WG-PIN": PIN, "Content-Type": "application/json" }, body: init.body ? JSON.stringify(init.body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${p}: ${d.error || "HTTP " + r.status}`);
  return d;
};
const removeMine = async () => {
  const mine = (await api("/bring/list")).mine;
  for (let i = 0; i < mine.length; i += 40) await api("/bring/remove", { method: "POST", body: { names: mine.slice(i, i + 40) } });
  return mine.length;
};

const person = body => api("/bring/person", { method: "POST", body }); // wie jemand in der Bring!-App
const FOREIGN = `Obsonare Von Hand ${RUN}`, WEEK = "2026-W46"; // Woche der festen Test-Uhr (determinism.js)
let ticked = "";
// Gekauftes der Test-Woche wieder freigeben, sonst fehlt es dem nächsten Lauf unter «Kaufen»
const unbuyAll = async () => {
  const rows = Object.values((await api("/bring/list")).bought[WEEK] || {}).flat();
  for (const r of rows) await api("/bring/unbuy", { method: "POST", body: { week: WEEK, name: r.name, unit: r.unit } });
};

console.log(`Test-Server: ${SERVER}\nBring!-Liste: ${LIST}\n`);

// 1. Server + Sicherheitsnetz: es darf nur «Home-test» geben, sonst sofort abbrechen (nichts schreiben)
check((await (await fetch(SERVER + "/health")).json()).ok === true, "Test-Server erreichbar");
const { lists, active } = await api("/bring/lists");
if (lists.length === 1) LIST = lists[0].name;
if (!check(lists.length === 1 && LISTS.some(n => n.toLowerCase().replace(/[^a-z0-9]/g, "") === lists[0].name.toLowerCase().replace(/[^a-z0-9]/g, "")) && lists[0].uuid === active, `Test-Server schreibt nur in «${LIST}» (sieht: ${lists.map(l => l.name).join(", ")})`)) finish();
const cors = await fetch(SERVER + "/health", { headers: { Origin: ORIGIN } });
check(cors.headers.get("access-control-allow-origin") === ORIGIN, "CORS erlaubt die Test-Seite");

// «Holen» (Rezept-Link importieren) vom Server aus: manche Seiten sperren Cloudflare – hier sieht man, welche
const RECIPE_LINKS = [
  "https://www.swissmilk.ch/de/rezepte-kochideen/rezepte/SM2019_CHDO_14/auberginenrollen-mit-quinoa-frischkaese-fuellung/",
  "https://fooby.ch/de/rezepte/14040/blaue-kartoffel-pizza",
  "https://www.bettybossi.ch/de/rezepte/rezept/cervelats-deluxe-10002191/",
  "https://migusto.migros.ch/de/rezepte/eintopf-mit-fleisch-und-getrockneten-fruechten/22761",
  "https://www.chefkoch.de/rezepte/1167771223127808/Kartoffelgratin.html",
];
let recipeOk = 0;
for (const u of RECIPE_LINKS) {
  try { const r = await api(`/recipe?url=${encodeURIComponent(u)}`); recipeOk++; console.log(`INFO  Holen ${new URL(u).hostname}: ${r.title} (${(r.ingredients || []).length} Zutaten)`); }
  catch (e) { console.log(`INFO  Holen ${new URL(u).hostname}: ✗ ${e.message}`); }
}
check(recipeOk > 0, `«Holen» klappt vom Server aus (${recipeOk}/${RECIPE_LINKS.length} Seiten)`);
const shared = await api("/recipes/shared").catch(() => ({ recipes: [] }));
console.log(`INFO  Rezepte anderer WGs in der Test-App: ${shared.recipes.length}`);

// Reste eines früheren Laufs wegräumen (nur was der Bot selbst gesetzt hat)
await unbuyAll();
const strays = (await api("/bring/list")).items.filter(n => n.startsWith("Obsonare Von Hand "));
if (strays.length) await person({ remove: strays });
const old = await removeMine();
if (old) console.log(`(aufgeräumt: ${old} Artikel aus einem früheren Lauf)`);

try {
  // 2. Bring! direkt über den Server: setzen, Menge ändern, wegnehmen
  const A = `Obsonare Test A ${RUN}`, B = `Obsonare Test B ${RUN}`;
  const s1 = await api("/bring/sync", { method: "POST", body: { items: [{ name: A, spec: "1 Stk" }, { name: B, spec: "200 g" }] } });
  check(s1.ok && s1.pushed === 2, "2 Test-Artikel an Bring! gesendet");
  check(s1.mode === "batch", `Bring! nimmt die Batch-Schnittstelle an (Modus «${s1.mode}»; «single» = Rückfall, Batch abgelehnt)`);
  let l = await api("/bring/list");
  for (let i = 0; i < 5 && !(l.items.includes(A) && l.items.includes(B) && l.mine.includes(A)); i++) { await wait(1500); l = await api("/bring/list"); } // Bring! liest kurz nach dem Schreiben manchmal noch alt
  check(l.items.includes(A) && l.items.includes(B) && l.mine.includes(A), `beide stehen auf «${LIST}» und gehören dem Bot`);
  const s2 = await api("/bring/sync", { method: "POST", body: { items: [{ name: A, spec: "3 Stk" }] } });
  // nur zur Info: Bring! liefert kurz nach dem Schreiben manchmal noch den alten Stand, dann schickt der Server einzeln nach («mixed»)
  console.log(`INFO  Menge ändern: Modus «${s2.mode}» («batch» = Batch hat gewirkt, «mixed» = beim Nachsehen noch alt, einzeln nachgeschickt)`);
  l = await api("/bring/list");
  check((l.details.find(d => d.name === A) || {}).spec === "3 Stk", "Menge auf Bring! geändert (1 Stk -> 3 Stk)");
  const rm = await api("/bring/remove", { method: "POST", body: { names: [A, B] } });
  l = await api("/bring/list");
  check(rm.removed === 2 && !l.items.includes(A) && !l.items.includes(B), "beide wieder weg");

  // 2b. Live-Beweis Batch: mehr als 45 Artikel in einem Durchgang (Einzelversand schafft höchstens 45)
  const BIG = Array.from({ length: 60 }, (_, i) => ({ name: `Obsonare Batch ${RUN} ${String(i + 1).padStart(2, "0")}`, spec: `${i + 1} Stk` }));
  const s3 = await api("/bring/sync", { method: "POST", body: { items: BIG } });
  l = await api("/bring/list");
  const onList = BIG.filter(it => l.items.includes(it.name)).length;
  check(s3.ok && s3.pushed === BIG.length && onList === BIG.length, `Batch: ${BIG.length} Artikel in einem Durchgang gesetzt (gesendet ${s3.pushed}, auf der Liste ${onList}, Modus «${s3.mode}»)`);
  check(s3.mode !== "single", `Batch: Bring! nimmt Sammelaufruf mit über 45 Artikeln an (Modus «${s3.mode}»)`);
  // Mengen im Batch ändern: «batch» = wirkt allein, «mixed» = beim Nachsehen noch alt, einzeln nachgeschickt (kein Fehler, nur Info)
  const CH = BIG.slice(0, 10).map(it => ({ name: it.name, spec: `${parseInt(it.spec, 10) + 100} Stk` }));
  const s4 = await api("/bring/sync", { method: "POST", body: { items: CH } });
  l = await api("/bring/list");
  const changed = CH.filter(it => (l.details.find(d => d.name === it.name) || {}).spec === it.spec).length;
  console.log(`INFO  Batch-Mengen: ${s4.mode === "batch" ? "wirkt allein" : s4.mode === "mixed" ? "braucht Nachschicken" : "Batch abgelehnt (Einzelversand)"} (Modus «${s4.mode}»)`);
  check(s4.ok && changed === CH.length, `Batch: Menge von ${CH.length} Artikeln geändert, Endergebnis stimmt (${changed}/${CH.length})`);
  // Wegnehmen: Bring! liest nach dem Schreiben manchmal noch alt; dann nimmt der Server einzeln (höchstens 45 pro Aufruf) und der Rest geht beim nächsten Aufruf weg
  const bigNames = BIG.map(it => it.name);
  const rm2 = await api("/bring/remove", { method: "POST", body: { names: bigNames } });
  console.log(`INFO  Batch-Wegnehmen: im ersten Aufruf ${rm2.removed} von ${BIG.length} entfernt`);
  let rmTotal = rm2.removed;
  for (let i = 0; i < 3 && rmTotal < BIG.length; i++) {
    await wait(2000);
    const r = await api("/bring/remove", { method: "POST", body: { names: bigNames } });
    rmTotal += r.removed;
  }
  l = await api("/bring/list");
  check(!BIG.some(it => l.items.includes(it.name)), `Batch: ${BIG.length} Artikel wieder weg (entfernt ${rmTotal}, noch drauf ${BIG.filter(it => l.items.includes(it.name)).length})`);

  // 3. Die Test-App wie auf dem Handy: verbinden und «Bring! füllen»
  const b = spawnSync(process.execPath, [path.join(here, "..", "tools", "build_stage.mjs")], { encoding: "utf8" });
  if (!check(b.status === 0, "Test-App gebaut (dist-stage)")) { console.log(b.stderr); finish(); }
  const dist = path.join(here, "..", "dist-stage");
  const html = appHtml(dist); // alle <script src> eingebettet (app_html.js)
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", e => errors.push(e.message));
  const dom = new JSDOM(html, {
    url: ORIGIN + "/", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
      w.HTMLDialogElement.prototype.close = function () { if (this.open) { this.open = false; this.dispatchEvent(new w.Event("close")); } };
      w.navigator.clipboard = { writeText: async () => {} };
      fixWindow(w, { realNow: true });
      w.localStorage.setItem("bringfrisch_sync", JSON.stringify({ url: SERVER, pin: PIN }));
      w.localStorage.setItem("bringfrisch_me", JSON.stringify("joshua"));
      w.localStorage.setItem("bringfrisch_wahl_2026-W46", "true");
      w.fetch = (u, init = {}) => fetch(u, { ...init, headers: { ...(init.headers || {}), Origin: ORIGIN } }); // echtes Netz
    },
  });
  const W = dom.window, $ = id => W.document.getElementById(id);
  check(await waitFor(() => $("syncStatus").textContent.startsWith("Verbunden"), 20000), `Test-App verbunden («${$("syncStatus").textContent}»)`);
  check(await waitFor(() => $("bringListName").textContent === LIST, 20000), `Einstellungen zeigen «${LIST}»`);
  const n = W.BF_APP.toBuyItems().length;
  check(n > 0, `Plan braucht ${n} Artikel`);
  W.BF_APP.openCompare();
  $("compareSendBtn").click();
  check(await waitFor(() => !$("compareDialog").open, 90000), "«Auf Bring!» gesendet");
  l = await api("/bring/list");
  check(l.mine.length > 0 && l.mine.length <= n, `${l.mine.length} Artikel auf «${LIST}», z.B. ${l.details.slice(0, 4).map(d => `${d.name} [${d.spec}]`).join(", ")}`);
  check(l.details.every(d => !/\d\.\d{3}/.test(d.spec)), "Mengen sauber formatiert");

  // 3b. Einkaufen in der Bring!-App: abhaken = «Gekauft», direkt eintragen = «Sonst noch auf Bring!»
  const shop = () => $("shopList"), tab = f => W.document.querySelector(`[data-filter="${f}"]`).click();
  const row = W.BF_APP.state.shopping.find(it => !it.isStaple && it.isOnBring && l.mineDetails.some(m => m.rows && m.rows.length === 1 && m.rows[0].name === it.name));
  if (check(!!row, `ein gesendeter Artikel zum Abhaken: ${row ? row.name : "keiner"}`)) {
    await wait(62000); // so lange nach dem Senden gilt ein Artikel nie als gekauft (JUST_SENT_MS)
    ticked = l.mineDetails.find(m => m.rows && m.rows.length === 1 && m.rows[0].name === row.name).name;
    await person({ tick: [ticked], add: [{ name: FOREIGN, spec: "2 Stk" }] });
    l = await api("/bring/list");
    for (let i = 0; i < 8 && (l.items.includes(ticked) || !l.items.includes(FOREIGN)); i++) { await wait(1500); l = await api("/bring/list"); }
    check(!l.items.includes(ticked) && l.items.includes(FOREIGN), `in Bring! abgehakt: «${ticked}», eingetragen: «${FOREIGN}»`);
    check(!l.mine.includes(FOREIGN), "der von Hand eingetragene Artikel gehört nicht dem Bot");
    W.document.querySelector('.bnav [data-tab="shop"]').click(); // Einkauf öffnen lädt den Stand von Bring!
    tab("onBring");
    check(await waitFor(() => !!shop().querySelector(`[data-other="${FOREIGN}"]`), 20000) && /Sonst noch auf Bring!/.test(shop().textContent), "App: von Hand Eingetragenes steht unter «Sonst noch auf Bring!»");
    tab("toBuy");
    const bought = () => [...shop().querySelectorAll("[data-unbuy]")].some(b => b.dataset.unbuy === row.name);
    check(await waitFor(bought, 5000) && !W.BF_APP.toBuyItems().some(it => it.name === row.name && it.unit === row.unit), `App: abgehakt = «${row.name}» steht unter «Gekauft», nicht mehr unter «Kaufen»`);
    const rm3 = await api("/bring/remove", { method: "POST", body: { names: [FOREIGN] } });
    check(rm3.notMine.includes(FOREIGN) && (await api("/bring/list")).items.includes(FOREIGN), "der Bot nimmt von Hand Eingetragenes nicht weg");
  }
  check(errors.length === 0, `keine JS-Fehler ${errors.slice(0, 3).join(" | ")}`);
  W.close();
} catch (e) {
  check(false, `Abbruch: ${e.message}`);
} finally {
  // 4. Aufräumen: alles, was der Bot gesetzt hat, wieder weg
  try {
    const n = await removeMine();
    const left = (await api("/bring/list")).mine.length;
    await unbuyAll();
    await person({ remove: [FOREIGN, ...(ticked ? [ticked] : [])] });
    check(left === 0, `aufgeräumt: ${n} Artikel von «${LIST}» entfernt`);
  } catch (e) { check(false, `Aufräumen: ${e.message}`); }
}
finish();
