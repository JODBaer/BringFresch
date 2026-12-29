// Abgleich-Test: zwei Handys ändern gleichzeitig Verschiedenes -> nichts geht verloren; eine falsch gestellte Handy-Uhr
// gewinnt nicht. Zwei Handys (jsdom) + Worker (im Prozess), kein Netz. Start: cd tests && node sync_merge.test.mjs
import { createRequire } from "module";
import fs from "fs";
import path from "path";
const require = createRequire(import.meta.url);
const { JSDOM, VirtualConsole } = require("jsdom");
const { fixWindow, STANDARD_NOW } = require("./determinism.js");
const { appHtml } = require("./app_html.js");

const root = process.argv[2] || path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", "static");
const worker = (await import("file:///" + path.join(root, "..", "worker", "src", "index.js").replace(/\\/g, "/"))).default;

let fails = 0;
const check = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));

const store = new Map(), old = new Map();
let staleMs = 0;
const env = {
  WG_PIN: "4711", CAL_TOKEN: "cal", BRING_EMAIL: "bot@x.ch", BRING_PASSWORD: "pw",
  WG: {
    // Wie Cloudflare KV: direkt nach dem Speichern kann ein Lesen noch kurz den alten Stand liefern (staleMs > 0)
    async get(k, t) { const o = old.get(k); const v = o && Date.now() < o.until ? o.value : store.get(k); return v == null ? null : t === "json" ? JSON.parse(v) : v; },
    async put(k, v) { if (staleMs) old.set(k, { value: store.get(k), until: Date.now() + staleMs }); store.set(k, v); },
    async delete(k) { store.delete(k); },
    async list({ prefix = "" } = {}) { return { keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })) }; },
  },
};
const realFetch = globalThis.fetch;
const bringList = [];
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  if (url.endsWith("/bringlists/L/items") && init.method === "PUT") { // Batch
    for (const c of JSON.parse(init.body).changes) {
      const i = bringList.findIndex(x => x.name === c.itemId);
      if (c.operation === "REMOVE") { if (i >= 0) bringList.splice(i, 1); } else if (i < 0) bringList.push({ name: c.itemId, specification: c.spec });
    }
    return new Response(null, { status: 204 });
  }
  if (url.endsWith("/bringlists/L") && init.method === "PUT") {
    const p = new URLSearchParams(init.body);
    if (p.get("remove")) { const i = bringList.findIndex(x => x.name === p.get("remove")); if (i >= 0) bringList.splice(i, 1); }
    else if (!bringList.some(x => x.name === p.get("purchase"))) bringList.push({ name: p.get("purchase"), specification: p.get("specification") });
    return new Response(null, { status: 204 });
  }
  if (url.endsWith("/bringauth")) return Response.json({ uuid: "u", access_token: "t", bringListUUID: "L" });
  if (url.endsWith("/bringusers/u/lists")) return Response.json({ lists: [{ listUuid: "L", name: "WG" }] });
  if (url.endsWith("/bringlists/L")) return Response.json({ purchase: bringList });
  return new Response("?", { status: 599 });
};

const html = appHtml(root); // alle <script src> aus index.html eingebettet (app_html.js)
const errors = [];
const vc = new VirtualConsole();
vc.on("jsdomError", e => errors.push(e.message));
let conflicts = 0;
const offline = new Set(); // Handys (Fenster) ohne Netz
let putMs = 0;             // so lange braucht ein Speichern unterwegs

