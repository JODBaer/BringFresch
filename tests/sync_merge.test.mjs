// Abgleich-Test: zwei Handys ändern gleichzeitig Verschiedenes -> nichts geht verloren; eine falsch gestellte Handy-Uhr
// gewinnt nicht. Zwei Handys (jsdom) + Worker (im Prozess), kein Netz. Start: cd tests && node sync_merge.test.mjs
import { check, store, netz, phone, pull, wait, av, setBuf, serverPlan, localPlan, finish } from "./sync_handys.mjs";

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
check(netz.conflicts >= 1, `der Server hat das zweite Speichern nicht einfach überschrieben (409: ${netz.conflicts})`);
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
netz.staleMs = 4000;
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
netz.staleMs = 0;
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
  netz.offline.add(O);
  setBuf(O, 1, 6);
  await wait(2000);
  check(serverPlan()[1].leftover_buffer !== 6, "ohne Netz: der Server weiss noch nichts");
  netz.offline.delete(O);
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
  netz.putMs = 800;
  setBuf(O, 2, 1);
  await wait(1900);       // erstes Speichern ist unterwegs
  setBuf(O, 3, 6);
  netz.offline.add(O);         // das zweite kommt nicht mehr durch
  await wait(2400);
  netz.putMs = 0;
  netz.offline.delete(O);
  pull(O);
  await wait(2400);
  check(serverPlan()[2].leftover_buffer === 1 && serverPlan()[3].leftover_buffer === 6, "während des Sendens geändert: auch das kommt an");

  // 11. Ohne Netz gewählt: die Stimme geht beim nächsten Abgleich hoch, auch wenn die Wochenwahl zu ist
  netz.offline.add(O);
  O.document.getElementById("openVoteBtn").click();
  await wait(100);
  const card = O.document.querySelector("#voteDialog .vcard");
  card.querySelector(".vfront").click();
  await wait(900);
  netz.offline.delete(O);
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

// 13. Zwei Handys speichern kurz nacheinander, der Server liest beim zweiten noch alt und merkt den Konflikt nicht: das zweite
//     ersetzt das erste. Das erste Handy sieht beim nächsten Abgleich, dass sein Stand fehlt, und legt seine Änderung nochmals drauf.
{
  store.delete("plan:2026-W46");
  const A = phone("joshua"), B = phone("lukas");
  await wait(400);
  await A.BF_APP.pushPlanNow(); await A.BF_APP.pushVorratNow(); await A.BF_APP.pushSettingsNow();
  await B.BF_APP.pullShared(); await A.BF_APP.pullShared();
  const before = netz.conflicts, stock = [A, B].map((w, i) => w.BF_APP.state.staples[i].name);
  const want = stock.map((n, i) => !A.BF_APP.state.staples[i].in_stock);
  netz.staleMs = 400;
  for (const [i, w] of [A, B].entries()) {
    const app = w.BF_APP;
    app.state.plan[i].leftover_buffer = 5; app.savePlan();
    app.state.staples[i].in_stock = want[i]; app.saveStaples();
    app.importer.customRecipes.push({ id: `kurz-${i}`, title: `Kurz nacheinander ${i}`, servings: 4, diet: "vegetarian", ingredients: [{ name: "Reis", amount: "300", unit: "g" }], is_custom: true });
    app.importer.saveCustomRecipes(); app.settingsChanged();
    await app.pushPlanNow(); await app.pushVorratNow(); await app.pushSettingsNow();
    await wait(5); // «nacheinander»: in derselben Millisekunde entscheidet der Bruchteil im Stempel, wer als später gilt
  }
  check(netz.conflicts === before && serverPlan()[0].leftover_buffer !== 5, "Kurz nacheinander: der Server merkt nichts, das zweite Handy hat das erste ersetzt");
  await wait(450);
  netz.staleMs = 0;
  for (let k = 0; k < 2; k++) { for (const w of [A, B]) await w.BF_APP.pullShared(); await wait(1700); }
  const has = (plan, staples, recipes) => [0, 1].every(i => plan[i].leftover_buffer === 5 && staples.find(s => s.name === stock[i]).in_stock === want[i] && recipes.some(r => r.id === `kurz-${i}`));
  check(has(serverPlan(), JSON.parse(store.get("vorrat")).staples, JSON.parse(store.get("settings")).settings.customRecipes), "Kurz nacheinander: auf dem Server stehen beide Änderungen (Plan, Vorrat, Rezepte)");
  for (const [n, w] of [["erstes", A], ["zweites", B]]) check(has(w.BF_APP.state.plan, w.BF_APP.state.staples, w.BF_APP.importer.customRecipes), `Kurz nacheinander: ${n} Handy zeigt beide Änderungen`);
  // zur Ruhe gekommen: weiteres Abgleichen speichert nichts mehr
  const stamps = () => ["plan", "vorrat", "settings"].map(k => JSON.parse(store.get(k)).updated).join();
  const still = stamps();
  for (const w of [A, B]) await w.BF_APP.pullShared();
  await wait(1700);
  check(stamps() === still, "Kurz nacheinander: danach ist Ruhe, kein Hin und Her");
  // Dasselbe an derselben Stelle: beide ändern denselben Tag, am Schluss zeigen alle dasselbe
  netz.staleMs = 400;
  for (const [i, w] of [A, B].entries()) { w.BF_APP.state.plan[3].leftover_buffer = i ? 6 : 1; w.BF_APP.savePlan(); await w.BF_APP.pushPlanNow(); await wait(5); }
  await wait(450);
  netz.staleMs = 0;
  for (let k = 0; k < 2; k++) { for (const w of [A, B]) await w.BF_APP.pullShared(); await wait(1700); }
  check(new Set([serverPlan(), A.BF_APP.state.plan, B.BF_APP.state.plan].map(p => p[3].leftover_buffer)).size === 1, "Beide ändern denselben Tag: am Schluss zeigen alle dasselbe");
  A.close(); B.close();
}

