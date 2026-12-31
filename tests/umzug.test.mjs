// Umzug der App-Adresse (docs/umzug-obsonare.md) im echten Browser: alte Adresse jodbaer.github.io/BringFresch zeigt die
// Umzugsseite (umzug/), der Knopf nimmt die Anmeldung mit nach https://obsonare.pages.dev, Links gehen direkt weiter,
// der alte Service Worker räumt auf. Alles im Prozess (Seiten + echter Worker-Code), kein Netz.
//   cd tests && node umzug.test.mjs [--shots]
import puppeteer from "puppeteer-core";
import http from "node:http";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../worker/src/index.js";

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, "..");
const browserPath = [
  process.env.BROWSER,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/chromium", "/usr/bin/google-chrome", "/opt/pw-browsers/chromium",
].find(p => p && existsSync(p));
if (!browserPath) { console.log("Kein Chromium-Browser gefunden (BROWSER=… setzen)"); process.exit(1); }
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); if (!ok) fails++; };

const OLD = "https://jodbaer.github.io/BringFresch/", NEW = "https://obsonare.pages.dev/", WORKER = "https://bringfrisch.bringfrisch-worker.workers.dev";
const PIN = "2468"; // nur für den Test-Worker im Speicher
const tmp = mkdtempSync(path.join(tmpdir(), "bf-umzug-"));
const built = path.join(tmp, "alt");
const b = spawnSync(process.execPath, [path.join(root, "tools", "build_umzug.mjs"), built], { encoding: "utf8" });
check(b.status === 0, `build_umzug.mjs läuft durch ${b.stderr}`);

const kv = new Map();
kv.set("settings", JSON.stringify({ updated: 1, settings: { members: [{ id: "jo", name: "Jo", diet: "vegi" }] } }));
const env = {
  WG_PIN: PIN, MAIN_WG: "sonnenhof,wg1", MAIN_WG_NAME: "Sonnenhof", CAL_TOKEN: "cal-test",
  WG: {
    async get(k, t) { const v = kv.get(k); return v == null ? null : t === "json" ? JSON.parse(v) : v; },
    async put(k, v) { kv.set(k, v); }, async delete(k) { kv.delete(k); },
    async getWithMetadata(k) { return { value: kv.get(k) ?? null, metadata: null }; },
    async list({ prefix }) { return { keys: [...kv.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })) }; },
  },
};
globalThis.fetch = async () => new Response("kein Netz im Test", { status: 599 });

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2" };
function file(dir, p) {
  const f = path.join(dir, p.endsWith("/") ? p + "index.html" : p);
  return f.startsWith(dir) && existsSync(f) && !statSync(f).isDirectory() ? { status: 200, contentType: MIME[path.extname(f)] || "application/octet-stream", body: readFileSync(f) } : { status: 404, body: "" };
}
const browser = await puppeteer.launch({ executablePath: browserPath, headless: true, args: ["--no-first-run", "--disable-gpu",
  // Service Worker laden an der Abfangstelle vorbei: ohne das installierte er auf GitHub die echte App von obsonare.pages.dev
  "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", ...(process.platform === "linux" ? ["--no-sandbox", "--disable-dev-shm-usage"] : [])] });

async function open(url, { sync, server = true, ua } = {}) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  if (ua) await page.setUserAgent(ua);
  await page.setRequestInterception(true);
  page.on("request", async req => {
    const u = req.url();
    if (u.startsWith(OLD)) return req.respond(file(built, new URL(u).pathname.slice("/BringFresch".length)));
    if (u.startsWith(NEW)) return req.respond(file(path.join(root, "static"), new URL(u).pathname));
    if (u.startsWith(WORKER) && server) {
      const init = { method: req.method(), headers: req.headers() };
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method())) init.body = req.postData();
      const res = await worker.fetch(new Request(u, init), env, { waitUntil() {} });
      return req.respond({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
    }
    return /^(data|blob):/.test(u) ? req.continue() : req.abort(); // nichts ins Internet
  });
  if (sync) await page.evaluateOnNewDocument((s, old) => { if (location.href.startsWith(old)) localStorage.setItem("bringfrisch_sync", s); }, JSON.stringify(sync), OLD);
  await page.goto(url, { waitUntil: "load" }).catch(() => {});
  return page;
}
const at = async (page, re) => { for (let i = 0; i < 50 && !re.test(page.url()); i++) await new Promise(r => setTimeout(r, 100)); return re.test(page.url()); };

