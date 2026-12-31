// App-Test (jsdom) für static/. Start: cd tests && npm install && npm test
// Smoke-Test für static/: lädt index.html in jsdom, führt Skripte aus, klickt Kernabläufe durch.
const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("fs");
const path = require("path");
const { fixWindow, STANDARD_NOW } = require("./determinism");
const { appHtml } = require("./app_html");

const root = process.argv[2] || path.join(__dirname, "..", "static");
const html = appHtml(root); // alle <script src> aus index.html eingebettet (app_html.js)

const errors = [];
const vc = new VirtualConsole();
vc.on("jsdomError", e => errors.push(e.message));
vc.on("error", e => errors.push(String(e)));

function boot(preset, fakeNow) {
  return new JSDOM(html, {
    url: "https://jodbaer.github.io/BringFresch/",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(win) {
      win.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
      win.HTMLDialogElement.prototype.close = function () { if (this.open) { this.open = false; this.dispatchEvent(new win.Event("close")); } };
      win.navigator.clipboard = { writeText: async () => {} };
      Object.entries({ bringfrisch_welcome: true, ...(preset || {}) }).forEach(([k, v]) => win.localStorage.setItem(k, JSON.stringify(v)));
      fixWindow(win, { now: fakeNow || STANDARD_NOW }); // feste Uhrzeit (Standard Dienstag, z.B. Donnerstag) + fester Zufall
    }
  });
}

let fails = 0;
const check = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fails++; };

// 1. Migration alter Platzhalter + Rendering
const dom = boot({ bringfrisch_members: [{ id: "m1", name: "Jonas", diet: "vegi" }, { id: "m2", name: "Anna", diet: "vegan" }], bringfrisch_phone_bring_creds: { password: "x" } });
const w = dom.window, d = w.document;
check(errors.length === 0, `keine JS-Fehler beim Start ${errors.join(" | ")}`);
const rows = d.querySelectorAll("#days .prow");
check(rows.length === 7, `7 Tage im Plan (${rows.length})`);
const chips = [...rows[0].querySelectorAll(".av:not(.guest)")].map(c => c.textContent);
check(chips.join(" ") === "J L Le Jo", `Kürzel J L Le Jo (${chips.join(" ")})`);
check(w.localStorage.getItem("bringfrisch_phone_bring_creds") === null, "alte Bring!-Zugangsdaten gelöscht");
const members = JSON.parse(w.localStorage.getItem("bringfrisch_members"));
check(members.map(m => m.name).join(",") === "Joshua,Lukas,Leonie,Jo", "Platzhalter durch echte WG ersetzt");

const count = () => w.BF_APP.toBuyItems().length;
const before = count();
check(before > 0, `Einkaufskorb hat Artikel (${before})`);
check(!d.getElementById("syncBtn") && !d.getElementById("copyListBtn"), "kein Bring!-Chip oben, kein «Liste kopieren»");
check(!d.getElementById("basketLine"), "keine eigene Einkaufskorb-Karte mehr");

// 1b. Redesign: Tag = Menü auf/zu, nur eine Zeile offen, Zahl = Personen + Reste, antippen = +1
const row0 = () => d.querySelectorAll("#days .prow")[0];
row0().querySelector(".pday").click();
check(row0().classList.contains("open") && d.querySelectorAll("#days .prow.open").length === 1, "Tag antippen klappt das Menü auf");
check(row0().querySelectorAll(".ing li").length > 0 && /Wechseln/.test(row0().querySelector(".links").textContent), "Zutaten + «Wechseln» im offenen Menü");
// Nährwerte als Randnotiz: ohne «Ich bin» pro Portion; mit Ziel «Protein» für mich gerechnet, Protein fett
const nutriRows = () => [...d.querySelectorAll("#days .prow .nutri")];
check(nutriRows().length >= 5 && nutriRows().every(n => /kcal · \d+ g Protein/.test(n.textContent) && /pro Portion/.test(n.textContent)), `Menüs zeigen kcal und Protein pro Portion (${nutriRows().length} von 7)`);
w.localStorage.setItem("bringfrisch_me", JSON.stringify("jo"));
const dietChips = () => [...d.querySelectorAll("#members [data-diet='jo'], #members [data-goal='jo']")];
const pressed = () => dietChips().filter(c => c.getAttribute("aria-pressed") === "true").map(c => c.title).join(",");
check(dietChips().map(c => c.title).join() === "Fleisch,Vegi,Vegan,Proteinreich,Leicht" && pressed() === "Vegi", `Einstellungen: Knöpfe pro Person für Ernährung und Ziel (${pressed()})`);
d.querySelector("#members [data-goal='jo'][data-val='protein']").click();
const jo = () => JSON.parse(w.localStorage.getItem("bringfrisch_members")).find(m => m.id === "jo");
check(jo().diet === "vegi" && jo().goal === "protein" && pressed() === "Vegi,Proteinreich", "«Proteinreich» antippen speichert das Ziel (gemeinsam für die WG)");
check(nutriRows().every(n => /für dich/.test(n.textContent) && /\d+ g Protein/.test(n.querySelector("b").textContent)), "mit «Ich bin» + Ziel: für dich gerechnet, Protein hervorgehoben");
d.querySelector("#members [data-goal='jo'][data-val='kcal']").click();
check(jo().goal === "protein kcal" && pressed() === "Vegi,Proteinreich,Leicht" && nutriRows().every(n => n.querySelectorAll("b").length === 2), "beide Ziele zugleich: kcal und Protein hervorgehoben");
d.querySelector("#members [data-goal='jo'][data-val='protein']").click();
d.querySelector("#members [data-goal='jo'][data-val='kcal']").click();
d.querySelector("#members [data-diet='jo'][data-val='vegan']").click();
check(jo().diet === "vegan" && !("goal" in jo()) && pressed() === "Vegan", "nochmals antippen = Ziel aus; Ernährung ist immer genau eine");
d.querySelector("#members [data-diet='jo'][data-val='vegi']").click();
w.localStorage.removeItem("bringfrisch_me");
// Rezept-Link: Original-Seite, sonst Web-Suche nach dem Menü (nie ein falscher Link); Schnelles/Reste ohne Link
const linkRows = [...d.querySelectorAll("#days .prow:not(.unplanned)")].filter(r => !/schnell|Reste/.test(r.querySelector(".meta").textContent));
check(linkRows.length > 0 && linkRows.every(r => r.querySelector(".links a[href^='https://'], .links a[href^='#rezept=']")), "jedes Menü hat einen Weg zum Rezept");
check(linkRows.every(r => { const a = r.querySelector(".links a"); return /google\.com\/search/.test(a.href) === /Google/.test(a.textContent); }), "ohne Original-Link und Anleitung: Google mit dem Menü");
const sameNode = d.querySelectorAll("#days .prow")[1];
d.querySelectorAll("#days .prow")[2].querySelector(".pday").click();
check(d.querySelectorAll("#days .prow")[1] === sameNode && !row0().classList.contains("open"), "Aufklappen zeichnet die anderen Zeilen nicht neu");
d.querySelectorAll("#days .prow")[2].querySelector(".pday").click();
const p0 = JSON.parse(w.localStorage.getItem("bringfrisch_current_plan"))[0];
const numBefore = +row0().querySelector(".num").textContent;
check(numBefore === p0.eaters.length + (p0.extra_guests || 0) + p0.leftover_buffer, `Zahl = Personen + Reste (${numBefore})`);
const setBuf = n => { const s = row0().querySelector(".buf"); s.value = n; s.dispatchEvent(new w.Event("change", { bubbles: true })); };
setBuf("3");
check(+row0().querySelector(".num").textContent === numBefore + 1 && /\+3/.test(row0().querySelector(".plus").textContent), "Reste +3: Zahl und Hochzahl");
setBuf("0");
check(JSON.parse(w.localStorage.getItem("bringfrisch_current_plan"))[0].leftover_buffer === 0, "Reste +0");
for (let k = 0; k < 2; k++) row0().querySelector(".num").click();

