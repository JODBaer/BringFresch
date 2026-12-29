// Jahreswechsel und Wochenwechsel: 2026 hat 53 Wochen (KW 53 = 28.12.2026–3.1.2027), danach kommt KW 1. Ein Handy (jsdom)
// an verschiedenen Tagen, ohne Server. Dazu: was beim Wechsel der Woche oder des Gerichts am Tag bleiben muss.
// Start: cd tests && node jahreswechsel.test.mjs
import { createRequire } from "module";
import path from "path";
const require = createRequire(import.meta.url);
const { JSDOM, VirtualConsole } = require("jsdom");
const { fixWindow } = require("./determinism.js");
const { appHtml } = require("./app_html.js");
const root = process.argv[2] || path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", "static");
const { events } = await import("file:///" + path.join(root, "..", "worker", "src", "kalender.js").replace(/\\/g, "/"));

let fails = 0;
const check = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) fails++; };
const html = appHtml(root), errors = [], vc = new VirtualConsole();
vc.on("jsdomError", e => errors.push(e.message));
// Handy an einem Tag; storage = was es vom letzten Mal noch weiss
function phone(now, storage = {}) {
  const w = new JSDOM(html, {
    url: "https://obsonare.pages.dev/", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(win) {
      win.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
      win.HTMLDialogElement.prototype.close = function () { this.open = false; };
      fixWindow(win, { now });
      Object.entries({ bringfrisch_welcome: "true", bringfrisch_me: '"jo"', ...storage }).forEach(([k, v]) => win.localStorage.setItem(k, v));
      win.fetch = async () => { throw new TypeError("Failed to fetch"); };
    },
  }).window;
  return { w, app: w.BF_APP, doc: w.document, storage: () => Object.fromEntries(Object.keys(w.localStorage).map(k => [k, w.localStorage.getItem(k)])) };
}
const titles = p => p.map(d => (d.empty ? "–" : d.title)).join("|");

// 1. Wochen rund um den Jahreswechsel
for (const [now, week, next] of [
  ["2026-12-27T12:00:00", "2026-W52", "2026-W53"], ["2026-12-28T00:05:00", "2026-W53", "2027-W01"], ["2026-12-31T23:55:00", "2026-W53", "2027-W01"],
  ["2027-01-01T00:05:00", "2026-W53", "2027-W01"], ["2027-01-03T23:55:00", "2026-W53", "2027-W01"], ["2027-01-04T00:05:00", "2027-W01", "2027-W02"],
]) {
  const { app, w } = phone(now);
  check(app.weekKey() === week && app.nextWeekKey() === next && app.CORE.weekAfter(week) === next, `${now.slice(0, 16)}: ${app.weekKey()}, danach ${app.nextWeekKey()}`);
  w.close();
}
{ // Kalender: Montag der KW 53 ist der 28.12., Sonntag der 3.1.
  const day = { title: "Test", eaters: ["jo"], leftover_buffer: 2 };
  const ics = events({ week: "2026-W53", plan: Array(7).fill(day), members: [{ id: "jo", name: "Jo" }] }).join("\n");
  check(ics.includes("DTSTART;TZID=Europe/Zurich:20261228T183000") && ics.includes("DTSTART;TZID=Europe/Zurich:20270103T183000"), "Kalender-Abo: KW 53 geht vom 28.12. bis 3.1.");
}

