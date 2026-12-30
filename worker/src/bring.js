// Bring!: Anmeldung (gemerkt), Listen, Artikel setzen und wegnehmen – der Bot nimmt nur Eigenes weg
import { httpError } from "./http.js";
import { pinHash } from "./auth.js";

export const BRING = "https://api.getbring.com/rest/v2/";
// Öffentlicher Schlüssel der Bring!-Web-App (aus python-bring-api übernommen)
export const BRING_HEADERS = {
  "X-BRING-API-KEY": "cof4Nc6D8saplXjE3h3HXqHH8m7VU2i1Gs0g85Sp",
  "X-BRING-CLIENT": "webApp",
  "X-BRING-CLIENT-SOURCE": "webApp",
  "X-BRING-COUNTRY": "CH",
};
export const MAX_ITEMS = 45; // nur noch für den Einzelversand (Rückfall): Free-Plan erlaubt 50 Unteranfragen pro Aufruf (1 Login + 1 Liste + Artikel)

// ---------------------------------------------------------------------------------------------
// Bring!
// Anmeldung bei Bring! merken statt bei jedem Aufruf neu anmelden: im Speicher der laufenden Worker-Instanz und in KV
// (`bringtoken`, läuft mit der Anmeldung ab, nicht in der Sicherung). Lehnt Bring! die gemerkte Anmeldung ab (401),
// meldet sich der Worker einmal frisch an (bringFetch). Neues Passwort/Konto = andere Kennung = neue Anmeldung.
export let memToken = null;
export async function bringAuth(env, fresh) {
  if (!env.BRING_EMAIL || !env.BRING_PASSWORD) throw httpError(500, "Bring!-Zugang im Worker nicht eingerichtet");
  const kv = env.RAW || env.WG, now = Date.now();
  const id = await pinHash(env.BRING_EMAIL.trim(), env.BRING_PASSWORD);
  if (!fresh) {
    if (memToken && memToken.id === id && memToken.exp > now) return memToken;
    const t = await kv.get("bringtoken", "json");
    if (t && t.id === id && t.exp > now) return (memToken = t);
  }
  const res = await fetch(BRING + "bringauth", {
    method: "POST",
    headers: { ...BRING_HEADERS, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ email: env.BRING_EMAIL.trim(), password: env.BRING_PASSWORD }),
  });
  if (res.status === 401 || res.status === 400) {
    const why = await res.json().then(d => d.message || "", () => "");
    throw httpError(502, `Bring!-Login abgelehnt (E-Mail/Passwort des Bot-Kontos prüfen)${why ? ": " + why : ""}`);
  }
  if (!res.ok) throw httpError(502, `Bring!-Login fehlgeschlagen (${res.status})`);
  const data = await res.json();
  if (!data.uuid || !data.access_token) throw httpError(502, "Bring!-Antwort unvollständig");
  const ttl = Math.min(Math.max(+data.expires_in || 3600, 300), 6 * 86400); // Sekunden; ohne Angabe eine Stunde
  memToken = { id, uuid: data.uuid, access_token: data.access_token, bringListUUID: data.bringListUUID, exp: now + (ttl - 120) * 1000 };
  await kv.put("bringtoken", JSON.stringify(memToken), { expirationTtl: ttl });
  return memToken;
}
export const authHeaders = t => ({ ...BRING_HEADERS, "X-BRING-USER-UUID": t.uuid, Authorization: `Bearer ${t.access_token}` });
// Aufruf an Bring! mit gemerkter Anmeldung; bei 401 einmal frisch anmelden und wiederholen
export async function bringFetch(s, url, init = {}) {
  const go = () => fetch(url, { ...init, headers: { ...s.headers, ...(init.headers || {}) } });
  let res = await go();
  if (res.status === 401 && s.env && !s.renewed) {
    s.renewed = true;
    s.headers = authHeaders(await bringAuth(s.env, true));
    res = await go();
  }
  return res;
}

