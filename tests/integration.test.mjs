// Integrationstest: zwei Handys (jsdom) + Worker (in-process) + simuliertes Bring!.
import { createRequire } from "module";
import fs from "fs";
import path from "path";
const require = createRequire(import.meta.url);
const { JSDOM, VirtualConsole } = require("jsdom");
const { fixWindow, STANDARD_NOW } = require("./determinism.js");
const { appHtml } = require("./app_html.js");

const root = process.argv[2] || path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", "static");
const workerMod = await import("file:///" + path.join(root, "..", "worker", "src", "index.js").replace(/\\/g, "/"));
const worker = workerMod.default;

let fails = 0;
const check = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (cond, ms) => { const t0 = Date.now(); while (!cond() && Date.now() - t0 < ms) await wait(50); };

// KV + Bring!-Attrappe
const store = new Map();
const env = {
  WG_PIN: "4711", CAL_TOKEN: "cal-xyz", BRING_EMAIL: "bot@x.ch", BRING_PASSWORD: "pw",
  WG: {
    async get(k, t) { const v = store.get(k); return v == null ? null : t === "json" ? JSON.parse(v) : v; },
    async put(k, v) { store.set(k, v); },
    async delete(k) { store.delete(k); },
    async list({ prefix }) { return { keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })) }; },
  },
};
const bringList = [];
let frozen = null;           // Bring! liest noch den alten Stand (kommt kurz nach dem Schreiben vor)
const refuse = new Set();    // diese Artikel nimmt Bring! nicht an
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  if (url.endsWith("/bringauth")) return Response.json({ uuid: "u", access_token: "t", bringListUUID: "L" });
  if (url.endsWith("/bringusers/u/lists")) return Response.json({ lists: [{ listUuid: "L", name: "WG" }] });
  if (url.endsWith("/bringlists/L/items") && init.method === "PUT") { // Batch (ein Aufruf für viele Änderungen)
    for (const c of JSON.parse(init.body).changes) {
      if (refuse.has(c.itemId)) continue;
      const i = bringList.findIndex(x => x.name === c.itemId);
      if (c.operation === "REMOVE") { if (i >= 0) bringList.splice(i, 1); } else if (i >= 0) bringList[i].specification = c.spec; else bringList.push({ name: c.itemId, specification: c.spec });
    }
    return new Response(null, { status: 204 });
  }
  if (url.endsWith("/bringlists/L") && (init.method || "GET") === "GET") return Response.json({ purchase: frozen || bringList });
  if (url.endsWith("/bringlists/L") && init.method === "PUT") {
    const p = new URLSearchParams(init.body);
    if (p.get("remove")) { const i = bringList.findIndex(x => x.name === p.get("remove")); if (i >= 0) bringList.splice(i, 1); return new Response(null, { status: 204 }); }
    if (refuse.has(p.get("purchase"))) return new Response("?", { status: 500 });
    const ex = bringList.find(x => x.name === p.get("purchase"));
    if (ex) ex.specification = p.get("specification"); else bringList.push({ name: p.get("purchase"), specification: p.get("specification") });
    return new Response(null, { status: 204 });
  }
  return new Response("?", { status: 599 });
};

const WORKER_URL = "https://bringfrisch.test.workers.dev";
const html = appHtml(root); // alle <script src> aus index.html eingebettet (app_html.js)
const errors = [];
const vc = new VirtualConsole();
vc.on("jsdomError", e => errors.push(e.message));

function phone(me, fakeNow, { fresh = false } = {}) {
  const dom = new JSDOM(html, {
    url: "https://jodbaer.github.io/BringFresch/", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
      w.HTMLDialogElement.prototype.close = function () { if (this.open) { this.open = false; this.dispatchEvent(new w.Event("close")); } };
      w.navigator.clipboard = { writeText: async () => {} };
      // festes Datum (Standard Dienstag KW 46) + fester Zufall; Date.now() läuft echt (Worker: neuerer Stand gewinnt)
      fixWindow(w, { now: fakeNow || STANDARD_NOW, realNow: true });
      if (!fresh) {
        w.localStorage.setItem("bringfrisch_sync", JSON.stringify({ url: WORKER_URL, pin: "4711" }));
        w.localStorage.setItem("bringfrisch_me", JSON.stringify(me));
      }
      w.fetch = async (u, init = {}) => {
        const req = new Request(String(u), { ...init, headers: { ...(init.headers || {}), Origin: "https://jodbaer.github.io" } });
        return worker.fetch(req, env);
      };
    },
  });
  return dom.window;
}