// 2. Esser abwählen → Plan + Liste aktualisieren sich
const plan0 = () => JSON.parse(w.localStorage.getItem("bringfrisch_current_plan"));
d.querySelectorAll("#days .prow")[0].querySelector(".av").click();
check(plan0()[0].eaters.length === 3, "Esser-Chip schaltet Anwesenheit");
check(d.querySelectorAll("#days .prow")[0].querySelector(".av").classList.contains("off"), "Chip neu gezeichnet (nicht veraltet)");

// 3. Reste-Puffer 0…6
const sel = d.querySelectorAll("#days .buf")[1];
check(sel.options.length === 7 && sel.options[6].textContent === "+6", "Puffer-Auswahl +0 … +6");
sel.value = "6"; sel.dispatchEvent(new w.Event("change", { bubbles: true }));
check(plan0()[1].leftover_buffer === 6, "Puffer +6 gespeichert");

// 4. Skalierung: Rezepte für 4 Portionen
const shop = [...d.querySelectorAll("#shopList .item")].map(i => i.textContent.trim());
check(shop.length > 0, `Einkaufsliste gerendert (${shop.length} Zeilen)`);
check(shop.every(s => !/\d\.\d{3,}/.test(s)), "keine krummen Mengen wie 333.3333");

// 5. Katalog → Rezept zuweisen
// Menü wechseln: Blatt mit Suche, «Beliebt bei euch», eigenes Menü
d.querySelector("#days [data-pick='2']").click();
check(d.getElementById("msheet").classList.contains("show"), "Gericht antippen öffnet «Menü wechseln»");
check(/Beliebt bei euch/.test(d.getElementById("mlist").textContent) && /♥ \d+/.test(d.getElementById("mlist").textContent), "«Beliebt bei euch» mit ♥ n×");
d.getElementById("msearch").value = "Älpler";
d.getElementById("msearch").dispatchEvent(new w.Event("input"));
const hit = d.querySelector("#mlist .mcard[data-id]");
const hitTitle = hit.querySelector(".n").textContent;
hit.click();
check(hit.classList.contains("open") && plan0()[2].title !== hitTitle, "Karte antippen dreht nur um (Joshua 29.12.)");
check(hit.querySelector(".vpick").textContent === "Für Mittwoch" && hit.querySelector(".ab-i").textContent.length > 5, "Rückseite: «Für Mittwoch» und Zutaten");
hit.querySelector(".vpick").click();
check(plan0()[2].title === hitTitle && !d.getElementById("msheet").classList.contains("show"), `Suche + Wahl setzt Menü (${hitTitle})`);
check(/Rückgängig/.test((d.querySelector(".toast") || {}).textContent || ""), "Hinweis mit «Rückgängig»");
d.querySelector(".toast button").click();
check(plan0()[2].title !== hitTitle, "Rückgängig stellt das alte Menü her");
d.querySelector("#days [data-pick='4']").click();
d.getElementById("msearch").value = "Pizza bestellen";
d.getElementById("msearch").dispatchEvent(new w.Event("input"));
d.querySelector("#mlist .opt[data-new]").click();
check(plan0()[4].title === "Pizza bestellen", "eigenes Menü eintippen");
// Menü wählen = Karten wie im Reiter Rezepte (Joshua 15.12.): Abschnitte, «Mehr» = Ordnen, Filter, «+ Einfügen»
{
  d.querySelector("#days [data-pick='5']").click();
  check(d.querySelectorAll("#mlist .agrid .mcard[data-id]").length > 6 && d.querySelectorAll("#mlist .asec").length > 1, "Menü-Blatt: Karten in Abschnitten (wie Reiter Rezepte)");
  check(d.getElementById("mmore").hidden, "«Mehr» ist zu beim Öffnen");
  d.getElementById("mMoreBtn").click();
  check(!d.getElementById("mmore").hidden && d.getElementById("mMoreBtn").getAttribute("aria-expanded") === "true", "«Mehr» zeigt Ordnen, Filter, Einfügen");
  const sort = d.getElementById("mSort");
  sort.value = "az"; sort.dispatchEvent(new w.Event("change"));
  check(w.localStorage.getItem("bringfrisch_recipe_sort") === '"az"' && d.getElementById("mSortLabel").textContent === "A–Z", "Ordnen A–Z im Blatt (gleiche Wahl wie im Reiter)");
  const n0 = d.querySelectorAll("#mlist .mcard[data-id]").length;
  d.querySelector('#mFilters [data-filter="vegi"]').click();
  const vegiIds = [...d.querySelectorAll("#mlist .mcard[data-id]")].map(c => c.dataset.id);
  check(vegiIds.length > 0 && /· 1/.test(d.getElementById("mMoreN").textContent), `Filter vegi im Blatt (${vegiIds.length} Karten, vorher ${n0})`);
  d.querySelector("#mFilters [data-reset]").click();
  sort.value = "herkunft"; sort.dispatchEvent(new w.Event("change"));
  d.getElementById("mAddBtn").click();
  check(d.getElementById("addDialog").open && !d.getElementById("msheet").classList.contains("show"), "«+ Einfügen» öffnet das Einfügen-Blatt");
  d.getElementById("addHandBtn").click();
  check(d.getElementById("recipeSubmitBtn").textContent === "Speichern & einplanen", "aus dem Plan: «Speichern & einplanen»");
  d.getElementById("recipeTitle").value = "Blatt-Suppe";
  d.getElementById("recipeIngredients").value = "1 Stk Lauch";
  d.getElementById("recipeForm").dispatchEvent(new w.Event("submit", { cancelable: true }));
  check(plan0()[5].title === "Blatt-Suppe", "neues Rezept steht gleich am Tag (Sa)");
  // Foto mit KI (plan.md Schritt 5): Antwort der KI einfügen → Formular ausgefüllt → am Tag, Zubereitung lesbar
  d.querySelector("#days [data-pick='5']").click();
  d.getElementById("mAddBtn").click();
  d.getElementById("addPhotoBtn").click();
  check(!d.getElementById("photoSteps").hidden && d.getElementById("addLink").hidden && d.getElementById("aiOpenBtn").href.startsWith("https://chatgpt.com/?q="), "Foto mit KI: Schritte sichtbar, öffnet die Lieblings-KI mit Anweisung");
  d.querySelector('#aiPick2 [data-ai="andere"]').click();
  check(!d.getElementById("aiOpenBtn").hasAttribute("href") && !d.getElementById("aiPick"), "andere KI: nur kopieren; die KI wählt man nur beim Einfügen");
  d.querySelector('#aiPick2 [data-ai="chatgpt"]').click();
  d.getElementById("pasteText").value = "Schick mir das Foto.";
  d.getElementById("pasteBtn").click();
  check(d.getElementById("addDialog").open, "kein Rezept im Text: Blatt bleibt offen");
  d.getElementById("pasteText").value = "OBSONARE-REZEPT\nTitel: Foto-Gulasch\nPortionen: 2\nZeit aktiv: 20 Min.\nZeit total: 90 Min.\nErnährung: Vegi\nZutaten:\n400 g Rindfleisch\n1 Zwiebel\nSchritte:\n1. <b>Anbraten</b>.\n2. Schmoren.";
  d.getElementById("pasteBtn").click();
  check(d.getElementById("recipeDialog").open && d.getElementById("recipeTitle").value === "Foto-Gulasch" && d.getElementById("recipeServings").value === "2", "Antwort eingefügt: Formular ausgefüllt");
  check(d.getElementById("recipeDiet").value === "fleisch", "Rindfleisch in den Zutaten: nie als «Vegi»");
  d.getElementById("recipeForm").dispatchEvent(new w.Event("submit", { cancelable: true }));
  const g = plan0()[5];
  check(g.title === "Foto-Gulasch" && g.active_min === 20 && g.prep_time_min === 90, "Foto-Rezept am Tag, mit aktiver und totaler Zeit");
  d.querySelector('.prow[data-i="5"] .links a').click(); // im Plan: «Zum Rezept»
  check(d.getElementById("readDialog").open && d.querySelectorAll("#readSteps p").length === 2 && !d.querySelector("#readSteps b") && /Rindfleisch/.test(d.getElementById("readIng").textContent), "«Zum Rezept»: Zutaten und Zubereitung in BringFresh (Text, kein HTML)");
  d.getElementById("readDialog").close();
}
// Menü verschieben: halten und ziehen – Gericht wandert, Esser bleiben am Tag
{
  const p0 = plan0(), t1 = p0[1].title, t4 = p0[4].title, e1 = JSON.stringify(p0[1].eaters), e4 = JSON.stringify(p0[4].eaters);
  d.defaultView.BF_APP.swapDays(1, 4); // was Halten und Ziehen auslöst (Ziehen selbst: ui_e2e)
  const p1 = plan0();
  check(p1[1].title === t4 && p1[4].title === t1 && JSON.stringify(p1[1].eaters) === e1 && JSON.stringify(p1[4].eaters) === e4 && !d.getElementById("msheet").classList.contains("show"), "Di ↔ Fr getauscht, Esser bleiben am Tag");
  d.querySelector(".toast button").click();
  check(plan0()[1].title === t1 && plan0()[4].title === t4, "Tauschen: «Rückgängig»");
}
// Einkauf nach Gericht statt nach Abteilung
{
  const heads = [...d.querySelectorAll("#shopList .aisle.dish h3")].map(h => h.textContent.trim());
  check(heads.length > 1 && !heads.some(h => /Obst & Gemüse|Milch & Käse/.test(h)) && heads.some(h => h.includes(plan0()[0].title)), `Einkauf nach Gericht (${heads.slice(0, 3).join(" | ")} …)`);
}


