// Obsonare – App-Karte: wer ruft wen? Liest static/ und worker/src/ und schreibt
//   docs/app-karte.md          Startseite (Graph + Tabelle)
//   docs/app-karte/<datei>.md  eine Notiz pro Datei (Obsidian-Graph: Pfeile = Abhängigkeiten)
//   docs/app-karte.canvas      Karte für Obsidian (Gruppen nach Aufgabe, Pfeile = «benutzt»)
// Aufruf: node tools/build_app_karte.mjs   (ohne Netz, ändert nur docs/)
// Erkennt: Ladereihenfolge (<script> in index.html), Exporte (Object.assign(app, {…}), app.x = …),
// Benutztes (const { … } = app; app.x), CORE.x, STORE-Schlüssel, Worker-Endpunkte, Worker-Imports.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const S = p => path.join(ROOT, "static", p);
const read = p => fs.readFileSync(p, "utf8");
const html = read(S("index.html"));
const order = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map(m => m[1]).filter(f => fs.existsSync(S(f)));
const appFiles = order.filter(f => /^app.*\.js$/.test(f));
const src = Object.fromEntries(order.map(f => [f, read(S(f))]));
const firstComment = s => ((s.match(/^\/\/\s*(.+)$/m) || [, ""])[1]).replace(/^Obsonare\s*[–-]\s*/, "").trim();
const uniq = a => [...new Set(a)];

// ---------- App-Skripte ----------
const exp = {}, owner = {}, use = {};
for (const f of appFiles) {
  const s = src[f];
  const names = new Set();
  for (const m of s.matchAll(/Object\.assign\(app,\s*\{([\s\S]*?)\}\)/g))
    for (const p of m[1].split(",")) { const n = p.split(":")[0].trim(); if (/^\w+$/.test(n)) names.add(n); }
  for (const m of s.matchAll(/\bapp\.(\w+)\s*=[^=]/g)) names.add(m[1]);
  exp[f] = [...names];
  for (const n of names) (owner[n] ||= []).push(f);
  const destr = ((s.match(/const\s*\{([^}]*)\}\s*=\s*app;/) || [, ""])[1]).split(",").map(x => x.trim().split(":")[0].trim()).filter(Boolean);
  use[f] = uniq([...destr, ...[...s.matchAll(/\bapp\.(\w+)/g)].map(m => m[1])]);
}
const deps = {}, usedBy = {};
for (const f of appFiles) {
  deps[f] = {};
  for (const n of use[f]) for (const o of owner[n] || []) if (o !== f) (deps[f][o] ||= new Set()).add(n);
  for (const o of Object.keys(deps[f])) (usedBy[o] ||= {})[f] = deps[f][o];
}

