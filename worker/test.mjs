// Offline-Test für den Worker: Bring! und KV werden simuliert. Start: node worker/test.mjs
import worker, { backup, pinHash, pushCron } from "./src/index.js";

let fails = 0;
const check = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fails++; };

// --- KV-Attrappe
const store = new Map(), kvOpts = new Map();
const KV = {
  async get(k, type) { const v = store.get(k); return v == null ? null : type === "json" ? JSON.parse(v) : v; },
  async getWithMetadata(k) { const v = store.get(k); return { value: v == null ? null : v, metadata: v == null ? null : (kvOpts.get(k) || {}).metadata || null }; },
  async put(k, v, opts) { store.set(k, v); if (opts) kvOpts.set(k, opts); },
  async delete(k) { store.delete(k); },
  async list({ prefix = "" } = {}) { return { keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }; },
};
const env = { WG: KV, WG_PIN: "1234", CAL_TOKEN: "cal-secret", BRING_EMAIL: "bot@example.ch", BRING_PASSWORD: "pw" };

// --- Bring!-Attrappe
const bringCalls = [];
// Bring!-Attrappe wie die echte Liste: jeder Eintrag hat eine uuid; die Batch-Schnittstelle ändert/entfernt nur Einträge,
// deren uuid passt – mit fremder uuid antwortet sie 204 und tut nichts (so beobachtet im Live-Test 12.11.2026).
let uuidNo = 0;
const bringList = [{ name: "Milch", specification: "", uuid: "u-milch" }];
const wgPuts = [];
let batchIgnore = false, batchFail = false, tokenNo = 0, expireToken = false;
// Veraltetes Lesen wie bei Bring!: solange staleReads > 0, liefert GET die Liste von vorher (staleList)
let staleReads = 0, staleList = [];
let imgFetches = 0;
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  bringCalls.push({ url, init });
  if (url.endsWith("/bringauth")) {
    const p = new URLSearchParams(init.body);
    if (p.get("password") !== "pw") return new Response("", { status: 401 });
    tokenNo++;
    return Response.json({ uuid: "u1", access_token: "tok", bringListUUID: "list-1", expires_in: 604800 });
  }
  if (expireToken && url.includes("getbring.com")) { expireToken = false; return new Response("", { status: 401 }); }
  if (url.endsWith("/bringusers/u1/lists")) return Response.json({ lists: [{ listUuid: "list-1", name: "Home-test" }, { listUuid: "list-wg", name: "WG" }, { listUuid: "list-sh", name: "Sonnenhof" }] });
  if (url.endsWith("/bringlists/list-1/items") && init.method === "PUT") { // Batch
    if (batchFail) return new Response("kaputt", { status: 500 });
    if (!batchIgnore) for (const c of JSON.parse(init.body).changes) {
      const i = bringList.findIndex(x => x.uuid === c.uuid);
      const sameName = bringList.some(x => x.name === c.itemId);
      if (c.operation === "REMOVE") { if (i >= 0) bringList.splice(i, 1); }
      else if (i >= 0) bringList[i].specification = c.spec;
      else if (!sameName) bringList.push({ name: c.itemId, specification: c.spec, uuid: c.uuid });
    }
    return new Response(null, { status: 204 });
  }
  if (url.endsWith("/bringlists/list-wg/items") && init.method === "PUT") { for (const c of JSON.parse(init.body).changes) if (c.operation !== "REMOVE") wgPuts.push(c.itemId); return new Response(null, { status: 204 }); }
  if (url.includes("/bringlists/list-wg") && (init.method || "GET") === "GET") return Response.json({ items: { purchase: wgPuts.map(n => ({ itemId: n })) } });
  if (url.includes("/bringlists/list-wg") && init.method === "PUT") { wgPuts.push(new URLSearchParams(init.body).get("purchase")); return new Response(null, { status: 204 }); }
  if (url.includes("/bringlists/list-1") && (init.method || "GET") === "GET") {
    if (staleReads > 0) { staleReads--; return Response.json({ purchase: staleList }); }
    return Response.json({ purchase: bringList });
  }
  if (url.includes("/bringlists/list-1") && init.method === "PUT") {
    const p = new URLSearchParams(init.body);
    const off = p.get("remove") || p.get("recently"); // gelöscht oder abgehakt
    if (off) { const i = bringList.findIndex(x => x.name === off); if (i >= 0) bringList.splice(i, 1); return new Response(null, { status: 204 }); }
    const ex = bringList.find(x => x.name === p.get("purchase"));
    if (ex) ex.specification = p.get("specification"); else bringList.push({ name: p.get("purchase"), specification: p.get("specification"), uuid: "u-single-" + ++uuidNo });
    return new Response(null, { status: 204 });
  }
  if (url === "https://fooby.ch/de/weiter") return new Response(null, { status: 302, headers: { Location: "https://fooby.ch/de/rezepte/2/ohne" } });
  if (url === "https://fooby.ch/de/intern") return new Response(null, { status: 302, headers: { Location: "https://192.168.1.1/admin" } });
  if (url.startsWith("https://192.168.")) { internFetches++; return new Response("geheim"); }
  if (url === "https://fooby.ch/de/rezepte/1/bild") return new Response(`<html><head><meta property="og:image" content="/img/bild.jpg?w=1200&amp;q=80"></head></html>`);
  if (url === "https://fooby.ch/img/bild.jpg?w=1200&q=80") { imgFetches++; return new Response(new Uint8Array([255, 216, 255, 1, 2, 3]), { headers: { "Content-Type": "image/jpeg" } }); }
  if (url === "https://fooby.ch/de/rezepte/2/ohne") { imgFetches++; return new Response("<html><head><title>ohne Bild</title></head></html>"); }
  if (url === "https://www.bettybossi.ch/de/rezepte/rezept/gross-1/") return new Response(`<html><head><meta property="og:image" content="https://media.bettybossi.ch/image/1/image_x/-FJPG"></head></html>`);
  if (url === "https://media.bettybossi.ch/image/1/image_x/-B640-FJPG") { imgFetches++; return new Response(new Uint8Array([255, 216, 255, 9]), { headers: { "Content-Type": "image/jpeg" } }); }
  if (url === "https://media.bettybossi.ch/image/1/image_x/-FJPG") { imgFetches++; return new Response(new Uint8Array(2_000_000), { headers: { "Content-Type": "image/jpeg" } }); }
  // Issue #9 (nachgebaut wie die echten Seiten 19.11.): Joël & Muriel nennt das Bild mit http:// (Shopify), gemuese.ch hat kein og:image
  if (url === "https://joelundmuriel.ch/blogs/rezepte/udon") return new Response(`<html><head><meta property="og:image" content="http://joelundmuriel.ch/cdn/shop/articles/udon.png?v=1"><meta property="og:image:secure_url" content="https://joelundmuriel.ch/cdn/shop/articles/udon.png?v=1"></head></html>`);
  if (url === "https://joelundmuriel.ch/cdn/shop/articles/udon.png?v=1&width=640") { imgFetches++; return new Response(new Uint8Array([82, 73, 70, 70, 1, 2, 3]), { headers: { "Content-Type": "image/webp" } }); }
  if (url === "https://www.gemuese.ch/rezepte/nudeln") return new Response(`<html><head><meta property="og:title" content="Nudeln"></head><body><img class="lazyload" src="data:image/png;base64,iVBO" data-src="/frontend/img/svg/logo.svg"><picture><source media="(min-width: 1280px)" srcset="/media/ab/nudeln_quer.jpg?width=1280&amp;height=720&amp;mode=crop&amp;quality=80 1x, /media/ab/nudeln_quer.jpg?width=2560&amp;height=1440 2x"></picture></body></html>`);
  if (url === "https://www.gemuese.ch/media/ab/nudeln_quer.jpg?width=640&height=360&mode=crop&quality=80") { imgFetches++; return new Response(new Uint8Array([255, 216, 255, 7, 7]), { headers: { "Content-Type": "image/jpeg" } }); }
  if (url.startsWith("https://www.swissmilk.ch/")) {
    return new Response(`<html><head><meta property="og:title" content="Auberginenrollen - Rezept | Swissmilk"></head><body><h1>Navigieren</h1><table>
      <tr itemprop="recipeIngredient"><td colspan="2" class="Ingredient--text">Bratpfanne</td></tr>
      <tr itemprop="recipeIngredient" class="Ingredient"><td class="Ingredient--amount"><span><!----><span>50</span><span> g</span></span></td><td class="Ingredient--text">Ingwer</td></tr>
      <tr itemprop="recipeIngredient" class="Ingredient"><td class="Ingredient--amount"><span>2</span></td><td class="Ingredient--text">Auberginen</td></tr></table><span itemprop="recipeYield">4 Personen</span>
      <div itemprop="nutrition" itemscope><span itemprop="calories">450 kcal</span><span itemprop="proteinContent">17 g</span></div></body></html>`);
  }
  if (url.startsWith("https://www.gemuese.ch/rezepte/")) { // gemuese.ch: keine schema.org-Daten, Zutaten nur im HTML (Ausschnitt der echten Seite)
    return new Response(`<html><head><meta property="og:title" content="Gem&#xFC;se-Risotto" /></head><body><div class="time__global"><span class="time__time">
      40 Min</span></div><div class="c-recipe-ingredients--default"><h2 class="recipe-ingredients__title">Zutatenliste f&#xFC;r 4 Personen</h2><ul>
      <li class="list__ingredient"><span class="ingredient__quantity">2 EL</span><span class="ingredient__product">Butter</span></li>
      <li class="list__ingredient"><span class="ingredient__quantity">1</span><span class="ingredient__product">
        Zwiebel, fein gehackt <span class="brush">Saison</span></span></li>
      <li class="list__ingredient"><span class="ingredient__quantity"></span><span class="ingredient__product">Salz, Pfeffer</span></li></ul></div></body></html>`);
  }
  if (url.startsWith("https://blog.example.ch/")) {
    return new Response(`<html><script type="application/ld+json">{"@graph":[{"@type":"WebPage"},{"@type":["Recipe"],"name":"Omas R&#246;sti","recipeYield":["2"],"recipeIngredient":["800 g Kartoffeln","2 EL Butter"]}]}</script></html>`);
  }
  if (url.startsWith("https://www.bettybossi.ch/")) {
    return new Response(`<html><script type="application/ld+json">{"@context":"https://schema.org","@type":"Recipe","name":"Zwiebelsuppe","recipeYield":"4 Personen","totalTime":"P0DT0H46M","recipeIngredient":["5 Zwiebeln","2 EL Butter"],"nutrition":{"@type":"NutritionInformation","calories":"312 kcal","proteinContent":"9,5 g","fatContent":"18 g","carbohydrateContent":"25 g"}}</script></html>`);
  }
  return new Response("not mocked", { status: 599 });
};