d.querySelector("#days [data-pick='2']").click();
const pickCard = d.querySelector("#mlist .opt[data-id]");
const title = pickCard.closest(".mcard").querySelector(".n").textContent, pickId = pickCard.dataset.id;
pickCard.click();
check(String(plan0()[2].id) === pickId, `Rezept für Mi eingeplant (${title})`);

// 6. Eigenes Rezept
d.querySelector("#days [data-pick='3']").click();
d.getElementById("mAddBtn").click();
d.getElementById("addHandBtn").click();
d.getElementById("recipeTitle").value = "Testgratin";
d.getElementById("recipeServings").value = "2";
d.getElementById("recipeIngredients").value = "500 g Lauch\n2 Stk Zwiebeln\n500 Gemüsebouillon\nSalz";
d.getElementById("recipeForm").dispatchEvent(new w.Event("submit", { cancelable: true }));
const p = plan0()[3];
check(p.title === "Testgratin" && p.servings === 2, "eigenes Rezept gespeichert und eingeplant");
check(p.ingredients[2].name === "Gemüsebouillon" && p.ingredients[2].unit === "Stk", "Parser: '500 Gemüsebouillon' wird nicht als 'g emüsebouillon' gelesen");
check(p.ingredients[3].name === "Salz" && p.ingredients[3].unit === "" && w.recipeImporter.ingredientsToText(p.ingredients.slice(3)) === "Salz", "Salz ohne Menge: nach Bedarf, nicht «1 Stk»");
{
  const mine = JSON.parse(w.localStorage.getItem("bringfrisch_custom_recipes")).find(r => r.title === "Testgratin");
  check(mine && mine.shared === undefined, "eigenes Rezept: standardmässig für alle WGs geteilt (kein shared:false)");
  // Rezepte anderer WGs (Zwischenspeicher von /recipes/shared) gehören zum Bestand
  w.localStorage.setItem("bringfrisch_shared_recipes", JSON.stringify([{ id: "x-sonnenhof-custom-9", title: "Sonnenhof-Curry", diet: "vegi", servings: 4, ingredients: [{ name: "Kichererbsen", amount: "400", unit: "g" }], season_months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], shared_from: true }]));
  d.querySelector("#days [data-pick='3']").click();
  const q = d.getElementById("msearch");
  q.value = "Sonnenhof"; q.dispatchEvent(new w.Event("input", { bubbles: true }));
  check([...d.querySelectorAll("#mlist .opt[data-id]")].map(c => c.dataset.id).join() === "x-sonnenhof-custom-9", "Rezept einer anderen WG steht im Menü-Blatt");
  d.getElementById("mAddBtn").click();
  d.getElementById("addHandBtn").click();
  check(d.getElementById("recipeShared").checked, "Formular: «Mit allen WGs teilen» vorgewählt");
  d.getElementById("recipeTitle").value = "Nur für uns";
  d.getElementById("recipeIngredients").value = "1 Stk Ei";
  d.getElementById("recipeShared").checked = false;
  d.getElementById("recipeForm").dispatchEvent(new w.Event("submit", { cancelable: true }));
  const priv = JSON.parse(w.localStorage.getItem("bringfrisch_custom_recipes")).find(r => r.title === "Nur für uns");
  check(priv && priv.shared === false, "abgewählt: Rezept bleibt in der eigenen WG (shared:false)");
  w.localStorage.removeItem("bringfrisch_shared_recipes");
  // Löschen: im Formular, zuerst «Wirklich löschen?»
  w.BF_APP.openRecipeForm(null, { edit: priv });
  const del = d.getElementById("recipeDeleteBtn");
  del.click();
  const still = JSON.parse(w.localStorage.getItem("bringfrisch_custom_recipes")).some(r => r.title === "Nur für uns");
  del.click();
  check(still && !JSON.parse(w.localStorage.getItem("bringfrisch_custom_recipes")).some(r => r.title === "Nur für uns") && !d.getElementById("recipeDialog").open, "eigenes Rezept löschen: erst beim zweiten Antippen");
}

// 7. Mitbewohner hinzufügen
d.getElementById("newMemberName").value = "Mia";
d.getElementById("addMemberForm").dispatchEvent(new w.Event("submit", { cancelable: true }));
check(d.querySelectorAll("#days .prow")[0].querySelectorAll(".av:not(.guest)").length === 5, "neue Person erscheint im Plan");