// skew = so viele Millisekunden geht die Uhr dieses Handys falsch
function phone(me, { skew = 0, preset = {} } = {}) {
  return new JSDOM(html, {
    url: "https://jodbaer.github.io/BringFresch/", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
      w.HTMLDialogElement.prototype.close = function () { if (this.open) { this.open = false; this.dispatchEvent(new w.Event("close")); } };
      fixWindow(w, { now: STANDARD_NOW, realNow: true });
      if (skew) { const real = w.Date.now; w.Date.now = () => real() + skew; }
      Object.entries({ bringfrisch_sync: { url: "https://wg.test", pin: "4711" }, bringfrisch_me: me, bringfrisch_welcome: true, ...preset })
        .forEach(([k, v]) => w.localStorage.setItem(k, JSON.stringify(v)));
      w.fetch = async (u, init = {}) => {
        if (offline.has(w)) throw new TypeError("Failed to fetch");
        const res = await worker.fetch(new Request(String(u), { ...init, headers: { ...(init.headers || {}), Origin: "https://jodbaer.github.io" } }), env);
        if (res.status === 409) conflicts++;
        if (putMs && init.method === "PUT") await wait(putMs);
        return res;
      };
    },
  }).window;
}
function pull(win) {
  // (früher: Wochenwahl-Pop-up schliessen – gibt es seit Schritt 2 nicht mehr)
  win.document.querySelectorAll("dialog[open]").forEach(d => d.close());
  const ev = (type, y) => { const e = new win.Event(type); Object.defineProperty(e, "touches", { value: y == null ? [] : [{ clientY: y }] }); win.dispatchEvent(e); };
  ev("touchstart", 10); ev("touchmove", 60); ev("touchmove", 120); ev("touchend");
}
const row = (w, i) => w.document.querySelectorAll("#days .prow")[i];
const av = (w, i, n) => row(w, i).querySelectorAll(".av")[n];
const setBuf = (w, i, v) => { const b = row(w, i).querySelector(".buf"); b.value = String(v); b.dispatchEvent(new w.Event("change", { bubbles: true })); };
const serverPlan = () => JSON.parse(store.get("plan")).plan;
const localPlan = w => JSON.parse(w.localStorage.getItem("bringfrisch_current_plan"));

// Ausgangslage: A setzt den Plan der WG, B übernimmt ihn
const A = phone("joshua");
await wait(300);
av(A, 6, 3).click(); // Sonntag: Jo isst nicht mit -> Plan geht an den Server
await wait(1900);
const B = phone("jo");
await wait(400);
check(serverPlan()[6].eaters.length === 3 && localPlan(B)[6].eaters.length === 3, "Ausgangslage: beide Handys haben denselben Plan");
const titles = serverPlan().map(d => d.title);

// 1. Gleichzeitig: A ändert Montag, B ändert Mittwoch (beide senden nach 1.5 s, keiner hat den Stand des anderen gesehen)
av(A, 0, 1).click();   // Montag: Lukas weg
setBuf(B, 2, 5);        // Mittwoch: 5 Reste-Portionen
await wait(2300);
let sp = serverPlan();
check(conflicts >= 1, `der Server hat das zweite Speichern nicht einfach überschrieben (409: ${conflicts})`);
check(!sp[0].eaters.includes("lukas"), "Server: Änderung von A am Montag ist da");
check(sp[2].leftover_buffer === 5, "Server: Änderung von B am Mittwoch ist da");
check(sp.map(d => d.title).join("|") === titles.join("|"), "Menüs unverändert");
pull(A); pull(B);
await wait(900);
check(!localPlan(A)[0].eaters.includes("lukas") && localPlan(A)[2].leftover_buffer === 5, "Handy A zeigt beide Änderungen");
check(!localPlan(B)[0].eaters.includes("lukas") && localPlan(B)[2].leftover_buffer === 5, "Handy B zeigt beide Änderungen");

// 2. Beide ändern denselben Tag: der zuletzt Speichernde gilt für diesen Tag, der Rest bleibt
setBuf(A, 4, 6);
await wait(50);
setBuf(B, 4, 3);
await wait(2300);
sp = serverPlan();
check([3, 6].includes(sp[4].leftover_buffer) && !sp[0].eaters.includes("lukas") && sp[2].leftover_buffer === 5, `gleicher Tag: ein Stand gilt (${sp[4].leftover_buffer}), andere Tage bleiben`);

// 3. Grundvorrat: A meldet Olivenöl leer, B gleichzeitig Zucker leer -> beides bleibt
const stA = JSON.parse(A.localStorage.getItem("bringfrisch_user_staples"));
const mark = (w, re) => { const list = JSON.parse(w.localStorage.getItem("bringfrisch_user_staples")); return list.find(s => re.test(s.name)); };
check(stA.length > 10, "Grundvorrat vorhanden");
// «leer» melden wie beim Einkauf: Bereich «Vorrat», Zeile antippen
const leer = (w, name) => {
  w.document.querySelector('#tab-shop .seg [data-filter="staples"]').click();
  [...w.document.querySelectorAll("#shopList [data-vleer]")].find(r => r.querySelector(".l").textContent.trim() === name).click();
};
for (const [w, name] of [[A, "Olivenöl"], [B, "Zucker"]]) leer(w, name);
await wait(2600);
pull(A); pull(B);
await wait(1200);
const sv = JSON.parse(store.get("vorrat")).staples;
check(sv.find(s => /Olivenöl/.test(s.name)).in_stock === false && sv.find(s => /zucker/i.test(s.name)).in_stock === false, "Server: Olivenöl und Zucker sind beide leer gemeldet");
check(mark(A, /zucker/i).in_stock === false && mark(B, /Olivenöl/).in_stock === false, "beide Handys kennen beide Meldungen");

