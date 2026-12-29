// Zwei oder mehr Handys (jsdom) + Worker (im Prozess) + nachgebautes Bring!, kein Netz. Für die Abgleich-Tests
// (sync_merge.test.mjs, sync_zufall.test.mjs).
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
function finish() {
  check(errors.length === 0, "keine JS-Fehler " + errors.join(" | "));
  console.log(fails ? `\n${fails} FEHLER` : "\nALLES OK");
  globalThis.fetch = realFetch;
  process.exit(fails ? 1 : 0);
}
const wait = ms => new Promise(r => setTimeout(r, ms));

const store = new Map(), old = new Map();
// Netz und Speicher, wie sie im Alltag sind (die Tests stellen das um)
const netz = {
  staleMs: 0,          // so lange liefert KV nach dem Speichern noch den alten Stand
  putMs: 0,            // so lange braucht ein Speichern unterwegs
  offline: new Set(),  // Handys (Fenster) ohne Netz
  oneByOne: false,     // Server bearbeitet eine Anfrage nach der anderen
  conflicts: 0,        // so oft kam 409
};
let queue = Promise.resolve();
const env = {
  WG_PIN: "4711", CAL_TOKEN: "cal", BRING_EMAIL: "bot@x.ch", BRING_PASSWORD: "pw",
  WG: {
    // Wie Cloudflare KV: direkt nach dem Speichern kann ein Lesen noch kurz den alten Stand liefern (netz.staleMs > 0)
    async get(k, t) { const o = old.get(k); const v = o && Date.now() < o.until ? o.value : store.get(k); return v == null ? null : t === "json" ? JSON.parse(v) : v; },
    async put(k, v) { if (netz.staleMs) old.set(k, { value: store.get(k), until: Date.now() + netz.staleMs }); store.set(k, v); },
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
        if (netz.offline.has(w)) throw new TypeError("Failed to fetch");
        const prev = queue;
        let done, res;
        queue = new Promise(r => { done = r; });
        if (netz.oneByOne) await prev;
        try { res = await worker.fetch(new Request(String(u), { ...init, headers: { ...(init.headers || {}), Origin: "https://jodbaer.github.io" } }), env); } finally { done(); }
        if (res.status === 409) netz.conflicts++;
        if (netz.putMs && init.method === "PUT") await wait(netz.putMs);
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
export { check, store, netz, errors, phone, pull, wait, row, av, setBuf, serverPlan, localPlan, root, finish };