export async function bringLogin(env, allowNoList = false) {
  const data = await bringAuth(env);
  const headers = authHeaders(data);
  const who = { env, userUuid: data.uuid, headers };
  if (env.ONLY_LIST_NAME) {
    // Test-Server: immer genau diese Liste (per Name), egal was gespeichert ist
    const lists = await fetchLists(who);
    // mehrere Namen erlaubt («Home-test,Home»): der erste vorhandene gilt (Liste kann in Bring! umbenannt werden)
    const hit = testListNames(env.ONLY_LIST_NAME).map(n => lists.find(l => sameListName(l.name, n))).find(Boolean);
    if (!hit) throw httpError(502, `Test-Server: Liste «${env.ONLY_LIST_NAME}» im Bot-Konto nicht gefunden (Bot sieht ${lists.length} Listen) – ist sie mit dem Bot geteilt?`);
    return { ...who, listUuid: hit.uuid, lists };
  }
  const chosen = await env.WG.get("bringList");
  const mainList = (env.RAW ? await env.RAW.get("bringList") : chosen) || env.BRING_LIST_UUID || data.bringListUUID;
  const extra = !!(env.WG_CTX && !env.WG_CTX.main);
  // Weitere WGs: nie still in die Liste der ersten WG schreiben – erst wählen
  const listUuid = extra ? chosen : chosen || mainList;
  if (!listUuid && extra && allowNoList) return { ...who, listUuid: null, mainList };
  if (!listUuid && extra) throw httpError(409, "Noch keine Bring!-Liste gewählt – unter Einstellungen die WG-Liste wählen");
  if (!listUuid) throw httpError(502, "Bring!-Antwort unvollständig");
  return { ...who, listUuid, mainList };
}

// Namen der Test-Liste (gehört der Test-Version). «Home» = alter Name, solange die Liste in Bring! nicht umbenannt ist
export const testListNames = v => String(v || "Home-test,Home").split(",").map(s => s.trim()).filter(Boolean);
// «Home-test», «Home-Test», «Home test», «hometest» gelten als gleich
export const sameListName = (a, b) => String(a).toLowerCase().replace(/[^a-z0-9]/g, "") === String(b).toLowerCase().replace(/[^a-z0-9]/g, "");

export async function fetchLists(s) {
  const res = await bringFetch(s, `${BRING}bringusers/${s.userUuid}/lists`);
  if (!res.ok) throw httpError(502, `Bring!-Listen nicht lesbar (${res.status})`);
  const data = await res.json();
  return (data.lists || []).map(l => ({ uuid: l.listUuid, name: l.name }));
}

// Alle Listen des Bot-Kontos (zum Einrichten: welche ist die WG-Liste?)
export async function bringLists(env) {
  const s = await bringLogin(env, true);
  let lists = s.lists || (await fetchLists(s));
  // WG-Server: die Test-Liste («Home-test») ist eine gemeinsame Spielwiese zum Ausprobieren. Wählbar nur, solange eine WG
  // noch keine eigene Liste mit dem Bot verknüpft hat (oder gerade auf der Test-Liste ist); sie gehört nie einer WG.
  const isTest = l => testListNames(env.TEST_LIST_NAME).some(n => sameListName(l.name, n));
  const ownList = s.listUuid && !lists.some(l => l.uuid === s.listUuid && isTest(l));
  if (!env.ONLY_LIST_NAME && ownList) lists = lists.filter(l => !isTest(l));
  // Test-Server zeigt nur seine eine Liste, damit niemand aus Versehen die WG-Liste wählt
  if (env.ONLY_LIST_NAME) lists = lists.filter(l => l.uuid === s.listUuid);
  // Gleicher Bot für mehrere WGs: Listen, die schon eine andere WG benutzt, sind nicht wählbar
  else if (env.RAW && env.WG_CTX) {
    const me = env.WG_CTX.slug;
    const taken = await Promise.all(lists.map(async l => {
      if (isTest(l)) return false; // Spielwiese: für alle (ohne eigene Liste) wählbar
      const owner = await env.RAW.get(`listowner:${l.uuid}`);
      if (owner) return owner !== me && !(env.WG_CTX.aliases || []).includes(owner);
      return !env.WG_CTX.main && l.uuid === s.mainList; // Liste der ersten WG (auch ohne Eintrag)
    }));
    lists = lists.filter((l, i) => !taken[i]);
  }
  return { active: s.listUuid, lists: lists.map(l => ({ ...l, test: isTest(l) })) }; // test = Spielwiese, die App wählt sie nie selbst
}

