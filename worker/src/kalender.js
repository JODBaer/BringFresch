// Kalender-Abo (iCal) aus dem Wochenplan
import { scoped, timingSafeEqual } from "./auth.js";

// Reine Regeln, die auch die App benutzt (Wochenrechnung): dieselbe Datei wie im Browser, legt BF_CORE ab
import "../../static/core.js";
const { mondayOf, weekAfter } = globalThis.BF_CORE;

// ---------------------------------------------------------------------------------------------
// Kalender-Abo (iCal)
export const DAY_NAMES = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];

// Zeitzone ausgeschrieben, wie es die Norm verlangt (RFC 5545): ohne kennt z.B. Outlook «Europe/Zurich» nicht sicher
const VTIMEZONE = ["BEGIN:VTIMEZONE", "TZID:Europe/Zurich",
  "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST", "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
  "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET", "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
  "END:VTIMEZONE"];

export function icsEscape(s) {
  return String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

// Lange Zeilen nach RFC 5545 auf 75 Bytes falten
export function fold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = [];
  let cur = "";
  for (const ch of line) {
    if (new TextEncoder().encode(cur + ch).length > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = ch;
    } else cur += ch;
  }
  out.push(cur);
  return out.join("\r\n ");
}

export function stamp(d) {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

export async function calendar(env, token, params = new URLSearchParams()) {
  if (!env.CAL_TOKEN || !timingSafeEqual(token, env.CAL_TOKEN.trim())) {
    const slug = /^[\w-]{16,}$/.test(token) ? await env.WG.get(`cal:${token}`) : null;
    if (!slug) return new Response("Not found", { status: 404 });
    env = { ...env, WG: scoped(env.WG, `w:${slug}:`) };
  }
  const doc = (await env.WG.get("plan", "json")) || {};
  const nextKey = weekAfter(doc.week);
  const next = nextKey ? await env.WG.get(`plan:${nextKey}`, "json") : null;
  const me = String(params.get("me") || "").slice(0, 60);
  const meName = me && ((doc.members || []).find(m => m.id === me) || {}).name;
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Obsonare//WG-Znacht//DE", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:BringFresh Znacht${meName ? ` (${icsEscape(meName)})` : ""}`, "X-WR-TIMEZONE:Europe/Zurich", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
  ];
  lines.push(...VTIMEZONE);
  for (const d of [doc, next]) if (d) lines.push(...events(d, me));
  lines.push("END:VCALENDAR");
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Cache-Control": "max-age=300",
    },
  });
}

// Termine einer Woche (noch offene Tage bekommen keinen)
export function events(doc, me = "") {
  const lines = [];
  const monday = mondayOf(doc.week);
  if (monday && Array.isArray(doc.plan)) {
    const names = Object.fromEntries((doc.members || []).map(m => [m.id, m.name]));
    doc.plan.forEach((day, i) => {
      if (!day || !day.title || day.empty) return; // noch offen: kein Termin
      const eaters = (day.eaters || []).map(id => names[id] || id);
      if (eaters.length === 0 && !day.extra_guests) return; // niemand zuhause
      if (me && !(day.eaters || []).includes(me)) return; // persönlich: nur meine Abende
      const [hh, mm] = (day.time || doc.dinnerTime || "18:30").split(":").map(Number);
      // Dauer 1 h; ab 23 Uhr endet es am nächsten Tag (24:xx ist keine gültige Zeit, manche Kalender verwerfen dann alles)
      const at = plus => new Date(+monday + ((i * 24 + hh + plus) * 60 + mm) * 60000).toISOString().replace(/[-:]/g, "").slice(0, 15);
      const start = at(0), end = at(1);
      const desc = [
        `Es essen: ${eaters.join(", ") || "–"}${day.extra_guests ? ` + ${day.extra_guests} ${day.extra_guests === 1 ? "Gast" : "Gäste"}` : ""}`,
        `Reste fürs Zmittag: +${day.leftover_buffer ?? 2} Portionen`,
        day.time && day.time_by ? `Zeit geändert von ${day.time_by}` : "",
        day.source_url ? `Rezept: ${day.source_url}` : "",
      ].filter(Boolean).join("\n");
      lines.push(
        "BEGIN:VEVENT",
        `UID:bringfrisch-${doc.week}-${i}${me ? `-${me}` : ""}@bringfrisch`,
        `DTSTAMP:${stamp(new Date(doc.updated || Date.now()))}`,
        `DTSTART;TZID=Europe/Zurich:${start}`,
        `DTEND;TZID=Europe/Zurich:${end}`,
        fold(`SUMMARY:${icsEscape(`🍲 ${day.title}`)}`),
        fold(`DESCRIPTION:${icsEscape(desc)}`),
        ...(day.source_url ? [fold(`URL:${day.source_url}`)] : []),
        `SEQUENCE:${Math.floor((doc.updated || 0) / 60000) % 2147483647}`,
        "END:VEVENT",
      );
    });
  }
  return lines;
}
