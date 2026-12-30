// Offline und Aktualisieren im echten Browser: ein kleiner Webserver liefert static/ wie Cloudflare Pages (rechtliches.html
// leitet auf /rechtliches um), der Service Worker (sw.js) läuft wirklich. Start: cd tests && node offline.test.mjs
import http from "node:http";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const root = process.argv[2] ? path.resolve(process.argv[2]) : path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "static");
const browserPath = [process.env.CHROME_PATH, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/opt/pw-browsers/chromium",
].filter(Boolean).find(p => existsSync(p));
if (!browserPath) { console.log("FAIL  Kein Browser gefunden"); process.exit(1); }

let fails = 0;
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"}  ${what}`); if (!ok) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2" };

const net = { down: false, broken: false, version: "" }; // down = kein Netz, broken = Server antwortet mit 503, version = neue App-Version
const server = http.createServer((req, res) => {
  if (net.down) return req.socket.destroy();
  if (net.broken) { res.writeHead(503, { "Content-Type": "text/html" }); return res.end("<h1>503</h1>"); }
  let p = new URL(req.url, "http://x").pathname;
  if (p === "/rechtliches.html") { res.writeHead(308, { Location: "/rechtliches" }); return res.end(); }
  if (p === "/rechtliches") p = "/rechtliches.html";
  if (p === "/") p = "/index.html";
  const f = path.join(root, p);
  if (!existsSync(f)) { res.writeHead(404); return res.end(); }
  let body = readFileSync(f);
  if (net.version && p === "/app.js") body = body.toString("utf8").replace(/const APP_VERSION = "[^"]+"/, `const APP_VERSION = "${net.version}"`);
  if (net.version && p === "/sw.js") body = body.toString("utf8").replace(/bringfrisch-cache-v[^']+/, `bringfrisch-cache-v${net.version}`);
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-cache" });
  res.end(body);
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await puppeteer.launch({ executablePath: browserPath, headless: true, args: ["--no-first-run", "--disable-gpu", ...(process.platform === "linux" ? ["--no-sandbox", "--disable-dev-shm-usage"] : [])] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844 });
await page.evaluateOnNewDocument(() => { if (!localStorage.getItem("bringfrisch_welcome")) localStorage.setItem("bringfrisch_welcome", "true"); });
const open = async (url = "") => { try { await page.goto("about:blank"); await page.goto(base + url, { waitUntil: "load", timeout: 20000 }); } catch (e) { return false; } await wait(300); return true; };
const runs = () => page.evaluate(() => !!(window.BF_APP && window.BF_APP.started) && document.querySelectorAll("#days .prow").length === 7).catch(() => false);
const text = () => page.evaluate(() => document.body.innerText).catch(() => "");
const cacheKeys = () => page.evaluate(async () => {
  const out = {};
  for (const n of await caches.keys()) out[n] = (await (await caches.open(n)).keys()).map(r => r.url.replace(location.origin, ""));
  return out;
});
const appCache = c => Object.keys(c).filter(k => k.startsWith("bringfrisch-cache-"));

await open();
await page.evaluate(() => navigator.serviceWorker.ready);
await wait(500);
await open();
check(await runs(), "Mit Netz: App läuft über den Service Worker");
await wait(4500); // «neue Version?» fragt 4 s nach dem Start
let c = await cacheKeys();
check(!appCache(c).some(k => c[k].some(u => u.includes("?v="))), "Das Nachsehen nach einer neuen Version füllt den Speicher des Handys nicht");

net.down = true;
await open();
check(await runs(), "Ohne Netz: App startet");
await open("?open=wahl");
check(await runs(), "Ohne Netz: App startet auch über eine Meldung (?open=wahl)");
await open("rechtliches.html");
check(/Datenschutz/.test(await text()), "Ohne Netz: Nutzungsbedingungen und Datenschutz gehen auf");
net.down = false;

net.broken = true;
await open();
check(await runs(), "Server gestört (503): App startet aus dem Speicher");
net.broken = false;

// Neue Version: Bilder und Vermerke auf dem Handy bleiben, danach geht es sofort auch ohne Netz
await open();
await page.evaluate(async () => { for (const n of ["bf-img-s", "bf-foto", "bf-meta"]) await (await caches.open(n)).put("./merken", new Response("1")); });
net.version = "99.0.0";
await open();
await page.waitForFunction(() => !document.getElementById("updateBtn").hidden || window.BF_APP && document.getElementById("version")?.textContent.includes("99."), { timeout: 15000 }).catch(() => {});
await Promise.all([page.waitForNavigation({ timeout: 20000 }).catch(() => {}), page.evaluate(() => document.getElementById("updateBtn").onclick())]);
await wait(1500);
c = await cacheKeys();
check(["bf-img-s", "bf-foto", "bf-meta"].every(n => c[n] && c[n].length), "«Laden»: Rezeptbilder, alte Fotos und Vermerke bleiben auf dem Handy");
check(appCache(c).length === 1 && appCache(c)[0].endsWith("99.0.0") && c[appCache(c)[0]].length >= 30, `«Laden»: die neue Version liegt ganz auf dem Handy (${appCache(c).map(k => `${k}: ${c[k].length}`).join(", ")})`);
net.down = true;
await open();
check(await runs(), "Gleich nach «Laden» ohne Netz: App startet");
check((await page.evaluate(() => fetch("app.js").then(r => r.text())).catch(() => "")).includes('APP_VERSION = "99.0.0"'), "… und zwar die neue Version");

await browser.close();
server.close();
console.log(fails ? `\n${fails} FEHLER` : "\nALLES OK");
process.exit(fails ? 1 : 0);