// Handy A (Joshua) startet, Handy B (Jo) startet
const A = phone("joshua");
await wait(200);
const B = phone("jo");
await wait(200);
check(A.document.getElementById("syncStatus").textContent.startsWith("Verbunden"), "Handy A verbunden");
check(A.document.getElementById("bringListName").textContent === "WG" && A.document.getElementById("setMore").hidden, "Einstellungen zeigen die Bring!-Liste, «Mehr» bleibt zu");
check(A.document.getElementById("connectBtn").hidden, "verbunden: oben kein «Verbinden», abgeglichen wird von selbst");

// Wochenwahl: A öffnet zuerst -> Kandidaten landen im Worker
A.document.getElementById("openVoteBtn").click();
await wait(200);
const cardsA = () => [...A.document.querySelectorAll("#voteGrid .vcard")];
const titles = cardsA().map(c => c.querySelector(".vt").textContent);
B.document.getElementById("openVoteBtn").click();
await wait(200);
const titlesB = [...B.document.querySelectorAll("#voteGrid .vt")].map(t => t.textContent);
check(titles.join("|") === titlesB.join("|"), "beide Handys sehen dieselben 14 Gerichte");

// A wählt Gericht 0 und 1, B wählt Gericht 1 mit Wunschtag Mittwoch
cardsA()[0].querySelector("[data-like]").click();
cardsA()[1].querySelector("[data-like]").click();
const cardsB = () => [...B.document.querySelectorAll("#voteGrid .vcard")];
cardsB()[1].querySelector("[data-like]").click();
cardsB()[1].querySelector("[data-wish][data-day='2']").click();
await wait(800); // Stimmen werden nach 500 ms gesendet
B.document.getElementById("voteDialog").close();
B.document.getElementById("openVoteBtn").click(); // B lädt neu
await wait(300);
const votersOn1 = [...B.document.querySelectorAll("#voteGrid .vcard")][1].querySelectorAll(".mini").length;
check(votersOn1 === 2, "Handy B sieht Joshuas Stimme (2 Stimmen auf Gericht 2)");

// Alte App-Version hat beim Mischen dasselbe Gericht zweimal auf den WG-Server geschrieben: beim Öffnen bereinigt
const candKey = [...store.keys()].find(k => /^week:2026-W\d+:candidates$/.test(k));
const orig = JSON.parse(store.get(candKey));
store.set(candKey, JSON.stringify([...orig.slice(0, 13), orig[0]]));
B.document.getElementById("voteDialog").close();
B.document.getElementById("openVoteBtn").click();
await wait(300);
const idsB = [...B.document.querySelectorAll("#voteGrid .vcard")].map(c => c.dataset.id);
check(idsB.length === 14 && new Set(idsB).size === 14 && idsB[0] === orig[0], "doppelte Karte vom Server weg, wieder 14 verschiedene Gerichte");
check(new Set(JSON.parse(store.get(candKey))).size === 14, "bereinigte Wochenwahl für alle auf den WG-Server zurückgeschrieben");