// 4. Handy-Uhr geht einen Tag vor: sein unveränderter Stand darf neuere Änderungen der anderen nicht verdrängen
const C = phone("lukas", { skew: 86400000 });
await wait(400);
setBuf(C, 1, 4);        // C ändert Dienstag (Stempel «morgen»)
await wait(1900);
setBuf(A, 5, 6);        // danach ändert A den Samstag
await wait(1900);
pull(C);
await wait(900);
check(localPlan(C)[5].leftover_buffer === 6, "Handy mit falscher Uhr übernimmt die spätere Änderung von A");
check(serverPlan()[1].leftover_buffer === 4 && serverPlan()[5].leftover_buffer === 6, "Server hat beide Änderungen");

// 5. Handy von früher (ohne gemerkten Stand): verhält sich wie bisher, neuerer Server-Stand gilt
const D = phone("leonie", { preset: { bringfrisch_plan_updated: 5 } });
await wait(400);
check(localPlan(D)[5].leftover_buffer === 6 && D.localStorage.getItem("bringfrisch_base_plan"), "Handy ohne gemerkten Stand lädt den WG-Plan und merkt ihn sich");

// 6. Speicher des Servers antwortet kurz mit dem alten Stand (Cloudflare KV): eigene Änderungen dürfen nicht zurückspringen
staleMs = 4000;
setBuf(A, 3, 1);        // A ändert Donnerstag ...
await wait(1900);
pull(A);                // ... und zieht gleich herunter: der Server liefert noch den alten Plan
await wait(900);
check(localPlan(A)[3].leftover_buffer === 1, "nach Speichern + Herunterziehen bleibt die eigene Änderung (alter Stand vom Server wird nicht übernommen)");
setBuf(A, 0, 3);        // zweite Änderung, solange der Server noch den alten Stand liest
await wait(2300);
check(localPlan(A)[3].leftover_buffer === 1 && localPlan(A)[0].leftover_buffer === 3, "zweite Änderung kurz danach: die erste bleibt");
{
  const w = A;
  leer(w, "Senf");
  await wait(1500);
  pull(w);
  await wait(900);
  leer(w, "Honig");
  await wait(1500);
  pull(w);
  await wait(900);
  check(mark(w, /Senf/).in_stock === false && mark(w, /Honig/).in_stock === false, "Grundvorrat: zwei Meldungen nacheinander bleiben beide, auch wenn der Server kurz den alten Stand liefert");
}
await wait(4200);       // Speicher ist wieder aktuell
staleMs = 0;
pull(A);
await wait(900);
check(serverPlan()[3].leftover_buffer === 1 && serverPlan()[0].leftover_buffer === 3 && localPlan(A)[3].leftover_buffer === 1, "danach stimmen Server und Handy überein");
const svEnd = JSON.parse(store.get("vorrat")).staples;
check(svEnd.find(s => /Senf/.test(s.name)).in_stock === false && svEnd.find(s => /Honig/.test(s.name)).in_stock === false, "Server kennt beide Vorrat-Meldungen");