// 2. Silvester: KW 1 planen, am Montag 4.1. wird sie zur laufenden Woche
{
  const a = phone("2026-12-31T18:00:00");
  a.app.planRandomWeek();
  const now53 = titles(a.app.state.plan);
  a.app.setWeekView(true);
  check(/KW 0?1\b/.test(a.doc.getElementById("appbar").textContent + a.doc.getElementById("tab-plan").textContent), "Silvester: nächste Woche heisst KW 1");
  a.app.planRandomWeek();
  const next = titles(a.app.state.plan);
  a.app.openVoteFor();
  check(/KW 1\b/.test(a.doc.getElementById("voteSubtitle").textContent) && a.app.state.vote.week === "2027-W01", "Silvester: die Wochenwahl gilt KW 1");
  const fri = phone("2027-01-01T10:00:00", a.storage());
  check(titles(fri.app.state.plan) === now53, "Neujahr: noch dieselbe Woche, derselbe Plan");
  const mon = phone("2027-01-04T07:00:00", fri.storage());
  check(titles(mon.app.state.plan) === next && mon.app.shownWeek() === "2027-W01", "Montag 4.1.: die geplante KW 1 ist die laufende Woche");
  check(!mon.app.state.nextDoc, "Montag 4.1.: KW 2 ist noch leer");
  // nichts geplant: KW 1 beginnt offen, «Letzte Woche übernehmen» bringt KW 53 zurück
  const b = phone("2027-01-02T10:00:00", { ...fri.storage(), bringfrisch_next_plan: "null" });
  const open = phone("2027-01-04T07:00:00", b.storage());
  check(open.app.isOpenWeek(open.app.state.plan), "Montag 4.1. ohne Planung: offene Woche");
  open.doc.getElementById("openWeekLast").click();
  check(titles(open.app.state.plan) === now53, "«Letzte Woche übernehmen» holt KW 53");
}

// 3. Am Tag bleibt, was zum Tag gehört
{
  const { app, doc } = phone("2026-12-30T12:00:00");
  app.planRandomWeek();
  const p = app.state.plan, ids = p.map(d => d.id);
  p[3].time = "19:45"; p[3].time_by = "Jo"; p[3].eaters = ["jo"]; p[3].extra_guests = 2;
  app.savePlan();
  const other = app.allRecipes().find(r => !ids.includes(r.id) && !r.addons);
  const d = app.makeDay(other, 3, p[3]);
  check(d.time === "19:45" && d.time_by === "Jo" && d.extra_guests === 2, "anderes Gericht: die Znacht-Zeit des Tages bleibt");
  app.planRandomWeek();
  check(app.state.plan[3].eaters.join() === "jo" && app.state.plan[3].time === "19:45", "«Neue Woche»: wer an welchem Tag isst, bleibt");
  // «Rückgängig» darf nicht in die andere Woche schreiben
  check(!!doc.querySelector(".toast button"), "nach «Neue Woche» gibt es «Rückgängig»");
  app.setWeekView(true);
  check(!doc.querySelector(".toast"), "Woche gewechselt: das «Rückgängig» der alten Woche ist weg");
  app.planRandomWeek();
  app.setWeekView(false);
  // neue Person: isst in beiden Wochen mit, auch nach dem Neustart
  doc.getElementById("newMemberName").value = "Mia";
  doc.getElementById("addMemberForm").dispatchEvent(new doc.defaultView.Event("submit", { cancelable: true, bubbles: true }));
  const mia = app.state.members.find(m => m.name === "Mia").id;
  const next = JSON.parse(doc.defaultView.localStorage.getItem("bringfrisch_next_plan"));
  check(next.plan.every(x => x.eaters.includes(mia)), "neue Person isst auch nächste Woche mit (gespeichert)");
  // gelöschtes Rezept in der offenen Wochenwahl
  const own = app.importer.createCustomRecipe({ title: "Omas Eintopf", diet: "vegi", servings: 4, ingredientsText: "1 Lauch" });
  app.openVoteFor();
  app.state.vote.candidates.push(own.id);
  app.renderVote();
  app.importer.customRecipes = app.importer.customRecipes.filter(r => r.id !== own.id);
  let ok = true;
  try { app.renderVote(); } catch (e) { ok = false; }
  check(ok && !app.state.vote.candidates.includes(own.id), "Rezept gelöscht, während die Wochenwahl offen ist: sie zeigt es nicht mehr und stürzt nicht ab");
}

check(errors.length === 0, "keine JS-Fehler " + errors.join(" | "));
console.log(fails ? `\n${fails} FEHLER` : "\nALLES OK");
process.exit(fails ? 1 : 0);