let internFetches = 0;
const ORIGIN = "https://jodbaer.github.io";
const call = (path, { method = "GET", pin = "1234", body, origin = ORIGIN, wg } = {}) =>
  worker.fetch(new Request("https://bf.example.workers.dev" + path, {
    method,
    headers: { Origin: origin, "Content-Type": "application/json", ...(pin ? { "X-WG-PIN": pin } : {}), ...(wg ? { "X-WG": wg } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);

// 1. Basis & Sicherheit
let r = await call("/health", { pin: null });
check(r.status === 200, "/health ohne PIN erreichbar");
r = await call("/bring/list", { pin: "0000" });
check(r.status === 401, "falscher PIN -> 401");
check(r.headers.get("Access-Control-Allow-Origin") === ORIGIN, "CORS für GitHub Pages");
r = await call("/health", { pin: null, origin: "https://evil.example" });
check(!r.headers.get("Access-Control-Allow-Origin"), "kein CORS für fremde Seiten");
r = await worker.fetch(new Request("https://x/bring/sync", { method: "OPTIONS", headers: { Origin: ORIGIN } }), env);
check(r.status === 204 && /X-WG-PIN/.test(r.headers.get("Access-Control-Allow-Headers")), "CORS-Preflight erlaubt X-WG-PIN");

// 2. Bring!
r = await call("/bring/list");
check((await r.json()).items.join() === "Milch", "Bring!-Liste lesen");
r = await call("/bring/sync", { method: "POST", body: { items: [{ name: "Rüebli", spec: "500 g" }, { name: "Lauch", spec: "2 Stk" }] } });
const sync = await r.json();
check(sync.ok && sync.pushed === 2, "2 Artikel an Bring! gesendet");
const put = bringCalls.find(c => c.init.method === "PUT");
const pj = JSON.parse(put.init.body);
check(sync.mode === "batch" && put.url.endsWith("/bringlists/list-1/items") && put.init.headers.Authorization === "Bearer tok" && /json/.test(put.init.headers["Content-Type"]), "Batch: PUT .../items mit JSON und Token");
check(pj.changes.length === 2 && pj.changes[0].itemId === "Rüebli" && pj.changes[0].spec === "500 g" && pj.changes[0].operation === "TO_PURCHASE" && pj.changes[0].uuid && pj.changes[0].uuid !== pj.changes[1].uuid, "Batch enthält Name, Menge, Operation und je eine neue uuid");
check(bringCalls.filter(c => c.init.method === "PUT").length === 1 && bringList.some(x => x.name === "Rüebli" && x.specification === "500 g"), "zwei Artikel = ein einziger PUT");
// Menge eines bestehenden Eintrags ändern: Batch mit dessen uuid (wie der Live-Test 1 Stk -> 3 Stk)
const rUuid = bringList.find(x => x.name === "Rüebli").uuid;
bringCalls.length = 0;
r = await call("/bring/sync", { method: "POST", body: { items: [{ name: "Rüebli", spec: "800 g" }] } });
let upd = await r.json();
const updPut = bringCalls.find(c => c.init.method === "PUT");
check(upd.mode === "batch" && JSON.parse(updPut.init.body).changes[0].uuid === rUuid, "Menge ändern: Batch mit der uuid des bestehenden Eintrags");
check(bringList.filter(x => x.name === "Rüebli").length === 1 && bringList.find(x => x.name === "Rüebli").specification === "800 g", "Menge auf Bring! geändert (500 g -> 800 g), kein doppelter Eintrag");
// Bring! antwortet 2xx, ändert aber nichts -> nachsehen und einzeln hinterher
batchIgnore = true; bringCalls.length = 0;
r = await call("/bring/sync", { method: "POST", body: { items: [{ name: "Rüebli", spec: "1 kg" }, { name: "Ign", spec: "1 Stk" }] } });
let ign = await r.json();
check(ign.ok && ign.pushed === 2 && ign.mode === "mixed" && bringList.find(x => x.name === "Rüebli").specification === "1 kg" && bringList.some(x => x.name === "Ign"), "Batch still ignoriert -> nachgesehen, einzeln nachgeschickt");
r = await call("/bring/remove", { method: "POST", body: { names: ["Ign"] } });
check((await r.json()).removed === 1 && !bringList.some(x => x.name === "Ign"), "Wegnehmen still ignoriert -> einzeln nachgeschickt");
batchIgnore = false;
await call("/bring/sync", { method: "POST", body: { items: [{ name: "Rüebli", spec: "500 g" }] } });
bringCalls.length = 0;
r = await call("/bring/sync", { method: "POST", body: { items: Array.from({ length: 60 }, (_, i) => ({ name: "x" + i })) } });
let big = await r.json();
check(r.status === 200 && big.pushed === 60 && big.mode === "batch" && bringCalls.filter(c => c.init.method === "PUT").length === 1, "60 Artikel (mehr als das alte Limit von 45) in einem einzigen Aufruf");
bringCalls.length = 0;
r = await call("/bring/remove", { method: "POST", body: { names: Array.from({ length: 60 }, (_, i) => "x" + i) } });
const bigRm = await r.json();
check(r.status === 200 && bigRm.removed === 60 && bringCalls.filter(c => c.init.method === "PUT").length === 1 && !bringList.some(x => /^x\d+$/.test(x.name)), "60 eigene Artikel in einem Aufruf wieder weg (Batch REMOVE)");
// Rückfall: lehnt Bring! den Batch ab, geht es wie früher einzeln
batchFail = true; bringCalls.length = 0;
r = await call("/bring/sync", { method: "POST", body: { items: [{ name: "Fa1", spec: "1" }, { name: "Fa2", spec: "2" }] } });
let fb = await r.json();
check(fb.ok && fb.pushed === 2 && fb.mode === "single" && bringList.some(x => x.name === "Fa2" && x.specification === "2"), "Batch abgelehnt (500) -> Rückfall auf Einzelversand, alles angekommen");
check(bringCalls.filter(c => c.init.method === "PUT" && !c.url.endsWith("/items")).length === 2, "Rückfall: je ein Aufruf pro Artikel");
r = await call("/bring/remove", { method: "POST", body: { names: ["Fa1", "Fa2"] } });
check((await r.json()).removed === 2 && !bringList.some(x => /^Fa/.test(x.name)), "Wegnehmen fällt ebenso zurück");
batchFail = false;
const own0 = (await (await call("/bring/list")).json()).mine;
check(!own0.includes("Fa1") && !own0.includes("x1"), "Bot vergisst Weggenommenes (Bot-Merkliste sauber)");
env.BRING_PASSWORD = "falsch";
r = await call("/bring/list");
check(r.status === 502 && /Bot-Kontos/.test((await r.json()).error), "verständlicher Fehler bei falschem Bot-Passwort");
env.BRING_PASSWORD = "pw";

// 2a. Nur eigene Artikel wegnehmen
r = await call("/bring/list");
let lst = await r.json();
check(lst.mine.includes("Rüebli") && !lst.mine.includes("Milch"), "Bot kennt seine eigenen Artikel (Rüebli ja, Milch nein)");
bringList.splice(bringList.findIndex(x => x.name === "Lauch"), 1); // jemand hat Lauch in Bring! abgehakt
r = await call("/bring/remove", { method: "POST", body: { names: ["Rüebli", "Milch", "Lauch"] } });
const rm = await r.json();
check(rm.removed === 1 && rm.notMine.join() === "Milch" && rm.gone.join() === "Lauch", "entfernt nur Eigenes, lässt Milch (von jemand anderem), Lauch schon weg");
check(!bringList.some(x => x.name === "Rüebli") && bringList.some(x => x.name === "Milch"), "Rüebli weg, Milch bleibt");
await call("/bring/sync", { method: "POST", body: { items: [{ name: "Milch", spec: "2 l" }] } });
r = await call("/bring/remove", { method: "POST", body: { names: ["Milch"] } });
check((await r.json()).notMine.join() === "Milch", "Milch bleibt fremd, auch wenn der Bot die Menge ergänzt");

// 2c. Gemeinsamer Grundvorrat
r = await call("/vorrat");
check((await r.json()).staples === null, "Vorrat anfangs leer");
r = await call("/vorrat", { method: "PUT", body: { staples: [{ id: "salz", name: "Salz", in_stock: false }] } });
const vu = (await r.json()).updated;
r = await call("/vorrat");
const vr = await r.json();
check(vr.staples[0].in_stock === false && vr.updated === vu, "Vorrat gespeichert (für alle Handys)");
r = await call("/vorrat", { method: "PUT", body: { staples: "kaputt" } });
check(r.status === 400, "ungültiger Vorrat abgelehnt");

// 2d. WG-Einstellungen
r = await call("/settings");
check((await r.json()).settings === null, "Einstellungen anfangs leer");
const five = ["Joshua", "Lukas", "Leonie", "Jo", "Mia"].map(n => ({ id: n.toLowerCase(), name: n, diet: n === "Jo" ? "vegi" : "fleisch" }));
r = await call("/settings", { method: "PUT", body: { settings: { members: five, dinnerTime: "19:00", recipeSites: [{ name: "Blog", url: "https://blog.example.ch" }], customRecipes: [] } } });
const su = (await r.json()).updated;
r = await call("/settings");
const sg = await r.json();
check(sg.settings.members.length === 5 && sg.settings.dinnerTime === "19:00" && sg.updated === su, "WG-Einstellungen gespeichert (5 Mitbewohner, Znacht 19:00)");
r = await call("/settings", { method: "PUT", body: { settings: { members: [] } } });
check(r.status === 400, "Einstellungen ohne Mitbewohner abgelehnt");

// 2b. Liste wählen
r = await call("/bring/lists");
let ls = await r.json();
check(ls.lists.length === 3 && ls.active === "list-1" && ls.lists.some(l => l.name === "Home-test"), "ohne eigene Liste: alle Listen des Bots, «Home-test» als Spielwiese");
r = await call("/bring/target", { method: "PUT", body: { uuid: "gibts-nicht" } });
check(r.status === 400, "unbekannte Liste wird abgelehnt");
r = await call("/bring/target", { method: "PUT", body: { uuid: "list-wg" } });
check((await r.json()).name === "WG", "WG-Liste gewählt");
await call("/bring/sync", { method: "POST", body: { items: [{ name: "Zwiebeln", spec: "1 kg" }] } });
check(wgPuts.includes("Zwiebeln"), "Artikel landen danach in der gewählten Liste");
ls = await (await call("/bring/lists")).json();
check(!ls.lists.some(l => l.name === "Home-test"), "mit eigener Liste: «Home-test» nicht mehr wählbar");
r = await call("/bring/target", { method: "PUT", body: { uuid: "list-1" } });
check(r.status === 400, "mit eigener Liste: zurück auf «Home-test» abgelehnt");
store.delete("bringList");

// 3. Wochenwahl
await call("/week/2026-W46/candidates", { method: "PUT", body: { candidates: ["a", "b", "c"] } });
await call("/week/2026-W46/vote/joshua", { method: "PUT", body: { likes: ["a"], days: { a: 4 } } });
await call("/week/2026-W46/vote/jo", { method: "PUT", body: { likes: ["a", "b"] } });
const wk = await (await call("/week/2026-W46")).json();
check(wk.candidates.join() === "a,b,c" && wk.votes.joshua.days.a === 4 && wk.votes.jo.likes.length === 2, "Stimmen pro Person getrennt gespeichert");
let pop = await (await call("/popular")).json();
check(pop.weeks["2026-W46"].a === 2 && pop.weeks["2026-W46"].b === 1 && !pop.weeks["2026-W46"].c, "Beliebtheit: Stimmen der Woche gezählt (a 2×, b 1×)");
await call("/week/2026-W46/vote/jo", { method: "PUT", body: { likes: ["c"] } }); // Jo ändert die Wahl
pop = await (await call("/popular")).json();
check(pop.weeks["2026-W46"].a === 1 && !pop.weeks["2026-W46"].b && pop.weeks["2026-W46"].c === 1, "geänderte Wahl zählt neu (nicht doppelt)");
await call("/week/2026-W46/vote/jo", { method: "PUT", body: { likes: ["a", "b"] } });

// 4. Plan + Kalender
const plan = Array.from({ length: 7 }, (_, i) => ({ title: i === 2 ? "Lauchwähe, mit Käseguss" : `Gericht ${i}`, eaters: i === 6 ? [] : ["joshua", "jo"], leftover_buffer: 2, source_url: i === 2 ? "https://www.bettybossi.ch/x" : "" }));
r = await call("/plan", { method: "PUT", body: { week: "2026-W46", plan, members: [{ id: "joshua", name: "Joshua" }, { id: "jo", name: "Jo" }] } });
check(r.status === 200, "Plan gespeichert");
r = await call("/cal/falsch.ics", { pin: null });
check(r.status === 404, "Kalender mit falschem Token -> 404");
r = await call("/cal/cal-secret.ics", { pin: null });
const ics = await r.text();
check(r.headers.get("Content-Type").startsWith("text/calendar"), "Kalender als text/calendar");
{
  const l = (await (await call("/cal/cal-secret.ics", { pin: null })).text()).split("\r\n"), n = t => l.filter(x => x === t).length;
  check(n("BEGIN:VTIMEZONE") === 1 && l.indexOf("END:VTIMEZONE") < l.indexOf("BEGIN:VEVENT") && l.includes("TZID:Europe/Zurich"), "Kalender beschreibt seine Zeitzone, vor den Terminen");
}
check((ics.match(/BEGIN:VEVENT/g) || []).length === 6, "6 Znacht-Termine (Sonntag niemand zuhause)");
check(ics.includes("DTSTART;TZID=Europe/Zurich:20261111T183000"), "Mittwoch KW46 = 11.11.2026 um 18:30");
check(ics.includes("SUMMARY:🍲 Lauchwähe\\, mit Käseguss"), "Titel korrekt escaped");
check(ics.includes("Es essen: Joshua\\, Jo"), "wer isst steht in der Beschreibung");
check(ics.split("\r\n").every(l => new TextEncoder().encode(l).length <= 75), "Zeilen nach RFC 5545 gefaltet");

// 4b. Nächste Woche (ab Donnerstag geplant): eigener Plan, im Kalender dabei, offene Tage ohne Termin
const nextPlan = plan.map((d, i) => (i < 2 ? { ...d, title: `Nächste ${i}` } : { title: "noch offen", empty: true, eaters: ["joshua"] }));
r = await call("/plan/2026-W47", { method: "PUT", body: { plan: nextPlan, members: [{ id: "joshua", name: "Joshua" }] } });
check(r.status === 200, "Plan für KW 47 gespeichert");
const got = await (await call("/plan/2026-W47")).json();
check(got.week === "2026-W47" && got.plan[0].title === "Nächste 0", "Plan KW 47 lesbar");
check((await (await call("/plan")).json()).week === "2026-W46", "laufender Plan bleibt KW 46");
const ics2 = await (await call("/cal/cal-secret.ics", { pin: null })).text();
check((ics2.match(/BEGIN:VEVENT/g) || []).length === 8 && ics2.includes("DTSTART;TZID=Europe/Zurich:20261116T183000"), "Kalender zeigt auch die nächste Woche (nur geplante Tage)");
// 4b2. Persönliches Abo (?me=), Zeit pro Tag
const plan3 = plan.map((d, i) => (i === 0 ? { ...d, eaters: ["joshua"], time: "20:15", time_by: "Joshua" } : d));
await call("/plan", { method: "PUT", body: { week: "2026-W46", plan: plan3, members: [{ id: "joshua", name: "Joshua" }, { id: "jo", name: "Jo" }] } });
const icsJo = await (await call("/cal/cal-secret.ics?me=jo", { pin: null })).text();
check((icsJo.match(/BEGIN:VEVENT/g) || []).length === 7 && icsJo.includes("X-WR-CALNAME:BringFresh Znacht (Jo)"), `persönliches Abo: nur Jos Abende (${(icsJo.match(/BEGIN:VEVENT/g) || []).length})`);
const icsJoshua = await (await call("/cal/cal-secret.ics?me=joshua", { pin: null })).text();
check(icsJoshua.includes("DTSTART;TZID=Europe/Zurich:20261109T201500") && icsJoshua.replace(/\r\n /g, "").includes("Zeit geändert von Joshua"), "Zeit pro Tag: 20:15 im Kalender, mit wer sie geändert hat");
await call("/plan", { method: "PUT", body: { week: "2026-W46", plan: plan.map((d, i) => (i === 0 ? { ...d, time: "23:30", extra_guests: 1 } : d)), members: [{ id: "joshua", name: "Joshua" }] } });
const icsLate = (await (await call("/cal/cal-secret.ics", { pin: null })).text()).replace(/\r\n /g, "");
check(icsLate.includes("DTSTART;TZID=Europe/Zurich:20261109T233000") && icsLate.includes("DTEND;TZID=Europe/Zurich:20261110T003000") && icsLate.includes("+ 1 Gast\\n"), "Znacht um 23:30 endet am nächsten Tag um 0:30 (nie «24:30»), «1 Gast»");
await call("/plan", { method: "PUT", body: { week: "2026-W46", plan: plan3, members: [{ id: "joshua", name: "Joshua" }, { id: "jo", name: "Jo" }] } });

// Neue kurze Adresse der App (docs/umzug-obsonare.md): genau diese, keine Vorschau-Adressen und nichts Ähnliches
for (const [origin, ok] of [["https://obsonare.pages.dev", true], ["https://abc.obsonare.pages.dev", false], ["https://obsonare-x.pages.dev", false], ["http://obsonare.pages.dev", false]]) {
  r = await worker.fetch(new Request("https://bf.example.workers.dev/wg", { headers: { Origin: origin, "X-WG-PIN": "1234" } }), env);
  check((r.headers.get("Access-Control-Allow-Origin") === origin) === ok, `CORS ${origin}: ${ok ? "erlaubt" : "gesperrt"}`);
}

// 4c. Test-Server: schreibt nur in die Liste «Home-test», nie in die WG-Liste
const stageEnv = { ...env, ONLY_LIST_NAME: "Neu-test,home test" }; // erster Name fehlt -> zweiter gilt (Liste noch nicht umbenannt)
const stageCall = (path, opts = {}) => worker.fetch(new Request("https://stage.example" + path, {
  method: opts.method || "GET",
  headers: { Origin: "https://bringfrisch-test.bringfrisch-worker.workers.dev", "Content-Type": "application/json", "X-WG-PIN": "1234" },
  body: opts.body ? JSON.stringify(opts.body) : undefined,
}), stageEnv);
store.set("bringList", "list-wg"); // selbst wenn die WG-Liste gespeichert ist …
r = await stageCall("/bring/lists");
check(r.headers.get("Access-Control-Allow-Origin") === "https://bringfrisch-test.bringfrisch-worker.workers.dev", "CORS für die Test-Seite");
ls = await r.json();
check(ls.active === "list-1" && ls.lists.length === 1 && ls.lists[0].name === "Home-test", "Test-Server zeigt nur «Home-test»");
r = await stageCall("/bring/target", { method: "PUT", body: { uuid: "list-wg" } });
check(r.status === 400, "Test-Server kann nicht auf die WG-Liste umgestellt werden");
const wgBefore = wgPuts.length;
await stageCall("/bring/sync", { method: "POST", body: { items: [{ name: "Stage Test", spec: "1 Stk" }] } });
check(wgPuts.length === wgBefore && bringList.some(x => x.name === "Stage Test"), "Test-Server schreibt in «Home-test», nicht in die WG-Liste");
store.delete("bringList");

// 4d. Rezeptbild für die Wochenwahl: einmal von der Seite holen, im Server ablegen, nur mit PIN
const IMG_PAGE = "https://fooby.ch/de/rezepte/1/bild";
r = await call("/img?url=" + encodeURIComponent(IMG_PAGE), { pin: "falsch" });
check(r.status === 401, "Bild nur mit WG-PIN");
r = await call("/img?url=" + encodeURIComponent(IMG_PAGE));
const img1 = new Uint8Array(await r.arrayBuffer());
check(r.status === 200 && r.headers.get("Content-Type") === "image/jpeg" && img1.length === 6 && imgFetches === 1, `Bild von der Rezeptseite geholt (og:image, relativ + &amp;) (${r.status})`);
r = await call("/img?url=" + encodeURIComponent(IMG_PAGE));
check(r.status === 200 && (await r.arrayBuffer()).byteLength === 6 && imgFetches === 1, "zweites Mal aus dem Speicher (kein neuer Abruf)");
r = await call("/img?url=" + encodeURIComponent("https://fooby.ch/de/rezepte/2/ohne"));
await call("/img?url=" + encodeURIComponent("https://fooby.ch/de/rezepte/2/ohne"));
check(r.status === 204 && imgFetches === 2, "Seite ohne Bild: 204 (leer, kein Fehler), und der Server fragt nicht nochmals");
check((await call("/img?url=" + encodeURIComponent("http://localhost/x"))).status === 400, "nur normale https-Seiten");
const BB = "https://www.bettybossi.ch/de/rezepte/rezept/gross-1/";
const bbKey = "img:" + [...new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(BB)))].map(b => b.toString(16).padStart(2, "0")).join("");
store.set(bbKey, ""); kvOpts.set(bbKey, { metadata: { none: true } }); // «kein Bild» aus der alten Version (Bild war zu gross)
r = await call("/img?url=" + encodeURIComponent(BB));
check(r.status === 200 && (await r.arrayBuffer()).byteLength === 4 && imgFetches === 3, `Betty Bossi: kleine Fassung (-B640) statt 2 MB; altes «kein Bild» wird neu geprüft (${r.status}, ${imgFetches})`);
const JM = "https://joelundmuriel.ch/blogs/rezepte/udon", GM = "https://www.gemuese.ch/rezepte/nudeln";
const jmKey = "img:" + [...new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(JM)))].map(b => b.toString(16).padStart(2, "0")).join("");
store.set(jmKey, ""); kvOpts.set(jmKey, { metadata: { none: true, v: 2 } }); // «kein Bild» von vor dem Fix
r = await call("/img?url=" + encodeURIComponent(JM));
check(r.status === 200 && r.headers.get("Content-Type") === "image/webp" && (await r.arrayBuffer()).byteLength === 7 && imgFetches === 4, `Joël & Muriel: https-Bild statt http, 640 px über Shopify; altes «kein Bild» (v2) neu geprüft – Issue #9 (${r.status}, ${imgFetches})`);
r = await call("/img?url=" + encodeURIComponent(GM));
check(r.status === 200 && (await r.arrayBuffer()).byteLength === 5 && imgFetches === 5, `gemuese.ch ohne og:image: erstes Foto der Seite, 640×360 – Issue #9 (${r.status}, ${imgFetches})`);
await backup(env, new Date("2026-11-10T03:00:00Z"));
// Früher gespeicherte Fotos der WG (Funktion entfernt 29.12.) bleiben liegen, kommen aber nicht in die Sicherung
{
  const old = ["foto:custom-1", "w:andere:foto:custom-1"];
  for (const k of old) store.set(k, new Uint8Array([255, 216, 255]));
  await backup(env, new Date("2026-11-09T03:00:00Z"));
  check(!Object.keys(JSON.parse(store.get("backup:2026-11-09")).keys).some(k => /foto:/.test(k)) && old.every(k => store.has(k)), "Sicherung ohne alte Fotos, Fotos bleiben gespeichert");
  for (const k of [...old, "backup:2026-11-09"]) store.delete(k);
}
// Verkleinerte Fassung vom Handy (Joshua 19.11.: komprimiert auf Cloudflare): ersetzt nur ein vorhandenes, grösseres Original
const putImg = (link, bytes, type = "image/jpeg", pin = "1234") => worker.fetch(new Request("https://bf.example.workers.dev/img?url=" + encodeURIComponent(link), {
  method: "PUT", headers: { Origin: ORIGIN, "Content-Type": type, ...(pin ? { "X-WG-PIN": pin } : {}) }, body: new Uint8Array(bytes) }), env);