// B übernimmt den Plan
{ // Gericht dazugelegt und gewählt, aber die Liste kam nie auf dem Server an (kein Netz, jemand zugleich): beim Abgleich nachholen
  const V = B.BF_APP, v = V.state.vote, key = `week:${v.week}:candidates`, before = store.get(key), votes = JSON.stringify(v.votes), had = v.candidates.slice();
  const extra = V.allRecipes().find(r => !had.some(id => V.CORE.sameDish(V.recipeById(id), r)));
  v.candidates.push(String(extra.id));
  (v.votes[V.myId()] = v.votes[V.myId()] || { likes: [], days: {} }).likes.push(String(extra.id));
  await V.pullVote();
  check(v.candidates.includes(String(extra.id)) && JSON.parse(store.get(key)).includes(String(extra.id)), "gewähltes Gericht fehlt auf dem Server: bleibt und wird nachgereicht");
  store.set(key, before); v.candidates = had; v.votes = JSON.parse(votes);
}
{ // «Holen»: eine späte Antwort füllt nie ein anderes Formular; eigene Zutaten behalten ihre Personenzahl
  const V = B.BF_APP, D = B.document, api = V.api, val = id => D.getElementById(id).value;
  let answer;
  V.api = p => (p.startsWith("/recipe") ? new Promise(r => { answer = () => r({ title: "Fremd", servings: 8, ingredients: ["1 kg Lauch"] }); }) : api(p));
  V.state.catalogMode = "save";
  V.openRecipeForm("https://example.org/a");
  D.getElementById("recipeDialog").close();
  V.openRecipeForm();
  answer(); await wait(20);
  check(val("recipeTitle") === "" && val("recipeIngredients") === "" && val("recipeServings") === "4", "späte Antwort der Rezeptseite landet nicht im nächsten Formular");
  D.getElementById("recipeIngredients").value = "200 g Lauch"; D.getElementById("recipeServings").value = "2";
  D.getElementById("recipeUrl").value = "https://example.org/b"; D.getElementById("recipeFetchBtn").click();
  answer(); await wait(20);
  check(val("recipeIngredients") === "200 g Lauch" && val("recipeServings") === "2", "«Holen» mit eigenen Zutaten: Mengen und Personen bleiben zusammen");
  D.getElementById("recipeDialog").close(); V.api = api;
}
B.document.getElementById("voteApplyBtn").click();
const planB = JSON.parse(B.localStorage.getItem("bringfrisch_current_plan"));
check(planB[2].title === titles[1], `Wunschtag Mittwoch respektiert (${planB[2].title})`);
await wait(1800); // Plan wird nach 1.5 s an den Worker gesendet

// A lädt neu -> bekommt den Plan von B
const A2 = phone("joshua");
await wait(400);
const planA = JSON.parse(A2.localStorage.getItem("bringfrisch_current_plan"));
check(planA[2].title === titles[1], "Handy A übernimmt den neueren WG-Plan");

// «Gekocht» (durchgestrichen) steht im Plan und kommt bei den anderen an
A2.BF_APP.state.plan[0].cooked = true;
A2.BF_APP.savePlan();
await wait(1800);
const cookB = phone("jo");
await wait(400);
check(cookB.BF_APP.state.plan[0].cooked === true && !cookB.BF_APP.state.plan[1].cooked && cookB.document.querySelectorAll("#days .prow.cooked").length === 1, "Handy B sieht das durchgestrichene Gericht");

// Kalender
const ics = await (await worker.fetch(new Request(`${WORKER_URL}/cal/cal-xyz.ics`), env)).text();
check(ics.includes(`SUMMARY:🍲 ${titles[1].replace(/,/g, "\\,")}`), "Kalender-Abo enthält das gewählte Gericht");

// Bring! füllen über den Worker
const doc2 = A2.document;
const send = async () => { A2.BF_APP.openCompare(); const c = doc2.getElementById("compareCols").textContent; if (!doc2.getElementById("compareSendBtn").disabled) doc2.getElementById("compareSendBtn").click(); else doc2.getElementById("compareDialog").close(); await waitFor(() => !doc2.getElementById("compareDialog").open, 4000); return c; };
const n = A2.BF_APP.state.shopping.filter(it => !it.isStaple).length;
await send();
const names = new Set(bringList.map(i => i.name.toLowerCase()));
check(names.size === bringList.length && bringList.length > 0 && bringList.length <= n, `alle ${n} Positionen in Bring!, gleiche Namen zusammengefasst (${bringList.length} Einträge)`);
check(bringList.some(i => / \+ /.test(i.specification)) || bringList.length === n, "zusammengefasste Mengen z.B. «2 dl + 100 g»");
const catalog = A2.BRING_CATALOG || {};
const known = bringList.filter(i => catalog[i.name]);
check(known.length / bringList.length >= 0.8, `${known.length}/${bringList.length} Einträge sind Bring!-Katalogartikel (mit Bild); ohne Bild: ${bringList.filter(i => !catalog[i.name]).map(i => i.name).join(", ")}`);
check(bringList.every(i => i.specification && !/\d\.\d{3}/.test(i.specification)), "Mengen sauber formatiert");
check(A2.BF_APP.toBuyItems().length === 0, `nach dem Füllen: nichts mehr unter «Kaufen» (${bringList.length} Einträge)`);