try {
  // 1. Angemeldetes Handy: Seite → Knopf → neue App ist schon verbunden, nur noch «Wer bist du?»
  let page = await open(OLD + "static/", { sync: { url: WORKER, pin: PIN, wg: "" } });
  check(await page.$eval("h1", h => h.textContent === "BringFresh ist umgezogen" && h.getBoundingClientRect().height > 0), "alte Adresse zeigt «BringFresh ist umgezogen»");
  check(!(await page.content()).includes(PIN), "PIN steht nicht ungefragt auf der Seite");
  if (process.argv.includes("--shots")) { mkdirSync(path.join(here, "shots"), { recursive: true }); await page.screenshot({ path: path.join(here, "shots", "umzug.png") }); }
  await page.click("#show");
  await page.waitForFunction(() => !document.getElementById("data").hidden);
  check(await page.$eval("#data", d => d.textContent) === `WG-Name: Sonnenhof · PIN: ${PIN}`, "WG-Name und PIN auf Knopfdruck");
  const seen = [];
  page.on("framenavigated", f => seen.push(f.url()));
  await page.click("#go");
  await at(page, /^https:\/\/obsonare\.pages\.dev\//);
  const who = await page.waitForFunction(() => { const w = document.getElementById("welcomeWho"); return w && !w.hidden && /Jo/.test(w.textContent); }, { timeout: 8000 }).then(() => true, () => false);
  check(who, "neue Adresse: ohne PIN-Eingabe verbunden, «Wer bist du?» mit den Leuten der WG");
  check(seen.length > 0 && !seen.some(u => u.includes(PIN)), "PIN nie in der Adresse");

  // 1b. Handy: nach dem Willkommen kommt das Pop-up «nochmals herunterladen»
  const shown = p => p.waitForFunction(() => document.getElementById("installDialog").open, { timeout: 3000 }).then(() => true, () => false);
  const text = p => p.$eval("#installSteps", s => s.innerText);
  const press = (p, sel) => p.$eval(sel, b => b.click());
  for (const [name, ua] of [["iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"],
    ["Android", "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36"]]) {
    page = await open(OLD, { sync: { url: WORKER, pin: PIN, wg: "" }, ua });
    await page.click("#go");
    await at(page, /^https:\/\/obsonare\.pages\.dev\//);
    await page.waitForSelector("#welcomeMembers button", { visible: true, timeout: 8000 });
    check(!(await page.$eval("#installDialog", d => d.open)), `${name}: kein Pop-up über dem Willkommen`);
    await press(page, "#welcomeMembers button");
    await page.waitForFunction(() => !document.getElementById("welcomeDone").hidden || !document.getElementById("welcomeBring").hidden, { timeout: 8000 });
    await press(page, "#welcomeVoteBtn"); // zuerst die Wochenwahl
    await new Promise(r => setTimeout(r, 800));
    check(await page.evaluate(() => document.getElementById("voteDialog").open && !document.getElementById("installDialog").open), `${name}: Pop-up wartet, solange die Wochenwahl offen ist`);
    await page.$eval("#voteDialog", d => d.close());
    check(await shown(page) && !page.url().includes("umzug="), `${name}: danach Pop-up «nochmals herunterladen»`);
    check(await page.evaluate(() => document.activeElement.classList.contains("sheet")), `${name}: kein Rahmen um das ✕`);
    const steps = await text(page);
    check(!steps.includes(PIN) && (name === "iPhone" ? /Home-Bildschirm[^]*WG-Name: sonnenhof/ : /App installieren/).test(steps), `${name}: passende Schritte, PIN verdeckt`);
    if (process.argv.includes("--shots")) await page.screenshot({ path: path.join(here, "shots", `umzug-popup-${name}.png`) });
    if (name === "iPhone") {
      await press(page, "[data-pin]");
      check((await text(page)).includes(PIN), "iPhone: PIN auf Antippen");
    } else {
      await page.evaluate(() => {
        const e = new Event("beforeinstallprompt", { cancelable: true });
        e.prompt = () => { window.prompted = true; };
        e.userChoice = Promise.resolve({ outcome: "dismissed" });
        window.dispatchEvent(e);
      });
      check(await page.$eval("#installGo", b => b.getBoundingClientRect().height > 0), "Android: Knopf «Herunterladen», sobald Chrome es anbietet");
      if (process.argv.includes("--shots")) await page.screenshot({ path: path.join(here, "shots", "umzug-popup-Android-Knopf.png") });
      await press(page, "#installGo");
      await page.waitForFunction(() => window.prompted && !document.getElementById("installDialog").open);
    }
    await page.$eval("#installDialog", d => d.open && d.close()); // «Später»
    await page.waitForFunction(() => /later/.test(localStorage.getItem("bringfrisch_install"))); // «close» kommt verzögert
    await page.reload();
    check(!(await shown(page)), `${name}: «Später» = heute nicht nochmals`);
    await page.evaluate(() => localStorage.setItem("bringfrisch_install", JSON.stringify({ later: "gestern" })));
    await page.reload();
    check(await shown(page), `${name}: am nächsten Tag wieder`);
    await press(page, "#installDone");
    await page.reload();
    check(!(await shown(page)), `${name}: «Habe ich schon gemacht» = nie mehr`);
  }

  // 2. Ohne Anmeldung und ohne Netz: Knopf geht trotzdem weiter
  page = await open(OLD);
  check(await page.$eval("#login", l => l.hidden), "nicht angemeldet: kein PIN-Knopf");
  await page.click("#go");
  check(await at(page, /^https:\/\/obsonare\.pages\.dev\/$/), "nicht angemeldet: Knopf öffnet die neue Adresse");
  page = await open(OLD + "static/?open=wahl", { sync: { url: WORKER, pin: PIN, wg: "x" }, server: false });
  await page.click("#go");
  check(await at(page, /^https:\/\/obsonare\.pages\.dev\//), "WG-Server nicht erreichbar: Knopf öffnet die neue Adresse trotzdem");

  // 3. Links mit Inhalt gehen direkt weiter
  for (const [from, to] of [
    ["#join=sonnenhof.Ab-_0123456789xyzAB", "#join=sonnenhof.Ab-_0123456789xyzAB"], ["static/#plan=abc", "#plan=abc"], ["static/rechtliches.html", "rechtliches.html"], ["static/neue-wg.html", "neue-wg.html"],
  ]) {
    const hits = [];
    const p = await (await browser.createBrowserContext()).newPage();
    await p.setRequestInterception(true);
    p.on("request", r => { const u = r.url(); if (u.startsWith(OLD)) return r.respond(file(built, new URL(u).pathname.slice("/BringFresch".length))); hits.push(u); r.respond({ status: 200, contentType: "text/html", body: "neu" }); });
    await p.goto(OLD + from).catch(() => {});
    await at(p, /^https:\/\/obsonare/);
    check(p.url() === NEW + to, `${from} → ${p.url()}`);
  }

  // 4. Alter Service Worker (echt, über localhost): nach dem Umzug abgemeldet, eigene Caches weg, fremde bleiben
  const oldApp = path.join(tmp, "app");
  spawnSync(process.execPath, [path.join(root, "tools", "build_site.mjs"), oldApp, "1.2.3"]);
  let dir = oldApp;
  const srv = http.createServer((q, s) => { const f = file(dir, new URL(q.url, "http://x").pathname); s.writeHead(f.status, { "Content-Type": f.contentType || "text/plain", "Cache-Control": "no-cache" }); s.end(f.body); });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const local = `http://127.0.0.1:${srv.address().port}/static/`;
  page = await (await browser.createBrowserContext()).newPage();
  await page.goto(local);
  await page.evaluate(async () => { await navigator.serviceWorker.register("sw.js"); await navigator.serviceWorker.ready; });
  await page.reload();
  // Fremden Cache erst anlegen, wenn die alte App fertig aktiviert ist (deren «activate» löscht alle fremden Caches)
  await page.evaluate(async () => {
    const sw = (await navigator.serviceWorker.ready).active;
    while (sw.state !== "activated") await new Promise(r => setTimeout(r, 50));
    await caches.open("anderes-projekt");
  });
  const before = await page.evaluate(() => caches.keys());
  check(before.some(k => k.startsWith("bringfrisch-cache-")), `vorher: alte App mit Service Worker (${before})`);
  dir = built;
  await page.goto(local);
  check(await page.$eval("h1", h => h.textContent) === "BringFresh ist umgezogen", "installierte alte App zeigt beim nächsten Öffnen die Umzugsseite");
  let keys, regs;
  for (let i = 0; i < 50; i++) {
    [keys, regs] = await page.evaluate(async () => [await caches.keys(), (await navigator.serviceWorker.getRegistrations()).length]);
    if (!regs && keys.length === 1) break;
    await new Promise(r => setTimeout(r, 100));
  }
  check(regs === 0 && keys.join() === "anderes-projekt", `Service Worker abgemeldet, nur eigene Caches gelöscht (${regs}; ${keys})`);
  srv.close();
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(fails ? `\nFAIL: ${fails}` : "\nALLES OK");
process.exit(fails ? 1 : 0);