check((await putImg(IMG_PAGE, [255, 216, 255, 0], "image/jpeg", "falsch")).status === 401, "Bild hochladen nur mit PIN");
check((await putImg(IMG_PAGE, [1, 2, 3], "image/jpeg")).status === 400 && (await putImg(IMG_PAGE, [255, 216, 255, 0], "image/png")).status === 400, "nur echte JPEG/WebP");
check((await putImg(IMG_PAGE, [255, 216, 255, 0, 0, 0, 0, 0])).status === 204, "grössere Fassung: angenommen, aber nicht gespeichert");
r = await call("/img?url=" + encodeURIComponent(IMG_PAGE));
check((await r.arrayBuffer()).byteLength === 6 && !r.headers.get("X-Img-Small"), "Original bleibt, wenn die neue Fassung nicht kleiner ist");
check((await putImg(IMG_PAGE, [255, 216, 255, 0])).status === 204, "kleinere Fassung hochgeladen");
r = await call("/img?url=" + encodeURIComponent(IMG_PAGE));
check(r.status === 200 && (await r.arrayBuffer()).byteLength === 4 && r.headers.get("X-Img-Small") === "1" && imgFetches === 5, "danach liefert der Server die kleine Fassung (X-Img-Small), ohne neuen Abruf");
const newKey = "img:" + [...new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode("https://fooby.ch/de/rezepte/99/neu")))].map(b => b.toString(16).padStart(2, "0")).join("");
check((await putImg("https://fooby.ch/de/rezepte/99/neu", [255, 216, 255, 0])).status === 204 && !store.has(newKey), "ohne vorhandenes Original wird nichts angelegt (niemand schiebt fremde Bilder unter)");
check(!Object.keys(JSON.parse(store.get("backup:2026-11-10")).keys).some(k => k.startsWith("img:")), "Bilder nicht in der täglichen Sicherung");