// WG wählt in der App, in welche Bring!-Liste geschrieben wird (gilt für alle Handys)
export async function bringSetTarget(env, { uuid }) {
  const { lists } = await bringLists(env);
  const hit = lists.find(l => l.uuid === uuid);
  if (!hit) throw httpError(400, "Liste nicht gefunden – ist sie mit dem Bot-Konto geteilt?");
  if (env.RAW && env.WG_CTX && !env.ONLY_LIST_NAME) {
    const old = await env.WG.get("bringList");
    if (old && old !== hit.uuid && (await env.RAW.get(`listowner:${old}`)) === env.WG_CTX.slug) await env.RAW.delete(`listowner:${old}`);
    // die Test-Liste gehört nie einer WG (bleibt Spielwiese für alle)
    if (!testListNames(env.TEST_LIST_NAME).some(n => sameListName(hit.name, n))) await env.RAW.put(`listowner:${hit.uuid}`, env.WG_CTX.slug);
  }
  await env.WG.put("bringList", hit.uuid);
  return { ok: true, active: hit.uuid, name: hit.name };
}

// Liste mit Mengenangaben: [{ name, spec, uuid }] – uuid = Eintrag in Bring! (die Batch-Schnittstelle erkennt Einträge daran)
export async function bringDetails(s) {
  const res = await bringFetch(s, `${BRING}bringlists/${s.listUuid}`);
  if (!res.ok) throw httpError(502, `Bring!-Liste nicht lesbar (${res.status})`);
  const data = await res.json();
  const purchase = (data.items && data.items.purchase) || data.purchase || [];
  return purchase.map(p => ({ name: p.name || p.itemId, spec: p.specification || "", uuid: p.uuid || "" }));
}
// Nach dem Schreiben nachsehen. Fällt Bring! genau dann aus (null), gilt die Zusage der Batch-Schnittstelle – ein Fehler
// hier liesse den Bot vergessen, was er eben gesetzt oder weggenommen hat (Eintrag gälte als fremd bzw. als gekauft).
async function lookAgain(s) {
  for (let i = 0; i < 2; i++) try { return await bringDetails(s); } catch { /* nochmals */ }
  return null;
}
// Ein Artikel pro Aufruf; Netzfehler = abgelehnt, die übrigen gehen trotzdem
const putOne = (s, params) => bringPut(s, params).catch(() => ({ ok: false, status: "keine Antwort" }));

// Was hat der Bot selbst auf die Liste gesetzt? Nur das darf er wieder wegnehmen.
export const ownKey = s => `bot:${s.listUuid}`;
// own: { "rahm": { name: "Rahm", spec: "4 dl" } } – Menge, die der Bot zuletzt gesendet hat
// Bring! liefert kurz nach dem Schreiben manchmal noch den alten Stand. Darum merkt sich der Bot pro Artikel, ob er ihn
// nach dem Setzen schon einmal auf der Liste gesehen hat (seen). Fehlt ein Artikel, der schon gesehen wurde, ist er
// gekauft/abgehakt -> vergessen (trägt ihn jemand neu ein, gehört er dieser Person). Fehlt einer, der noch NIE gesehen
// wurde und erst vor kurzem gesetzt ist, war das Lesen veraltet -> er bleibt seiner (sonst könnte er ihn nie mehr wegnehmen).
const OWN_GRACE_MS = 5 * 60 * 1000;
const unseenFresh = o => !!(o && o.seen === false && o.t && Date.now() - o.t < OWN_GRACE_MS);
export async function loadOwn(env, s) {
  const raw = (await env.WG.get(ownKey(s), "json")) || {};
  const off = {};
  for (const k of Object.keys(raw)) {
    if (typeof raw[k] === "string") raw[k] = { name: raw[k], spec: "" }; // altes Format
    if (raw[k].off) { if (Date.now() - raw[k].off < JUST_SENT_MS) off[k] = raw[k]; delete raw[k]; }
  }
  raw[OFF] = off;
  return raw;
}
// Eben selbst weggenommen ({ off: Zeitpunkt }, 60 s gemerkt): zeigt Bring! den Artikel noch, ist das die alte Liste. Wer ihn
// gleich wieder hinlegt (nochmals antippen), hätte ihn sonst als fremden Eintrag, den der Bot nie mehr wegnehmen darf.
const OFF = Symbol("off");
const forget = (own, k) => { delete own[k]; own[OFF][k] = { off: Date.now() }; };
const saveOwn = (env, s, own) => env.WG.put(ownKey(s), JSON.stringify({ ...own[OFF], ...own }));

