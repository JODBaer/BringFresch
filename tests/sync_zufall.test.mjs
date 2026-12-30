// Abgleich mit Zufall: drei Handys ändern durcheinander Plan, nächste Woche, Vorrat und Rezepte, sind mal ohne Netz, senden
// und holen gleichzeitig. Jeder Tag und jeder Artikel gehört einem Handy, darum muss am Schluss überall dessen letzte Änderung
// stehen. Der Zufall ist fest (Startzahl). Mehr Läufe: cd tests && node sync_zufall.test.mjs ../static 11 12 13
import { check, netz, phone, wait, finish } from "./sync_handys.mjs";

const seeds = process.argv.slice(3).map(Number);
const OWN = [[0, 1], [2, 3], [4, 5, 6]]; // Tage pro Handy

// Einmal bearbeitet der Server eins nach dem anderen, einmal alles durcheinander mit verspätetem Lesen: dann überschreibt
// ein Handy das andere, ohne dass der Server es merkt (der Speicher kann nicht «lesen und schreiben in einem»)
const view = x => `${x.leftover_buffer ?? ""}|${x.time || ""}|${x.in_stock ?? ""}|${x.runde ?? ""}`;
for (const start of seeds.length ? seeds : [11]) for (const durcheinander of [false, true]) {
  netz.oneByOne = !durcheinander;
  netz.staleMs = durcheinander ? 300 : 0;
  let seed = start, recipes = 0;
  const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor(seed / 0x7fffffff * n); };
  netz.offline.clear();
  netz.conflicts = 0;
  // Uhren um Bruchteile einer Millisekunde versetzt: der Test ist so schnell, dass Stempel sonst zufällig gleich sind
  const phones = [phone("joshua", { skew: 0.3 }), phone("lukas", { skew: 0.5 }), phone("leonie", { skew: 0.7 })];
  await wait(400);
  const first = phones[0].BF_APP;
  await first.pushSettingsNow(); await first.pushVorratNow(); await first.pushPlanNow();
  for (const w of phones) await w.BF_APP.pullShared();
  const names = first.state.staples.map(s => s.name);
  const want = { plan: {}, next: {}, vorrat: {}, rezepte: [] };

  for (let round = 0; round < 150; round++) {
    const i = rnd(3), w = phones[i], app = w.BF_APP, op = rnd(10), day = OWN[i][rnd(OWN[i].length)], value = rnd(7);
    if (rnd(5) === 0) netz.offline.has(w) ? netz.offline.delete(w) : netz.offline.add(w);
    if (op < 5) {
      const next = op >= 3;
      app.setWeekView(next);
      app.state.plan[day].leftover_buffer = value;
      if (durcheinander) app.state.plan[day].time = `${10 + Math.floor(round / 60)}:${String(round % 60).padStart(2, "0")}`; // jede Änderung eindeutig
      app.savePlan();
      app.setWeekView(false);
      want[next ? "next" : "plan"][day] = view(app.state.nextDoc && next ? app.state.nextDoc.plan[day] : app.state.plan[day]);
    } else if (op < 7) {
      const name = names[rnd(Math.floor(names.length / 3)) * 3 + i], st = app.state.staples.find(s => s.name === name);
      st.in_stock = value > 3;
      if (durcheinander) st.runde = round;
      app.saveStaples();
      want.vorrat[name] = view(st);
    } else if (op === 7) {
      const id = `c-${start}-${++recipes}`;
      app.importer.customRecipes.push({ id, title: `Rezept ${id}`, servings: 4, diet: "vegetarian", ingredients: [{ name: "Reis", amount: "300", unit: "g" }], is_custom: true });
      app.importer.saveCustomRecipes();
      app.settingsChanged();
      want.rezepte.push(id);
    }
    const jobs = [];
    if (rnd(2)) jobs.push(app.pullShared());
    if (rnd(3) === 0) jobs.push(app.pushPlanNow());
    for (const send of [app.pushVorratNow, app.pushSettingsNow, app.pushNextNow]) if (rnd(4) === 0) jobs.push(send());
    const all = Promise.all(jobs.map(j => j.catch(() => {}))); // ohne Netz: kommt später
    if (rnd(3)) await all; // sonst überlappt sich das mit dem nächsten Handy
    if (rnd(5) === 0) await wait(60);
  }
  netz.offline.clear();
  for (let k = 0; k < (durcheinander ? 6 : 3); k++) { await wait(1700); for (const w of phones) await w.BF_APP.pullShared(); }

  const lost = [];
  phones.forEach((w, i) => {
    const { state, importer } = w.BF_APP, miss = what => lost.push(`Handy ${i + 1}: ${what}`);
    for (const d in want.plan) if (view(state.plan[d]) !== want.plan[d]) miss(`Tag ${+d + 1}`);
    for (const d in want.next) if (view(state.nextDoc.plan[d]) !== want.next[d]) miss(`nächste Woche Tag ${+d + 1}`);
    for (const n in want.vorrat) if (view(state.staples.find(s => s.name === n)) !== want.vorrat[n]) miss(n);
    for (const id of want.rezepte) if (!importer.customRecipes.some(r => r.id === id)) miss(id);
  });
  check(!lost.length, `Zufall ${start}${durcheinander ? " (gleichzeitig, verspätetes Lesen)" : ""}: 150 Schritte auf drei Handys, ${netz.conflicts} Konflikte, nichts verloren ${lost.join(", ")}`);
  phones.forEach(w => w.close());
}
finish();