// 5. Rezept-Link
r = await call("/recipe?url=" + encodeURIComponent("https://www.bettybossi.ch/de/rezepte/rezept/zwiebelsuppe-10010500/"));
const rec = await r.json();
check(rec.title === "Zwiebelsuppe" && rec.servings === 4 && rec.minutes === 46 && rec.ingredients.length === 2, "Rezept-Link wird ausgelesen");
check(rec.nutrition && rec.nutrition.kcal === 312 && rec.nutrition.protein === 10 && rec.nutrition.fat === 18 && rec.nutrition.carbs === 25 && rec.nutrition.src === "seite", `Nährwerte der Rezeptseite (schema.org nutrition, «9,5 g») werden pro Portion übernommen (${JSON.stringify(rec.nutrition)})`);
r = await call("/recipe?url=" + encodeURIComponent("https://www.swissmilk.ch/de/rezepte/x/"));
const sm = await r.json();
check(sm.title === "Auberginenrollen" && sm.ingredients.join("|") === "50 g Ingwer|2 Auberginen", `Swissmilk: Titel und Zutaten aus den Tabellenzeilen, ohne Bratpfanne (${sm.title}: ${sm.ingredients})`);
check(sm.nutrition && sm.nutrition.kcal === 450 && sm.nutrition.protein === 17, `Swissmilk: Nährwerte aus Microdata (${JSON.stringify(sm.nutrition)})`);
r = await call("/recipe?url=" + encodeURIComponent("Schau mal: https://blog.example.ch/roesti 😋"));
const bl = await r.json();
check(bl.title === "Omas Rösti" && bl.servings === 2 && bl.ingredients.length === 2, "jede Rezeptseite geht, Link aus geteiltem Text, &#246; wird ö");
check(bl.nutrition === null, "Seite ohne Nährwerte: nutrition = null (die App schätzt dann aus den Zutaten)");
r = await call("/recipe?url=" + encodeURIComponent("https://www.gemuese.ch/rezepte/gemuese-risotto"));
const gm = await r.json();
check(r.status === 200 && gm.title === "Gemüse-Risotto" && gm.servings === 4 && gm.minutes === 40 && gm.ingredients.join("|") === "2 EL Butter|1 Zwiebel, fein gehackt|Salz, Pfeffer", `gemuese.ch: Zutaten aus dem HTML, ohne «Saison»-Vermerk (${gm.title}: ${gm.ingredients})`);
r = await call("/recipe?url=" + encodeURIComponent("http://localhost:8787/x"));
check(r.status === 400, "interne Adressen werden abgelehnt");
r = await call("/recipe?url=" + encodeURIComponent("nur Text ohne Link"));
check(r.status === 400, "Text ohne Link: klare Meldung");

// 6. Tägliche Sicherung (Cron)
const b1 = await backup(env, new Date("2026-11-10T03:00:00Z"));
const snap = JSON.parse(store.get("backup:2026-11-10"));
check(b1.count > 0 && snap.keys.plan && snap.keys.vorrat, `Sicherung enthält Plan und Vorrat (${b1.count} Einträge)`);
check(kvOpts.get("backup:2026-11-10").expirationTtl === 30 * 86400, "Sicherung läuft nach 30 Tagen ab");
await worker.scheduled({ scheduledTime: Date.parse("2026-11-11T03:00:00Z") }, env);
check(!JSON.parse(store.get("backup:2026-11-11")).keys["backup:2026-11-10"], "Sicherung sichert keine alten Sicherungen");
r = await call("/backup");
check((await r.json()).days.join() === "2026-11-11,2026-11-10", "/backup listet die Tage, neueste zuerst");
r = await call("/backup/2026-11-10");
check(r.status === 200 && (await r.json()).keys.vorrat, "/backup/:tag liefert die Sicherung");
r = await call("/backup/2026-11-10", { pin: "falsch" });
check(r.status === 401, "Sicherung nur mit PIN");

// 7. Zweite WG (gleicher Server, eigene Daten, gleicher Bot mit eigener Bring!-Liste)
store.set("wgs:sonnenhof", JSON.stringify({ name: "Sonnenhof", salt: "s1", pinHash: await pinHash("s1", "9876"), calToken: "cal-sonnenhof-0123456789" }));
store.set("cal:cal-sonnenhof-0123456789", "sonnenhof");
const sh = (path, o = {}) => call(path, { wg: "Sonnenhof", pin: "9876", ...o });
r = await sh("/wg");
check(r.status === 200 && (await r.json()).name === "Sonnenhof", "zweite WG: WG-Name (gross/klein egal) + PIN verbindet");
r = await call("/wg", { wg: "sonnenhof", pin: "1234" });
check(r.status === 401, "zweite WG: PIN der ersten WG passt nicht");
r = await call("/wg", { wg: "gibtsnicht", pin: "9876" });
check(r.status === 401, "unbekannte WG -> 401");
r = await sh("/settings");
check((await r.json()).settings === null, "zweite WG sieht die Einstellungen der ersten nicht");
const mainPlanBefore = store.get("plan");
r = await sh("/plan", { method: "PUT", body: { week: "2026-W46", plan: Array.from({ length: 7 }, (_, i) => ({ title: i ? "" : "Sonnenhof-Risotto", eaters: ["mia"] })), members: [{ id: "mia", name: "Mia" }] } });
check(r.status === 200 && store.get("plan") === mainPlanBefore && JSON.parse(store.get("w:sonnenhof:plan")).plan[0].title === "Sonnenhof-Risotto", "Plan der zweiten WG liegt getrennt");
await sh("/week/2026-W46/vote/mia", { method: "PUT", body: { likes: ["x"] } });
check(!(await (await call("/week/2026-W46")).json()).votes.mia && (await (await sh("/week/2026-W46")).json()).votes.mia, "Stimmen getrennt pro WG");
check(!(await (await call("/popular")).json()).weeks["2026-W46"].x && (await (await sh("/popular")).json()).weeks["2026-W46"].x === 1, "Beliebtheit bleibt in der eigenen WG");
r = await sh("/bring/list");
check(r.status === 409, "zweite WG ohne gewählte Liste schreibt nirgends hin (409)");
r = await sh("/bring/lists");
ls = await r.json();
check(ls.active === null && ls.lists.map(l => l.uuid).join() === "list-1,list-sh", `zweite WG sieht die Liste der ersten nicht, aber die Spielwiese (${ls.lists.map(l => l.name)})`);
r = await sh("/bring/target", { method: "PUT", body: { uuid: "list-wg" } });
check(r.status === 400, "zweite WG kann die Liste der ersten nicht wählen");
r = await sh("/bring/target", { method: "PUT", body: { uuid: "list-1" } });
check(r.status === 200 && store.get("w:sonnenhof:bringList") === "list-1" && !store.has("listowner:list-1"), "zweite WG ohne eigene Liste: «Home-test» zum Ausprobieren, gehört ihr nicht");
r = await sh("/bring/target", { method: "PUT", body: { uuid: "list-sh" } });
check(r.status === 200 && store.get("w:sonnenhof:bringList") === "list-sh" && store.get("listowner:list-sh") === "sonnenhof", "zweite WG wählt ihre Liste");
ls = await (await call("/bring/lists")).json();
check(!ls.lists.some(l => l.uuid === "list-sh"), "erste WG sieht die Liste der zweiten nicht mehr");
r = await call("/cal/cal-sonnenhof-0123456789.ics", { pin: null });
check(r.status === 200 && (await r.text()).includes("Sonnenhof-Risotto"), "Kalender-Abo der zweiten WG zeigt ihren Plan");
check((await (await sh("/cal-link")).json()).url.endsWith("/cal/cal-sonnenhof-0123456789.ics"), "Kalender-Link pro WG");