// Gekauft = vom Bot für eine Woche gesetzt und in Bring! abgehakt (Issue #93). Der Einkauf bietet es dann nicht nochmals an.
// { "2026-W46": { "eier@<Zeitpunkt der Sendung>": [{ name, unit, amount }] } } – pro Sendung ein Eintrag, damit zwei Handys,
// die gleichzeitig nachsehen, nichts doppelt zählen. Nur die letzten Wochen bleiben.
const boughtKey = s => `bought:${s.listUuid}`;
const BOUGHT_WEEKS = 3;
const JUST_SENT_MS = 60 * 1000; // so kurz nach dem Senden hat niemand eingekauft: Bring! liefert noch die alte Liste
const justSent = o => !!(o && o.w && Date.now() - o.t < JUST_SENT_MS);
export const loadBought = async (env, s) => (await env.WG.get(boughtKey(s), "json")) || {};
function markBought(bought, k, o) {
  if (!o || !o.w || !(o.rows || []).length) return false;
  (bought[o.w] = bought[o.w] || {})[`${k}@${o.t}`] = o.rows;
  Object.keys(bought).sort().slice(0, -BOUGHT_WEEKS).forEach(w => delete bought[w]);
  return true;
}
// Doch nicht gekauft: die Zeile dieser Woche wieder freigeben
export async function bringUnbuy(env, { week, name, unit }) {
  const s = await bringLogin(env);
  const bought = await loadBought(env, s);
  const same = r => r.name.toLowerCase() === String(name || "").toLowerCase() && r.unit.toLowerCase() === String(unit || "").toLowerCase();
  const sent = bought[week] || {};
  for (const k of Object.keys(sent)) {
    sent[k] = sent[k].filter(r => !same(r));
    if (!sent[k].length) delete sent[k];
  }
  await env.WG.put(boughtKey(s), JSON.stringify(bought));
  return { ok: true, bought };
}

export async function bringList(env) {
  const s = await bringLogin(env);
  const details = await bringDetails(s);
  const own = await loadOwn(env, s);
  const onList = new Set(details.map(d => d.name.toLowerCase()));
  // Gekauft/abgehakt = nicht mehr drauf -> vergessen; trägt es später jemand neu ein, gehört es ihm
  const gone = Object.keys(own).filter(k => !onList.has(k) && !unseenFresh(own[k]) && !justSent(own[k]));
  const bought = await loadBought(env, s);
  if (gone.filter(k => markBought(bought, k, own[k])).length) await env.WG.put(boughtKey(s), JSON.stringify(bought));
  const nowSeen = Object.keys(own).filter(k => onList.has(k) && own[k].seen === false);
  gone.forEach(k => delete own[k]);
  nowSeen.forEach(k => { own[k].seen = true; });
  if (gone.length || nowSeen.length) await saveOwn(env, s, own); // nur bei Änderung schreiben (KV-Kontingent)
  const mineDetails = Object.values(own).map(({ name, spec, w, rows }) => (w ? { name, spec, w, rows } : { name, spec }));
  return { items: details.map(d => d.name), details, mine: mineDetails.map(o => o.name), mineDetails, bought };
}

export function bringPut(s, params) {
  return bringFetch(s, `${BRING}bringlists/${s.listUuid}`, {
    method: "PUT",
    headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
    body: new URLSearchParams(params),
  });
}

