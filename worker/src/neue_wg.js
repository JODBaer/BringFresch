// Neue WG gründen (Seite static/neue-wg.html, eigener Link ausserhalb der App, Joshua 26.12.).
// Nur mit dem PIN der ersten WG: sonst könnte jede Person im Internet WGs anlegen (Gratis-Kontingent, ein Bot für alle).
// Gleiches Format wie tools/new_wg.mjs: wgs:<name> (PIN nur als Hash) und cal:<token>.
import { httpError } from "./http.js";
import { createInvite } from "./einladung.js";
import { pinHash, wgSlug } from "./auth.js";

const RESERVED = ["allmen", "wg1", "test", "main"];

export async function createWg(env, b) {
  if (!env.WG_CTX.main) throw httpError(403, "Neue WGs kann nur die erste WG anlegen");
  const name = String((b && b.name) || "").trim().replace(/\s+/g, " ");
  const pin = String((b && b.pin) || "").trim();
  const slug = wgSlug(name);
  if (!slug || name.length > 40) throw httpError(400, "WG-Name fehlt oder ist zu lang (höchstens 40 Zeichen)");
  if (pin.length < 4 || pin.length > 64) throw httpError(400, "PIN: mindestens 4 Zeichen");
  // Auflisten statt lesen: KV merkt sich bis 60 s lang «gibt es nicht», die neue WG liesse sich so lange nicht öffnen
  const taken = (await env.RAW.list({ prefix: `wgs:${slug}` })).keys.some(k => k.name === `wgs:${slug}`);
  if (RESERVED.includes(slug) || (env.WG_CTX.aliases || []).includes(slug) || taken) {
    throw httpError(409, `«${name}» gibt es schon – bitte anderen Namen wählen`);
  }
  const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(x => x.toString(16).padStart(2, "0")).join("");
  const salt = hex(16), calToken = hex(24);
  await env.RAW.put(`cal:${calToken}`, slug);
  await env.RAW.put(`wgs:${slug}`, JSON.stringify({ name, salt, pinHash: await pinHash(salt, pin), calToken, created: Date.now() }));
  // Erste Einladung gleich hier: ein zweiter Aufruf direkt danach sähe die neue WG vielleicht noch nicht (KV liest bis 60 s alt)
  if (b.invite) await createInvite({ ...env, WG_CTX: { slug, main: false } }, b.invite);
  return { ok: true, name, slug };
}