// ---------- core, store, Endpunkte ----------
const coreNames = ((read(S("core.js")).match(/root\.BF_CORE\s*=\s*\{([\s\S]*?)\};/) || [, ""])[1]).split(",").map(x => x.trim()).filter(x => /^\w+$/.test(x));
const words = t => new Set(t.match(/\b\w+\b/g));
const coreUse = f => { const w = words(src[f].replace(/^\s*\/\/.*$/gm, "")); return coreNames.filter(n => w.has(n)).sort(); }; // Name kommt vor (CORE.x, const { x } = CORE, über app.js weitergereicht)
const storeKeys = f => uniq([...src[f].matchAll(/\b([A-Z][A-Z_]+_KEY)\b/g)].map(m => m[1])).sort();
const W = p => path.join(ROOT, "worker", "src", p);
const workerFiles = fs.readdirSync(W("")).filter(f => f.endsWith(".js")).sort();
const wsrc = Object.fromEntries(workerFiles.map(f => [f, read(W(f))]));
const routeOf = {};
for (const f of workerFiles) for (const m of wsrc[f].matchAll(/path\s*===\s*"(\/[^"]+)"|match\(\/\^\\\/(\w[\w-]*)/g)) {
  const r = m[1] || "/" + m[2];
  (routeOf[r] ||= new Set()).add(f);
}
const routes = Object.keys(routeOf).sort((a, b) => b.length - a.length);
const callsRoutes = f => {
  const found = new Set();
  for (const m of src[f].matchAll(/[`"'}](\/[a-z][\w/-]*)/g)) {
    const r = routes.find(r => m[1] === r || m[1].startsWith(r + "/"));
    if (r) found.add(r);
  }
  return [...found].sort();
};
const workerImports = f => uniq([...wsrc[f].matchAll(/from\s+"([^"]+)"/g)].map(m => m[1])).map(p => p.startsWith("./") ? p.slice(2) : p);

// ---------- Notizen ----------
const OUT = path.join(ROOT, "docs", "app-karte");
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const note = f => f.replace(/\.js$/, "");
const link = (f, label = f) => `[${label}](${note(f)}.md)`;
const wnote = f => "worker-" + note(f);
const wlink = f => `[worker/${f}](${wnote(f)}.md)`;
const lines = s => s.split("\n").length;
const ROLE = {};
for (const f of order) ROLE[f] = firstComment(src[f]);
for (const f of workerFiles) ROLE["w:" + f] = firstComment(wsrc[f]);
const routeCallers = {};
for (const f of appFiles) for (const r of callsRoutes(f)) (routeCallers[r] ||= []).push(f);

for (const f of order) {
  const isApp = appFiles.includes(f);
  const out = [`# ${f}`, "", `*${ROLE[f] || "–"}*`, "", `\`static/${f}\` · ${lines(src[f])} Zeilen · Platz ${order.indexOf(f) + 1} von ${order.length} in der Ladereihenfolge`, ""];
  if (isApp) {
    out.push("## Benutzt", "");
    const d = Object.entries(deps[f]).sort((a, b) => b[1].size - a[1].size);
    out.push(...(d.length ? d.map(([o, n]) => `- ${link(o)} (${n.size}): ${[...n].sort().map(x => "`" + x + "`").join(", ")}`) : ["- nur Grundlage"]));
    const cu = coreUse(f);
    if (cu.length) out.push(`- ${link("core.js")} (${cu.length}): ${cu.map(x => "`" + x + "`").join(", ")}`);
    const sk = storeKeys(f);
    if (sk.length) out.push(`- ${link("store.js")}: ${sk.map(x => "`" + x + "`").join(", ")}`);
    const rr = callsRoutes(f);
    if (rr.length) out.push(`- WG-Server: ${rr.map(r => "`" + r + "` → " + [...routeOf[r]].map(wlink).join(", ")).join(" · ")}`);
    out.push("", "## Wird benutzt von", "");
    const u = Object.entries(usedBy[f] || {}).sort((a, b) => b[1].size - a[1].size);
    out.push(...(u.length ? u.map(([o, n]) => `- ${link(o)} (${n.size}): ${[...n].sort().map(x => "`" + x + "`").join(", ")}`) : ["- niemandem (nur Ereignisse/Start)"]));
    const unused = exp[f].filter(n => !Object.values(usedBy[f] || {}).some(s => s.has(n)));
    out.push("", "## Bietet an (BF_APP)", "", exp[f].length ? exp[f].map(x => "`" + x + "`").join(", ") : "–");
    if (unused.length) out.push("", `Von keiner anderen Datei benutzt: ${unused.map(x => "`" + x + "`").join(", ")}`);
  } else if (f === "core.js") {
    out.push("Reine Regeln (`BF_CORE`), ohne Bildschirm/Speicher/Netz. Auch vom Worker importiert.", "", "## Benutzt von", "");
    for (const a of appFiles) { const c = coreUse(a); if (c.length) out.push(`- ${link(a)} (${c.length})`); }
    for (const w of workerFiles) if (/static\/core\.js/.test(wsrc[w])) out.push(`- ${wlink(w)}`);
    const used = new Set([...appFiles.flatMap(coreUse), ...workerFiles.flatMap(w => coreNames.filter(n => words(wsrc[w]).has(n)))]);
    const inner = coreNames.filter(n => !used.has(n));
    out.push("", `## Angeboten: ${coreNames.length} Namen`, "", coreNames.map(x => "`" + x + "`").join(", "));
    if (inner.length) out.push("", `Ausserhalb von core.js nirgends erwähnt (nur intern oder in Tests): ${inner.map(x => "`" + x + "`").join(", ")}`);
  } else {
    const users = appFiles.filter(a => new RegExp(`\\b(${f === "store.js" ? "STORE|BF_STORE|load|save" : f.replace(/\.js$/, "").replace(/_/g, ".?")})\\b`, "i").test(src[a]));
    if (users.length && f === "store.js") out.push("## Benutzt von", "", ...users.map(a => `- ${link(a)}${storeKeys(a).length ? ": " + storeKeys(a).map(x => "`" + x + "`").join(", ") : ""}`));
    else out.push("Daten / Hilfsdatei, global geladen (siehe Kopf der Datei).");
  }
  out.push("", "---", "Zurück: [App-Karte](../app-karte.md)", "");
  fs.writeFileSync(path.join(OUT, note(f) + ".md"), out.join("\n"));
}
for (const f of workerFiles) {
  const imps = workerImports(f);
  const my = Object.entries(routeOf).filter(([, s]) => s.has(f)).map(([r]) => r).sort();
  const out = [`# worker/${f}`, "", `*${ROLE["w:" + f] || "–"}*`, "", `\`worker/src/${f}\` · ${lines(wsrc[f])} Zeilen`, ""];
  out.push("## Importiert", "", ...(imps.length ? imps.map(p => p.includes("static/") ? `- ${link(path.basename(p))}` : `- ${wlink(p)}`) : ["- nichts"]));
  const by = workerFiles.filter(o => workerImports(o).includes(f));
  out.push("", "## Importiert von", "", ...(by.length ? by.map(o => `- ${wlink(o)}`) : ["- niemandem (Einstieg)"]));
  if (my.length) {
    out.push("", "## Endpunkte", "");
    for (const r of my) out.push(`- \`${r}\` ← ${(routeCallers[r] || []).map(a => link(a)).join(", ") || "keine App-Datei (Kurzbefehl, Kalender, Werkzeug oder Test-Server)"}`);
  }
  out.push("", "---", "Zurück: [App-Karte](../app-karte.md)", "");
  fs.writeFileSync(path.join(OUT, wnote(f) + ".md"), out.join("\n"));
}

// ---------- Startseite ----------
const GROUPS = [
  ["Daten", "grau", f => !/^(app|core|store)/.test(f) && !appFiles.includes(f)],
  ["Grundlage", "gelb", f => ["core.js", "store.js", "app.js"].includes(f)],
  ["Ansichten", "grün", f => ["app_plan.js", "app_einkauf.js", "app_vorrat.js", "app_hof.js", "app_rezepte.js", "app_wahl.js", "app_alle.js"].includes(f)],
  ["Abgleich & Server", "blau", f => f === "app_sync.js"],
  ["Einstellungen & Start", "violett", f => ["app_einstellungen.js", "app_einladen.js", "app_push.js", "app_theme.js", "app_start.js"].includes(f)]
];
const groupOf = f => GROUPS.find(g => g[2](f))?.[0] || "Daten";
const id = f => note(f).replace(/\W/g, "_");
const md = ["# App-Karte – wer ruft wen?", "",
  "Erzeugt von `node tools/build_app_karte.mjs` aus dem Code (nicht von Hand ändern, neu erzeugen). Eine Notiz pro Datei in [app-karte/](app-karte/app.md); in Obsidian zeigt die Graph-Ansicht damit die Abhängigkeiten. Als Karte: [App-Karte (Canvas)](app-karte.canvas). Befunde der Prüfung: [App-Prüfung](app-pruefung.md).", "",
  `Stand: ${new Date().toLocaleDateString("de-CH")} · ${appFiles.length} App-Skripte, ${workerFiles.length} Worker-Dateien`, "",
  "## Wie die App zusammenhängt", "",
  "Kein Bündler: `index.html` lädt alle Skripte nacheinander. Jedes `app_*.js` holt oben mit `const { … } = app;` was `app.js` anbietet und ruft andere Dateien über `app.name(…)` auf (erst nach dem Laden aller Dateien). Pfeil = «benutzt Funktionen von», Zahl = wie viele. Alle App-Skripte benutzen `app.js`, `core.js` und `store.js`; Pfeile dorthin sind weggelassen (Pfeile von `app.js` weg = Grundlage ruft Ansichten auf, z.B. in `refresh()`).", "",
  "```mermaid", "graph LR"];
for (const [g] of GROUPS.slice(1)) {
  const fs_ = order.filter(f => appFiles.includes(f) || f === "core.js" || f === "store.js").filter(f => groupOf(f) === g);
  if (!fs_.length) continue;
  md.push(`  subgraph ${g.replace(/\W/g, "")}["${g}"]`, ...fs_.map(f => `    ${id(f)}["${note(f)}"]`), "  end");
}
md.push(`  SRV[("WG-Server<br/>worker/src")]`);
for (const f of appFiles) for (const [o, n] of Object.entries(deps[f])) if (o !== "app.js") md.push(`  ${id(f)} -- ${n.size} --> ${id(o)}`);
for (const f of appFiles) if (callsRoutes(f).length) md.push(`  ${id(f)} -.-> SRV`);
md.push("```", "", "## Dateien", "", "| Datei | Aufgabe | Zeilen | benutzt (ohne Grundlage) | wird benutzt von | Server |", "|---|---|---|---|---|---|");
for (const f of order.filter(f => appFiles.includes(f) || f === "core.js" || f === "store.js")) {
  const d = appFiles.includes(f) ? Object.keys(deps[f]).filter(o => o !== "app.js").map(o => link(o, note(o))).join(", ") : "";
  const u = Object.keys(usedBy[f] || {}).map(o => link(o, note(o))).join(", ");
  const r = appFiles.includes(f) ? callsRoutes(f).map(x => "`" + x + "`").join(" ") : "";
  md.push(`| ${link(f, note(f))} | ${(ROLE[f] || "").replace(/\|/g, "/").slice(0, 110)} | ${lines(src[f])} | ${d || "–"} | ${u || (f === "core.js" ? "alle + Worker" : f === "store.js" ? "alle" : "–")} | ${r || "–"} |`);
}
md.push("", "## Worker", "", "```mermaid", "graph LR");
for (const f of workerFiles) for (const p of workerImports(f)) md.push(`  w_${id(f)}["${note(f)}"] --> ${p.includes("static/") ? `${id(path.basename(p))}["static/${path.basename(p)}"]` : `w_${id(p)}["${note(p)}"]`}`);
md.push("```", "", "| Endpunkt | Datei | aufgerufen von |", "|---|---|---|");
for (const r of Object.keys(routeOf).sort()) md.push(`| \`${r}\` | ${[...routeOf[r]].map(f => `[${note(f)}](app-karte/${wnote(f)}.md)`).join(", ")} | ${(routeCallers[r] || []).map(a => `[${note(a)}](app-karte/${note(a)}.md)`).join(", ") || "– (Kurzbefehl, Kalender, Werkzeug oder Test-Server)"} |`);
md.push("", "## Daten-Dateien", "", order.filter(f => groupOf(f) === "Daten").map(f => `[${f}](app-karte/${note(f)}.md)`).join(" · "), "", "---", "Zurück: [Übersicht](uebersicht.md)", "");
fs.writeFileSync(path.join(ROOT, "docs", "app-karte.md"), md.join("\n").replace(/\]\((?!app-karte\/|uebersicht|app-pruefung|https?:)([\w-]+\.md)\)/g, "](app-karte/$1)"));

// ---------- Canvas ----------
const COLOR = { Daten: "0", Grundlage: "3", Ansichten: "4", "Abgleich & Server": "5", "Einstellungen & Start": "6", Worker: "1" };
const nodes = [], edges = [];
const NW = 300, NH = 120, GAP = 40;
const place = (label, files, gx, gy, cols, file2path, nid) => {
  const rows = Math.ceil(files.length / cols);
  nodes.push({ id: "g_" + label.replace(/\W/g, ""), type: "group", label, x: gx, y: gy, width: cols * (NW + GAP) + GAP, height: rows * (NH + GAP) + GAP + 20, color: COLOR[label] });
  files.forEach((f, i) => nodes.push({ id: nid(f), type: "file", file: file2path(f), x: gx + GAP + (i % cols) * (NW + GAP), y: gy + GAP + 20 + Math.floor(i / cols) * (NH + GAP), width: NW, height: NH }));
};
const sid = f => "s_" + id(f), wid = f => "w_" + id(f);
const sp = f => `docs/app-karte/${note(f)}.md`;
place("Grundlage", ["core.js", "store.js", "app.js"], 0, 0, 3, sp, sid);
place("Ansichten", ["app_plan.js", "app_einkauf.js", "app_vorrat.js", "app_hof.js", "app_rezepte.js", "app_wahl.js", "app_alle.js"], -200, 400, 4, sp, sid);
place("Einstellungen & Start", ["app_start.js", "app_einstellungen.js", "app_einladen.js", "app_push.js", "app_theme.js"], 1300, 400, 2, sp, sid);
place("Abgleich & Server", ["app_sync.js"], 1300, 0, 1, sp, sid);
place("Daten", order.filter(f => groupOf(f) === "Daten"), -1100, 0, 2, sp, sid);
place("Worker", workerFiles, 1900, -500, 4, f => `docs/app-karte/${wnote(f)}.md`, wid);
let e = 0;
for (const f of appFiles) for (const [o, n] of Object.entries(deps[f])) if (o !== "app.js")
  edges.push({ id: "e" + (e++), fromNode: sid(f), toNode: sid(o), toEnd: "arrow", label: String(n.size) });
for (const f of appFiles) {
  const ws = uniq(callsRoutes(f).flatMap(r => [...routeOf[r]]));
  for (const w of ws) edges.push({ id: "e" + (e++), fromNode: sid(f), toNode: wid(w), toEnd: "arrow", color: "5" });
}
for (const f of workerFiles) for (const p of workerImports(f))
  edges.push({ id: "e" + (e++), fromNode: wid(f), toNode: p.includes("static/") ? sid(path.basename(p)) : wid(p), toEnd: "arrow", color: "1" });
fs.writeFileSync(path.join(ROOT, "docs", "app-karte.canvas"), JSON.stringify({ nodes, edges }, null, 1) + "\n");
console.log(`App-Karte: ${order.length + workerFiles.length} Notizen, ${edges.length} Pfeile → docs/app-karte.md, docs/app-karte/, docs/app-karte.canvas`);