// 8. Einstellungen: Bring!-Liste + Mitbewohner oben, Rest unter «Mehr»
check(!d.getElementById("syncUrl"), "keine Server-Adresse mehr in den Einstellungen");
check(!d.getElementById("setMore").hidden && d.getElementById("setMore").contains(d.getElementById("syncPin")), "ohne Verbindung: «Mehr» offen, PIN dort");
check(!d.getElementById("setMore").contains(d.getElementById("attendance")) && !d.getElementById("setVoteBtn") && !d.getElementById("setMore").contains(d.getElementById("meSelect")) && d.getElementById("setMore").contains(d.getElementById("members")) && d.getElementById("setMore").contains(d.getElementById("updateBtn")), "Einstellungen: direkt nur «Du bist» und «Wer isst wann?», alles andere unter «Mehr» (Joshua 27.11.)");
// Issue #36: Verbindung ganz oben (vor «Du bist»), kein Speichern-Knopf, «Mehr» ist ein Knopf (klappt auf und zu)
{
  const conn = d.getElementById("connCard"), me = d.getElementById("meRow");
  check(conn && !d.getElementById("setMore").contains(conn) && (conn.compareDocumentPosition(me) & w.Node.DOCUMENT_POSITION_FOLLOWING) && conn.contains(d.getElementById("syncStatus")) && conn.contains(d.getElementById("bringListName")) && conn.contains(d.getElementById("settingsState")), "Verbindung (Bring!-Liste, Status, gespeichert?) steht ganz oben");
  check(!d.getElementById("settingsSaveBtn") && d.getElementById("connectBtn").textContent === "Verbinden" && !d.getElementById("connectBtn").hidden, "kein Speichern-Knopf; nicht verbunden: oben «Verbinden»");
  const more = d.getElementById("setMoreBtn");
  more.click();
  check(d.getElementById("setMore").hidden && more.getAttribute("aria-expanded") === "false", "«Mehr» antippen = zu");
  more.click();
  check(!d.getElementById("setMore").hidden && more.getAttribute("aria-expanded") === "true", "«Mehr» antippen = wieder auf");
}
const osBefore = d.getElementById("setOsBtn").textContent;
d.getElementById("setOsBtn").click();
check(d.getElementById("setOsBtn").textContent !== osBefore, "Stil in den Einstellungen umschaltbar");
d.getElementById("setOsBtn").click();
const rootStyle = () => d.documentElement.style;
d.querySelector('#accentPick [data-accent="#8ecae6"]').click();
check(rootStyle().getPropertyValue("--primary").startsWith("hsl(") && d.querySelector('#accentPick [data-accent="#8ecae6"]').getAttribute("aria-pressed") === "true", "Akzentfarbe Himmelblau setzt die Farb-Tokens");
check(!d.querySelector('#bgPick [data-custom]') && d.querySelectorAll("#bgPick button.swatch").length === 3, "Hintergrund: nur die 3 Vorgaben, keine eigene Farbe (Issue 27.11.)");
d.querySelector('#bgPick [data-bg="#f4ede1"]').click();
check(rootStyle().getPropertyValue("--bg").startsWith("hsl(") && JSON.parse(w.localStorage.getItem("bf-theme")).bg === "#f4ede1", "Hintergrund Sand gespeichert und angewendet");
const cust = d.querySelector('#accentPick [data-custom="accent"]');
cust.value = "#1f7a7a"; cust.dispatchEvent(new w.Event("change", { bubbles: true }));
check(JSON.parse(w.localStorage.getItem("bf-theme")).accent === "#64d8d8", `eigene dunkle Akzentfarbe wird auf die Mindest-Helle aufgehellt (${JSON.parse(w.localStorage.getItem("bf-theme")).accent})`);
check(d.getElementById("accentHex").value === "#64d8d8" && /100|64|d8/i.test(d.getElementById("accentHexDot").style.background), "echte Akzentfarbe als Code sichtbar (nach dem Aufhellen)");
d.getElementById("accentHex").value = "8ecae6";
d.getElementById("accentHexForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
check(JSON.parse(w.localStorage.getItem("bf-theme")).accent === "#8ecae6", "Farbcode eintippen (ohne #) setzt die Akzentfarbe");
d.querySelector('#accentPick [data-accent=""]').click();
d.querySelector('#bgPick [data-bg=""]').click();
check(!rootStyle().getPropertyValue("--primary") && !rootStyle().getPropertyValue("--bg"), "Standard: wieder die Farben der Vorgabe");


// 9. Wochenwahl (Memory)
d.getElementById("openVoteBtn").click();
check(d.getElementById("voteDialog").open, "Wochenwahl öffnet");
const nRec = w.OBSONARE_DATA.recipes.length + (w.OBSONARE_IMPORTED || []).length + w.recipeImporter.customRecipes.length;
const cards = () => [...d.querySelectorAll("#voteGrid .vcard")];
check(cards().length === Math.min(14, nRec), `Raster zeigt ${Math.min(14, nRec)} Gerichte (${cards().length})`);
const titleOf = c => c.querySelector(".vt").textContent;
const t0 = titleOf(cards()[0]), t1 = titleOf(cards()[1]);
const meSel = d.getElementById("voteMe");
const setMe = id => { meSel.value = id; meSel.dispatchEvent(new w.Event("change")); };
setMe("joshua");
cards()[0].querySelector("[data-like]").click();
setMe("jo");
cards()[0].querySelector("[data-like]").click();
cards()[1].querySelector("[data-like]").click();
cards()[1].querySelector("[data-wish][data-day='4']").click();
check(cards()[0].querySelectorAll(".mini").length === 2, "Stimmen-Kürzel auf der Karte (J + Jo)");
check(d.querySelector("#voteRank .rank-row .t").textContent === t0, "Ranking: meistgewähltes Gericht oben");
d.getElementById("voteShuffleBtn").click();
check(titleOf(cards()[0]) === t0 && titleOf(cards()[1]) === t1, "Mischeln behält gewählte Gerichte");
for (let k = 0; k < 8; k++) d.getElementById("voteShuffleBtn").click(); // oft mischeln: nie zweimal dasselbe Gericht
const shuffled = cards().map(titleOf);
check(new Set(shuffled).size === shuffled.length, `Mischeln: kein Gericht doppelt (${shuffled.length - new Set(shuffled).size} doppelt)`);
check(!d.getElementById("voteAddBtn"), "kein «+ Gericht» mehr: weitere Rezepte stehen unter der Wahl (Joshua 16.12.)");
{ // Weitere Rezepte wie im Reiter Rezepte: Abschnitte, ohne die Gerichte der Wahl, «Wählen» = in die Wahl + meine Stimme
  const inVote = new Set(w.BF_APP.state.vote.candidates.map(String));
  const more = () => [...d.querySelectorAll("#voteMore .acard")];
  check(/Rezepte/.test(d.querySelector("#voteRzHead h2").textContent) && !!d.getElementById("voteBackBtn"), "darunter «Rezepte» mit «↑ Wochenwahl»");
  check(d.querySelectorAll("#voteMore .asec").length > 1 && more().length > 0, `Weitere Rezepte in Abschnitten (${d.querySelectorAll("#voteMore .asec").length})`);
  check(!more().some(c => inVote.has(c.dataset.id)), "Weitere Rezepte: was schon in der Wahl steht, fehlt");
  const n0 = inVote.size, pick = more()[0], pid = pick.dataset.id;
  pick.click();
  check(pick.classList.contains("open"), "Karte antippen = umdrehen");
  pick.querySelector("[data-addvote]").click();
  const v = w.BF_APP.state.vote;
  check(v.candidates.length === n0 + 1 && v.candidates.map(String).includes(pid) && (v.votes.jo.likes || []).includes(pid), "«Wählen» = in der Wochenwahl und gleich meine Stimme");
  check(!more().some(c => c.dataset.id === pid) && cards().some(c => c.dataset.id === pid), "neues Gericht steht oben bei der Wahl");
  d.getElementById("voteSearch").value = "zzzz-nichts";
  d.getElementById("voteSearch").dispatchEvent(new w.Event("input"));
  check(more().length === 0 && /Keine Rezepte/.test(d.getElementById("voteMore").textContent), "Suche ohne Treffer");
  d.getElementById("voteSearch").value = "";
  d.getElementById("voteSearch").dispatchEvent(new w.Event("input"));
  // Stimme wieder weg, damit das Ranking unten gleich bleibt
  v.candidates = v.candidates.filter(x => String(x) !== pid); v.votes.jo.likes = v.votes.jo.likes.filter(x => x !== pid);
  w.BF_APP.saveVote(); w.BF_APP.renderVote();
}
d.getElementById("voteApplyBtn").click();
const pl = plan0();
// Grundrezept: im Plan mit Gemüse («Hörnli & Ghacktes mit Lauch»), in der Wahl der Rezept-Titel → über die Id vergleichen
const isDish = (x, t) => x.title === t || (w.BF_APP.recipeById(x.id) || {}).title === t;
check(isDish(pl[4], t1), `Wunschtag Fr wird respektiert (${pl[4].title})`);
check(pl.some(x => isDish(x, t0)), "Top-Gericht ist im Plan");
check(!d.getElementById("voteDialog").open, "Wochenwahl schliesst nach Übernahme");

// Plan oben ohne Karte «Nächster Schritt» (Joshua 16.12.), Wochenwahl = kleiner Kalender unten links, immer da
{
  const sd = boot({ bringfrisch_me: "joshua" });
  const s = sd.window.document;
  const fab = s.getElementById("openVoteBtn");
  check(!s.getElementById("nextCard") && !fab.hidden && s.getElementById("openVoteKw").textContent === "46" && fab.classList.contains("due"),
    `Kalender-Knopf zeigt KW ${s.getElementById("openVoteKw").textContent}, Punkt = Wahl fällig`);
  fab.click();
  s.querySelector("#voteGrid .vcard [data-like]").click();
  s.getElementById("voteDialog").close();
  s.getElementById("voteDialog").dispatchEvent(new sd.window.Event("close")); // wie der Browser
  check(!fab.hidden && !fab.classList.contains("due"), "nach meiner Wahl: Knopf bleibt, Punkt weg");
}

// 8. Alter Plan-Link (gibt es seit 29.12. nicht mehr): ändert nichts
const shareDom = boot();
// 9. Schnelles & Reste
const R = id => w.OBSONARE_DATA.recipes.find(r => r.id === id);
const wg = ["joshua", "lukas", "leonie", "jo"];
const qday = (id, i) => ({ ...R(id), day: ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"][i], eaters: wg, leftover_buffer: 0, extra_guests: 0 });
const qDom = boot({
  bringfrisch_members: [{ id: "joshua", name: "Joshua", diet: "fleisch" }, { id: "lukas", name: "Lukas", diet: "fleisch" }, { id: "leonie", name: "Leonie", diet: "fleisch" }, { id: "jo", name: "Jo", diet: "vegi" }],
  bringfrisch_current_plan: [qday("chicken_nuggets", 0), ...[1, 2, 3, 4, 5, 6].map(i => qday("resteessen", i))],
});
const qd = qDom.window.document;
qd.querySelector('[data-tab="shop"]') && qd.querySelector('[data-tab="shop"]').click();
const qshop = [...qd.querySelectorAll("#shopList .item")].map(i => i.textContent.replace(/\s+/g, " ").trim());
check(qshop.some(t => /Vegi-Nuggets/.test(t)) && !qshop.some(t => /Grillkäse/.test(t)), `Jo bekommt Vegi-Nuggets statt Grillkäse (${qshop.join(" | ")})`);
check(!qshop.some(t => /Speckwürfeli/.test(t)), "kein Extra-Fleisch zu Nuggets");
check(qshop.length <= 6, `Resteessen-Tage kaufen nichts ein (${qshop.length} Zeilen)`);
check(qshop.every(t => !/^Schweizer /.test(t)), "«Schweizer» steht nicht mehr vor dem Namen");
qd.getElementById("openVoteBtn").click();
const quickCards = [...qd.querySelectorAll("#voteGrid .vm")].filter(e => /⚡|♻️/.test(e.textContent)).length;
check(quickCards === 2, `2 schnelle/Reste-Gerichte im Memory (${quickCards})`);

// 10. Nächste Woche: ansehen ab Dienstag (Issue #54), Wochenwahl dafür ab Donnerstag
const mon = boot({}, "2026-11-09T12:00:00");
check(mon.window.document.getElementById("weekChip").hidden, "Montag: kein Wochen-Chip");
const wed = boot({}, "2026-11-11T12:00:00");
{
  const wd = wed.window.document, wc = wd.getElementById("weekChip");
  check(!wc.hidden && /KW 47/.test(wc.textContent), `Mittwoch: Chip «KW 47 →» schon da (${wc.textContent})`);
  wc.click();
  check(wed.window.BF_APP.state.viewNext && /nächste Woche/.test(wd.getElementById("weekLabel").textContent), "Mittwoch: Chip zeigt die nächste Woche");
  check(wd.getElementById("openVoteKw").textContent === "46", `Mittwoch: Kalender bleibt bei der Wochenwahl dieser Woche (KW ${wd.getElementById("openVoteKw").textContent})`);
  wd.getElementById("openVoteBtn").click();
  check(!wed.window.BF_APP.state.viewNext && wd.getElementById("voteDialog").open, "Mittwoch auf der nächsten Woche: Wochenwahl geht für diese Woche auf");
}
const thuDom = boot({ "bringfrisch_wahl_2026-W46": true }, "2026-11-12T12:00:00");
const td = thuDom.window.document;
const chip = td.getElementById("weekChip");
check(!chip.hidden && /KW 47/.test(chip.textContent), `Donnerstag: Chip «KW 47 →» (${chip.textContent})`);
check(td.getElementById("openVoteBtn").classList.contains("due"), "roter Punkt: nächste Woche noch offen");
// ab Donnerstag zeigt der Kalender unten links die nächste Woche
check(td.getElementById("openVoteKw").textContent === "47", `Kalender: KW ${td.getElementById("openVoteKw").textContent}`);
check(!td.getElementById("openVoteBtn").hidden, "Wochenwahl-Knopf unten links sichtbar");
check(!td.querySelector(".appbar #openVoteBtn"), "kein Wochenwahl-Knopf mehr oben rechts");
const curTitles = [...td.querySelectorAll("#days .prow .t")].map(e => e.textContent).join("|");
const heightBefore = td.querySelectorAll("#days .prow").length;
chip.click();
check(/KW 47 · nächste Woche/.test(td.getElementById("weekLabel").textContent), "Kopfzeile: KW 47 · nächste Woche");
check(td.querySelectorAll("#days .prow").length === heightBefore && td.querySelectorAll("#days .prow.unplanned").length === 7, "nächste Woche: 7 offene Tage, gleiches Raster");
check(!td.querySelector("#days .prow.today"), "kein «heute» in der nächsten Woche");
check(td.defaultView.BF_APP.toBuyItems().length === 0, "offene Tage kaufen nichts");
td.querySelectorAll("#days .prow")[0].querySelector(".t").click();
td.querySelector("#mlist .vpick").click();
const nd = JSON.parse(thuDom.window.localStorage.getItem("bringfrisch_next_plan"));
check(nd && nd.week === "2026-W47" && !nd.plan[0].empty, "Menü für nächsten Montag gewählt und gespeichert");
check([...td.querySelectorAll("#days .prow .t")].map(e => e.textContent).join("|") !== curTitles, "angezeigte Woche ist die nächste");
td.getElementById("openVoteBtn").click();
check(/KW 47/.test(td.getElementById("voteSubtitle").textContent), "Wochenwahl gilt für KW 47");
td.getElementById("voteDialog").close();
chip.click();
check([...td.querySelectorAll("#days .prow .t")].map(e => e.textContent).join("|") === curTitles, "zurück: laufende Woche unverändert");
check(JSON.parse(thuDom.window.localStorage.getItem("bringfrisch_current_plan"))[0].title === curTitles.split("|")[0], "laufender Plan nicht überschrieben");
// Montag darauf: geplante Woche wird zur laufenden
const nextPlan = nd.plan.map((x, i) => (x.empty ? { ...nd.plan[0], day: x.day } : x));
const monDom = boot({ bringfrisch_current_plan: JSON.parse(thuDom.window.localStorage.getItem("bringfrisch_current_plan")), bringfrisch_plan_week: "2026-W46", bringfrisch_next_plan: { ...nd, plan: nextPlan } }, "2026-11-16T09:00:00");
check(JSON.parse(monDom.window.localStorage.getItem("bringfrisch_current_plan"))[0].title === nextPlan[0].title && !monDom.window.localStorage.getItem("bringfrisch_next_plan"), "Montag: geplante Woche wird zur laufenden");

// Erster Start: WG-Name + PIN (mit Hinweis auf Nutzungsbedingungen/Datenschutz), «Ohne WG ausprobieren» schliesst
const firstDom = boot({ bringfrisch_welcome: false });
const fd = firstDom.window.document;
check(fd.getElementById("welcomeDialog").open && !fd.getElementById("welcomeJoin").hidden, "erster Start: Willkommen mit WG-Name + PIN");
check(fd.querySelector("#appbar .brand").textContent === "BringFresh" && /Willkommen bei BringFresh/.test(fd.getElementById("welcomeJoin").textContent) && /FerObsonia.*Latein/s.test(fd.querySelector("#welcomeJoin .wname").textContent), "oben und im Willkommen derselbe Name, der lateinische erklärt (Issue #71)");
check(!fd.getElementById("wpop"), "kein Wochenwahl-Pop-up mehr (Karte «Nächster Schritt», Schritt 2)");
check([...fd.querySelectorAll("#welcomeJoin .legal a")].map(a => a.getAttribute("href")).join() === "rechtliches.html#nutzung,rechtliches.html#datenschutz,rechtliches.html#cookies", "Willkommen: kleine Links Nutzungsbedingungen, Datenschutz, Cookies");
check(fd.querySelectorAll("#legalLinks a").length === 3, "Einstellungen: Links Nutzungsbedingungen · Datenschutz · Cookies");
fd.getElementById("welcomeSkip").click();
check(fd.getElementById("welcomeWhoTitle").textContent === "Wie heisst du?" && !fd.getElementById("welcomeMembers").children.length, "Ausprobieren: fragt nach dem Namen, zeigt keine Mitbewohner (Issue #72)");
fd.getElementById("welcomeAdd").dispatchEvent(new firstDom.window.Event("submit", { cancelable: true }));
const trialMembers = JSON.parse(firstDom.window.localStorage.getItem("bringfrisch_members"));
check(trialMembers.length === 1 && trialMembers[0].name === "Du" && JSON.parse(firstDom.window.localStorage.getItem("bringfrisch_me")) === trialMembers[0].id && firstDom.window.localStorage.getItem("bringfrisch_settings_updated") === "0", "Ausprobieren: nur ich, gilt nie als neuerer WG-Stand");
fd.getElementById("welcomeDoneBtn").click();
check(!fd.getElementById("welcomeDialog").open && firstDom.window.localStorage.getItem("bringfrisch_welcome") === "true", "«Ohne WG ausprobieren» schliesst und merkt es sich");
check(!boot({ bringfrisch_sync: { pin: "1" }, bringfrisch_welcome: false }).window.document.getElementById("welcomeDialog").open, "schon verbunden: kein Willkommen");

// Hell/Dunkel-Schalter (pro Handy) und Gäste in der Plan-Zeile sichtbar
const md = boot({}).window, mdd = md.document;
const setMode = v => { mdd.getElementById("modeSelect").value = v; mdd.getElementById("modeSelect").dispatchEvent(new md.Event("change")); };
setMode("dark");
check(mdd.documentElement.classList.contains("dark") && md.localStorage.getItem("bf-mode") === "dark", "Dunkel gewählt: html.dark, gemerkt");
setMode("light");
check(!mdd.documentElement.classList.contains("dark") && md.localStorage.getItem("bf-mode") === "light", "Hell gewählt");
setMode("auto");
check(md.localStorage.getItem("bf-mode") === null, "Automatisch: nichts gespeichert, folgt dem System");
const gp = JSON.parse(md.localStorage.getItem("bringfrisch_current_plan"));
const gplan = Array.isArray(gp) ? gp : gp.plan;
const gi = gplan.findIndex(d => !d.empty);
gplan[gi].extra_guests = 1;

const gd = boot({ bringfrisch_current_plan: gp, bringfrisch_plan_week: JSON.parse(md.localStorage.getItem("bringfrisch_plan_week")) }).window.document;
const metaNoNut = el => { const c = el.cloneNode(true); c.querySelectorAll(".mnut").forEach(x => x.remove()); return c.textContent; }; // .mnut = Nährwerte, nur bei d3 sichtbar
{ // Gast = eigener Kreis «G» bei den Essern, nicht mehr am Gericht (Joshua 3.12.)
  const row = gd.querySelectorAll("#days .prow")[gi];
  const g = row.querySelector(".who .av.guest:not(.none)");
  check(!!g && g.textContent === "G" && !/Gast/.test(metaNoNut(row.querySelector(".meta"))), `Gast als Kreis «G» bei den Essern, nicht im Text (${g ? g.textContent : "kein Kreis"} / ${metaNoNut(row.querySelector(".meta"))})`);
  check(gd.querySelectorAll("#days .av.guest:not(.none)").length === 1, "Kreis «G» nur am Tag mit Gast");
  check(gd.querySelectorAll("#days [data-guests]").length === 7 && gd.querySelectorAll("#attendance [data-guests]").length === 7, "Gäste an allen 7 Tagen im Plan und in «Wer isst wann?» (Issue #42)");
  row.querySelector("[data-guests]").click();
  const g2 = gd.querySelectorAll("#days .prow")[gi].querySelector("[data-guests]");
  check(g2.textContent === "G2", `«G» antippen = ein Gast mehr (${g2.textContent})`);
  [1, 2, 3].forEach(() => gd.querySelectorAll("#days .prow")[gi].querySelector("[data-guests]").click());
  check(gd.querySelectorAll("#days .prow")[gi].querySelector("[data-guests]").textContent === "+G", "nach vier Gästen wieder keiner");
}
{ // Neue Woche ohne geplante nächste Woche: alle Tage offen, Gäste auf 0 (Issues #42, #96)
  const old = JSON.parse(JSON.stringify(gp));
  (Array.isArray(old) ? old : old.plan).forEach(d => { d.extra_guests = 2; });
  const od = boot({ bringfrisch_current_plan: old, bringfrisch_plan_week: "2026-W45" }).window;
  const p = od.BF_APP.state.plan;
  check(p.every(d => (d.extra_guests || 0) === 0) && !od.document.querySelector("#days .av.guest:not(.none)"), "neue Woche: alle Gäste wieder 0, kein Kreis «G»");
  const was = (Array.isArray(old) ? old : old.plan), $o = id => od.document.getElementById(id);
  check(p.length === 7 && p.every(d => d.empty) && was.every((d, i) => d.eaters.join() === p[i].eaters.join() && d.leftover_buffer === p[i].leftover_buffer), "neue Woche: alle Tage offen, Esser und Reste bleiben (Issue #96)");
  check(od.BF_APP.toBuyItems().length === 0 && !$o("openWeek").hidden && !$o("openWeekLast").hidden, "offene Woche: nichts zu kaufen, Knöpfe «Wochenwahl» und «Letzte Woche übernehmen»");
  $o("openWeekLast").click();
  const again = od.BF_APP.state.plan;
  check(was.every((d, i) => d.title === again[i].title) && again.every(d => !d.extra_guests && !d.cooked) && $o("openWeek").hidden, "«Letzte Woche übernehmen»: gleiche Gerichte, ohne Gäste");
}
{ // Übrige Gerichte der letzten Wahl: die Vorwoche bleibt am Montag gespeichert, Älteres geht (Issue #97)
  const v = w => ({ week: w, candidates: [], votes: {} });
  const vw = boot({ bringfrisch_plan_week: "2026-W45", "bringfrisch_week_vote_2026-W45": v("2026-W45"), "bringfrisch_week_vote_2026-W44": v("2026-W44") }).window;
  check(vw.localStorage.getItem("bringfrisch_week_vote_2026-W45") && !vw.localStorage.getItem("bringfrisch_week_vote_2026-W44"), "Wochenwahl der Vorwoche bleibt, ältere werden aufgeräumt");
}

{ // Ein Zustand: alles Geteilte liegt in state; Abonnenten werden nach refresh() gerufen
  const A = gd.defaultView.BF_APP;
  check(["viewNext", "curPlan", "nextDoc", "vote", "sync", "mySites"].every(k => k in A.state) && !("viewNext" in A), "geteilte Werte liegen im einen Zustand (state), nicht lose unter app");
  let calls = 0;
  const off = A.subscribe(() => calls++);
  A.refresh();
  check(calls === 1, "subscribe: Abonnent wird nach refresh() gerufen");
  off(); A.refresh();
  check(calls === 1, "Abmelden wirkt");
}
{ // App-Prüfung 10.12.: leere Woche = «Noch nichts geplant» + «Zum Plan» statt «Nichts mehr zu kaufen»; eigene Rezepte über store.js
  const days = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map(day => ({ id: null, title: "noch offen", empty: true, day, ingredients: [], eaters: ["m1"] }));
  const ew = boot({ bringfrisch_members: [{ id: "m1", name: "Jonas", diet: "meat" }], bringfrisch_current_plan: days, bringfrisch_plan_week: "2026-W46",
    bringfrisch_custom_recipes: [{ id: "c1", title: "Omas Gratin", ingredients: [] }] }).window;
  const A = ew.BF_APP;
  A.state.shopFilter = "toBuy"; A.renderShop();
  const box = ew.document.getElementById("shopNoPlan");
  check(!!box && !/Nichts mehr zu kaufen/.test(ew.document.getElementById("shopList").textContent), "leere Woche: «Noch nichts geplant» statt «Nichts mehr zu kaufen»");
  box.querySelector("[data-goplan]").click();
  check(!ew.document.getElementById("tab-plan").hidden && ew.document.getElementById("tab-shop").hidden, "«Zum Plan» öffnet den Plan");
  check(ew.recipeImporter.customRecipes.some(r => r.title === "Omas Gratin"), "eigene Rezepte: über BF_STORE geladen");
  ew.recipeImporter.deleteCustomRecipe("c1");
  check(ew.localStorage.getItem("bringfrisch_custom_recipes") === "[]", "eigene Rezepte: über BF_STORE gespeichert (gleicher Schlüssel)");
}
{ // App-Prüfung 10.12.: gezoomt (zwei Finger) ist Schieben = Ansicht verschieben, keine Wisch-Geste (Reiter wechseln)
  const zw = boot({ bringfrisch_members: [{ id: "m1", name: "Jonas", diet: "meat" }] }).window;
  const A = zw.BF_APP, tab = zw.document.getElementById("tab-shop");
  const swipe = () => {
    const ev = (type, x) => { const e = new zw.Event(type, { bubbles: true }); const t = [{ clientX: x, clientY: 300 }]; e.touches = type === "touchend" ? [] : t; e.changedTouches = t; return e; };
    tab.dispatchEvent(ev("touchstart", 300)); tab.dispatchEvent(ev("touchend", 100));
  };
  A.state.shopFilter = "toBuy"; A.renderShop();
  zw.visualViewport = { scale: 2.5, addEventListener() {} };
  swipe();
  check(A.zoomed() && A.state.shopFilter === "toBuy", "gezoomt: Wischen im Einkauf wechselt den Reiter nicht");
  zw.visualViewport = { scale: 1, addEventListener() {} };
  swipe();
  check(!A.zoomed() && A.state.shopFilter === "onBring", "ohne Zoom: Wischen wechselt den Reiter wie bisher");
}
{ // App-Prüfung 6 + 8: Aufklappen mit Knopf statt <details>; Suche ohne Treffer mit «Filter aus»
  const fw = boot({}).window, fd = fw.document;
  check(!fd.querySelector("details"), "keine <details> mehr in der Seite (ging auf dem iPhone nicht auf)");
  const kb = fd.getElementById("pushKbBtn");
  kb.click();
  check(kb.getAttribute("aria-expanded") === "true" && !kb.nextElementSibling.hidden, "«Beim Ankommen erinnern» klappt mit dem Knopf auf");
  kb.click();
  check(kb.nextElementSibling.hidden, "… und wieder zu");
  fd.querySelector('.bnav [data-tab="season"]').click();
  fd.querySelector('#recipeFilters [data-filter]').click();
  const q = fd.getElementById("allSearch");
  q.value = "xyzgibtsnicht"; q.dispatchEvent(new fw.Event("input", { bubbles: true }));
  const reset = fd.querySelector("#allList .empty [data-reset]");
  check(/Keine Rezepte gefunden/.test(fd.getElementById("allList").textContent) && !!reset, "keine Treffer mit Filter: «Filter aus» direkt darunter");
  reset.click();
  check(!fd.querySelector('#recipeFilters [aria-pressed="true"]') && !fd.querySelector("#allList .empty [data-reset]"), "«Filter aus» schaltet die Filter aus");
}
{ // «gekocht» im Plan (Uhr: Di 10.11.2026)
  const kw = boot({}).window, kd = kw.document, A = kw.BF_APP;
  const put = (i, f) => { A.state.plan[i] = A.makeDay(A.allRecipes().find(f), i, A.state.plan[i]); };
  put(0, r => r.instructions && !r.source_url); put(1, r => r.source_url && !r.instructions);
  A.savePlan(); A.refresh();
  const r = i => kd.querySelectorAll("#days .prow")[i];
  const link = i => r(i).querySelector(".links a");
  check(link(0).getAttribute("href") === "#rezept=" + A.state.plan[0].id && link(1).href === A.state.plan[1].source_url, "offener Tag: mit Anleitung in der App lesen, sonst Link zur Rezeptseite");
  const sw = (i, dx) => { const mk = (t, x) => { const e = new kw.Event(t, { bubbles: true }); e.touches = e.changedTouches = [{ clientX: x, clientY: 200 }]; return e; }; const el = r(i).querySelector(".t"); el.dispatchEvent(mk("touchstart", 150)); el.dispatchEvent(mk("touchmove", 150 + dx)); el.dispatchEvent(mk("touchend", 150 + dx)); };
  const menu = () => kd.getElementById("msheet").classList.contains("show");
  sw(1, 100);
  check(A.state.plan[1].cooked === true && r(1).classList.contains("cooked"), "heute nach rechts wischen = gekocht, auch zugeklappt");
  sw(0, 100);
  check(!A.state.plan[0].cooked, "anderer Tag zugeklappt: nichts passiert");
  r(0).querySelector(".pday").click();
  sw(0, 40);
  check(!A.state.plan[0].cooked && !r(0).classList.contains("sliding") && !r(0).style.transform && !kd.querySelector(".swfield"), "zu kurz gewischt: Zeile gleitet zurück, nichts gekocht");
  sw(0, 100);
  check(A.state.plan[0].cooked === true, "anderer Tag aufgeklappt: nach rechts wischen geht");
  A.normalizePlan(); A.refresh();
  check(A.state.plan[0].cooked === true && r(0).classList.contains("cooked"), "«gekocht» bleibt beim Nachziehen der Rezeptdaten");
  sw(0, -100);
  check(!A.state.plan[0].cooked && !menu() && !A.state.viewNext, "nach links wischen nimmt es zurück");
  sw(0, -100);
  check(!menu() && A.state.viewNext, "offen und nicht gekocht nach links = nächste Woche, kein Menü-Blatt (Joshua 29.12.)");
}
{ // Eingelesenes Rezept «Kurz prüfen»: der Link zum Original ist freiwillig
  const fw = boot({}).window, fd = fw.document, A = fw.BF_APP;
  A.openRecipeForm(null, { draft: { title: "Rösti", servings: 4, ingredients: ["1 kg Kartoffeln"], steps: "", url: "" } });
  check(fd.getElementById("recipeForm").classList.contains("nolink") && /optional/.test(fd.getElementById("recipeLinkSub").textContent), "Kurz prüfen: Link freiwillig");
}
{ // Rezept anpassen (eigene Kopie): Mengen, Vegi-Ersatz und «kein Salat» bleiben, Gewürze werden nicht zu Stück
  const fw = boot({}).window, fd = fw.document, A = fw.BF_APP, I = fw.recipeImporter, C = fw.BF_CORE;
  const norm = i => { const c = C.cleanIngredient(i.name); return `${C.formatAmount(parseFloat(i.amount || "1"), String(i.unit || "").replace(/^Scheiben?$/, "Tranchen").replace("Pck", "Packung"))}|${c.name}`; };
  const bad = A.allRecipes().filter(r => (r.ingredients || []).map(norm).join() !== I.parseIngredients(I.ingredientsToText(r.ingredients)).map(norm).join());
  check(bad.length === 0, `alle Rezepte: Zutaten bleiben im Formular gleich (${bad.slice(0, 3).map(r => r.title).join(", ")})`);
  const P = l => { const i = I.parseIngredients(l)[0]; return `${i.amount}|${i.unit}|${i.name}`; };
  check(P("1/2 Zitrone") === "0.5|Stk|Zitrone" && P("2-3 Rüebli") === "3|Stk|Rüebli" && P("2 Dosen Tomaten") === "2|Dose|Tomaten" && P("etwas Petersilie") === "||Petersilie" && /^1\|Stk\|Lachs/.test(P("Lachs à 180 g")), "von Hand: ½, 2–3, Dosen, etwas, «à 180 g»");
  const src = A.allRecipes().find(r => r.no_salad && r.no_addons && !r.is_leftovers && !r.base_id);
  A.state.catalogMode = "save";
  A.openRecipeForm(null, { copyOf: src });
  fd.getElementById("recipeForm").dispatchEvent(new fw.Event("submit", { cancelable: true }));
  const own = I.customRecipes[I.customRecipes.length - 1];
  check(own.title === src.title && own.no_salad && own.no_addons, `«${src.title}» angepasst: weiter ohne Salat und Extra-Fleisch`);

  // Grundrezept: Karte zeigt ein anderes Gemüse → Lesen und Anpassen nehmen dieses
  fd.querySelector('.bnav [data-tab="season"]').click();
  const sel = id => fd.querySelector(`#allList .acard[data-id="${id}"]`);
  const base = A.allRecipes().find(r => r.addons && r.instructions && C.seasonChoices(r, 11).length > 1 && sel(r.id));
  sel(base.id).querySelector("[data-season]").click();
  const veg = C.seasonChoices(base, 11)[1].label;
  sel(base.id).querySelector(".ab-go").click();
  check(fd.getElementById("readDialog").open && fd.getElementById("readTitle").textContent.includes(veg), `Grundrezept lesen: mit ${veg} wie auf der Karte`);
  fd.getElementById("readDialog").close();
  sel(base.id).querySelector(".vback [data-edit]").click();
  check(fd.getElementById("recipeTitle").value.includes(veg), "Grundrezept anpassen: gleiches Gemüse");
  fd.getElementById("recipeDialog").close();

  // Tag abwählen: die Znacht-Zeit gehört zum Tag
  Object.assign(A.state.plan[2], { time: "20:00", time_by: "Jo" });
  const s2 = sel(base.id).querySelector("[data-plan]");
  s2.value = "2"; s2.dispatchEvent(new fw.Event("change", { bubbles: true }));
  const s3 = sel(base.id).querySelector("[data-plan]");
  s3.value = "2"; s3.dispatchEvent(new fw.Event("change", { bubbles: true }));
  check(A.state.plan[2].empty && A.state.plan[2].time === "20:00", "Gericht abgewählt: Zeit bleibt am Tag");

  // «Im Web suchen» gehört zum Suchwort: neu geöffnetes Blatt zeigt nicht das alte
  A.openMenuSheet(1);
  const q = fd.getElementById("msearch"), ws = fd.querySelector('.websearch[data-ws="msearch"]');
  q.value = "Lauch"; q.dispatchEvent(new fw.Event("input", { bubbles: true }));
  const shown = !ws.hidden;
  A.openMenuSheet(2);
  check(shown && ws.hidden, "Menü-Blatt neu geöffnet: «Im Web suchen» ohne altes Suchwort");

  // Standort: nur ein Nein schaltet aus, kein Empfang nicht
  let code = 3;
  Object.defineProperty(fw.navigator, "geolocation", { configurable: true, value: { getCurrentPosition: (ok, no) => no({ code }) } });
  const geo = () => fw.localStorage.getItem("bringfrisch_hof_geo");
  fw.localStorage.setItem("bringfrisch_hof_geo", "true");
  fd.getElementById("hofLocate").click();
  const kept = geo();
  code = 1; fd.getElementById("hofLocate").click();
  check(kept === "true" && geo() === "false", "Standort: ohne Empfang bleibt er an, abgelehnt ist aus");
}
check(errors.length === 0, `keine JS-Fehler insgesamt ${errors.join(" | ")}`);
console.log(fails ? `\n${fails} FEHLER` : "\nALLES OK");
process.exit(fails ? 1 : 0);