// Nochmals «Bring! füllen»: alles schon drauf, nichts geändert -> nichts senden, nicht fragen
const before2 = bringList.length;
A2.BF_APP.openCompare();
check(doc2.getElementById("compareSendBtn").disabled && bringList.length === before2, "zweites «Bring! füllen» ohne Änderung: nichts zu senden, nichts doppelt");
doc2.getElementById("compareDialog").close();

// Ein zweites Rezept braucht dasselbe (mehr Gäste am Montag) -> Menge erhöhen
const p2 = JSON.parse(A2.localStorage.getItem("bringfrisch_current_plan"));
const firstIng = p2[0].ingredients[0];
const specBefore = JSON.stringify(bringList.map(i => [i.name, i.specification]));
A2.document.querySelectorAll("#days .prow")[0].querySelector(".buf").value = "6";
A2.document.querySelectorAll("#days .prow")[0].querySelector(".buf").dispatchEvent(new A2.Event("change", { bubbles: true }));
await wait(100);
check(/bisher/.test(await send()), "Gegenüberstellung zeigt die bisherige Menge");
const specAfter = JSON.stringify(bringList.map(i => [i.name, i.specification]));
check(specAfter !== specBefore && bringList.length === before2, "Mengen auf Bring! erhöht, keine doppelten Einträge");

// Rückgängig: alles wie vorher
A2.document.querySelector(".toast button").click();
await wait(400);
check(JSON.stringify(bringList.map(i => [i.name, i.specification])) === specBefore, "«Rückgängig» stellt die alten Mengen wieder her");
void firstIng;

// Fremder Eintrag: Leonie hat den Artikel mit eigener Menge selbst eingetragen (gehört nicht dem Bot; abgehakt = gekauft prüft worker/test.mjs)
const victim = bringList[0].name;
bringList.splice(0, 1);
for (const k of [...store.keys()].filter(x => x.startsWith("bot:"))) { const o = JSON.parse(store.get(k)); delete o[victim.toLowerCase()]; store.set(k, JSON.stringify(o)); }
A2.document.querySelectorAll("dialog[open]").forEach(dl => dl.close());
A2.document.getElementById("openStaplesBtn").click(); // App lädt die Liste neu
await wait(400);
A2.document.getElementById("staplesDialog").close();
bringList.push({ name: victim, specification: "1 Pack (Leonie)" });
A2.BF_APP.setBringList(await A2.BF_APP.api("/bring/list"));
A2.BF_APP.refresh();
await send();
check(bringList.find(i => i.name === victim).specification === "1 Pack (Leonie)" && bringList.filter(i => i.name === victim).length === 1, `fremder Eintrag «${victim}» bleibt, wie Leonie ihn geschrieben hat`);