// 7b. Geteilte Rezepte: eigene Rezepte sind für alle WGs sichtbar (ausser abgewählt), Stimmen bleiben pro WG
{
const smem = [{ id: "a", name: "A" }];
const srec = (id, title, extra = {}) => ({ id, title, diet: "vegi", servings: 4, ingredients: [{ name: "Lauch", amount: "500", unit: "g" }], ...extra });
r = await call("/settings", { method: "PUT", body: { settings: { members: smem, customRecipes: [srec("custom-1", "Mamas Lauchgratin", { instructions: "Ofen 200°", nutrition: { kcal: 480, protein: 21, fat: 30, carbs: 28, src: "seite" } }), srec("custom-2", "Geheimrezept", { shared: false }), srec("custom-3", "Unsinn-Werte", { nutrition: { kcal: "viel", protein: 99999 } })] } } });
check(r.status === 200, "erste WG speichert zwei eigene Rezepte (eins nicht geteilt)");
let shr = await (await sh("/recipes/shared")).json();
const got = shr.recipes.find(x => x.title === "Mamas Lauchgratin");
check(!!got && got.id.startsWith("x-") && got.id.endsWith("-custom-1") && got.shared_from === true && got.ingredients[0].name === "Lauch" && got.instructions === "Ofen 200°", `zweite WG sieht das geteilte Rezept der ersten (${got && got.id}), ohne WG-Namen`);
check(!shr.recipes.some(x => x.title === "Geheimrezept"), "abgewähltes Rezept bleibt in der eigenen WG");
check(got && got.nutrition && got.nutrition.kcal === 480 && got.nutrition.protein === 21, "geteiltes Rezept behält die Nährwerte der Rezeptseite");
{
  const swap = { name: "Rote Linsen", unit: "g", amount: 60, bring_cat: "Vorrat & Konserven" };
  const kept = { quick: true, no_addons: true, no_salad: true, vegi_swap: swap, primary_vegetables: ["lauch"], ingredients: [{ name: "Milch", amount: "2", unit: "dl", bring_cat: "Milch & Käse" }] };
  await call("/settings", { method: "PUT", body: { settings: { members: smem, customRecipes: [srec("custom-7", "Mein Müesli", { ...kept, meat_swap: { name: "", amount: "viel" } })] } } });
  const m = (await (await sh("/recipes/shared")).json()).recipes.find(x => x.title === "Mein Müesli");
  check(Object.entries(kept).every(([k, v]) => JSON.stringify(m[k]) === JSON.stringify(v)) && !m.meat_swap, "geteiltes Rezept behält, was zum Gericht gehört (kein Salat, kein Speck, Vegi-Ersatz, Abteilung)");
  await call("/settings", { method: "PUT", body: { settings: { members: smem, customRecipes: [srec("custom-1", "Mamas Lauchgratin")] } } });
}
check(shr.recipes.some(x => x.title === "Unsinn-Werte" && !x.nutrition), "unbrauchbare Nährwerte werden beim Teilen weggelassen");
check((await (await call("/recipes/shared")).json()).recipes.length === 0, "eigene Rezepte kommen nicht doppelt zurück");
r = await sh("/settings", { method: "PUT", body: { settings: { members: smem, customRecipes: [srec("custom-1", "Sonnenhof-Curry")] } } });
const fromMain = (await (await call("/recipes/shared")).json()).recipes;
check(fromMain.length === 1 && fromMain[0].title === "Sonnenhof-Curry" && fromMain[0].shared_from === true && !JSON.stringify(fromMain).includes("Sonnenhof\""), "erste WG sieht das Rezept der zweiten (gleiche eigene id, trotzdem getrennt)");
check((await (await sh("/recipes/shared")).json()).recipes.some(x => x.title === "Mamas Lauchgratin"), "zweite WG überschreibt die Rezepte der ersten nicht");
r = await call("/settings", { method: "PUT", body: { settings: { members: smem, customRecipes: [] } } });
check(!(await (await sh("/recipes/shared")).json()).recipes.some(x => x.title === "Mamas Lauchgratin"), "gelöschtes Rezept verschwindet auch bei den anderen");
r = await call("/recipes/shared", { pin: "0000" });
check(r.status === 401, "geteilte Rezepte nur mit PIN");
// Test-Server: liest die geteilten Rezepte des WG-Servers mit (SHARED_SRC), schreibt nie hinein
const src = new Map([["shared:index", JSON.stringify(["allmen", "sonnenhof"])], ["shared:allmen", JSON.stringify({ name: "Allmen", recipes: [srec("custom-9", "Allmen-Rösti")] })]]);
const srcPuts = [];
env.SHARED_SRC = { async get(k, t) { const v = src.get(k); return v == null ? null : t === "json" ? JSON.parse(v) : v; }, async put(k) { srcPuts.push(k); } };
const viaSrc = (await (await call("/recipes/shared")).json()).recipes;
delete env.SHARED_SRC;
check(viaSrc.some(x => x.title === "Allmen-Rösti" && x.id === "x-allmen-custom-9" && x.shared_from) && viaSrc.filter(x => x.title === "Sonnenhof-Curry").length === 1 && !srcPuts.length,
  "Test-Server zeigt auch die geteilten Rezepte des WG-Servers (ohne Doppelte, ohne zu schreiben)");
}
// 7c. Einladungslink: Box (verschlüsselter PIN) nur mit PIN ablegen, ohne PIN abholen; 7 Tage, falsche id = 404
{
  const id = "a".repeat(64), sid = "b".repeat(64);
  r = await call("/invite", { method: "POST", pin: "0000", body: { id, iv: "x", box: "y" } });
  check(r.status === 401, "Einladung anlegen nur mit PIN");
  r = await call("/invite", { method: "POST", body: { id: "kurz", iv: "x", box: "y" } });
  check(r.status === 400, "Einladung mit ungültiger id abgelehnt");
  r = await call("/invite", { method: "POST", body: { id, iv: "iv1", box: "box1" } });
  check(r.status === 200 && kvOpts.get(`inv:${id}`).expirationTtl === 7 * 86400 && !store.get(`inv:${id}`).includes("1234"), "Einladung abgelegt: 7 Tage, ohne PIN im Speicher");
  r = await call(`/join/${id}`, { pin: null });
  let j = await r.json();
  check(r.status === 200 && j.box === "box1" && j.iv === "iv1" && j.wg === "", `Einladung ohne PIN abholen (erste WG: ohne Namen, ${JSON.stringify(j.wg)})`);
  r = await call(`/join/${"c".repeat(64)}`, { pin: null });
  check(r.status === 404, "unbekannte Einladung -> 404");
  await sh("/invite", { method: "POST", body: { id: sid, iv: "iv2", box: "box2" } });
  j = await (await call(`/join/${sid}`, { pin: null })).json();
  check(j.wg === "sonnenhof", "Einladung der zweiten WG nennt ihren Namen");
}
// 7d. Neue WG gründen (Seite neue-wg.html): nur mit dem PIN der ersten WG, PIN nur als Hash, Einladung gleich dabei
{
  const neu = (b, o = {}) => call("/wgs", { method: "POST", body: b, ...o });
  check((await neu({ name: "Neuhof", pin: "4711" }, { pin: "0000" })).status === 401, "neue WG: falscher Freigabe-PIN -> 401");
  check((await neu({ name: "Neuhof", pin: "4711" }, { wg: "Sonnenhof", pin: "9876" })).status === 403 && !store.has("wgs:neuhof"), "neue WG: andere WGs dürfen keine anlegen");
  check((await neu({ name: "Neuhof", pin: "1" })).status === 400 && (await neu({ name: "!!", pin: "4711" })).status === 400, "neue WG: zu kurzer PIN / leerer Name abgelehnt");
  check((await neu({ name: "sonnenhöf", pin: "4711" })).status === 409 && (await neu({ name: "Allmen", pin: "4711" })).status === 409, "neue WG: vergebener oder reservierter Name -> 409");
  const id = "d".repeat(64);
  const readAs = KV.get, missed = [];
  KV.get = async (k, t) => { if (!store.has(k)) missed.push(k); return readAs(k, t); };
  r = await neu({ name: "Neuhof", pin: "4711", invite: { id, iv: "iv", box: "box" } });
  KV.get = readAs;
  check(!missed.includes("wgs:neuhof"), "neue WG: vorher nicht einzeln gelesen (KV merkt sich sonst 60 s «gibt es nicht», der Link geht dann nicht)");
  check(r.status === 200 && (await r.json()).slug === "neuhof" && !store.get("wgs:neuhof").includes("4711"), "neue WG angelegt, PIN nur als Hash");
  check((await call("/wg", { wg: "Neuhof", pin: "4711" })).status === 200 && (await call("/wg", { wg: "Neuhof", pin: "4712" })).status === 401, "neue WG: Anmelden geht nur mit ihrem PIN");
  check((await (await call(`/join/${id}`, { pin: null })).json()).wg === "neuhof", "neue WG: erste Einladung führt in die neue WG");
  check(store.get("cal:" + JSON.parse(store.get("wgs:neuhof")).calToken) === "neuhof", "neue WG: Kalender-Link eingetragen");
}
env.MAIN_WG = "Bärenhaus";
r = await call("/wg", { wg: "barenhaus" });
check(r.status === 200 && (await r.json()).main, "erste WG geht auch mit ihrem Namen (Umlaute egal)");
env.MAIN_WG = "allmen,wg1";
r = await call("/wg", { wg: "WG1" });
check(r.status === 200 && (await r.json()).main, "erste WG: alter Name (wg1) geht weiter");
r = await call("/wg", { wg: "Allmen" });
check(r.status === 200 && (await r.json()).name === "allmen", "erste WG: neuer Name (Allmen) geht");
store.set("listowner:list-wg", "wg1");
ls = await (await call("/bring/lists", { wg: "allmen" })).json();
check(ls.lists.some(l => l.uuid === "list-wg"), "Liste, die unter altem Namen gewählt wurde, bleibt wählbar");
delete env.MAIN_WG;
await call("/wg", { wg: "Gibtsnicht", pin: "0000" });
const snap0 = { has: p => [...store.keys()].some(k => k.startsWith(p)) };
for (let i = 0; i < 10; i++) await call("/wg", { wg: "Sonnenhof", pin: "0000" });
r = await sh("/wg");
check(r.status === 429, "nach 10 falschen PINs ist die WG kurz gesperrt");
// Bring!-Anmeldung wird gemerkt: kein neuer Login pro Aufruf; lehnt Bring! sie ab (401), einmal frisch anmelden
{
  const logins = () => bringCalls.filter(c => c.url.endsWith("/bringauth")).length;
  await call("/bring/list");
  const n = logins();
  await call("/bring/list"); await call("/bring/list");
  check(logins() === n, `zwei weitere Aufrufe ohne neuen Bring!-Login (${logins() - n})`);
  expireToken = true; // Bring! kennt die gemerkte Anmeldung nicht mehr
  r = await call("/bring/list");
  check(r.status === 200 && logins() === n + 1, `abgelaufene Anmeldung: einmal neu angemeldet, Aufruf klappt (${r.status}, ${logins() - n})`);
  const snapT = JSON.parse(store.get("backup:" + (await backup(env, new Date("2026-11-13T03:00:00Z"))).day)).keys;
  check(store.has("bringtoken") && !("bringtoken" in snapT), "gemerkte Anmeldung liegt im Speicher, aber nicht in der Sicherung");
}
// Abgleich: «base» = Stempel, auf dem die Änderung aufbaut
{
  const week7 = t => Array.from({ length: 7 }, (_, i) => ({ title: t + i, eaters: [] }));
  let p = await (await call("/plan", { method: "PUT", body: { week: "2026-W46", plan: week7("a") } })).json();
  const first = p.updated;
  p = await (await call("/plan", { method: "PUT", body: { week: "2026-W46", plan: week7("b"), base: first } })).json();
  check(p.ok && p.updated > first, "Plan mit passendem «base» wird gespeichert, Stempel steigt");
  r = await call("/plan", { method: "PUT", body: { week: "2026-W46", plan: week7("c"), base: first } });
  const conflict = await r.json();
  check(r.status === 409 && conflict.conflict && conflict.plan[0].title === "b0" && conflict.updated === p.updated, "veraltetes «base»: 409 mit dem aktuellen Stand, nichts überschrieben");
  r = await call("/plan", { method: "PUT", body: { week: "2026-W46", plan: week7("d") } });
  check(r.status === 200 && (await (await call("/plan")).json()).plan[0].title === "d0", "ohne «base» (ältere App) wie bisher: neuer Stand ersetzt den alten");
  r = await call("/vorrat", { method: "PUT", body: { staples: [{ name: "x" }], base: 1 } });
  check(r.status === 409 || r.status === 200, "Vorrat nimmt «base» an");
  r = await call("/settings", { method: "PUT", body: { settings: { members: [{ id: "a", name: "A" }] }, base: 12345 } });
  check(r.status === 409, "Einstellungen: veraltetes «base» wird abgelehnt");
  // Die App kennt schon einen neueren Stand als der Speicher gerade liefert (KV liest kurz nach dem Speichern alt): kein Konflikt
  const cur = await (await call("/plan")).json();
  r = await call("/plan", { method: "PUT", body: { week: "2026-W46", plan: week7("e"), base: cur.updated + 5000 } });
  const later = await r.json();
  check(r.status === 200 && later.updated > cur.updated + 5000, "«base» neuer als der gelesene Stand: wird gespeichert, Stempel liegt darüber");
}
check(!snap0.has("fail:gibtsnicht:"), "unbekannter WG-Name schreibt nichts in den Speicher (Gratis-Kontingent)");
// Sperre gilt pro Absender: ein anderes Handy (andere IP) kommt weiter rein
const from = (ip, pin) => worker.fetch(new Request("https://bf.example.workers.dev/wg", { headers: { Origin: ORIGIN, "X-WG-PIN": pin, "CF-Connecting-IP": ip } }), env);
for (let i = 0; i < 10; i++) await from("203.0.113.9", "0000");
r = await from("203.0.113.9", "1234");
check(r.status === 429, "erste WG: nach 10 falschen PINs ist dieser Absender gesperrt (auch mit richtigem PIN)");
r = await from("198.51.100.7", "1234");
check(r.status === 200, "erste WG: andere Absender sind nicht mitgesperrt");
// Rezept-Link: Weiterleitungen werden geprüft
r = await call("/recipe?url=" + encodeURIComponent("https://fooby.ch/de/intern"));
check(r.status === 400 && internFetches === 0, `Weiterleitung auf eine interne Adresse wird nicht abgerufen (${r.status})`);
r = await call("/img?url=" + encodeURIComponent("https://fooby.ch/de/weiter"));
check(r.status === 204, `normale Weiterleitung wird gefolgt, Seite ohne Bild = 204 (${r.status})`);
// Bring! liest kurz nach dem Schreiben noch alt: eben Gesetztes bleibt dem Bot und lässt sich wegnehmen
{
  const has = n => bringList.some(x => x.name === n);
  staleList = JSON.parse(JSON.stringify(bringList)); staleReads = 3; // Sync liest 2× (vorher, nachher), dann /bring/list
  r = await call("/bring/sync", { method: "POST", body: { items: [{ name: "Stale1", spec: "1 Stk" }] } });
  check(r.status === 200 && has("Stale1"), "Stale1 steht auf Bring! (Nachher-Lesen war veraltet)");
  const l = await (await call("/bring/list")).json();
  check(!l.items.includes("Stale1") && l.mine.includes("Stale1"), "veraltetes Lesen: Stale1 fehlt in der Liste, gehört aber weiter dem Bot");
  staleReads = 1;
  r = await (await call("/bring/remove", { method: "POST", body: { names: ["Stale1"] } })).json();
  check(r.removed === 1 && !has("Stale1"), `Rückgängig trotz veraltetem Lesen: Stale1 wirklich weg (${JSON.stringify(r)})`);
  // Schon gesehen, dann gekauft und von jemand anderem neu eingetragen: gehört nicht mehr dem Bot
  staleReads = 0;
  await call("/bring/sync", { method: "POST", body: { items: [{ name: "Seen1", spec: "1 Stk" }] } });
  bringList.splice(bringList.findIndex(x => x.name === "Seen1"), 1); // gekauft
  await call("/bring/list");
  bringList.push({ name: "Seen1", specification: "von Lukas", uuid: "u-lukas" });
  r = await (await call("/bring/remove", { method: "POST", body: { names: ["Seen1"] } })).json();
  check(r.notMine.includes("Seen1") && has("Seen1"), "gekauft und neu eingetragen: gehört Lukas, Bot lässt es stehen");
  bringList.splice(bringList.findIndex(x => x.name === "Seen1"), 1);
}
// In Bring! abgehakt = gekauft (Issue #93): pro Woche gemerkt, nie doppelt, Wegnehmen durch den Bot zählt nicht
{
  const rows = [{ name: "Freilandeier", unit: "Stk", amount: 6 }], W = "2026-W46";
  const key = [...store.keys()].find(k => k.startsWith("bot:")), older = () => { const o = JSON.parse(store.get(key)); Object.values(o).forEach(x => { x.t -= 2 * 60000; }); store.set(key, JSON.stringify(o)); };
  const send = (name, more = {}) => call("/bring/sync", { method: "POST", body: { items: [{ name, spec: "6 Stk", w: W, rows, ...more }] } });
  const tick = name => bringList.splice(bringList.findIndex(x => x.name === name), 1);
  const get = async () => (await call("/bring/list")).json();
  const sum = l => Object.values((l.bought || {})[W] || {}).flat().reduce((n, x) => n + x.amount, 0);
  await send("Kauf1");
  let l = await get();
  check(l.mineDetails.some(x => x.name === "Kauf1" && x.w === W && x.rows[0].amount === 6) && sum(l) === 0, "gesendet: Woche und Zeilen gemerkt, noch nichts gekauft");
  tick("Kauf1");
  check(sum(await get()) === 0, "eben gesendet und nicht auf der Liste: Bring! liest noch alt, gilt nicht als gekauft");
  older();
  const before = store.get(key);
  check(sum(await get()) === 6, "abgehakt = gekauft");
  store.set(key, before); // zweites Handy sah gleichzeitig nach
  check(sum(await get()) === 6, "zwei Handys gleichzeitig: nur einmal gezählt");
  await send("Kauf1"); older(); tick("Kauf1"); await send("Kauf1");
  check(sum(await get()) === 12, "abgehakt und gleich neu gesendet: das Alte ist gekauft");
  await call("/bring/remove", { method: "POST", body: { names: ["Kauf1"] } });
  check(sum(await get()) === 12, "vom Bot weggenommen ist nicht gekauft");
  await send("Kauf2", { w: "quatsch" }); older(); tick("Kauf2");
  check(sum(await get()) === 12, "ohne gültige Woche (Vorrat, altes Handy): wie bisher nur vergessen");
  r = await (await call("/bring/unbuy", { method: "POST", body: { week: W, name: "freilandeier", unit: "Stk" } })).json();
  check(r.ok && sum(r) === 0 && sum(await get()) === 0, "doch nicht gekauft: Zeile wieder frei");
}
const b3 = await backup(env, new Date("2026-11-12T03:00:00Z"));
const snap3 = JSON.parse(store.get("backup:2026-11-12")).keys;
check(snap3["w:sonnenhof:plan"] && !snap3["lock:sonnenhof"], `Sicherung enthält die zweite WG, keine Sperren (${b3.count})`);