// 7. Montag, nichts geplant (Issue #96): beide Handys beginnen offen, keines schickt den alten Plan oder überschreibt das andere
{
  const old = JSON.parse(store.get("plan"));
  const preset = { bringfrisch_current_plan: old.plan, bringfrisch_plan_updated: old.updated, bringfrisch_plan_week: "2026-W45",
    bringfrisch_base_plan: JSON.parse(A.localStorage.getItem("bringfrisch_base_plan")), bringfrisch_members: JSON.parse(A.localStorage.getItem("bringfrisch_members")) };
  store.set("plan", JSON.stringify({ ...old, week: "2026-W45" }));
  const M1 = phone("joshua", { preset }), M2 = phone("jo", { preset });
  const N = phone("leonie"); // neues Handy ohne gemerkten Stand
  await wait(700);
  check([M1, M2, N].every(w => localPlan(w).every(d => d.empty)), "Montag: alle drei Handys zeigen eine offene Woche");
  check(JSON.parse(store.get("plan")).week === "2026-W45", "Montag: Öffnen allein schreibt nichts auf den Server");
  const dish = (w, i) => { const p = w.BF_APP.state.plan; p[i] = w.BF_APP.makeDay(w.BF_APP.allRecipes()[i], i); w.BF_APP.savePlan(); w.BF_APP.refresh(); };
  dish(M1, 0);
  dish(M2, 2);
  await wait(2600);
  pull(M1); pull(N);
  await wait(1200);
  const now = JSON.parse(store.get("plan"));
  const open = p => p.map((d, i) => (d.empty ? "" : i)).join("");
  check(now.week === "2026-W46" && open(now.plan) === "02", `Montag: beide neuen Gerichte beim Server, der Rest offen (${open(now.plan)})`);
  check([M1, M2, N].every(w => open(localPlan(w)) === "02"), `Montag: alle Handys gleich (${[M1, M2, N].map(w => open(localPlan(w))).join(" / ")})`);
  // «Letzte Woche übernehmen» gilt für alle
  store.set("plan", JSON.stringify({ ...old, week: "2026-W45" }));
  const L1 = phone("joshua", { preset }), L2 = phone("jo", { preset });
  await wait(600);
  L1.document.getElementById("openWeekLast").click();
  await wait(1900);
  pull(L2);
  await wait(900);
  check(localPlan(L2).map(d => d.title).join() === old.plan.map(d => d.title).join() && L2.document.getElementById("openWeek").hidden, "«Letzte Woche übernehmen» auf einem Handy gilt auch auf dem anderen");
}

// 8. Ohne Netz geändert, danach nichts mehr angefasst: beim nächsten Abgleich geht die Änderung hoch
{
  store.set("plan", JSON.stringify({ ...JSON.parse(store.get("plan")), week: "2026-W46" }));
  const O = phone("joshua"), P = phone("jo");
  await wait(600);
  offline.add(O);
  setBuf(O, 1, 6);
  await wait(2000);
  check(serverPlan()[1].leftover_buffer !== 6, "ohne Netz: der Server weiss noch nichts");
  offline.delete(O);
  pull(O);
  await wait(2400);
  check(serverPlan()[1].leftover_buffer === 6, "wieder Netz: die Plan-Änderung geht beim Abgleich hoch");

  // 9. Zwei erfassen gleichzeitig je ein Rezept und eine Person: beides bleibt
  const add = (w, id, name) => {
    w.BF_APP.importer.customRecipes.push({ id, title: `Rezept ${id}`, servings: 4, diet: "vegetarian", ingredients: [{ name: "Reis", amount: "300", unit: "g" }], custom: true });
    w.BF_APP.importer.saveCustomRecipes();
    w.BF_APP.state.members.push({ id: name.toLowerCase(), name, diet: "vegetarian" });
    w.BF_APP.settingsChanged();
  };
  pull(P);
  await wait(900);
  add(O, "c-eins", "Mia");
  add(P, "c-zwei", "Tim");
  await wait(2000);
  pull(O); pull(P);
  await wait(1200);
  const st = JSON.parse(store.get("settings")).settings;
  const both = l => ["c-eins", "c-zwei"].every(id => l.some(r => r.id === id));
  check(both(st.customRecipes), `Server hat beide neuen Rezepte (${st.customRecipes.map(r => r.id)})`);
  check([O, P].every(w => both(w.BF_APP.importer.customRecipes)), "beide Handys zeigen beide Rezepte");
  check(["mia", "tim"].every(id => st.members.some(m => m.id === id)), `Server hat beide neuen Personen (${st.members.map(m => m.id)})`);
  // löschen gilt weiter für alle
  O.BF_APP.importer.customRecipes.splice(O.BF_APP.importer.customRecipes.findIndex(r => r.id === "c-eins"), 1);
  O.BF_APP.settingsChanged();
  await wait(1400);
  pull(P);
  await wait(900);
  check(!P.BF_APP.importer.customRecipes.some(r => r.id === "c-eins"), "gelöschtes Rezept verschwindet auch auf dem anderen Handy");

  // 10. Weitergetippt, während das Speichern unterwegs ist
  pull(O);
  await wait(900);
  putMs = 800;
  setBuf(O, 2, 1);
  await wait(1900);       // erstes Speichern ist unterwegs
  setBuf(O, 3, 6);
  offline.add(O);         // das zweite kommt nicht mehr durch
  await wait(2400);
  putMs = 0;
  offline.delete(O);
  pull(O);
  await wait(2400);
  check(serverPlan()[2].leftover_buffer === 1 && serverPlan()[3].leftover_buffer === 6, "während des Sendens geändert: auch das kommt an");

  // 11. Ohne Netz gewählt: die Stimme geht beim nächsten Abgleich hoch, auch wenn die Wochenwahl zu ist
  offline.add(O);
  O.document.getElementById("openVoteBtn").click();
  await wait(100);
  const card = O.document.querySelector("#voteDialog .vcard");
  card.querySelector(".vfront").click();
  await wait(900);
  offline.delete(O);
  pull(O);                // schliesst die Wochenwahl
  await wait(900);
  const votes = [...store.entries()].filter(([k]) => k.includes("vote") || k.startsWith("week:")).map(x => x[1]).join();
  check(votes.includes(card.dataset.id) && !Object.keys(O.BF_APP.state.vote.unsent || {}).length, "ohne Netz gewählt: die Stimme kommt nach");
}

