// Eigene Fotos der WG zu Gerichten (Joshua 24.12.): pro Rezept eines, vom Handy schon verkleinert. Nur mit PIN und nur für
// diese WG (env.WG trägt den Vorsatz der WG), auch bei geteilten Rezepten. Das Verzeichnis «fotos» = { <rezept-id>: <Stempel> },
// das Bild selbst «foto:<rezept-id>». Nicht in der täglichen Sicherung (speicher.js), sie würde sonst zu gross.
import { httpError, json } from "./http.js";
import { readSmallImage } from "./rezept.js";

export const FOTOS_MAX = 400;
const ID_RE = /^[\p{L}\p{N}][\p{L}\p{N} ._+:-]{0,119}$/u;
const fotoId = params => {
  const id = params.get("id") || "";
  if (!ID_RE.test(id)) throw httpError(400, "Rezept ungültig");
  return id;
};
const index = async env => (await env.WG.get("fotos", "json")) || {};

export async function getFotos(env) {
  return { fotos: await index(env) };
}

export async function getFoto(env, params) {
  const buf = await env.WG.get("foto:" + fotoId(params), "arrayBuffer");
  if (!buf) return new Response(null, { status: 204 });
  const type = new Uint8Array(buf)[0] === 0xff ? "image/jpeg" : "image/webp";
  return new Response(buf, { headers: { "Content-Type": type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

// t = Stempel vom Handy (Zeit der Aufnahme): ein später nachgereichtes älteres Foto überschreibt kein neueres
export async function putFoto(env, params, request) {
  const id = fotoId(params), t = +params.get("t");
  if (!Number.isInteger(t) || t <= 0 || t > Date.now() + 86400_000) throw httpError(400, "Stempel ungültig");
  const remove = params.get("weg") === "1";
  const buf = remove ? null : (await readSmallImage(request)).buf;
  const all = await index(env);
  if (all[id] > t) return json({ ok: true, fotos: all });
  if (remove) {
    delete all[id];
    await env.WG.delete("foto:" + id);
  } else {
    if (!all[id] && Object.keys(all).length >= FOTOS_MAX) throw httpError(400, `Höchstens ${FOTOS_MAX} Fotos pro WG`);
    await env.WG.put("foto:" + id, buf);
    all[id] = t;
  }
  await env.WG.put("fotos", JSON.stringify(all));
  return json({ ok: true, fotos: all });
}