// --- Test-Freigabe (freigabe.js): GitHub nachgebaut, nichts geht ins Internet
{
  const gh = { main: "abc1234def", tags: [{ name: "v1.13.2", commit: { sha: "0ld0000" } }, { name: "v1.9.9", commit: { sha: "x" } }], refs: [], issues: [], status: 201 };
  const before = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    if (!url.startsWith("https://api.github.com/repos/JODBaer/BringFresch")) return before(url, init);
    if (!/^Bearer tok-gh$/.test(init.headers.Authorization)) return Response.json({ message: "Bad credentials" }, { status: 401 });
    const p = url.slice("https://api.github.com/repos/JODBaer/BringFresch".length);
    if (p.startsWith("/tags")) return Response.json(gh.tags);
    if (p === "/commits/main") return Response.json({ sha: gh.main });
    if (p === "/git/refs" && init.method === "POST") { gh.refs.push(JSON.parse(init.body)); return Response.json({}, { status: 201 }); }
    if (p === "/issues" && init.method === "POST") { gh.issues.push(JSON.parse(init.body)); return Response.json({ number: 7, html_url: "https://github.com/JODBaer/BringFresch/issues/7" }, { status: 201 }); }
    return Response.json({ message: "Not Found" }, { status: 404 });
  };
  const rel = (path, { body, pin = "1234", token = "tok-gh" } = {}) => worker.fetch(new Request("https://stage.example" + path, {
    method: body ? "POST" : "GET",
    headers: { Origin: ORIGIN, "X-WG-PIN": pin, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), { ...env, RELEASE_TOKEN: token || undefined });

  r = await rel("/release/status?sha=abc1234", { token: "" });
  check((await r.json()).enabled === false, "Freigabe: ohne RELEASE_TOKEN (WG-Server) abgeschaltet");
  r = await rel("/release/approve", { body: { sha: "abc1234" }, token: "" });
  check(r.status === 501 && gh.refs.length === 0, "Freigabe: WG-Server setzt nie einen Tag");
  r = await rel("/release/approve", { body: { sha: "abc1234" }, pin: "9999" });
  check(r.status === 401 && gh.refs.length === 0, "Freigabe: falsche PIN -> nichts");
  r = await rel("/release/status?sha=abc1234");
  let d = await r.json();
  check(d.enabled && d.tag === "v1.13.2" && !d.released, "Freigabe: Status kennt den letzten Release (v1.13.2 vor v1.9.9)");
  r = await rel("/release/approve", { body: { sha: "fff9999" } });
  check(r.status === 409 && gh.refs.length === 0, "Freigabe: anderer Stand als main -> 409, kein Tag (erst Neues anschauen)");
  r = await rel("/release/approve", { body: { sha: "abc1234" } });
  d = await r.json();
  check(d.ok && d.tag === "v1.14.0" && gh.refs[0]?.ref === "refs/tags/v1.14.0" && gh.refs[0]?.sha === "abc1234def", "Freigabe: neue Funktion -> v1.14.0 auf den Stand von main");
  gh.tags.unshift({ name: "v1.14.0", commit: { sha: "abc1234def" } });
  r = await rel("/release/approve", { body: { sha: "abc1234" } });
  d = await r.json();
  check(d.already && gh.refs.length === 1, "Freigabe: zweimal tippen setzt keinen zweiten Tag");
  check((await (await rel("/release/status?sha=abc1234")).json()).released, "Freigabe: Status zeigt «freigegeben»");
  r = await rel("/release/issue", { body: { text: "  " } });
  check(r.status === 400 && gh.issues.length === 0, "Problem melden: leerer Text -> nichts");
  r = await rel("/release/issue", { body: { text: "Kalender ruckelt\nauf dem iPhone", version: "1.13.3-test.3", sha: "abc1234" } });
  d = await r.json();
  check(d.number === 7 && gh.issues[0].title === "Test: Kalender ruckelt" && /1\.13\.3-test\.3/.test(gh.issues[0].body), "Problem melden: Issue mit Titel, Text und Version");
  r = await rel("/release/approve", { body: { sha: "abc1234" }, token: "abgelaufen" });
  check(r.status === 502 && /Token abgelaufen/.test((await r.json()).error), "Freigabe: abgelaufenes Token -> verständliche Meldung");
  globalThis.fetch = before;
}

// 9. Benachrichtigungen (Web Push): Stimme meldet sich bei den anderen, Ruhezeit, Anstupsen, Markt-Erinnerung, Kurzbefehl
{
  const sub = crypto.subtle, te = new TextEncoder();
  const b64 = b => Buffer.from(b).toString("base64url");
  const vk = await sub.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pubRaw = new Uint8Array(await sub.exportKey("raw", vk.publicKey));
  const vd = (await sub.exportKey("jwk", vk.privateKey)).d;
  const at = iso => ({ ...env, VAPID_PUBLIC: b64(pubRaw), VAPID_PRIVATE: vd, TEST_NOW: iso });
  const DAY = "2026-11-20T10:00:00Z"; // Fr 11:00 in Zürich
  const pcall = (path, { method = "GET", body, pin = "1234", now = DAY } = {}) => worker.fetch(new Request("https://bf.example.workers.dev" + path, {
    method, headers: { Origin: ORIGIN, "Content-Type": "application/json", ...(pin ? { "X-WG-PIN": pin } : {}) }, body: body ? JSON.stringify(body) : undefined,
  }), at(now));
  // Handys: eigener ECDH-Schlüssel + auth wie im Browser (PushManager)
  async function phone(name) {
    const k = await sub.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    const raw = new Uint8Array(await sub.exportKey("raw", k.publicKey)), auth = crypto.getRandomValues(new Uint8Array(16));
    return { name, k, raw, auth, endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, sub: { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: { p256dh: b64(raw), auth: b64(auth) } } };
  }
  const hk = async (salt, ikm, info, n) => new Uint8Array(await sub.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await sub.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), n * 8));
  async function open(ph, bodyBytes) { // wie der Browser: entschlüsseln (RFC 8291)
    const b = new Uint8Array(bodyBytes), salt = b.slice(0, 16), idlen = b[20], asPub = b.slice(21, 21 + idlen), ct = b.slice(21 + idlen);
    const shared = new Uint8Array(await sub.deriveBits({ name: "ECDH", public: await sub.importKey("raw", asPub, { name: "ECDH", namedCurve: "P-256" }, false, []) }, ph.k.privateKey, 256));
    const ikm = await hk(ph.auth, shared, new Uint8Array([...te.encode("WebPush: info\0"), ...ph.raw, ...asPub]), 32);
    const cek = await hk(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16), nonce = await hk(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12);
    const plain = new Uint8Array(await sub.decrypt({ name: "AES-GCM", iv: nonce }, await sub.importKey("raw", cek, "AES-GCM", false, ["decrypt"]), ct));
    return JSON.parse(new TextDecoder().decode(plain.slice(0, plain.lastIndexOf(2))));
  }
  let inbox = [], gone = "", bringDown = false;
  const before = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).startsWith("https://fcm.googleapis.com/")) { inbox.push({ url: String(url), init }); return new Response(null, { status: String(url) === gone ? 410 : 201 }); }
    if (bringDown && String(url).includes("getbring.com")) return new Response("kaputt", { status: 503 });
    return before(url, init);
  };
  const got = async ph => Promise.all(inbox.filter(m => m.url === ph.endpoint).map(m => open(ph, m.init.body)));
  const A = await phone("joshua"), L = await phone("leonie"), U = await phone("lukas");
  const wg4 = ["Joshua", "Leonie", "Lukas", "Jo"].map(n => ({ id: n.toLowerCase(), name: n, diet: "fleisch" }));
  await call("/settings", { method: "PUT", body: { settings: { members: wg4 } } });

  r = await call("/push/key");
  check(r.status === 501, "Push ohne VAPID-Secrets: 501 (App zeigt «noch nicht eingerichtet»)");
  r = await pcall("/push/key");
  check((await r.json()).key === b64(pubRaw), "Push: öffentlicher Schlüssel für die App");
  r = await pcall("/push", { method: "PUT", body: { id: "evil-phone-1", member: "joshua", sub: { endpoint: "https://evil.example/x", keys: { p256dh: "a", auth: "b" } } } });
  check(r.status === 400, "Push: nur Adressen der Push-Dienste (kein beliebiges Abrufen)");
  for (const [ph, prefs] of [[A, {}], [L, {}], [U, { voted: false }]]) {
    r = await pcall("/push", { method: "PUT", body: { id: `phone-${ph.name}`, member: ph.name, sub: ph.sub, prefs } });
    check(r.status === 200, `Push: ${ph.name} abonniert`);
  }
  check(JSON.parse(store.get("push:index")).main, "Push: WG im Verzeichnis für den Zeitplan");

  await pcall("/week/2026-W48/vote/leonie", { method: "PUT", body: { likes: ["a"] } });
  const a1 = await got(A);
  check(a1.length === 1 && a1[0].title === "Leonie hat für KW 48 gewählt" && a1[0].body === "Noch offen: Joshua, Lukas, Jo" && a1[0].open === "wahl", "Leonie wählt: Joshua bekommt «Leonie hat für KW 48 gewählt · Noch offen: Joshua, Lukas, Jo»");
  check(!(await got(L)).length && !(await got(U)).length, "nicht an Leonie selbst, nicht an Lukas (Schalter «Jemand hat gewählt» aus)");
  const auth = inbox[0].init.headers.Authorization, [, jwt] = auth.match(/t=([^,]+)/), [h, c, sig] = jwt.split(".");
  const okSig = await sub.verify({ name: "ECDSA", hash: "SHA-256" }, vk.publicKey, Buffer.from(sig, "base64url"), te.encode(`${h}.${c}`));
  check(okSig && JSON.parse(Buffer.from(c, "base64url")).aud === "https://fcm.googleapis.com" && inbox[0].init.headers["Content-Encoding"] === "aes128gcm", "VAPID-Ausweis gültig signiert, Inhalt verschlüsselt (aes128gcm)");
  inbox = [];
  await pcall("/week/2026-W48/vote/leonie", { method: "PUT", body: { likes: ["a", "b"] } });
  check(!inbox.length, "Stimme ändern: keine zweite Meldung");

  // Ruhezeit: Joshua wählt um 22:30 -> wartet bis 8:00
  await pcall("/week/2026-W48/vote/joshua", { method: "PUT", body: { likes: ["b"] }, now: "2026-11-20T21:30:00Z" });
  check(!inbox.length && JSON.parse(store.get("pushq")).length === 1, "Ruhezeit 21–8: Meldung wartet");
  await pushCron(at("2026-11-21T06:45:00Z"));
  check(!inbox.length, "7:45 noch Ruhe");
  await pushCron(at("2026-11-21T07:00:00Z"));
  const l1 = await got(L);
  check(l1.length === 1 && l1[0].title === "Joshua hat für KW 48 gewählt" && !store.has("pushq"), "8:00: Warteschlange gesendet (an Leonie)");
  inbox = [];

  // Anstupsen
  r = await pcall("/week/2026-W48/nudge", { method: "POST", body: { from: "joshua", to: ["lukas", "jo", "leonie"] } });
  let nd = await r.json();
  const u1 = await got(U);
  check(nd.sent.join() === "lukas" && nd.noDevice.join() === "jo" && nd.skipped.join() === "leonie", "Anstupsen: Lukas ja, Jo ohne Meldungen, Leonie hat schon gewählt");
  check(u1.length === 1 && u1[0].title === "Joshua stupst dich an 👋" && /KW 48/.test(u1[0].body), "Lukas bekommt «Joshua stupst dich an 👋»");
  nd = await (await pcall("/week/2026-W48/nudge", { method: "POST", body: { from: "leonie", to: ["lukas"] } })).json();
  check(nd.skipped.join() === "lukas" && (await got(U)).length === 1, "heute schon angestupst: kein zweites Mal");
  const wkInfo = await (await pcall("/week/2026-W48")).json();
  check(wkInfo.nudged.join() === "lukas" && ["joshua", "leonie", "lukas"].every(m => wkInfo.pushers.includes(m)), "Wochenwahl weiss, wer angestupst ist und wer Meldungen hat");
  nd = await (await pcall("/week/2026-W48/nudge", { method: "POST", body: { from: "leonie", to: ["lukas"] }, now: "2026-11-21T10:00:00Z" })).json();
  check(nd.sent.join() === "lukas", "am nächsten Tag geht es wieder");
  inbox = [];

  // Anstupser am Abend, danach noch in der Nacht gewählt: am Morgen kein «wartet noch auf dich» mehr
  await pcall("/week/2026-W49/nudge", { method: "POST", body: { from: "leonie", to: ["lukas", "joshua"] }, now: "2026-11-24T20:30:00Z" });
  await pcall("/week/2026-W49/vote/lukas", { method: "PUT", body: { likes: ["a"] }, now: "2026-11-24T21:00:00Z" });
  await pushCron(at("2026-11-25T07:00:00Z"));
  check(!(await got(U)).some(m => /stupst/.test(m.title)) && (await got(A)).some(m => /stupst/.test(m.title)), "Anstupser aus der Ruhezeit: nur noch an die, die inzwischen nicht gewählt haben");
  inbox = [];

  // Letzte Stimme: alle
  await pcall("/week/2026-W48/vote/lukas", { method: "PUT", body: { likes: ["a"] } });
  inbox = [];
  await pcall("/week/2026-W48/vote/jo", { method: "PUT", body: { likes: ["a"] } });
  const all = [...await got(A), ...await got(L)];
  check(all.length === 2 && all.every(m => m.title === "Alle haben gewählt" && m.body === "Plan für KW 48 übernehmen"), "letzte Stimme: «Alle haben gewählt» an alle");
  inbox = [];

  // Markt-Erinnerung (Fr 19:00 für Samstag), einmal pro Woche; verschwundenes Handy (410) wird aufgeräumt
  const market = { name: "Markt Robenhausen", oh: "Mar-Nov Sa 08:00-11:00", day: 5, when: "eve" };
  await pcall("/push", { method: "PUT", body: { id: "phone-joshua", member: "joshua", sub: A.sub, prefs: { market } } });
  await pcall("/push", { method: "PUT", body: { id: "phone-leonie", member: "leonie", sub: L.sub, prefs: { market } } });
  gone = L.endpoint;
  await pushCron(at("2026-11-20T17:45:00Z"));
  check(!inbox.length, "18:45: noch nicht");
  bringDown = true;
  await pushCron(at("2026-11-20T18:00:00Z"));
  bringDown = false;
  check(!inbox.length && !JSON.parse(store.get("push")).subs.some(s => s.sentMarket), "Bring! antwortet um 19:00 nicht: Erinnerung gilt nicht als erledigt, der nächste Lauf versucht es wieder");
  await pushCron(at("2026-11-20T18:00:00Z"));
  const m1 = await got(A);
  check(m1.length === 1 && m1[0].title === "Morgen Markt Robenhausen 8–11" && /auf Bring!/.test(m1[0].body) && m1[0].open === "einkauf", "19:00: «Morgen Markt Robenhausen 8–11» mit Bring!-Liste");
  check(!JSON.parse(store.get("push")).subs.some(s => s.id === "phone-leonie"), "Handy gibt es nicht mehr (410): Abo gelöscht");
  inbox = [];
  await pushCron(at("2026-11-20T18:15:00Z"));
  check(!inbox.length, "Markt: nur einmal pro Woche");

  // Kurzbefehl (iPhone): ohne PIN, 1× pro Woche
  const { url: rurl } = await (await pcall("/erinnerung", { method: "POST", body: {} })).json();
  const tok = rurl.split("/").pop();
  check(/^https:\/\/bf\.example\.workers\.dev\/erinnerung\/[\w-]{16,}$/.test(rurl), "Kurzbefehl: eigene Adresse");
  let t = await (await pcall(`/erinnerung/${tok}`, { pin: null })).text();
  check(/Sachen? auf Bring!: /.test(t), "Kurzbefehl: Text mit der Bring!-Liste");
  t = await (await pcall(`/erinnerung/${tok}`, { pin: null, now: "2026-11-22T10:00:00Z" })).text();
  check(t === "", "Kurzbefehl: zweites Mal in derselben Woche leer (iPhone zeigt nichts)");
  t = await (await pcall(`/erinnerung/${tok}`, { pin: null, now: "2026-11-23T10:00:00Z" })).text();
  check(t !== "", "Kurzbefehl: neue Woche wieder");
  const { url: rurl2 } = await (await pcall("/erinnerung", { method: "POST", body: { old: tok } })).json();
  check((await pcall(`/erinnerung/${tok}`, { pin: null })).status === 404 && rurl2 !== rurl, "neue Adresse: alte ungültig");

  await pcall("/push/off", { method: "POST", body: { id: "phone-joshua" } });
  await pcall("/push/off", { method: "POST", body: { id: "phone-lukas" } });
  check(!JSON.parse(store.get("push")).subs.length && !JSON.parse(store.get("push:index")).main, "Ausschalten löscht das Abo (und die WG aus dem Verzeichnis)");
  globalThis.fetch = before;
}