// 12. Montag, die Woche war geplant. Handy O sah zuletzt den Stand vom Donnerstag, am Wochenende änderte jemand den Mittwoch:
//     O darf den alten Stand nicht über den neuen schreiben, die eigene Änderung (Sonntag, ohne Netz) bleibt.
{
  const R = phone("joshua");
  await wait(600);
  const app = R.BF_APP, list = app.allRecipes().filter(r => !r.addons);
  const plan = list.slice(0, 7).map((r, i) => app.makeDay(r, i));
  const view = d => [d.id, d.title, [...d.eaters].sort(), d.leftover_buffer, d.extra_guests || 0, "", false, d.servings || 0];
  const weekend = plan.map((d, i) => (i === 2 ? app.makeDay(list[10], 2) : d));
  const old = { ...JSON.parse(store.get("plan")), week: "2026-W45" };
  const sunday = plan.map((d, i) => (i === 5 ? { ...d, leftover_buffer: 6 } : d));
  const preset = next => ({
    bringfrisch_members: app.state.members, bringfrisch_current_plan: old.plan, bringfrisch_plan_updated: old.updated, bringfrisch_plan_week: "2026-W45",
    bringfrisch_base_plan: { updated: old.updated, data: old.plan.map(view) },
    bringfrisch_next_plan: { week: "2026-W46", ...next }, bringfrisch_base_next: { week: "2026-W46", updated: 1000, data: plan.map(view) },
  });
  R.close();
  for (const [name, next, buf] of [["unverändert", { plan, updated: 1000 }, plan[5].leftover_buffer], ["Sonntag ohne Netz geändert", { plan: sunday, updated: 1500 }, 6]]) {
    // der laufende Plan wurde NACH dem Planen der nächsten Woche nochmals gespeichert (Stempel neuer als plan:2026-W46)
    store.set("plan", JSON.stringify(old));
    store.set("plan:2026-W46", JSON.stringify({ week: "2026-W46", plan: weekend, updated: 2000 }));
    const M = phone("joshua", { preset: preset(next) });
    await wait(700);
    pull(M);
    await wait(2300);
    const now = JSON.parse(store.get("plan"));
    check(now.week === "2026-W46" && now.plan[2].title === weekend[2].title && localPlan(M)[2].title === weekend[2].title, `Montag (${name}): die Änderung der anderen vom Wochenende bleibt`);
    check(now.plan[5].leftover_buffer === buf && now.plan[0].title === plan[0].title, `Montag (${name}): eigene Änderung und Rest stimmen`);
    M.close();
  }
  // Handy, das die geplante Woche nie gesehen hat
  store.set("plan", JSON.stringify(old));
  const { bringfrisch_next_plan, bringfrisch_base_next, ...rest } = preset({});
  const Z = phone("jo", { preset: rest });
  await wait(1000);
  check(localPlan(Z).map(d => d.title).join() === weekend.map(d => d.title).join(), "Montag: ein Handy ohne die geplante Woche holt sie");
}

check(errors.length === 0, "keine JS-Fehler " + errors.join(" | "));
console.log(fails ? `\n${fails} FEHLER` : "\nALLES OK");
globalThis.fetch = realFetch;
process.exit(fails ? 1 : 0);