await wait(10500); // der Knopf unten rechts zeigt nach dem Senden 10 s «Rückgängig»
// Grundvorrat: «leer» merkt nur – auf Bring! erst nach der Gegenüberstellung
bringList.push({ name: "Salz", specification: "von Leonie" }); // jemand anderes
A2.document.getElementById("openStaplesBtn").click();
await wait(300);
const line = name => [...A2.document.querySelectorAll("#staplesList .vline")].find(t => t.querySelector(".l").textContent.trim() === name);
check(!!line("Pfeffer") && /^da/.test(line("Olivenöl").querySelector(".r").textContent), "Vorrat zeigt Bring!-Artikel als Zeilen (Pfeffer, Olivenöl da)");
const stapleNames = [...A2.document.querySelectorAll("#staplesList .vline .l")].map(l => l.textContent.trim());
check(new Set(stapleNames).size === stapleNames.length && stapleNames.includes("Chiliflocken") && stapleNames.includes("Oregano"), "Vorrat: kein Name doppelt (Chiliflocken statt zweimal Pfeffer, Oregano statt Kräuter)");
check(A2.document.querySelectorAll("#staplesList .bsec h3")[0].textContent.length > 0, "Vorrat in Bring!-Abteilungen");
A2.document.getElementById("staplesDialog").close();
A2.document.querySelector('#tab-shop .seg [data-filter="staples"]').click();
await wait(100);
const vrowOf = name => [...A2.document.querySelectorAll("#shopList [data-vleer]")].find(r => r.querySelector(".l").textContent.trim() === name);
const offBring = r => !/auf Bring!/.test(r.textContent), nameIn = sec => [...A2.document.querySelectorAll(`#shopList .vsec.${sec} [data-vleer]`)].find(offBring).querySelector(".l").textContent.trim();
const extra = nameIn("rest"), needed = nameIn("woche"); // nicht im Plan / braucht der Plan
const nBring = bringList.length;
vrowOf(extra).click(); // Zeile antippen = leer
await wait(300);
check(vrowOf(extra).getAttribute("aria-pressed") === "true" && bringList.length === nBring, "Vorrat: antippen = leer (durchgestrichen), Bring! bleibt unberührt");
check(+A2.document.getElementById("shopFabN").textContent > 0, "Knopf «Auf Bring!» zählt den leeren Vorrat mit");
A2.document.getElementById("shopFab").click();
await wait(100);
const chip = name => [...A2.document.querySelectorAll("#compareCols [data-cmp]")].find(c => c.firstChild.textContent.trim() === name);
check(A2.document.getElementById("compareDialog").open && chip(extra) && chip(extra).getAttribute("aria-pressed") === "true", "Gegenüberstellung: der leere Artikel rechts unter «Vorrat», vorausgewählt");
A2.document.querySelectorAll('#compareCols [data-cmp^="p:"][aria-pressed="true"]:not(:disabled)').forEach(c => c.click());
A2.document.getElementById("compareSendBtn").click();
await wait(400);
const oil = bringList.find(x => x.name === extra);
check(!!oil && /^Vorrat/.test(oil.specification) && bringList.length === nBring + 1, `nach dem Senden steht der leere Artikel auf Bring! mit Vermerk «Vorrat» (${oil && oil.specification})`);
check(bringList.some(x => x.name === "Salz" && x.specification === "von Leonie"), "Salz von Leonie bleibt unangetastet");
bringList.splice(bringList.findIndex(x => x.name === extra), 1); // in Bring! gekauft/abgehakt
A2.BF_APP.setBringList(await A2.BF_APP.api("/bring/list")); // wie beim Öffnen des Einkaufs
A2.document.getElementById("openStaplesBtn").click();
check(/^da/.test(line(extra).querySelector(".r").textContent), "in Bring! gekauft = der leere Artikel wieder da");
A2.document.getElementById("staplesDialog").close();
// Nur diese Vorrat-Artikel senden (die Zeilen aus dem Plan abwählen)
const sendVorrat = async names => {
  names.forEach(n => { if (vrowOf(n).getAttribute("aria-pressed") !== "true") vrowOf(n).click(); });
  A2.BF_APP.openCompare();
  A2.document.querySelectorAll('#compareCols [data-cmp^="p:"][aria-pressed="true"]:not(:disabled)').forEach(c => c.click());
  A2.document.getElementById("compareSendBtn").click();
  await wait(500);
};
const isLeerNow = n => vrowOf(n).getAttribute("aria-pressed") === "true";
{
  const [s1, s2, s3] = [...A2.document.querySelectorAll("#shopList .vsec.rest [data-vleer]")].filter(offBring).map(r => r.querySelector(".l").textContent.trim());
  // Bring! liefert direkt nach dem Senden noch die alte Liste: der Artikel ist nicht «gekauft»
  frozen = bringList.map(x => ({ ...x }));
  await sendVorrat([s1]);
  check(bringList.some(x => x.name === s1) && isLeerNow(s1), `Bring! liest kurz alt: ${s1} bleibt leer, gilt nicht als gekauft`);
  frozen = null;
  A2.BF_APP.setBringList(await A2.BF_APP.api("/bring/list"));
  bringList.splice(bringList.findIndex(x => x.name === s1), 1);
  A2.BF_APP.setBringList(await A2.BF_APP.api("/bring/list"));
  A2.BF_APP.refresh();
  check(!isLeerNow(s1), `${s1} danach gekauft = wieder da`);
  // Bring! nimmt einen von zwei Artikeln nicht an: das steht da, und er bleibt zu kaufen
  refuse.add(s3);
  await sendVorrat([s2, s3]);
  const toastText = A2.document.querySelector(".toast").textContent;
  check(/nicht angekommen/.test(toastText) && toastText.includes(s3), `nur teilweise angekommen: die Meldung sagt es (${toastText})`);
  await sendVorrat([s3]);
  check(A2.document.getElementById("compareDialog").open && isLeerNow(s3) && /nichts angekommen/.test(A2.document.querySelector(".toast").textContent), "nichts angekommen: keine Erfolgsmeldung, die Auswahl bleibt offen");
  A2.document.getElementById("compareDialog").close();
  refuse.clear();
  vrowOf(s3).click();
  bringList.splice(bringList.findIndex(x => x.name === s2), 1);
  A2.BF_APP.setBringList(await A2.BF_APP.api("/bring/list"));
  A2.BF_APP.refresh();
  // Vorgemerkt, dann fällt das Gericht weg: der Knopf zählt wieder alles statt 0
  A2.document.querySelector('#tab-shop .seg [data-filter="toBuy"]').click();
  A2.BF_APP.setBringList({ items: [] }); // als wäre noch nichts gesendet
  A2.BF_APP.refresh();
  const plan0 = A2.BF_APP.state.plan.slice(), all = +A2.document.getElementById("shopFabN").textContent;
  A2.document.querySelector("#shopList [data-shop]").click();
  const gone = A2.BF_APP.state.shopping.find(it => A2.BF_APP.shopMarked.has(it.name)).from;
  A2.BF_APP.state.plan = plan0.map((d, i) => (gone.includes(d.title) ? A2.BF_APP.emptyDay(i) : d));
  A2.BF_APP.refresh();
  check(A2.BF_APP.shopMarked.size === 0, "vorgemerkt und Gericht weg: Vormerkung weg, der Knopf zählt nicht 0 von etwas Unsichtbarem");
  A2.BF_APP.state.plan = plan0;
  A2.BF_APP.refresh();
  check(+A2.document.getElementById("shopFabN").textContent === all, "danach zählt der Knopf wieder alles");
  A2.BF_APP.setBringList(await A2.BF_APP.api("/bring/list"));
  A2.BF_APP.refresh();
  A2.document.querySelector('#tab-shop .seg [data-filter="staples"]').click();
}
// Leeres, das der Plan ohnehin braucht, steht nur einmal da: links aus dem Plan mit der Menge
vrowOf(needed).click();
await wait(100);
A2.BF_APP.openCompare(); // der Knopf ist nach dem Senden noch 10 s «Rückgängig»
await wait(100);
const keys = [...A2.document.querySelectorAll("#compareCols [data-cmp]")].filter(c => c.firstChild.textContent.trim() === needed).map(c => c.dataset.cmp.slice(0, 2));
check(keys.join() === "p:", `leer und im Plan (${needed}): einmal, mit der Menge aus dem Plan (${keys})`);
A2.document.getElementById("compareDialog").close();
vrowOf(needed).click(); // wieder da

