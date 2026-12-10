// Layout-Prüfung der Plan-Ansicht in einem echten Browser (Edge/Chrome, headless).
//   node layout_check.mjs            -> prüft 390×844, 375×667, 390×600 in iPhone- und Android-Stil, hell und dunkel
//   node layout_check.mjs --shots    -> legt zusätzlich Bildschirmfotos in tests/shots/ ab
//   node layout_check.mjs --quick    -> nur die engste Grösse 375×667, hell (PR-Prüfung; alles vor dem Release)
// Regeln (Obsonare-Plan-Redesign.md §5): Mit einem offenen Tag bleiben alle 7 Tage sichtbar;
// beim Aufklappen bewegt sich nichts ausser dem geöffneten Tag (Zeilen darüber, Kopfzeile, Schrift bleiben stehen).
// Geprüft wird an einem Donnerstag: laufende Woche und nächste Woche (Chip «KW n →», offene Tage).
import puppeteer from "puppeteer-core";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const page0 = pathToFileURL(path.join(here, "..", "static", "index.html")).href;
const shots = process.argv.includes("--shots");
const browserPath = [
  process.env.BROWSER,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/chromium", "/usr/bin/google-chrome", "/opt/pw-browsers/chromium",
].find(p => p && existsSync(p));
if (!browserPath) { console.log("Kein Chromium-Browser gefunden (BROWSER=… setzen)"); process.exit(1); }
if (shots) mkdirSync(path.join(here, "shots"), { recursive: true });

let fails = 0;
const check = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) fails++; };