// Viele Änderungen in EINEM Aufruf (inoffizielle Batch-Schnittstelle der Bring!-Web-App):
// changes = [{ itemId, spec, uuid?, operation: "TO_PURCHASE" | "TO_RECENTLY" | "REMOVE" }]. true = Bring! hat alles angenommen (2xx).
// Bring! erkennt einen bestehenden Eintrag offenbar an seiner uuid (Live-Test 12.11.2026: mit neuer uuid kam 2xx, aber
// Menge ändern und Wegnehmen wirkten nicht) -> bestehende Einträge mit ihrer uuid aus der Liste, nur neue mit neuer uuid.
// Die Aufrufer sehen danach trotzdem nach und schicken, was nicht angekommen ist, einzeln hinterher.
// Nicht angenommen oder Netzfehler -> false, der Aufrufer fällt auf den Einzelversand zurück.
export async function bringBatch(s, changes) {
  try {
    const res = await bringFetch(s, `${BRING}bringlists/${s.listUuid}/items`, {
      method: "PUT",
      headers: { "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify({ changes: changes.map(c => ({ ...c, uuid: c.uuid || crypto.randomUUID() })), sender: "" }),
    });
    return res.ok;
  } catch { return false; }
}

// Nur Test-Server (Live-Test, tests/stage_live.mjs): wie jemand in der Bring!-App abhaken (tick), eintragen (add) oder löschen
// (remove) – am Gedächtnis des Bots vorbei, damit der Test sieht, wie die App auf Änderungen von aussen reagiert.
export async function bringAsPerson(env, { tick = [], add = [], remove = [] }) {
  if (!env.ONLY_LIST_NAME) throw httpError(404, "Nur auf dem Test-Server");
  const s = await bringLogin(env);
  const calls = [...tick.map(n => ({ recently: n })), ...add.map(it => ({ purchase: it.name, specification: it.spec || "" })), ...remove.map(n => ({ remove: n }))];
  for (const c of calls.slice(0, 20)) {
    const res = await bringPut(s, c);
    if (!res.ok) throw httpError(502, `Bring! lehnt ab (${res.status})`);
  }
  return { ok: true };
}

export async function bringSync(env, { items }) {
  if (!Array.isArray(items) || items.length === 0) throw httpError(400, "Keine Artikel");
  const s = await bringLogin(env);
  const uuids = new Map((await bringDetails(s)).map(d => [d.name.toLowerCase(), d.uuid]));
  const before = new Set(uuids.keys());
  const own = await loadOwn(env, s);
  const spec = it => String(it.spec || "").slice(0, 80);
  // w + rows: für welche Woche und welche Zeilen der Einkaufsliste (fehlt bei Vorrat und alten Handys)
  const rowsOf = it => (Array.isArray(it.rows) ? it.rows : []).slice(0, 20).map(r => ({ name: String((r && r.name) || "").slice(0, 80), unit: String((r && r.unit) || "").slice(0, 20), amount: +(r && r.amount) || 0 })).filter(r => r.name && r.amount > 0);
  const weekOf = it => (/^\d{4}-W\d{2}$/.test(it.w || "") ? it.w : "");
  const list = items.map(it => ({ name: String(it.name || "").trim().slice(0, 80), spec: spec(it), w: weekOf(it), rows: rowsOf(it) })).filter(it => it.name);
  // Abgehakt, aber noch von niemandem bemerkt, und jetzt neu gesendet: das Alte ist gekauft
  const bought = await loadBought(env, s);
  const done = list.map(it => it.name.toLowerCase()).filter(k => !before.has(k) && own[k] && !unseenFresh(own[k]) && !justSent(own[k]));
  if (done.filter(k => markBought(bought, k, own[k])).length) await env.WG.put(boughtKey(s), JSON.stringify(bought));
  // der Bot gibt an, was er gesetzt hat; seen = schon mit dieser Menge auf der Liste gesehen
  const take = (it, seen) => {
    const k = it.name.toLowerCase();
    if (!before.has(k) || own[k] || own[OFF][k]) own[k] = { name: it.name, spec: it.spec, t: Date.now(), seen, ...(it.w && it.rows.length ? { w: it.w, rows: it.rows } : {}) }; // neu oder schon vom Bot -> gehört ihm, Menge merken
  };
  let pushed = 0, mode = "batch";
  const errors = [];
  let rest = list;
  if (list.length && (await bringBatch(s, list.map(it => ({ itemId: it.name, spec: it.spec, uuid: uuids.get(it.name.toLowerCase()), operation: "TO_PURCHASE" }))))) {
    // Nachsehen statt glauben: was nicht mit der gesendeten Menge auf der Liste steht, geht einzeln hinterher
    const seen = await lookAgain(s);
    const after = new Map((seen || []).map(d => [d.name.toLowerCase(), d.spec]));
    rest = seen ? list.filter(it => after.get(it.name.toLowerCase()) !== it.spec) : [];
    list.filter(it => !rest.includes(it)).forEach(it => take(it, !!seen));
    pushed = list.length - rest.length;
    if (rest.length) mode = "mixed";
  } else mode = "single";
  if (rest.length) { // Rückfall: ein Artikel pro Aufruf (Free-Plan: höchstens MAX_ITEMS)
    for (const [i, it] of rest.entries()) {
      if (i >= MAX_ITEMS) { errors.push(`${it.name}: zu viele Artikel für den Einzelversand`); continue; }
      const res = await putOne(s, { purchase: it.name, specification: it.spec });
      if (res.ok) { pushed++; take(it, false); } else errors.push(`${it.name}: ${res.status}`);
    }
  }
  await saveOwn(env, s, own);
  return { ok: errors.length === 0, pushed, errors, mode };
}

// Artikel wieder wegnehmen – aber nur, was der Bot selbst gesetzt hat und noch drauf ist.
// Von anderen Gesetztes bleibt; schon Weggenommenes (gekauft/gelöscht) wird nur vergessen.
export async function bringRemove(env, { names }) {
  if (!Array.isArray(names) || names.length === 0) throw httpError(400, "Keine Artikel");
  const s = await bringLogin(env);
  const uuids = new Map((await bringDetails(s)).map(d => [d.name.toLowerCase(), d.uuid]));
  const onList = new Set(uuids.keys());
  const own = await loadOwn(env, s);
  const bought = await loadBought(env, s);
  let newlyBought = false;
  const notMine = [], gone = [], todo = [], byName = [];
  for (const n of names) {
    const name = String(n || "").trim().slice(0, 80);
    const k = name.toLowerCase();
    if (!name) continue;
    if (!onList.has(k) && (unseenFresh(own[k]) || justSent(own[k]))) { byName.push(name); continue; } // eben gesetzt, Lesen noch veraltet -> trotzdem wegnehmen (ohne uuid: per Name)
    if (!onList.has(k)) { // schon abgehakt = gekauft
      if (markBought(bought, k, own[k])) newlyBought = true;
      gone.push(name); delete own[k]; continue;
    }
    if (!own[k]) { notMine.push(name); continue; }
    todo.push(name);
  }
  let removed = 0, rest = todo;
  if (todo.length && (await bringBatch(s, todo.map(name => ({ itemId: name, spec: "", uuid: uuids.get(name.toLowerCase()), operation: "REMOVE" }))))) {
    const still = new Set((await lookAgain(s) || []).map(d => d.name.toLowerCase())); // nachsehen: noch drauf -> einzeln
    rest = todo.filter(name => still.has(name.toLowerCase()));
    todo.filter(name => !rest.includes(name)).forEach(name => { removed++; forget(own, name.toLowerCase()); });
  }
  rest = [...rest, ...byName];
  if (rest.length) {
    for (const [i, name] of rest.entries()) {
      if (i >= MAX_ITEMS) break; // Rückfall: Free-Plan-Limit; der Rest bleibt gemerkt und kann nochmals weg
      const res = await putOne(s, { remove: name });
      if (res.ok) { removed++; forget(own, name.toLowerCase()); }
    }
  }
  await saveOwn(env, s, own);
  if (newlyBought) await env.WG.put(boughtKey(s), JSON.stringify(bought));
  return { ok: true, removed, notMine, gone };
}