// Grundvorrat gilt für die ganze WG: Handy B sieht, was Handy A als leer gemeldet hat
vrowOf("Olivenöl").click(); // leer
await wait(1500); // Vorrat wird nach 0.8 s an den Server geschickt
const B2 = phone("jo");
await wait(500);
const stB = JSON.parse(B2.localStorage.getItem("bringfrisch_user_staples"));
check(stB.find(x => /Olivenöl/.test(x.name)).in_stock === false, "Handy B übernimmt den WG-Vorrat (Olivenöl leer)");

// Herunterziehen: A ändert etwas und zieht -> sofort beim Server; B zieht -> hat es
function pull(win) {
  // (kein Wochenwahl-Pop-up mehr seit Schritt 2)
  const ev = (type, y) => { const e = new win.Event(type); Object.defineProperty(e, "touches", { value: y == null ? [] : [{ clientY: y }] }); win.dispatchEvent(e); };
  ev("touchstart", 10); ev("touchmove", 60); ev("touchmove", 120); ev("touchend");
}
A2.document.querySelectorAll("dialog[open]").forEach(d => d.close());
A2.document.querySelectorAll("#days .prow")[3].querySelector(".buf").value = "5";
A2.document.querySelectorAll("#days .prow")[3].querySelector(".buf").dispatchEvent(new A2.Event("change", { bubbles: true }));
pull(A2);
await wait(800);
check(JSON.parse(store.get("plan")).plan[3].leftover_buffer === 5, "Herunterziehen schickt meine Änderung sofort an den Server");
const B3 = phone("jo");
await wait(300);
await wait(600);
pull(B3);
await wait(800);
check(JSON.parse(B3.localStorage.getItem("bringfrisch_current_plan"))[3].leftover_buffer === 5, "anderes Handy: Herunterziehen holt den neuen Stand");
check(/Synchronisiert/.test((B3.document.querySelector(".toast") || {}).textContent || ""), "Meldung «Synchronisiert ✓»");