// In CI (GitHub Actions, Linux-Container) läuft Chrome nur ohne eigene Sandbox; lokal bleibt sie an.
const ciArgs = process.env.CI || process.platform === "linux" ? ["--no-sandbox", "--disable-dev-shm-usage"] : [];
// eigenes Profil pro Lauf: zwei Läufe gleichzeitig (z.B. zwei Worktrees) stören sich sonst
const profileDir = mkdtempSync(path.join(tmpdir(), "bf-layout-profile-"));
const browser = await puppeteer.launch({ executablePath: browserPath, headless: true, args: ["--allow-file-access-from-files", "--no-first-run", "--no-default-browser-check", "--disable-gpu", ...ciArgs], userDataDir: profileDir });
const QUICK = process.argv.includes("--quick");
const sizes = QUICK ? [[375, 667]] : [[390, 844], [375, 667], [390, 600]];
for (const os of ["ios", "android"]) {
  for (const scheme of QUICK ? ["light"] : ["light", "dark"]) {
    for (const [w, h] of sizes) for (const view of ["cur", "next"]) {
      const page = await browser.newPage();
      await page.setViewport({ width: w, height: h, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: scheme }]);
      await page.evaluateOnNewDocument(() => {
        // fester Donnerstag, 12.11.2026 12:00 (KW 46), damit der Wochen-Chip erscheint
        const Real = Date, fixed = new Real(2026, 10, 12, 12).getTime();
        class FakeDate extends Real { constructor(...a) { if (a.length) super(...a); else super(fixed); } static now() { return fixed; } }
        window.Date = FakeDate;
        // fester Zufall (Mulberry32), damit jeder Lauf dieselben Gerichte zeigt
        let s = 46; Math.random = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
        try { localStorage.setItem("bringfrisch_welcome", "true"); localStorage.setItem("bringfrisch_wahl_2026-W46", "true"); localStorage.setItem("bringfrisch_wahl_2026-W47", "true"); } catch (e) {}
      });
      const errors = [];
      page.on("pageerror", e => errors.push(e.message));
      await page.goto(`${page0}?os=${os}`, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      await new Promise(r => setTimeout(r, 900));
      await new Promise(r => setTimeout(r, 700));
      const chip = await page.evaluate(() => { const c = document.getElementById("weekChip"); return { shown: !c.hidden, head: document.querySelector(".sechead").getBoundingClientRect().height }; });
      if (view === "next") {
        await page.click("#weekChip");
        await new Promise(r => setTimeout(r, 500));
      }

      const tag = `${os}/${scheme} ${w}×${h}${view === "next" ? " nächste Woche" : ""}`;
      if (view === "cur") check(chip.shown && chip.head <= 12.5, `${tag}: Wochen-Chip sichtbar, Abschnittszeile bleibt ${Math.round(chip.head)} px`);
      const res = await page.evaluate(async () => {
        const wait = ms => new Promise(r => setTimeout(r, ms));
        const rows = () => [...document.querySelectorAll("#days .prow")];
        const navTop = document.querySelector(".bnav").getBoundingClientRect().top;
        const barBottom = document.getElementById("appbar").getBoundingClientRect().bottom;
        const rect = el => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, height: r.height }; };
        const out = { density: [...document.documentElement.classList].filter(c => /^d\d$/.test(c)).join("") || "d0", perDay: [], hScroll: document.documentElement.scrollWidth > innerWidth + 1 };
        const closed = rows().map(r => rect(r));
        const closedFont = getComputedStyle(rows()[0].querySelector(".t")).fontSize;
        for (let i = 0; i < 7; i++) {
          rows()[i].querySelector(".pday").click();
          await wait(450);
          const rs = rows();
          const last = rs[6].getBoundingClientRect();
          // kleines Handy: die Liste darf so weit scrollen, dass der offene Tag ganz zu sehen ist – dann zählt die Lage relativ zur Liste
          const st = document.getElementById("scroller").scrollTop;
          const head = rs[i].querySelector(".phead").getBoundingClientRect();
          const aboveStill = rs.slice(0, i).every((r, k) => Math.abs(r.getBoundingClientRect().top + st - closed[k].top) < 0.5 && Math.abs(r.getBoundingClientRect().height - closed[k].height) < 0.5);
          const belowSameSize = rs.slice(i + 1).every((r, k) => Math.abs(r.getBoundingClientRect().height - closed[i + 1 + k].height) < 0.5);
          out.perDay.push({
            i,
            fits: last.bottom <= navTop + 0.5 && rs[0].getBoundingClientRect().top >= barBottom - 0.5,
            // wie viele Tage ganz zu sehen sind (der offene muss dabei sein) – kleine Handys: mindestens 5 (Joshua 10.12.)
            seen: rs.filter(r => r.getBoundingClientRect().bottom <= navTop + 0.5 && r.getBoundingClientRect().top >= barBottom - 0.5).length,
            openSeen: rs[i].getBoundingClientRect().bottom <= navTop + 0.5 && rs[i].getBoundingClientRect().top >= barBottom - 0.5,
            lastBottom: Math.round(last.bottom), navTop: Math.round(navTop),
            headTopStill: Math.abs(head.top + st - closed[i].top) < 0.5,
            aboveStill, belowSameSize,
            fontSame: getComputedStyle(rs[i].querySelector(".t")).fontSize === closedFont,
            scrolled: document.getElementById("scroller").scrollTop,
          });
          rows()[i].querySelector(".pday").click();
          document.getElementById("scroller").scrollTop = 0;
          await wait(450);
        }
        return out;
      });
      // Kleines Handy (unter 667 px hoch, z.B. 390×600): mindestens 5 Tage samt dem offenen reichen, damit man die Woche sieht (Joshua 10.12.)
      const minDays = h < 667 ? 5 : 7;
      const bad = res.perDay.filter(d => (minDays === 7 ? !d.fits : !(d.openSeen && d.seen >= minDays)));
      check(bad.length === 0, `${tag} [${res.density}]: ${minDays === 7 ? "alle 7 Tage" : "mindestens 5 Tage"} sichtbar mit offenem Tag${bad.length ? " – nicht bei " + bad.map(d => `${d.i} (${d.seen} Tage, ${d.lastBottom} > ${d.navTop})`).join(", ") : ""}`);
      check(res.perDay.every(d => d.headTopStill && d.aboveStill && d.belowSameSize && d.fontSame && (minDays === 5 || d.scrolled === 0)), `${tag}: Aufklappen bewegt nur den offenen Tag`);
      check(!res.hScroll, `${tag}: kein seitliches Scrollen`);
      check(errors.length === 0, `${tag}: keine JS-Fehler ${errors.join(" | ")}`);
      if (shots) {
        await page.evaluate(() => document.querySelectorAll("#days .prow")[2].querySelector(".pday").click());
        await new Promise(r => setTimeout(r, 500));
        await page.screenshot({ path: path.join(here, "shots", `${os}-${scheme}-${w}x${h}${view === "next" ? "-next" : ""}.png`) });
      }
      await page.close();
    }
  }
}
await browser.close();
try { rmSync(profileDir, { recursive: true, force: true }); } catch { /* Windows: Chrome lässt evtl. noch kurz Dateien offen */ }
console.log(fails ? `\n${fails} FEHLER` : "\nALLES OK");
process.exit(fails ? 1 : 0);
