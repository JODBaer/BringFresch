// Baut, was unter der alten Adresse (GitHub Pages, jodbaer.github.io/BringFresch) bleibt: Umzugsseite statt App.
//   node tools/build_umzug.mjs [ausgabe-ordner]      (Standard: _site)
// Gleiche Pfade wie früher, damit alte Symbole, Einladungslinks und der alte Service Worker sie finden (docs/umzug-obsonare.md).
import { cpSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.resolve(process.argv[2] || path.join(root, "_site"));
rmSync(out, { recursive: true, force: true });
mkdirSync(path.join(out, "static"), { recursive: true });
for (const f of ["index.html", "static/index.html", "static/rechtliches.html", "static/neue-wg.html"]) cpSync(path.join(root, "umzug", "index.html"), path.join(out, f));
cpSync(path.join(root, "umzug", "sw.js"), path.join(out, "static", "sw.js"));
// Installierte Apps lesen Manifest und Symbole noch von hier
for (const f of ["manifest.json", "icon-180.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png"]) cpSync(path.join(root, "static", f), path.join(out, "static", f));
console.log(`PASS  Umzugsseite gebaut: ${path.relative(root, out) || out}`);