// 14. Von selbst nachsehen: App verlassen schickt Wartendes sofort, zurück in der App kommt der Stand der anderen, und gut eine
//     Minute nach dem Speichern fällt eine überschriebene Änderung auf, ohne dass jemand die App neu öffnet.
{
  const A = phone("joshua"), B = phone("lukas");
  await wait(500);
  await A.BF_APP.pullShared(); await B.BF_APP.pullShared();
  const hide = (w, hidden) => { Object.defineProperty(w.document, "hidden", { value: hidden, configurable: true }); w.document.dispatchEvent(new w.Event("visibilitychange")); };
  const later = w => { const real = w.Date.now; w.Date.now = () => real() + 61000; }; // eine Minute später
  A.BF_APP.state.plan[1].leftover_buffer = 6; A.BF_APP.savePlan();
  hide(A, true);
  await wait(300);
  check(serverPlan()[1].leftover_buffer === 6, "App verlassen: die letzte Änderung geht sofort weg, nicht erst nach 1.5 s");
  hide(B, true); hide(B, false);
  await wait(300);
  check(localPlan(B)[1].leftover_buffer !== 6, "Gleich wieder zurück: kein unnötiges Laden");
  later(B);
  let drawn = 0;
  B.BF_APP.subscribe(() => drawn++);
  B.document.getElementById("hofDialog").open = true; // Blatt offen
  hide(B, false);
  await wait(300);
  check(localPlan(B)[1].leftover_buffer !== 6 && drawn === 0, "Mit offenem Blatt ändert sich darunter nichts");
  B.document.getElementById("hofDialog").open = false;
  hide(B, false);
  await wait(400);
  check(localPlan(B)[1].leftover_buffer === 6 && drawn > 0, "Zurück in der App: der Stand der anderen ist da, ohne Herunterziehen");
  drawn = 0;
  later(B);
  hide(B, false);
  await wait(400);
  check(drawn === 0, "Nichts Neues: es wird nicht neu gezeichnet");
  // Nachsehen gut eine Minute nach dem eigenen Speichern: Uhr von Hand auslösen
  hide(A, false);
  let check65 = null;
  const realTimeout = A.setTimeout;
  A.setTimeout = (fn, ms, ...x) => (ms === 65000 ? ((check65 = fn), 0) : realTimeout(fn, ms, ...x));
  netz.staleMs = 400;
  for (const [w, i, v] of [[A, 4, 1], [B, 5, 1]]) { w.BF_APP.state.plan[i].leftover_buffer = v; w.BF_APP.savePlan(); await w.BF_APP.pushPlanNow(); await wait(5); }
  check(serverPlan()[4].leftover_buffer !== 1 && !!check65, "Überschrieben, und das Nachsehen ist vorgemerkt");
  await wait(450);
  netz.staleMs = 0;
  check65();
  await wait(500);
  check(serverPlan()[4].leftover_buffer === 1 && serverPlan()[5].leftover_buffer === 1, "Beide Änderungen stehen von selbst wieder da");
  A.close(); B.close();
}

finish();