// --- Live-Test: von Hand in Bring! abhaken und eintragen, nur auf dem Test-Server
{
  const person = (e, body) => worker.fetch(new Request("https://w.test/bring/person", { method: "POST", headers: { "X-WG-PIN": "1234", "Content-Type": "application/json" }, body: JSON.stringify(body) }), e);
  bringList.push({ name: "Test-Zopf", specification: "", uuid: "u-zopf" });
  check((await person(env, { tick: ["Test-Zopf"] })).status === 404 && bringList.some(x => x.name === "Test-Zopf"), "WG-Server: /bring/person gibt es nicht, nichts geändert");
  const r = await person(stageEnv, { tick: ["Test-Zopf"], add: [{ name: "Test-Kerzen", spec: "2" }] });
  check(r.status === 200 && !bringList.some(x => x.name === "Test-Zopf") && bringList.some(x => x.name === "Test-Kerzen"), "Test-Server: abhaken und eintragen wie in der Bring!-App");
  await person(stageEnv, { remove: ["Test-Kerzen"] });
  check(!bringList.some(x => x.name === "Test-Kerzen"), "Test-Server: wieder gelöscht");
}

// 11. Störungen: Bring! fällt mitten im Senden aus, KV liefert noch die alte Stimme, Rezeptseite gerade nicht erreichbar
{
  const before = globalThis.fetch;
  let failGetAfterPut = 0, wrote = false, putDown = "";
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    const m = init.method || "GET";
    if (url.includes("/bringlists/list-1")) {
      if (m === "PUT" && putDown && String(init.body).includes(putDown)) throw new TypeError("Netz weg");
      if (m === "PUT") wrote = true;
      else if (wrote && failGetAfterPut) { failGetAfterPut--; return new Response("kaputt", { status: 503 }); }
    }
    return before(url, init);
  };
  store.delete("bringList");
  const own = () => JSON.parse(store.get("bot:list-1") || "{}"), boughtTxt = () => store.get("bought:list-1") || "";
  const w = "2026-W46", item = n => ({ name: n, spec: "1 Stk", w, rows: [{ name: n, unit: "Stk", amount: 1 }] });
  failGetAfterPut = 2; wrote = false;
  let r = await call("/bring/sync", { method: "POST", body: { items: [item("Stoer1")] } });
  check(r.status === 200 && (await r.json()).pushed === 1 && own().stoer1, "Bring! fällt beim Nachsehen aus: Artikel ist drauf und bleibt dem Bot");
  await call("/bring/list");
  failGetAfterPut = 2; wrote = false;
  r = await call("/bring/remove", { method: "POST", body: { names: ["Stoer1"] } });
  const rm = await r.json();
  await call("/bring/list");
  check(r.status === 200 && rm.removed === 1 && !(own().stoer1 || {}).name && !boughtTxt().includes("Stoer1"), "Wegnehmen, Nachsehen fällt aus: gilt nicht als gekauft");
  batchFail = true; putDown = "Stoer2";
  r = await call("/bring/sync", { method: "POST", body: { items: [item("Stoer3"), item("Stoer2"), item("Stoer4")] } });
  const part = await r.json();
  check(r.status === 200 && part.pushed === 2 && part.errors.length === 1 && own().stoer3 && own().stoer4 && !own().stoer2, "ein Artikel ohne Antwort: die anderen gehen durch und gehören dem Bot");
  batchFail = false; putDown = "";
  await call("/bring/remove", { method: "POST", body: { names: ["Stoer3", "Stoer4"] } });

  // Schnell getippt, Bring! liefert noch die alte Liste: weggenommen und gleich wieder hingelegt bleibt Eigenes …
  await call("/bring/sync", { method: "POST", body: { items: [item("Flink")] } });
  staleList = bringList.map(o => ({ ...o }));
  await call("/bring/remove", { method: "POST", body: { names: ["Flink"] } });
  staleReads = 1;
  await call("/bring/sync", { method: "POST", body: { items: [item("Flink")] } });
  staleReads = 0;
  r = await (await call("/bring/remove", { method: "POST", body: { names: ["Flink"] } })).json();
  check(r.removed === 1 && !r.notMine.length && !bringList.some(o => o.name === "Flink"), "weggenommen, sofort zurückgelegt (Bring! liest noch alt): gehört weiter dem Bot");
  // … und «Rückgängig» gleich nach dem Senden nimmt den Artikel wirklich weg
  staleList = bringList.map(o => ({ ...o }));
  await call("/bring/sync", { method: "POST", body: { items: [item("Flott")] } });
  staleReads = 1;
  r = await (await call("/bring/remove", { method: "POST", body: { names: ["Flott"] } })).json();
  staleReads = 0;
  check(r.removed === 1 && !bringList.some(o => o.name === "Flott") && !boughtTxt().includes("Flott"), "«Rückgängig» gleich nach dem Senden (Bring! liest noch alt): Artikel ist weg");

  // KV liest die eben gespeicherte Stimme noch alt (bis 60 s möglich)
  const get = KV.get;
  KV.get = async (k, type) => (k === "week:2026-W50:vote:jo" ? null : get(k, type));
  await call("/week/2026-W50/vote/jo", { method: "PUT", body: { likes: ["neu"] } });
  KV.get = get;
  check(JSON.parse(store.get("pop")).weeks["2026-W50"].neu === 1, "eben abgegebene Stimme zählt, auch wenn der Speicher noch die alte liefert");
  check((await call("/week/2026-W50/vote/jo", { method: "PUT", body: { likes: "x" } })).status === 400, "kaputte Stimme: 400 statt Serverfehler");

  // Rezeptseiten
  const page = { html: "", status: 200 };
  const inner = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url).startsWith("https://neu.example.ch/") ? new Response(page.html, { status: page.status }) : inner(url, init));
  const read = async html => { page.html = html; const x = await call("/recipe?url=" + encodeURIComponent("https://neu.example.ch/r")); return { status: x.status, ...(await x.json()) }; };
  const ld = o => `<script type="application/ld+json">${o}</script>`;
  let q = await read(ld('{"@type":"Recipe","name":"Wähe","description":"Zeile 1\nZeile 2","prepTime":"PT20M","cookTime":"PT1H","recipeIngredient":["1 Teig"]}'));
  check(q.status === 200 && q.ingredients.length === 1 && q.minutes === 80, `Zeilenumbruch mitten im Text geht; Zeit = Vorbereiten + Kochen (${q.status}, ${q.minutes})`);
  q = await read(ld('{"@graph":[{"@type":"Recipe","name":"Richtig","recipeIngredient":["2 Eier"]},{"@type":"ItemList","itemListElement":[{"@type":"Recipe","name":"Auch gut"}]}]}'));
  check(q.title === "Richtig" && q.ingredients.join() === "2 Eier", `Verweis auf andere Rezepte verdrängt das eigentliche nicht (${q.title})`);
  q = await read('<h1>K&uuml;rbis</h1><ul><li itemprop="recipeIngredient">&frac12; K&uuml;rbis &#99999999;</li></ul>');
  check(q.title === "Kürbis" && q.ingredients[0].startsWith("½ Kürbis"), `Umlaute wie «&uuml;» werden gelesen (${q.title}: ${q.ingredients})`);
  q = await read('<meta property="og:title" content="Blut-Carbonara" /><li itemprop="totalTime" content="P0M50M"> </li><meta itemProp="recipeIngredient" content="100 g Speck" /><meta itemProp="recipeIngredient" content="140 g Butter" /><span itemprop="calories">700</span>');
  check(q.title === "Blut-Carbonara" && q.ingredients.join("|") === "100 g Speck|140 g Butter" && q.minutes === 50, `schweizerfleisch.ch: Zutaten in <meta>, Zeit «P0M50M» (${q.title}: ${q.ingredients}, ${q.minutes})`);
  const imgTtl = async link => { await call("/img?url=" + encodeURIComponent(link)); return [...kvOpts].filter(([k]) => k.startsWith("img:")).pop()[1].expirationTtl; };
  page.status = 503;
  check((await imgTtl("https://neu.example.ch/weg")) === 3600, "Rezeptseite gerade gestört: Bild in 1 Stunde nochmals versuchen, nicht erst in 7 Tagen");
  page.status = 404;
  check((await imgTtl("https://neu.example.ch/nie")) === 7 * 86400, "Seite gibt es nicht: 7 Tage merken");
  globalThis.fetch = before;
}

console.log(fails ? `\n${fails} FEHLER` : "\nALLES OK");
process.exit(fails ? 1 : 0);