// Ab Donnerstag: Joshua plant die nächste Woche, Jo sieht sie nach dem Synchronisieren
const T = "2026-11-12T12:00:00";
const N1 = phone("joshua", T);
await wait(400);
N1.document.getElementById("weekChip").click();
N1.document.querySelectorAll("#days .prow")[1].querySelector(".t").click();
const pickN = N1.document.querySelector("#mlist .mcard[data-id]");
const nextTitle = pickN.querySelector(".n").textContent;
pickN.querySelector(".vpick").click();
await wait(1900); // nächste Woche wird nach 1.5 s an den Worker gesendet
check(!!store.get("plan:2026-W47") && JSON.parse(store.get("plan:2026-W47")).plan[1].title === nextTitle, `nächste Woche im WG-Server (${nextTitle})`);
const curTitle = JSON.parse(store.get("plan")).plan[1].title;
check(curTitle !== nextTitle || JSON.parse(store.get("plan")).week !== "2026-W47", "laufender WG-Plan bleibt unberührt");
const N2 = phone("jo", T);
await wait(500);
N2.document.getElementById("weekChip").click();
check(N2.document.querySelectorAll("#days .prow")[1].querySelector(".t").textContent === nextTitle, "Jo sieht Joshuas Plan für nächste Woche");

// WG-Einstellungen: Joshua fügt Mia hinzu (5. Person), ändert Znacht-Zeit und speichert für alle -> Jo hat es nach dem Herunterziehen
const S1 = phone("joshua");
await wait(500);
S1.document.querySelectorAll("dialog[open]").forEach(d => d.close());
S1.document.getElementById("newMemberName").value = "Mia";
S1.document.getElementById("addMemberForm").dispatchEvent(new S1.Event("submit", { cancelable: true }));
S1.document.getElementById("dinnerTime").value = "19:00";
S1.document.getElementById("dinnerTime").dispatchEvent(new S1.Event("change"));
S1.BF_APP.runPullSync(); // kein Speichern-Knopf mehr (Issue #36): «Abgleichen» schickt sofort
await wait(600);
const savedSettings = JSON.parse(store.get("settings") || "{}").settings || {};
check(savedSettings.members && savedSettings.members.length === 5 && savedSettings.dinnerTime === "19:00", `«Abgleichen» schickt sofort: 5 Mitbewohner + Znacht 19:00 im WG-Server (${(savedSettings.members || []).length})`);
const S2 = phone("jo");
await wait(500);
pull(S2);
await wait(800);
const s2Members = JSON.parse(S2.localStorage.getItem("bringfrisch_members") || "[]");
check(s2Members.length === 5 && s2Members.some(m => m.name === "Mia") && S2.document.getElementById("dinnerTime").value === "19:00", `Jo hat nach dem Herunterziehen 5 Mitbewohner und 19:00 (${s2Members.map(m => m.name).join(", ")})`);
const who = S2.document.querySelector("#days .prow .who");
check(who.classList.contains("many") && who.style.getPropertyValue("--cols") === "3" && who.querySelectorAll(".av:not(.guest)").length === 5 && who.querySelectorAll(".av.r2").length === 2, "Plan bei 5 Personen: zwei Reihen, 3 oben + 2 unten");

// Zweite WG: neues Handy, erster Start -> WG-Name + PIN -> «Wer bist du?»; Daten getrennt von der ersten WG
store.set("wgs:sonnenhof", JSON.stringify({ name: "Sonnenhof", salt: "ab", pinHash: await workerMod.pinHash("ab", "135790"), calToken: "cal-sonnenhof-xxxxxxxxxx" }));
const mainSettingsBefore = store.get("settings"), mainPlanBefore = store.get("plan");
const join = async (W, wg, pin) => {
  W.document.getElementById("welcomeWg").value = wg;
  W.document.getElementById("welcomePin").value = pin;
  W.document.getElementById("welcomeJoin").dispatchEvent(new W.Event("submit", { cancelable: true }));
  await wait(400);
};
const W1 = phone(null, null, { fresh: true });
await wait(300);
check(W1.document.getElementById("welcomeDialog").open, "neues Handy: Willkommen (WG-Name + PIN)");
await join(W1, "Sonnenhof", "4711");
check(/Falscher WG-Name oder PIN/.test(W1.document.getElementById("welcomeStatus").textContent) && !W1.localStorage.getItem("bringfrisch_sync"), "falscher PIN: Meldung, nichts gespeichert");
await join(W1, "Sonnenhof", "135790");
check(!W1.document.getElementById("welcomeWho").hidden && !W1.document.querySelector("#welcomeMembers [data-me]"), "leere WG: «Wer bist du?» ohne fremde Namen");
W1.document.getElementById("welcomeName").value = "Mia";
W1.document.getElementById("welcomeDiet").value = "vegi";
W1.document.getElementById("welcomeAdd").dispatchEvent(new W1.Event("submit", { cancelable: true }));
await wait(2500);
// danach: «Bring! verbinden» (zweite WG hat noch keine Liste) → «Später» → «Hoi Mia» → «Zum Plan»
check(!W1.document.getElementById("welcomeBring").hidden && W1.document.getElementById("welcomeBringNext").disabled, "zweite WG ohne Liste: Schritt «Bring! verbinden», Weiter erst mit Liste");
W1.document.getElementById("welcomeBringLater").click();
check(!W1.document.getElementById("welcomeDone").hidden && /Hoi Mia/.test(W1.document.getElementById("welcomeHello").textContent), "«Später» → «Hoi Mia 👋» mit der ersten Woche");
W1.document.getElementById("welcomeDoneBtn").click();
const shSettings = JSON.parse(store.get("w:sonnenhof:settings") || "{}").settings || {};
check(!W1.document.getElementById("welcomeDialog").open && shSettings.members && shSettings.members.map(m => m.name).join() === "Mia", `erste Person der zweiten WG: nur Mia (${(shSettings.members || []).map(m => m.name)})`);
check(JSON.parse(W1.localStorage.getItem("bringfrisch_sync")).wg === "Sonnenhof" && JSON.parse(W1.localStorage.getItem("bringfrisch_terms")).version, "WG-Name gemerkt, Bedingungen akzeptiert (mit Datum)");
check(store.get("settings") === mainSettingsBefore && store.get("plan") === mainPlanBefore, "erste WG unberührt (Mitbewohner, Plan)");
const shPlan = JSON.parse(store.get("w:sonnenhof:plan") || "null");
check(shPlan && shPlan.plan.every(d => d.empty || d.eaters.join() === shSettings.members[0].id), "Plan der zweiten WG: nur Mia isst mit");
const W2 = phone(null, null, { fresh: true });
await wait(300);
await join(W2, "sonnenhof", "135790");
const btns = [...W2.document.querySelectorAll("#welcomeMembers [data-me]")];
check(btns.map(b => b.querySelector("b").textContent).join() === "Mia" && W2.document.getElementById("welcomeNewBtn"), "zweites Handy der zweiten WG: «Wer bist du?» zeigt Mia als Kachel + «Ich bin neu»");
btns[0].click();
await wait(300);
W2.document.getElementById("welcomeBringLater").click();
W2.document.getElementById("welcomeDoneBtn").click();
check(!W2.document.getElementById("welcomeDialog").open && JSON.parse(W2.localStorage.getItem("bringfrisch_me")) === shSettings.members[0].id, "angetippt = «Ich bin» gespeichert");

check(errors.length === 0, "keine JS-Fehler " + errors.join(" | "));
console.log(fails ? `\n${fails} FEHLER` : "\nALLES OK");
globalThis.fetch = realFetch;
process.exit(fails ? 1 : 0);
