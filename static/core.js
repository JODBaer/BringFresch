// Obsonare – reine Regeln (Woche, Portionen, Zutaten, Einkaufsliste). Kein Bildschirm, kein Speicher, kein Netz.
// Dieselbe Datei läuft als <script> in der App (vor app.js) und als Import im WG-Server (worker/src/index.js) und in
// Node-Tests: sie legt alles unter BF_CORE ab. Nichts hier darf document, localStorage oder fetch benutzen.
(function (root) {
  "use strict";

  const DEFAULT_SERVINGS = 4;

  // ---------------------------------------------------------------------------
  // Woche: KW nach ISO (Montag–Sonntag, KW 1 enthält den ersten Donnerstag)
  // ---------------------------------------------------------------------------
  function isoWeek(date) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  }
  function weekKey(date = new Date()) {
    // ISO-Jahr (Donnerstag der Woche), damit KW 1 am Jahreswechsel stimmt
    const thu = new Date(date);
    thu.setDate(thu.getDate() + 3 - ((thu.getDay() + 6) % 7));
    return `${thu.getFullYear()}-W${String(isoWeek(date)).padStart(2, "0")}`;
  }
  function plusWeek(date = new Date()) {
    const d = new Date(date);
    d.setDate(d.getDate() + 7);
    return d;
  }

  // Montag (UTC) einer Woche «2026-W46» – für Kalender und Server
  function mondayOf(weekKey) {
    const m = /^(\d{4})-W(\d{2})$/.exec(weekKey || "");
    if (!m) return null;
    const year = +m[1], week = +m[2];
    const jan4 = new Date(Date.UTC(year, 0, 4));
    const monday = new Date(jan4);
    monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() + 6) % 7) + (week - 1) * 7);
    return monday;
  }
  // Die Woche danach als «2026-W47» (Jahreswechsel inbegriffen)
  function weekAfter(weekKey) {
    const monday = mondayOf(weekKey);
    if (!monday) return null;
    const thu = new Date(monday);
    thu.setUTCDate(monday.getUTCDate() + 7 + 3);
    const jan1 = new Date(Date.UTC(thu.getUTCFullYear(), 0, 1));
    const week = Math.floor((thu - jan1) / 86400000 / 7) + 1;
    return `${thu.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
  }

  // ---------------------------------------------------------------------------
  // Portionen = Esser + Gäste + Reste-Puffer
  // ---------------------------------------------------------------------------
  // Gast = zusätzliche Person (Joshua 3.12./4.12.): an jedem Tag eintragbar und sichtbar (Issue #42) und zählt immer mit –
  // «G2» = +2 in der Zahl rechts und im Einkauf (offene Tage kaufen trotzdem nichts). Jede neue Woche ohne Gäste (resetGuests).
  const guestsOf = day => (day && day.extra_guests) || 0;
  // Plan der Vorwoche nochmals nehmen («Letzte Woche übernehmen»): Gäste und «gekocht» zurücksetzen, Rückgabe = ob sich etwas geändert hat
  function resetGuests(plan) {
    let changed = false;
    (plan || []).forEach(d => {
      if (d && d.extra_guests) { d.extra_guests = 0; changed = true; }
      if (d && d.cooked) { delete d.cooked; changed = true; }
    });
    return changed;
  }
  function portionsFor(day) {
    const people = day.eaters.length + guestsOf(day);
    if (people === 0) return 0; // niemand zuhause = es wird nicht gekocht
    return people + (day.leftover_buffer || 0);
  }

  // ---------------------------------------------------------------------------
  // Einkaufsliste (R2: Basis + individuelle Proteine + Beilage, R3: Reste-Puffer, R6: Grundvorrat)
  // ---------------------------------------------------------------------------
  const COUNT_UNITS = /^(stk|stück|bund|glas|dose|kopf|stange|stangen|knolle|rolle|tranchen|portion|becher|pck|packung|el|tl|prise|zehe|zehen)$/i;

  function formatAmount(amount, unit) {
    const u = (unit || "").trim();
    // ohne Einheit = «nach Bedarf» (Rezeptseite ohne Menge, z.B. «Butter zum Dämpfen»; Import setzt dann 1 ohne Einheit):
    // keine Zahl zeigen statt «2.5» (Joshua 27.11.)
    if (!u) return "";
    const lu = u.toLowerCase();
    if (lu === "g" || lu === "ml") {
      if (amount >= 1000) {
        return `${(Math.ceil(amount / 100) / 10).toString()} ${lu === "g" ? "kg" : "l"}`;
      }
      return `${Math.max(10, Math.ceil(amount / 10) * 10)} ${u}`;
    }
    if (lu === "dl") return `${Math.ceil(amount * 2) / 2} dl`;
    if (lu === "kg" || lu === "l") return `${Math.ceil(amount * 10) / 10} ${u}`;
    if (COUNT_UNITS.test(lu)) return `${Math.max(1, Math.ceil(amount - 0.05))} ${u}`;
    return `${Math.round(amount * 10) / 10} ${u}`.trim();
  }

  // Menge zum Kochen (Plan-Ansicht, Joshua 18.11.): Stück, EL, TL … auf halbe genau – 1 Zwiebel für 4, gekocht für 2 = ½ Zwiebel.
  // Eingekauft wird ganz: die Einkaufsliste rundet die Summe der Woche mit formatAmount auf ganze Stück auf.
  // «nach Belieben» (Salz, Pfeffer, einige Tropfen, etwas …) wird nicht umgerechnet.
  const TO_TASTE = /^(salz|pfeffer|salz und pfeffer|salz, pfeffer|muskat|einige|etwas|wenig|nach belieben|wenige|1 prise)\b/i;
  function formatCookAmount(amount, unit, name, scale) {
    const u = (unit || "").trim();
    if (!u) return ""; // nach Bedarf (siehe formatAmount)
    if (!COUNT_UNITS.test(u.toLowerCase())) return formatAmount(amount, u);
    if (name && TO_TASTE.test(String(name).trim()) && scale > 0) amount = amount / scale; // Rezeptmenge lassen
    const q = Math.max(0.5, Math.round(amount * 2) / 2);
    const whole = Math.floor(q), half = q - whole ? "½" : "";
    return `${whole || !half ? whole : ""}${half} ${u}`.trim();
  }

  // Einkaufsnamen aufräumen: «Schweizer», Klammern, «à ca. 400 g» wandern in die Zusatzinfo (wie die Menge)
  const SYNONYMS = { "speisekartoffeln": "Kartoffeln", "festkochende kartoffeln": "Kartoffeln", "mehligkochende kartoffeln": "Kartoffeln", "zwiebeln": "Zwiebel" };
  const TAP_WATER = /^((lauwarmes|kaltes|heisses|warmes|kochendes)?\s*(liter\s+)?(salz)?wasser|bratschlauch|backpapier)$/i;
  function cleanIngredient(raw) {
    let name = String(raw || "").trim();
    const notes = [];
    name = name.replace(/\*+/g, "").trim();
    name = name.replace(/\s*\(([^)]*)\)/g, (_, x) => { if (x.trim()) notes.push(x.trim()); return ""; });
    name = name.replace(/\s+(à|a)\s+(ca\.?\s*)?\d.*$/i, m => { notes.push(m.trim()); return ""; });
    if (/^schweizer\s+/i.test(name)) { name = name.replace(/^schweizer\s+/i, ""); notes.unshift("Schweizer"); }
    name = name.replace(/^(stängel|stängeli|liter|zweig|zweige|zweiglein|prise|bund)\s+/i, "").trim();
    name = SYNONYMS[name.toLowerCase()] || name;
    name = name.charAt(0).toUpperCase() + name.slice(1);
    // «Beiseite gestellte Marinade», «zurückbehaltener Sud»: entsteht beim Kochen, kommt nie auf die Liste
    return { name, note: notes.join(", "), skip: TAP_WATER.test(name) || /^(beiseite gestellte|zurückbehaltene[rn]?|aufgefangene[rn]?)\s/i.test(name) };
  }

  // Wort-Abgleich (Grundvorrat): ganze Wörter statt Teilwörter. «Mehl» passt auf «Weissmehl»-Stichwort nur als Wort,
  // nie auf «Mehlig kochende Kartoffeln»; «Pfeffer» nie auf «Pfefferminze». Gleiche Ware in anderer Form zählt
  // (Knoblauch -> Knoblauchzehen, Zimt -> Zimtpulver, Lorbeer -> Lorbeerblätter). Was nach «mit/aus/in …» steht, zählt nicht
  // («Frischkäse mit Kräutern» ist kein Kraut). Bindestrich-Wörter zählen mit dem Grundwort hinten (Madras-Curry = Curry,
  // Chili-Öl = Öl). «A und B» braucht beides im Vorrat, «A oder B» / «A / B» eines. Im Zweifel lieber auf der Liste
  // (sichtbar) als still weggelassen.
  const WORD_FORM = /^(n|e|en|s|zehe|zehen|pulver|flocken|blatt|blätter|zweig|zweige|zweiglein)$/;
  const wordsOf = s => String(s || "").toLowerCase().replace(/\s+(in|am|an|mit|aus|zum|ohne|für|nach)\s+.*$/, "").split(/[^a-z0-9äöüàâçéèêëïîôûß-]+/).map(t => t.replace(/^.*-(?=[^-])/, "").replace(/-+$/, "")).filter(Boolean);
  function hasWord(name, key) {
    const k = wordsOf(key), w = wordsOf(name);
    if (!k.length) return false;
    const last = k.length - 1;
    for (let i = 0; i + k.length <= w.length; i++) {
      if (k.every((x, j) => w[i + j] === x || (j === last && w[i + j].startsWith(x) && WORD_FORM.test(w[i + j].slice(x.length))))) return true;
    }
    return false;
  }
  const inStaples = (name, keywords) => String(name).split(/\s+(?:und|&)\s+/i).every(part => keywords.some(k => hasWord(part, k)));

  // ---------------------------------------------------------------------------
  // Bring!-Katalog: Namen auf bekannte Bring!-Artikel abbilden, damit sie ein Bild bekommen.
  // «Butternuss-Kürbis» -> Kürbis (Zusatz «Butternuss-Kürbis» in der Mengenangabe)
  // ---------------------------------------------------------------------------
  const BRING_SYNONYMS = {
    "zwiebel": "Zwiebeln", "schalotte": "Zwiebeln", "schalotten": "Zwiebeln", "röstzwiebeln": "Zwiebeln", "zwiebelringe": "Zwiebeln",
    "rüebli": "Karotten", "bundrüebli": "Karotten", "pfälzerrüebli": "Karotten", "bundkarotten": "Karotten",
    "knoblauchzehe": "Knoblauch", "knoblauchzehen": "Knoblauch", "peterli": "Petersilie",
    "ei": "Eier", "eigelb": "Eier", "eigelbe": "Eier", "eiweiss": "Eier", "freilandeier": "Eier",
    "bratbutter": "Butter", "bratcrème": "Butter", "bratcreme": "Butter", "butterflocken": "Butter",
    "bio-zitrone": "Zitrone", "zitronenschnitz": "Zitrone", "limetten": "Limette", "blutorangen": "Orange",
    "bundzwiebel": "Frühlingszwiebeln", "bundzwiebeln": "Frühlingszwiebeln",
    "zucchini": "Zucchetti", "auberginen": "Aubergine", "chicorée": "Salat", "nüsslisalat": "Salat", "salatspinat": "Spinat",
    "peperoncino": "Peperoncini", "chilischote": "Peperoncini", "kefen": "Erbsen", "maiskolben": "Mais",
    "pastinaken": "Gemüse", "schwarzwurzeln": "Gemüse", "okras": "Gemüse", "federkohl": "Kohl", "rosenkohl": "Kohl", "wirz": "Kohl", "pak choi": "Kohl",
    "stangensellerie": "Sellerie", "knollensellerie": "Sellerie", "sellerieknolle": "Sellerie", "salatgurke": "Gurke",
    "tomate": "Tomaten", "gehackte tomaten": "Pelati", "passata": "Tomatensauce", "tomatensugo": "Tomatensauce", "tomatenpüree": "Tomatenmark",
    "estragon": "Kräuter", "dill": "Kräuter", "kerbel": "Kräuter", "kresse": "Kräuter", "bärlauch": "Kräuter", "salbeiblätter": "Salbei",
    "maizena": "Speisestärke", "maisstärke": "Speisestärke", "panko": "Paniermehl", "crème fraîche": "Creme fraiche",
    "paprika": "Paprikapulver", "edelsüss-paprika": "Paprikapulver", "zimtpulver": "Zimt",
    "sultaninen": "Dörrobst", "apfelschnitze": "Dörrobst", "birnenschnitze": "Dörrobst", "dörraprikosen": "Dörrobst",
    "kürbiskerne": "Nüsse", "sonnenblumenkerne": "Nüsse", "cashewkerne": "Nüsse",
    "teigwaren": "Pasta", "magronen": "Pasta", "hörnli": "Pasta", "pappardelle": "Pasta", "maultaschen": "Pasta",
    "spätzle": "Nudeln", "spätzli": "Nudeln", "knöpfle": "Nudeln", "wildreismix": "Reis", "risotto-reis": "Risottoreis",
    "tiefkühlpizza": "Pizza", "chicken nuggets": "Chicken Wings", "dumplings": "Chinesisches Essen", "gyoza": "Chinesisches Essen",
    "sbrinz": "Reibkäse", "sbrinzlocken": "Reibkäse", "gruyère": "Käse", "appenzeller": "Käse", "emmentaler": "Käse", "cheddar": "Käse",
    "pecorino": "Käse", "grillkäse": "Käse", "halloumi": "Käse", "raclettekäse": "Raclette",
    "speckwürfeli": "Speck", "speckwürfelchen": "Speck", "apfelwein": "Cidre", "cornflakes": "Corn Flakes", "fleur de sel": "Salz",
    "quinoa": "Couscous", "goldhirse": "Couscous", "pleurotus": "Pilze", "kräuterseitlinge": "Pilze", "estragonzweiglein": "Kräuter",
    "cervelats": "Cervelat", "luganighe": "Wurst", "mortadella": "Aufschnitt", "schinkentranchen": "Schinken",
    "cornichons": "Essiggurken", "kopfsalatblätter": "Salat", "kopfsalat": "Salat", "lattich": "Salat", "sojasauce": "Soyasauce",
  };
  const BRING_PREFIX = [
    [/^kalbs?/, "Kalbfleisch"], [/^schweins?/, "Schweinefleisch"], [/^rinds?/, "Rindfleisch"], [/^lamm/, "Lamm"],
    [/^poulet/, "Poulet"], [/^lachs/, "Lachs"], [/^thunfisch/, "Thunfisch"],
    [/^(kabeljau|seelachs|seehecht|seeteufel|saibling|forelle|egli|zander)/, "Fisch"],
  ];
  let bringIndex = null;
  function bringLookup(word) {
    if (!bringIndex) {
      bringIndex = {};
      for (const [id, n] of Object.entries(root.BRING_CATALOG || {})) {
        bringIndex[id.toLowerCase()] = id;
        bringIndex[n.toLowerCase()] = id;
      }
    }
    const w = String(word || "").toLowerCase().trim();
    if (!w) return null;
    const syn = BRING_SYNONYMS[w];
    if (syn && bringIndex[syn.toLowerCase()]) return bringIndex[syn.toLowerCase()];
    for (const v of [w, w.replace(/n$/, ""), w.replace(/en$/, ""), w.replace(/e$/, ""), w + "n", w + "e"]) {
      if (bringIndex[v]) return bringIndex[v];
    }
    return null;
  }
  // -> Bring!-itemId oder null (dann eigener Artikel ohne Bild)
  function bringItemId(name) {
    if (!root.BRING_CATALOG) return null;
    const full = String(name || "").replace(/(AOP|IGP|Bio)/g, "").replace(/\s+(in|am|an|mit|aus|zum|ohne|für|nach)\s+.*$/i, "").trim();
    let id = bringLookup(full);
    if (id) return id;
    const alt = full.split(/\s+(?:oder|und|&)\s+|\s*\/\s*/)[0].trim();
    if (alt && alt !== full && (id = bringItemId(alt))) return id;
    // mehrteilige Katalognamen («Getrocknete Tomaten») im Text
    const lower = full.toLowerCase();
    for (const key of Object.keys(bringIndex)) if (key.includes(" ") && lower.includes(key)) return bringIndex[key];
    const words = full.split(/[\s-]+/).filter(Boolean);
    for (let i = words.length - 1; i >= 0; i--) if ((id = bringLookup(words[i]))) return id;
    // Kompositum: das Grundwort steht hinten (Blattspinat -> Spinat, Weissweinessig -> Essig)
    const last = words[words.length - 1].toLowerCase();
    if (/öl$/.test(last)) return bringLookup("Öl");
    if (/bouillon/.test(last)) return bringLookup("Bouillon");
    for (const [re, target] of BRING_PREFIX) if (re.test(last)) return bringLookup(target);
    let best = null;
    for (const key of Object.keys(bringIndex)) {
      if (key.length >= 4 && !key.includes(" ") && last.endsWith(key) && last.length - key.length >= 3 && (!best || key.length > best.length)) best = key;
    }
    if (best) return bringIndex[best];
    // Bestimmungswort vorne (Spinatblätter -> Spinat, Lauchstängel -> Lauch)
    for (const key of Object.keys(bringIndex)) {
      if (key.length >= 4 && !key.includes(" ") && last.startsWith(key) && last.length - key.length >= 3 && (!best || key.length > best.length)) best = key;
    }
    return best ? bringIndex[best] : null;
  }

  // Einkaufsliste -> Bring!-Einträge. Ziel ist der Bring!-Katalogname (mit Bild); Bring! kennt pro Artikel nur
  // einen Eintrag, also alles mit demselben Ziel zusammenfassen: Mengen gleicher Einheit addieren,
  // genaue Sorte und Zusatzinfos dahinter: «Kartoffeln: 3.3 kg, Fest kochende Kartoffeln, Schweizer».
  const UNIT_BASE = { g: ["g", 1], kg: ["g", 1000], ml: ["dl", 0.01], dl: ["dl", 1], l: ["dl", 10] };
  function bringPayload(list) {
    const groups = new Map();
    for (const it of list) {
      const target = it.bring || it.name;
      const k = target.toLowerCase();
      const g = groups.get(k) || { name: target, amounts: new Map(), extra: new Set(), from: new Set(), rows: [] };
      g.rows.push({ name: it.name, unit: it.unit || "", amount: it.amount });
      (it.from || []).forEach(f => g.from.add(f));
      const [base, f] = UNIT_BASE[(it.unit || "").toLowerCase()] || [it.unit || "", 1];
      g.amounts.set(base, (g.amounts.get(base) || 0) + it.amount * f);
      if (it.bring && bringLookup(it.name) !== it.bring) g.extra.add(it.name); // Sorte nur, wenn nicht schon der Katalogname
      it.spec.split(", ").slice(1).forEach(x => g.extra.add(x));
      groups.set(k, g);
    }
    return [...groups.values()].map(g => {
      const parts = [...g.amounts].map(([u, a]) =>
        u === "g" && a >= 1000 ? formatAmount(a / 1000, "kg") : u === "dl" && a >= 10 ? formatAmount(a / 10, "l") : formatAmount(a, u)).filter(Boolean); // ohne Einheit = nach Bedarf, keine Zahl
      return { name: g.name, spec: [parts.join(" + "), ...g.extra].filter(Boolean).join(", "), from: [...g.from], rows: g.rows };
    });
  }

  // Was pro Tag zur gemeinsamen Basis dazukommt («Alles für alle»): Proteine je anwesendem Esser und Salat.
  // Einkaufsliste und Kochseite rechnen damit gleich. who = für wen («3 mit Fleisch»), leer = für alle.
  function dayExtras(day, members) {
    const portions = portionsFor(day);
    if (portions === 0 || day.is_leftovers || day.empty) return [];
    const out = [];
    const add = (name, unit, amount, cat, who) => out.push({ name, unit, amount, cat, who });
    const present = members.filter(m => day.eaters.includes(m.id));
    const count = diet => present.filter(m => m.diet === diet).length;
    const meat = count("fleisch"), vegi = count("vegi"), vegan = count("vegan");
    const forMeat = `${meat} mit Fleisch`, forVegi = `${vegi} vegi`;
    const meatSwap = day.meat_swap; // Grundrezepte: z.B. Pouletschenkel aufs Blech statt Speck/Steak
    if (meat > 0 && day.diet !== "fleisch" && meatSwap) add(meatSwap.name, meatSwap.unit, meatSwap.amount * meat, meatSwap.bring_cat, forMeat);
    else if (meat > 0 && day.diet !== "fleisch" && !day.no_addons) add("Schweizer Speckwürfeli / Rindssteak", "g", 150 * meat, "Fleisch & Fisch", forMeat);
    const swap = day.vegi_swap; // z.B. Vegi-Nuggets statt Grillkäse
    if (vegi > 0 && swap) add(swap.name, swap.unit, swap.amount * vegi, swap.bring_cat, forVegi);
    else if (vegi > 0 && !day.no_addons) add("Schweizer Grillkäse / Halloumi", "g", 100 * vegi, "Milch & Käse", forVegi);
    if (vegan > 0) add("Tofu / veganer Reibkäse", "Portion", vegan, "Milch & Käse", `${vegan} vegan`);
    // Frische Beilage (nicht zu Müesli, Café complet, Fondue …: no_salad)
    if (!day.no_salad) add("Nüsslisalat / Saisonsalat", "g", 50 * portions, "Obst & Gemüse", "");
    return out;
  }

  // Anleitung in Schritte teilen (Kochseite): eigene Zeilen bleiben, sonst ein Schritt pro Satz.
  // «10 Min. Kompott», «ca. 5», «z.B. Lauch» sind kein Satzende – lieber ein längerer Schritt als ein zerrissener.
  function cookSteps(text) {
    return String(text || "").split(/\r?\n/).flatMap(line => {
      const parts = [];
      line.split(/\s+/).filter(Boolean).forEach(word => {
        const last = parts[parts.length - 1];
        const ends = last && /[.!?]\)?$/.test(last) && !/(^|[\s(.])(\d+|min|std|sek|ca|evtl|bzw|usw|inkl|z\.b|b|tl|el|st|stk)\.$/i.test(last);
        if (!last || (ends && /^[A-ZÄÖÜ]/.test(word))) parts.push(word);
        else parts[parts.length - 1] = `${last} ${word}`;
      });
      return parts;
    }).map(s => s.replace(/^(\d+[.)]|[-•*])\s+/, "").trim()).filter(s => s && !/^\d+[.)]?$/.test(s));
  }

  // Zeitangaben in einem Schritt finden, für den Timer beim Kochen: [{ text }, { text: "10 Min.", sec: 600 }, …].
  // Bei «10–15 Min.» zählt die kürzere Zeit (dann nachschauen), «1 Std. 30 Min.» ist eine Zeit.
  function cookTimes(step) {
    const num = "(?:\\d+(?:[.,]\\d+)?\\s?½?|½)";
    const unit = { m: 60, s: 3600, h: 3600, k: 1 }; // k = Sekunden
    const kind = u => /^se/i.test(u) ? "k" : u[0].toLowerCase();
    const val = t => parseFloat(t.replace(",", ".").replace("½", "")) || 0;
    const re = new RegExp(`(${num})(?:\\s?(?:[-–]|bis)\\s?${num})?\\s?(Minuten|Minute|Min\\.?|Stunden|Stunde|Std\\.?|h|Sekunden|Sekunde|Sek\\.?)(?![\\wäöüÄÖÜ])(?:\\s(?:und\\s)?(\\d+)\\s?(Minuten|Min\\.?)(?![\\wäöüÄÖÜ]))?`, "gi");
    const out = [];
    let at = 0;
    for (const m of String(step || "").matchAll(re)) {
      if (/[\d.,/]$/.test(step.slice(0, m.index))) continue; // mitten in einer anderen Zahl
      const long = kind(m[2]) === "s" || kind(m[2]) === "h";
      const sec = Math.round((val(m[1]) + (m[1].includes("½") ? 0.5 : 0)) * unit[kind(m[2])] + (long && m[3] ? m[3] * 60 : 0));
      if (!sec || (m[3] && !long)) continue;
      if (m.index > at) out.push({ text: step.slice(at, m.index) });
      out.push({ text: m[0], sec });
      at = m.index + m[0].length;
    }
    if (at < String(step || "").length) out.push({ text: step.slice(at) });
    return out;
  }

  // «Sonst noch auf Bring!»: was auf der Liste steht, aber weder zu den gezeigten Plan-Artikeln noch zum Grundvorrat gehört
  // names = Bring!-Liste · items = gezeigte Artikel aus shoppingList · stapleNames = Bring!-Namen des Grundvorrats
  function otherOnBring(names, items, stapleNames) {
    const shown = new Set(stapleNames.map(n => n.toLowerCase().trim()));
    items.forEach(it => {
      [it.name, it.bring, it.bring && (root.BRING_CATALOG || {})[it.bring]].forEach(n => { if (n) shown.add(String(n).toLowerCase()); });
    });
    return names.filter(n => !shown.has(n.toLowerCase().trim())).sort((a, b) => a.localeCompare(b, "de"));
  }

  // Ein Teil der Zeilen eines Bring!-Artikels («Käse»: nur Appenzeller von Appenzeller + Gruyère): die Sorten stehen dabei,
  // damit beim Einkaufen klar ist, welche gemeint ist, und partOnBring sie wieder erkennt.
  function partPayload(rows, group) {
    const [p] = bringPayload(rows);
    if (rows.length >= group.length) return p;
    const extra = rows.map(r => r.name).filter(n => !p.spec.split(", ").includes(n));
    return { ...p, spec: [p.spec, ...extra].filter(Boolean).join(", ") };
  }
  // Welche Zeilen eines Bring!-Artikels hat der Bot geschickt? Der Teil, dessen Angabe genau auf Bring! steht (sent).
  // Passt kein Teil (Plan seither geändert, viele Zeilen), gelten alle als drauf; die geänderte Menge meldet «Bring! füllen».
  function partOnBring(group, sent) {
    if (group.length < 2 || group.length > 8 || partPayload(group, group).spec === sent) return group;
    for (let m = 1; m < (1 << group.length) - 1; m++) {
      const rows = group.filter((_, i) => m & (1 << i));
      if (partPayload(rows, group).spec === sent) return rows;
    }
    return group;
  }

  // Zeile der Einkaufsliste wiedererkennen: gleicher Name, gleiche Einheit
  const rowKey = r => `${String(r.name).toLowerCase()}__${String(r.unit || "").toLowerCase()}`;
  // Reicht, was schon da ist? Gewogenes darf 10 % fehlen (380 g statt 400 g lohnt keinen zweiten Einkauf), Stück nicht
  function enough(have, need, unit) {
    if (formatAmount(have, unit) === formatAmount(need, unit)) return true;
    return need <= have * (/^(g|kg|ml|dl|l)$/i.test(unit || "") ? 1.1 : 1);
  }
  // In Bring! abgehakt = gekauft. weeks = vom Worker: { "2026-W46": { "<Sendung>": [{ name, unit, amount }] } } -> { Zeile: Menge }
  function boughtOf(weeks, week) {
    const out = {};
    Object.values((weeks || {})[week] || {}).flat().forEach(r => { out[rowKey(r)] = (out[rowKey(r)] || 0) + r.amount; });
    return out;
  }
  // Für diese Woche vom Bot gesetzt, aber der Plan braucht es nicht mehr (Gericht gewechselt) -> Bring!-Namen
  function noLongerNeeded(sentInfo, week, bringItems, shopping) {
    const need = new Set(bringPayload(shopping.filter(it => !it.isStaple && !it.isBought)).map(p => p.name.toLowerCase()));
    const on = new Set(bringItems.map(n => n.toLowerCase()));
    return Object.entries(sentInfo || {}).filter(([k, o]) => o.w === week && (o.rows || []).length && on.has(k) && !need.has(k)).map(([, o]) => o.name);
  }

  // Einkaufsliste der Woche aus Plan, Mitbewohnern, Grundvorrat und dem Stand auf Bring!
  // Optional: week, bought (boughtOf), sentInfo { name (klein): { w, rows } } = was der Bot für welche Woche gesendet hat.
  //  isBought = in Bring! abgehakt; braucht der Plan danach mehr, steht nur der Rest da
  //  now = steht mit dieser (zu kleinen) Menge auf Bring!, der Plan braucht mehr -> wieder unter «Kaufen»
  // state = { plan, members, staples, bringItems, sentSpecs } -> [{ name, bring, unit, amount, cat, isStaple, isOnBring, from, spec }]
  function shoppingList(state) {
    const stapleKeywords = [];
    state.staples.forEach(s => {
      if (s.in_stock !== false) (s.keywords || [s.name.toLowerCase()]).forEach(k => stapleKeywords.push(k.toLowerCase()));
    });
    const onBring = state.bringItems.map(n => n.toLowerCase().trim());
    const agg = {};

    function add(rawName, unit, amount, cat, from) {
      const { name, note, skip } = cleanIngredient(rawName);
      if (!name || skip || !(amount > 0)) return;
      const key = `${name.toLowerCase()}__${(unit || "").toLowerCase()}`;
      if (agg[key]) {
        agg[key].amount += amount;
        if (note) agg[key].notes.add(note);
        if (from) agg[key].from.add(from);
        return;
      }
      const lower = name.toLowerCase();
      const bring = bringItemId(name); // Bring!-Katalogartikel (mit Bild) oder null
      const bringLower = bring ? [bring.toLowerCase(), String((root.BRING_CATALOG || {})[bring] || "").toLowerCase()] : [];
      agg[key] = {
        name,
        bring,
        unit: unit || "",
        amount,
        notes: new Set(note ? [note] : []),
        from: new Set(from ? [from] : []),
        cat: cat || "Sonstiges",
        isStaple: inStaples(lower, stapleKeywords),
        // gleicher Name oder gleicher Bring!-Artikel – keine Teilwörter («Butter» deckt nicht «Butternuss-Kürbis»)
        isOnBring: onBring.some(b => b === lower || bringLower.includes(b))
      };
    }

    state.plan.forEach(day => {
      const portions = portionsFor(day);
      if (portions === 0 || day.is_leftovers || day.empty) return; // Resteessen / noch offen: nichts einkaufen
      const scale = portions / (day.servings || DEFAULT_SERVINGS);

      // 1. Gemeinsame Basis für alle + Reste
      (day.ingredients || []).forEach(ing => {
        add(ing.name.trim(), (ing.unit || "").trim(), parseFloat(ing.amount || "1") * scale, ing.bring_cat, day.title);
      });

      // 2. Proteine pro Esser und Salat
      dayExtras(day, state.members).forEach(x => add(x.name, x.unit, x.amount, x.cat, day.title));
    });

    // Leerer oder knapper Grundvorrat kommt NICHT von selbst auf die Liste (Variante C): er steht beim Einkauf unter
    // «Aus dem Vorrat – wird knapp» und geht erst nach «Prüfen» (Gegenüberstellung) auf Bring!. Braucht ein Rezept
    // einen leeren Artikel, steht die Zutat ganz normal unter «Kaufen» (sie gilt dann nicht als Grundvorrat).

    const list = Object.values(agg).map(({ notes, from, ...it }) => {
      const info = [...new Set([...notes].join(", ").split(", "))].filter(Boolean).join(", ");
      const have = it.isStaple ? 0 : (state.bought || {})[rowKey(it)] || 0;
      const isBought = have > 0 && enough(have, it.amount, it.unit);
      const amount = have > 0 && !isBought ? it.amount - have : it.amount;
      return { ...it, amount, isBought, isOnBring: it.isOnBring && !isBought, from: [...from], spec: [formatAmount(amount, it.unit), info].filter(Boolean).join(", ") };
    });
    // Erst ein Teil eines Bring!-Artikels geschickt: der Rest bleibt unter «Kaufen» (sonst geht er vergessen)
    const groups = new Map();
    list.filter(it => it.isOnBring && !it.isStaple).forEach(it => {
      const k = (it.bring || it.name).toLowerCase();
      groups.set(k, [...(groups.get(k) || []), it]);
    });
    for (const [k, rows] of groups) {
      const sent = (state.sentSpecs || {})[k];
      if (sent === undefined) continue; // von jemand anderem eingetragen
      const info = (state.sentInfo || {})[k];
      if (info && info.w && info.w === state.week && (info.rows || []).length) { // genau bekannt, welche Zeile mit wie viel drauf ist
        const got = new Map(info.rows.map(r => [rowKey(r), r.amount]));
        rows.forEach(it => {
          const have = got.get(rowKey(it));
          it.isOnBring = have !== undefined && enough(have, it.amount, it.unit);
          if (have !== undefined && !it.isOnBring) it.now = formatAmount(have, it.unit);
        });
        continue;
      }
      const on = partOnBring(rows, sent);
      rows.forEach(it => { it.isOnBring = on.includes(it); });
    }
    return list;
  }

  // ---------------------------------------------------------------------------
  // Nährwerte (Joshua 19.11.): Kalorien und Protein pro Person als Randnotiz. Quelle in dieser Reihenfolge:
  // 1. Angaben der Rezeptseite (schema.org «nutrition», recipe.nutrition = pro Portion, src «seite»)
  // 2. Schätzung aus den Zutaten (Tabelle unten, Werte pro 100 g, gerundet nach Schweizer Nährwertdatenbank).
  // Geschätztes wird NIE gespeichert – es folgt immer den aktuellen Zutaten. Pro Person gerechnet wie der Einkauf:
  // Rezeptportion (Vegis ohne Fleisch daraus) + Extra-Fleisch / Grillkäse / Vegi-Ersatz + 50 g Salat.
  // ---------------------------------------------------------------------------
  // [kcal, Protein, Fett, Kohlenhydrate] pro 100 g. Schlüssel: «x» = ganzes Wort (auch Mehrzahl), «*x» = Wort endet auf x
  // (Weissmehl, Rapsöl), «^x» = Wort beginnt mit x (Pouletbrüstli). Erster Treffer gilt → Genaues vor Allgemeinem.
  // pc = g pro Stück, can = g pro Dose/Glas/Packung (was gegessen wird), bund, d = g pro ml, fat = «nach Belieben» = 1 EL.
  const NUTRIENTS = [
    // Fertiges & Schnelles (vor Fleisch, Teig, Käse – «Chicken Nuggets» ist kein Poulet-Brüstli)
    { k: ["^nugget", "chicken nuggets"], v: [250, 15, 14, 16], meat: 1 },
    { k: ["*fischstäbli", "fischstäbchen", "sea style sticks"], v: [200, 13, 9, 17], meat: 1 },
    { k: ["*maultaschen"], v: [220, 9, 8, 27], meat: 1 },
    { k: ["dumplings", "gyoza"], v: [210, 8, 7, 28], meat: 1 },
    { k: ["cordon"], v: [260, 17, 15, 14], pc: 150, meat: 1 },
    { k: ["ravioli", "raviolis", "tortellini"], v: [250, 10, 8, 33] },
    { k: ["gnocchi"], v: [150, 4, 0.5, 32] },
    { k: ["*pizza"], v: [230, 9, 9, 28], pc: 350 },
    { k: ["*rösti"], v: [100, 2, 4, 14], can: 500 },
    { k: ["pommes"], v: [160, 2.5, 6, 24] },
    { k: ["kartoffelstock"], v: [350, 8, 1, 75], can: 120 },
    { k: ["fondue"], v: [240, 15, 18, 2] },
    { k: ["pesto"], v: [500, 5, 50, 6], can: 190 },
    { k: ["*bratensauce", "bratensaucen"], v: [400, 8, 15, 55], can: 30 },
    // Fleisch & Fisch
    { k: ["^speck", "*speck", "speckwürfeli"], v: [300, 16, 26, 0], slice: 15, meat: 1 },
    { k: ["bündnerfleisch", "trockenfleisch", "bresaola"], v: [150, 35, 2, 1], slice: 8, meat: 1 },
    { k: ["rohschinken", "*rohschinken", "salsiz", "salami", "mortadella", "aufschnitt", "coppa"], v: [280, 22, 21, 1], slice: 15, meat: 1 },
    { k: ["*schinken", "schinkentranchen"], v: [110, 20, 3, 1], slice: 25, meat: 1 },
    { k: ["cervelat", "cervelats"], v: [260, 12, 23, 1], pc: 100, meat: 1 },
    { k: ["wienerli"], v: [250, 13, 22, 1], pc: 50, meat: 1 },
    { k: ["*wurst", "*würste", "würste", "luganighe", "chipolata", "salsiccia", "chorizo"], v: [270, 13, 24, 1], pc: 130, meat: 1 },
    { k: ["*hackfleisch", "hack"], v: [230, 19, 17, 0], meat: 1 },
    { k: ["^pouletbrust", "pouletbrüstli", "^pouletgeschnetzelt", "^pouletfleisch", "chicken"], v: [110, 23, 1.5, 0], pc: 150, meat: 1 },
    { k: ["^poulet", "^huhn", "^hähnchen", "*poulet", "^ente", "^truthahn", "^trute", "^kaninchen", "^wildschwein", "^hirsch"], v: [170, 19, 10, 0], pc: 150, meat: 1 },
    { k: ["^schweinsbraten", "schweinehals", "^schweinshals"], v: [210, 18, 15, 0], meat: 1 },
    { k: ["^rinds", "^rind", "*rind", "^entrecôte", "^steak", "*steak", "*huft", "^voressen", "*voressen", "^siedfleisch"], v: [150, 21, 7, 0], pc: 180, meat: 1 },
    { k: ["*plätzli", "*plätzchen", "*schnitzel", "*schnitzeli"], v: [120, 22, 3, 0], pc: 70, meat: 1 },
    { k: ["^kalbs", "^kalb", "*geschnetzeltes", "*kotelett", "*koteletts", "*filet", "*ragout", "^schweins", "^schweine", "*fleisch", "*braten"], v: [130, 21, 5, 0], pc: 180, meat: 1 },
    { k: ["^lamm"], v: [200, 19, 14, 0], pc: 150, meat: 1 },
    { k: ["^lachs", "*lachs", "lachsfilet", "lachsfilets"], v: [200, 20, 13, 0], pc: 150, meat: 1 },
    { k: ["thon", "thunfisch", "^thunfisch"], v: [190, 25, 10, 0], can: 155, pc: 150, meat: 1 },
    { k: ["^crevette", "^garnele", "^shrimp", "^scampi"], v: [90, 18, 1, 1], meat: 1 },
    { k: ["^forelle", "^kabeljau", "^seelachs", "^seehecht", "^seeteufel", "^saibling", "^egli", "^zander", "^fisch", "*fisch", "*filets"], v: [85, 18, 1, 0], pc: 150, meat: 1 },
    // Pflanzliches Protein (vor Bohnen/Linsen: «Tofu» bleibt Tofu)
    { k: ["tofu", "tempeh"], v: [140, 14, 8, 2], pc: 200 },
    { k: ["planted", "seitan"], v: [150, 20, 5, 4], pc: 150 },
    // Milch & Käse
    { k: ["grillkäse", "halloumi"], v: [320, 22, 25, 2], pc: 100 },
    { k: ["doppelrahmfrischkäse", "*frischkäse", "frischkäse", "philadelphia", "kräuterkäse"], v: [250, 7, 23, 3] },
    { k: ["mascarpone"], v: [450, 5, 47, 3] },
    { k: ["mozzarella", "burrata"], v: [250, 18, 19, 1], pc: 125 },
    { k: ["feta", "salatkäse", "ziegenkäse", "hüttenkäse", "cottage"], v: [260, 16, 21, 1], pc: 150 },
    { k: ["ricotta"], v: [150, 9, 11, 3] },
    { k: ["parmesan", "sbrinz", "sbrinzlocken", "grana", "pecorino", "reibkäse", "*reibkäse", "hobelkäse"], v: [400, 33, 29, 0] },
    { k: ["*käse", "käse", "gruyère", "greyerzer", "emmentaler", "appenzeller", "tilsiter", "*bergkäse", "raclette", "cheddar", "käseplatte", "vacherin", "gouda", "brie", "camembert"], v: [390, 26, 31, 0], slice: 30 },
    { k: ["magerquark"], v: [70, 12, 0.3, 4] },
    { k: ["rahmquark", "kräuterquark", "*quark", "quark"], v: [130, 10, 8, 3] },
    { k: ["sauerrahm", "saurer halbrahm", "saucenhalbrahm", "saucen halbrahm"], v: [160, 3, 15, 4], d: 1 },
    { k: ["doppelrahm"], v: [420, 2, 45, 3], d: 1 },
    { k: ["vollrahm", "schlagrahm"], v: [335, 2, 35, 3], d: 1 },
    { k: ["crème fraîche", "creme fraiche", "crème", "fraîche"], v: [300, 2.5, 30, 3], d: 1 },
    { k: ["halbrahm", "*rahm", "rahm"], v: [250, 2.5, 25, 3.5], d: 1 },
    { k: ["kokosmilch", "kokosnussmilch"], v: [180, 1.8, 18, 3], d: 1, can: 400 },
    { k: ["haferdrink", "*drink", "sojadrink", "hafermilch"], v: [45, 1, 1.5, 6.7], d: 1 },
    { k: ["*joghurt", "joghurt", "jogurt", "yoghurt"], v: [70, 4, 3.5, 5], pc: 180 },
    { k: ["*milch", "milch"], v: [65, 3.3, 3.5, 4.8], d: 1.03 },
    { k: ["eigelb", "eigelbe"], v: [340, 16, 30, 0.6], pc: 18 },
    { k: ["eiweiss"], v: [50, 11, 0, 0.7], pc: 33 },
    { k: ["ei", "eier", "freilandeier"], v: [140, 12.5, 10, 0.7], pc: 60 },
    // Fett
    { k: ["butter", "^bratbutter", "*butter", "bratcrème", "bratcreme", "butterflocken", "margarine"], v: [740, 0.7, 82, 0.6], d: 0.95, fat: 1 },
    { k: ["salatsauce", "*dressing", "mayo", "mayonnaise"], v: [350, 1, 35, 6], d: 1, fat: 1 },
    { k: ["*öl", "öl", "kokosfett"], v: [900, 0, 100, 0], d: 0.92, fat: 1 },
    // Teigwaren, Getreide, Brot
    { k: ["spätzle", "spätzli", "knöpfle", "knöpfli"], v: [200, 7, 2.5, 37] },
    { k: ["spaghetti", "*teigwaren", "teigwaren", "magronen", "hörnli", "nudeln", "*nudeln", "pasta", "lasagneblätter", "orecchiette", "conchiglioni", "muscheln", "pappardelle", "penne", "tagliatelle", "fusilli", "farfalle", "makkaroni", "linguine"], v: [355, 12, 1.5, 70] },
    { k: ["*reis", "reis", "risotto", "basmati", "^wildreis", "^reis"], v: [350, 7, 1, 77] },
    { k: ["polenta", "bramata", "griess", "couscous", "quinoa", "*hirse", "hirse", "rollgerste", "gerste", "bulgur", "graupen"], v: [355, 11, 2, 70] },
    { k: ["haferflocken", "*flocken", "müesli", "birchermüesli", "cornflakes"], v: [370, 13, 7, 59] },
    { k: ["*linsen", "linsen"], v: [340, 24, 1.5, 50] },
    { k: ["kichererbsen", "*bohnen", "bohnen", "kidneybohnen"], v: [110, 7, 1, 15], can: 250 },
    { k: ["paniermehl", "panko"], v: [360, 11, 2, 72], d: 0.5 },
    { k: ["maizena", "*stärke", "speisestärke"], v: [350, 0.3, 0, 86], d: 0.6 },
    { k: ["*mehl", "mehl"], v: [350, 11, 1.5, 72], d: 0.55 },
    { k: ["^frühlingsrollen", "reispapier", "glasnudeln"], v: [340, 6, 1, 80], pc: 10 },
    { k: ["*teig", "*teige", "*blätterteig", "teig", "^yufka"], v: [400, 6, 25, 38], pc: 250, can: 250 },
    { k: ["zopf"], v: [300, 9, 8, 48], pc: 500 },
    { k: ["tortilla", "tortillas", "*tortillas", "wraps"], v: [300, 8, 7, 50], pc: 40 },
    { k: ["toast", "toastbrot"], v: [270, 8, 4, 48], can: 500, slice: 25 },
    { k: ["*brötchen", "brötli", "*brötli", "fladenbrot", "naan", "pita"], v: [270, 9, 3, 50], pc: 90 },
    { k: ["*brot", "brot", "baguette", "papadam"], v: [250, 8, 1.5, 50], pc: 500, slice: 40 },
    { k: ["*kartoffeln", "kartoffeln", "kartoffel", "gschwellti"], v: [75, 2, 0.1, 16], pc: 150 },
    { k: ["süsskartoffeln", "süsskartoffel"], v: [86, 1.6, 0.1, 20], pc: 300 },
    // Süsses, Nüsse
    { k: ["*zucker", "zucker", "ahornsirup", "sirup"], v: [400, 0, 0, 100], d: 0.85 },
    { k: ["honig", "konfitüre", "*konfitüre", "marmelade", "nutella"], v: [300, 0.3, 0, 75], can: 100, d: 1.4 },
    { k: ["*nüsse", "nüsse", "kürbiskerne", "sonnenblumenkerne", "cashewkerne", "cashews", "^baumnuss", "^haselnuss", "sesamkerne", "baumnusskerne", "mandeln", "pinienkerne", "sesam", "sesamsamen", "*samen", "erdnüsse"], v: [600, 18, 52, 10], d: 0.6 },
    { k: ["rosinen", "sultaninen", "*schnitze", "dörraprikosen", "dörrobst", "datteln", "feigen"], v: [300, 2.5, 0.5, 70] },
    { k: ["kastanien", "marroni"], v: [200, 3, 2, 42] },
    { k: ["schokolade", "kakao"], v: [530, 7, 31, 55] },
    // Gemüse & Früchte (Süsskartoffel, Kürbiskerne … stehen schon oben)
    { k: ["getrocknete"], v: [250, 12, 8, 30], pc: 8 },
    { k: ["tomatenpüree", "tomatenpürée", "tomatenmark"], v: [90, 4.5, 0.5, 15], can: 70 },
    { k: ["pelati", "passata", "*tomatensauce", "tomatensauce", "sugo", "tomatensugo"], v: [30, 1.3, 0.2, 5], can: 400 },
    { k: ["avocado"], v: [160, 2, 15, 3], pc: 150 },
    { k: ["oliven", "*oliven"], v: [150, 1, 15, 1], pc: 4 },
    { k: ["mais", "maiskolben"], v: [85, 3, 1.2, 15], can: 285, pc: 200 },
    { k: ["erbsen", "erbsli", "kefen"], v: [80, 6, 0.5, 11] },
    { k: ["randen", "rande"], v: [45, 1.5, 0.1, 8], pc: 150 },
    { k: ["pastinaken", "pastinake", "schwarzwurzeln"], v: [60, 1.3, 0.4, 12], pc: 150 },
    { k: ["banane", "bananen"], v: [90, 1, 0.3, 20], pc: 120 },
    { k: ["apfelmus", "*mus", "kompott"], v: [70, 0.3, 0.1, 17], can: 360 },
    { k: ["ananas"], v: [60, 0.4, 0.1, 14], pc: 900, can: 240 },
    { k: ["zitrone", "zitronen", "limette", "limetten", "zitronensaft", "limettensaft", "zitronenschnitz"], v: [30, 0.5, 0.3, 3], pc: 40, d: 1 },
    { k: ["apfel", "äpfel", "birne", "birnen", "orange", "orangen", "*orangen", "*melone", "melone", "mango", "*beeren", "beeren", "erdbeeren", "trauben", "zwetschgen", "granatapfel", "granatapfelkerne"], v: [52, 0.5, 0.2, 12], pc: 150 },
    { k: ["^steinpilz", "shiitake"], v: [300, 25, 3, 30], pc: 3 },
    { k: ["salat", "*salat", "rucola", "kresse", "spinat", "*spinat", "^spinat", "chicorée", "lattich", "sprossen", "*sprossen", "nori"], v: [18, 2, 0.3, 1.5], pc: 130, bund: 100 },
    { k: ["zwiebel", "zwiebeln", "*zwiebeln", "*zwiebel", "zwiebelringe", "schalotte", "schalotten", "lauch", "^lauch", "*lauch"], v: [35, 1.3, 0.2, 7], pc: 100, bund: 100 },
    { k: ["knoblauch", "knoblauchzehe", "knoblauchzehen", "knoblauchzeh", "zehe", "zehen"], v: [140, 6, 0.5, 28], pc: 5 },
    { k: ["ingwer", "*ingwer"], v: [80, 2, 0.8, 16], pc: 20 },
    { k: ["rüebli", "*rüebli", "*kabis", "^kohlrabi", "^sellerie", "*krautstiele", "krautstiel", "geschwellti", "randensaft", "karotten", "*karotten", "karotte", "peperoni", "*peperoni", "zucchetti", "zucchini", "aubergine", "auberginen", "fenchel", "kohlrabi", "*kohl", "kohl", "wirz", "pak", "sellerie", "*sellerie", "blumenkohl", "*blumenkohle", "broccoli", "brokkoli", "tomate", "tomaten", "*tomaten", "gurke", "*gurke", "gurken", "radieschen", "radiesli", "champignons", "pilze", "*pilze", "pleurotus", "*seitlinge", "kürbis", "*kürbis", "spargeln", "*spargeln", "okras", "rotkraut", "sauerkraut", "chinakohl", "cornichons", "essiggurke", "silberzwiebeln", "gemüse", "*gemüse", "federkohl", "rosenkohl", "kapern"], v: [28, 1.5, 0.2, 4.5], pc: 150, bund: 150 },
    { k: ["*bouillon", "bouillon", "*bouillonpaste", "*bouillonpulver", "fond", "brühe"], v: [5, 0.3, 0.2, 0.3], d: 1 },
    { k: ["*wein", "wein", "cidre", "apfelwein", "*apfelwein", "bier", "kirsch", "whisky", "noilly", "cognac", "portwein", "apfelsaft"], v: [35, 0.1, 0, 2], d: 1 },
    { k: ["sojasauce", "*sauce", "tamari", "austernsauce", "ketchup", "chutney", "sambal", "sriracha", "senf", "*senf", "miso"], v: [90, 4, 2, 15], can: 40, d: 1.1 },
    { k: ["*currypaste", "currypaste", "curry", "*curry", "currypulver", "garam", "masala"], v: [150, 4, 8, 15] },
    { k: ["*essig", "essig", "balsamico", "aceto"], v: [40, 0, 0, 8], d: 1 },
    // Gewürze & Kräuter: praktisch nichts, aber bekannt (zählt für die Sicherheit der Schätzung)
    { k: ["salz", "*salz", "sel", "pfeffer", "*pfeffer", "^peperoncin", "*peperoncino", "^chili", "*chilischote", "^kreuzkümmel", "kümmel", "^kurkuma", "safran", "harissa", "*gewürzmischung", "pulver", "*schote", "^muskat", "mmuskatnuss", "^estragon", "*blätter", "*bläter", "muskat", "muskatnuss", "paprika", "*paprika", "paprikapulver", "chili", "*chili", "chilipulver", "chiliflocken", "kreuzkümmel", "kurkuma", "zimt", "zimtpulver", "^lorbeer", "nelken", "gewürznelken", "oregano", "thymian", "rosmarin", "basilikum", "petersilie", "peterli", "schnittlauch", "koriander", "dill", "estragon", "kerbel", "salbei", "*minze", "minze", "kräuter", "*kräuter", "bärlauch", "bohnenkraut", "knoblauchpulver", "meerrettich", "*samen", "*körner", "zatar", "tabasco", "wasabi", "backpulver", "hefe", "vanille", "*paste", "^koriander", "^zweig", "kapuzinerblüten", "pfefferkörner", "provenzalische", "^salbei", "^thymian", "^rosmarin", "^basilikum", "kaffee", "*tee", "tee", "gewürz", "*gewürz"], v: [0, 0, 0, 0], spice: 1 },
  ];
  const UNIT_G = { g: 1, gr: 1, kg: 1000, mg: 0.001 };
  const UNIT_ML = { ml: 1, cl: 10, dl: 100, l: 1000, liter: 1000 };
  const nutriTokens = s => String(s || "").toLowerCase().split(/[^a-zäöüàâçéèêëïîôûß]+/).filter(Boolean);
  function nutriMatch(tokens, joined, key) {
    if (key.includes(" ")) return joined.includes(key);
    if (key[0] === "*") { const k = key.slice(1); return tokens.some(t => t.endsWith(k)); }
    if (key[0] === "^") { const k = key.slice(1); return tokens.some(t => t.startsWith(k)); }
    return tokens.some(t => t === key || (t.startsWith(key) && /^(n|e|en|s|es|li)$/.test(t.slice(key.length))));
  }
  const nutriCache = new Map();
  function nutrientOf(rawName) {
    // was nach «in/mit/aus/vom …» steht, ist nicht die Zutat («Getrocknete Tomaten in Öl», «Hackfleisch vom Rind»)
    const full = String(rawName || "").toLowerCase();
    const name = full.replace(/\s+(in|im|am|an|mit|aus|zum|zur|ohne|für|nach|vom|von)\s+.*$/, "");
    if (nutriCache.has(full)) return nutriCache.get(full);
    // Bindestrich-Wörter zählen mit dem Grundwort hinten: «Raclette-Kartoffeln» = Kartoffeln, «Chili-Öl» = Öl
    const find = s => { const tokens = nutriTokens(s.replace(/[a-zäöüéèàç]+-(?=[a-zäöüéèàç])/g, "")), joined = tokens.join(" "); return NUTRIENTS.find(e => e.k.some(key => nutriMatch(tokens, joined, key))) || null; };
    const tokens = nutriTokens(full);
    let hit = find(name) || (name !== full ? find(full) : null); // «Schenkel vom Poulet»: dann eben ganzer Name
    // «Vegi-Hack», «Vegi-Nuggets», «planted Chicken»: Fleischersatz = kein Fleisch, Werte wie Fleischersatz
    if (hit && hit.meat && tokens.some(t => /^(vegi|vegan|vegane|veganer|planted|plant|pflanzlich)$/.test(t))) hit = { ...hit, meat: 0, v: [180, 18, 9, 6] };
    nutriCache.set(full, hit);
    return hit;
  }
  // Gramm für eine Zutat (ganze Menge im Rezept). null = Gewicht unbekannt (zählt gegen die Sicherheit)
  function gramsOf(ing, entry) {
    const u = String(ing.unit || "").trim().toLowerCase().replace(/\.$/, "");
    const raw = parseFloat(String(ing.amount ?? "").replace(",", "."));
    const amt = Number.isFinite(raw) ? raw : 1;
    const e = entry || {};
    if (UNIT_G[u]) return amt * UNIT_G[u];
    const d = e.d || 1;
    if (UNIT_ML[u]) return amt * UNIT_ML[u] * d;
    if (u === "el") return amt * (e.d ? 15 * e.d : 10);
    if (u === "tl") return amt * (e.d ? 5 * e.d : 3);
    if (/^(prise|prisen|msp|messerspitze|tropfen|spritzer)$/.test(u)) return 0.3 * amt;
    if (/^(stk|stück|st)$/.test(u)) {
      const each = String(ing.name || "").match(/à\s*(?:ca\.?\s*)?(\d+)\s*g/i); // «Lachsfilet à 180 g»
      if (!each && amt > 40) return amt; // «500 Stk Bundrüebli» = Tippfehler für Gramm
      return amt * (each ? +each[1] : e.pc || (e.spice ? 1 : entry ? 100 : null));
    }
    if (u === "") return e.fat ? 10 : 0; // ohne Einheit = «nach Belieben»: nur Fett zählt (1 EL)
    if (u === "bund") return amt * (e.bund || 25);
    if (/^(dose|dosen|büchse)$/.test(u)) return amt * (e.can || 400);
    if (/^(glas|gläser)$/.test(u)) return amt * (e.can || 250);
    if (/^(pck|packung|päckli|beutel|becher)$/.test(u)) return amt * (e.can || (u === "becher" ? 180 : 250));
    if (/^(tranche|tranchen|scheibe|scheiben)$/.test(u)) return amt * (e.slice || 25);
    if (/^(zehe|zehen)$/.test(u)) return amt * 5;
    if (/^(zweig|zweige|zweiglein|stängel|blatt|blätter)$/.test(u)) return amt * 1;
    if (u === "handvoll") return amt * 30;
    if (u === "cm") return amt * 8;
    if (u === "kopf") return amt * 500;
    if (u === "rolle") return amt * (e.can || 250);
    if (u === "stange" || u === "stangen") return amt * 200;
    if (u === "tube") return amt * (e.can || 70);
    if (u === "flasche") return amt * (e.can || 150);
    if (u === "portion" || u === "portionen") return amt * 150;
    return entry ? amt * (e.pc || 100) : null;
  }

  // Zutaten → Summe pro Portion; ohneFleisch = Vegi am Fleisch-Tisch (isst das Fleisch nicht)
  function sumIngredients(ings, servings, withoutMeat) {
    const tot = [0, 0, 0, 0];
    let known = 0, all = 0;
    for (const ing of ings || []) {
      if (!ing || !ing.name) continue;
      const { name, skip } = cleanIngredient(ing.name);
      if (skip) continue;
      const entry = nutrientOf(name) || nutrientOf(String(ing.name).split(/\s+oder\s+|\s*\/\s*/)[0]);
      const g = gramsOf(ing, entry);
      if (g == null) { all += 100; continue; } // unbekannt, ca. 100 g
      all += g;
      if (!entry) continue;
      known += g;
      if (withoutMeat && entry.meat) continue;
      entry.v.forEach((x, i) => { tot[i] += x * g / 100; });
    }
    const s = Math.max(1, +servings || DEFAULT_SERVINGS);
    return { v: tot.map(x => x / s), cover: all ? known / all : 0, grams: all / s };
  }

  const ADDON_MEAT = [200, 20, 13, 0], ADDON_CHEESE = [320, 22, 25, 2], ADDON_TOFU = [140, 14, 8, 2], SALAD = [18, 2, 0.3, 1.5];
  // Angaben einer Rezeptseite säubern (schema.org NutritionInformation: «520 kcal», «32 g» …) → pro Portion oder null
  function cleanNutrition(n) {
    if (!n || typeof n !== "object") return null;
    const num = x => { const m = String(x ?? "").replace(",", ".").match(/\d+(\.\d+)?/); return m ? +m[0] : null; };
    let kcal = num(n.kcal ?? n.calories);
    if (kcal != null && /kj/i.test(String(n.calories || "")) && !/kcal/i.test(String(n.calories || ""))) kcal = kcal / 4.184;
    const out = { kcal, protein: num(n.protein ?? n.proteinContent), fat: num(n.fat ?? n.fatContent), carbs: num(n.carbs ?? n.carbohydrateContent) };
    if (!(out.kcal > 30 && out.kcal < 3000)) return null; // ohne plausible Kalorien nichts übernehmen
    for (const k of Object.keys(out)) out[k] = out[k] == null || !(out[k] >= 0 && out[k] < 3000) ? null : Math.round(out[k]);
    return { ...out, src: "seite" };
  }

  // Nährwerte pro Person für ein Rezept / einen Plan-Tag. diet = Ernährung der Person («fleisch», «vegi», «vegan»);
  // ohne diet = nur die Rezeptportion. -> { kcal, protein, fat, carbs, src: "seite"|"schätzung", cover } oder null
  function nutritionFor(r, diet) {
    if (!r || r.is_leftovers || r.empty) return null;
    const servings = r.servings || DEFAULT_SERVINGS;
    const site = cleanNutrition(r.nutrition);
    const noMeat = !!diet && diet !== "fleisch" && r.diet === "fleisch";
    let base, cover, src;
    if (site && !noMeat) { base = [site.kcal, site.protein || 0, site.fat || 0, site.carbs || 0]; cover = 1; src = "seite"; }
    else {
      const s = sumIngredients(r.ingredients, servings, noMeat);
      if (s.cover < 0.7 || s.grams < 40) return null; // zu wenig bekannt – lieber nichts als Unsinn
      base = s.v; cover = s.cover; src = "schätzung";
    }
    const add = (v, g) => { base = base.map((x, i) => x + v[i] * g / 100); };
    const meatSwap = r.meat_swap && r.meat_swap.name ? nutrientOf(cleanIngredient(r.meat_swap.name).name) : null;
    if (diet === "fleisch" && r.diet !== "fleisch" && meatSwap) add(meatSwap.v, gramsOf(r.meat_swap, meatSwap) || 0);
    else if (diet === "fleisch" && r.diet !== "fleisch" && !r.no_addons && !r.meat_swap) add(ADDON_MEAT, 150);
    if (diet && diet !== "fleisch") {
      const swap = r.vegi_swap;
      if (swap && swap.name) {
        const e = nutrientOf(cleanIngredient(swap.name).name);
        if (e) add(e.v, gramsOf(swap, e) || 0);
      } else if (!r.no_addons) diet === "vegan" ? add(ADDON_TOFU, 150) : add(ADDON_CHEESE, 100);
    }
    if (diet && !r.no_salad) add(SALAD, 50);
    const [kcal, protein, fat, carbs] = base.map(x => Math.round(x));
    return { kcal: Math.round(kcal / 10) * 10, protein, fat, carbs, src, cover: Math.round(cover * 100) / 100 };
  }

  // Worauf jemand achtet (pro Mitbewohner in den WG-Einstellungen, member.goal) und was das Menü dafür ist
  // Ernährung und Ziel getrennt wählbar (Joshua 23.11.: Knöpfe statt einer langen Auswahl): member.diet = eins von
  // Fleisch/Vegi/Vegan, member.goal = keins, eins oder beide von «protein» (proteinreich) und «kcal» (leicht), mit Leerzeichen getrennt.
  const GOAL_WORD = { protein: "proteinreich", kcal: "leicht" };
  const goalsOf = m => String((m && m.goal) || "").split(/[\s,:+]+/).filter(g => GOAL_WORD[g]);
  // Ziel an- oder abschalten; ohne Ziel fällt member.goal ganz weg
  function toggleGoal(m, g, on) {
    if (!GOAL_WORD[g]) return m;
    const set = new Set(goalsOf(m));
    if (on === undefined ? !set.has(g) : on) set.add(g); else set.delete(g);
    const goal = Object.keys(GOAL_WORD).filter(k => set.has(k)).join(" ");
    if (goal) m.goal = goal; else delete m.goal;
    return m;
  }
  // Grenzen pro Person und Znacht, mit Extra-Fleisch/-Käse und Salat gerechnet – darum eher hoch. Katalog 19.11.:
  // Vegi ⅖ proteinreich, ¼ leicht; Fleisch-Esser bekommen an Vegi-Tagen 150 g Fleisch dazu, darum meist proteinreich.
  const PROTEIN_RICH = 40, PROTEIN_LOW = 25, KCAL_LIGHT = 650, KCAL_RICH = 1000;
  function nutritionTag(n, goal) {
    if (!n) return "";
    const goals = goalsOf({ goal });
    return [goals.includes("protein") ? (n.protein >= PROTEIN_RICH ? "proteinreich" : n.protein < PROTEIN_LOW ? "wenig Protein" : "") : "",
      goals.includes("kcal") ? (n.kcal <= KCAL_LIGHT ? "leicht" : n.kcal >= KCAL_RICH ? "reichhaltig" : "") : ""].filter(Boolean).join(" · ");
  }

  // ---------------------------------------------------------------------------
  // Rezeptwahl und Wochenwahl: was passt zu wem, was hat Saison, wer hat was gewählt, welches Gericht an welchem Tag
  // ---------------------------------------------------------------------------
  // Strengste Ernährung der Esser: ein Vegi am Tisch = vegi für alle
  function effectiveDiet(eaterIds, members) {
    const diets = (eaterIds || []).map(id => (members.find(m => m.id === id) || {}).diet);
    if (diets.includes("vegan")) return "vegan";
    if (diets.includes("vegi")) return "vegi";
    return "fleisch";
  }
  function fitsDiet(recipe, diet) {
    if (diet === "vegan") return recipe.diet === "vegan";
    if (diet === "vegi") return recipe.diet === "vegi" || recipe.diet === "vegan";
    return true;
  }
  const inSeason = (recipe, month) => !recipe.season_months || recipe.season_months.includes(month);
  const dietGroup = r => (r.diet === "fleisch" ? "fleisch" : "vegi");
  // Zufälliges Gericht: zuerst Saison und noch nicht gebraucht, dann noch nicht gebraucht, dann irgendeines
  function pickRecipe(all, diet, excludeIds, month) {
    const fitting = all.filter(r => fitsDiet(r, diet));
    const pool = fitting.length ? fitting : all;
    const tiers = [
      pool.filter(r => inSeason(r, month) && !excludeIds.includes(r.id)),
      pool.filter(r => !excludeIds.includes(r.id)),
      pool
    ];
    const tier = tiers.find(t => t.length > 0) || [];
    return tier[Math.floor(Math.random() * tier.length)];
  }
  // Ein Gericht für die Wochenwahl: Saison + Gruppe (vegi/fleisch), sonst Saison, sonst Gruppe, sonst irgendeines
  // «Rezept suchen auf …» – wie die Suchmaschine im Browser, pro Handy umschaltbar (Standard Swissmilk).
  // Auf den Rezeptseiten ohne das Wort «Rezept» suchen (dort ist alles ein Rezept), bei Google mit.
  const SEARCH_SITES = {
    swissmilk: { name: "Swissmilk", url: q => `https://www.swissmilk.ch/de/suche/?query=${encodeURIComponent(q)}` },
    fooby: { name: "Fooby", url: q => `https://fooby.ch/de/suche.html?query=${encodeURIComponent(q)}` },
    google: { name: "Google", url: q => `https://www.google.com/search?q=${encodeURIComponent(q + " Rezept")}` },
    // Weitere Quellen (Joshua 18.11.): Suche über Google mit «site:», damit keine Such-Adresse der Seite erraten werden muss
    bettybossi: { name: "Betty Bossi", url: q => siteSearch("bettybossi.ch", q) },
    migusto: { name: "Migusto", url: q => siteSearch("migusto.migros.ch", q) },
    gemuese: { name: "gemuese.ch", url: q => siteSearch("gemuese.ch/rezepte", q) },
    kartoffel: { name: "kartoffel.ch", url: q => siteSearch("kartoffel.ch", q) },
    schweizerfleisch: { name: "Schweizer Fleisch", url: q => siteSearch("schweizerfleisch.ch/rezepte", q) },
    joelundmuriel: { name: "Joël & Muriel", url: q => siteSearch("joelundmuriel.ch/blogs/rezepte", q) }
  };
  // EINE Suchregel für alle Rezept-Suchfelder (Menü-Blatt, Katalog, Alle Rezepte; Joshua 18.11.): jedes Wort muss in Titel,
  // Zutaten oder Zusatztext vorkommen (Reihenfolge egal), ohne Gross/Klein und Akzente (ü = u, é = e)
  const foldText = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  function recipeMatches(r, query, extra = "") {
    const words = foldText(query).split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    const hay = foldText([r.title, ...(r.ingredients || []).map(i => i.name || i), extra].join(" "));
    return words.every(w => hay.includes(w));
  }
  function siteSearch(site, q) { return `https://www.google.com/search?q=${encodeURIComponent(`site:${site} ${q}`.trim())}`; }
  // «Im Web suchen» unter jedem Rezept-Suchfeld: Lieblingsseite zuerst, dann Google, dann die eigenen Rezept-Webseiten der WG
  function webSearchLinks(query, favKey, mySites = []) {
    const q = String(query || "").replace(/\brezepte?\b/gi, " ").replace(/\s+/g, " ").trim();
    if (!q) return [];
    const fav = searchSite(favKey), out = [{ name: SEARCH_SITES[fav].name, url: SEARCH_SITES[fav].url(q), fav: true }];
    if (fav !== "google") out.push({ name: "Google", url: SEARCH_SITES.google.url(q) });
    for (const x of mySites || []) {
      let host = "";
      try { host = new URL(x.url).hostname.replace(/^www\./, ""); } catch (e) { continue; }
      if (host && !out.some(o => o.name === x.name)) out.push({ name: x.name, url: siteSearch(host, q) });
    }
    return out;
  }
  const searchSite = key => SEARCH_SITES[key] ? key : "swissmilk";
  function searchHref(key, query) {
    const q = String(query || "").replace(/\brezepte?\b/gi, " ").replace(/\s+/g, " ").trim();
    return SEARCH_SITES[searchSite(key)].url(q);
  }
  // Gleiches Gericht = gleicher Titel (ohne Gross/Klein, Satzzeichen) oder gleicher Rezept-Link,
  // z.B. ein eigenes Rezept, das es im Katalog schon gibt
  const dishKey = r => String((r && r.title) || "").toLowerCase().replace(/[^a-z0-9äöüéèàç]+/g, " ").trim();
  // Gleicher Link = gleiches Rezept (Joshua 18.11.). Link vereinheitlicht: ohne Protokoll, «www.», «#…», Tracking-Zusätze
  // (utm_*, fbclid, gclid, …) und Schrägstrich am Ende; Gross/Klein nur im Hostnamen egal.
  function canonicalUrl(u) {
    const raw = String(u || "").trim();
    if (!raw) return "";
    try {
      const x = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : "https://" + raw);
      const params = [...x.searchParams].filter(([k]) => !/^(utm_.*|fbclid|gclid|mc_[a-z]+|igshid|ref|share|si|s|_ga)$/i.test(k));
      const q = params.length ? "?" + params.map(([k, v]) => `${k}=${v}`).join("&") : "";
      return x.hostname.toLowerCase().replace(/^www\./, "") + x.pathname.replace(/\/+$/, "") + q;
    } catch (e) { return raw.toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[#?].*$/, "").replace(/\/+$/, ""); }
  }
  const sameLink = (a, b) => !!a && !!b && canonicalUrl(a) === canonicalUrl(b);
  // Varianten desselben Grundrezepts (Hörnli & Ghacktes mit Lauch / mit Rüebli) gelten als dasselbe Gericht
  const sameDish = (a, b) => String(a.id) === String(b.id) || (!!dishKey(a) && dishKey(a) === dishKey(b)) || sameLink(a.source_url, b.source_url) || (!!a.base_id && a.base_id === b.base_id);

  // ---------------------------------------------------------------------------
  // Einfach & saisonal (Joshua 25.11., plan.md Schritt 0): Grundrezepte × Saisongemüse, aktive Zeit
  // ---------------------------------------------------------------------------
  const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  // Monate einer Variante: «months» von Hand, sonst alle Gemüse aus «season» (season_items) zugleich in Saison
  function baseMonths(variant, seasonItems) {
    if (Array.isArray(variant.months)) return variant.months.slice().sort((a, b) => a - b);
    const sets = (variant.season || []).map(id => {
      const s = (seasonItems || []).find(x => x.id === id);
      return s ? [...(s.field_months || []), ...(s.storage_months || [])] : [];
    });
    return sets.length ? ALL_MONTHS.filter(m => sets.every(set => set.includes(m))) : ALL_MONTHS.slice();
  }
  // Rezepte bleiben Rezepte (Joshua 25.11.): EIN Rezept pro Grundrezept (Id «b-<grundrezept>», Titel = «name»), das Gemüse
  // vom Monat ist ein Add-on «Saison» (recipe.addons.season). Im Plan steht das Rezept mit dem gewählten Gemüse (withSeason).
  const BASES = new Map(); // Grundrezept-Id → { b, opts } (Vorlagen mit {v}/VEG; bleiben hier, nicht in jedem Plan-Tag)
  const seasonOf = (recipe, opts, month) => (month ? opts.filter(o => o.months.includes(month)) : opts);
  // Gemüse zur Wahl in diesem Monat (ohne Monat: alle)
  function seasonChoices(recipe, month) {
    const base = recipe && BASES.get(recipe.base_id);
    return base ? seasonOf(recipe, base.opts, month).map(o => ({ key: o.key, label: o.label })) : [];
  }
  // Rezept mit dem Gemüse «key» (sonst das erste, das im Monat Saison hat, sonst das erste überhaupt).
  // Mehrere Gemüse zugleich (Joshua 27.11.: «Rüebli einfach noch drauf tun», nicht entweder-oder): key = «lauch+ruebli»;
  // dann je etwas weniger pro Gemüse (zusammen 1½-mal so viel Gemüse wie mit einem), Titel «… mit Lauch & Rüebli».
  function withSeason(recipe, key, month) {
    const base = recipe && BASES.get(recipe.base_id);
    if (!base) return recipe;
    const { b, opts } = base;
    const picked = [...new Set(String(key || "").split("+"))].map(k => opts.find(o => o.key === k)).filter(Boolean);
    const vs = picked.length ? picked : [seasonOf(recipe, opts, month)[0] || opts[0]];
    const label = vs.length > 1 ? vs.slice(0, -1).map(v => v.label).join(", ") + " & " + vs[vs.length - 1].label : vs[0].label;
    const f = vs.length > 1 ? 1.5 / vs.length : 1;
    const scaled = x => { const a = parseFloat(x.amount); return f === 1 || !Number.isFinite(a) ? { ...x } : { ...x, amount: String(Math.round(a * f * 100) / 100) }; };
    const fill = t => String(t || "").replace(/\{v\}/g, label);
    const { addons, ...rest } = recipe;
    return {
      ...rest, title: fill(b.title), diet: vs[0].diet || b.diet, season_key: vs.map(v => v.key).join("+"), season_label: label,
      ingredients: (b.ingredients || []).flatMap(i => (i === "VEG" ? vs.flatMap(v => v.items).map(scaled) : [{ ...i }])),
      instructions: fill(b.instructions)
    };
  }
  // Gemüse an/aus (mehrere möglich, mindestens eins): «lauch» + «ruebli» → «lauch+ruebli»; letztes bleibt
  function toggleSeasonKey(cur, key) {
    const set = String(cur || "").split("+").filter(Boolean);
    const next = set.includes(key) ? set.filter(k => k !== key) : [...set, key];
    return (next.length ? next : set).join("+");
  }
  // alte Ids aus Schritt 0 («b-hoernli-lauch», noch in Wochenwahl/Plan): → { id: "b-hoernli", key: "lauch" }
  function legacyBaseId(id) {
    const m = /^b-([a-z]+)-(.+)$/.exec(String(id || ""));
    return m && BASES.has(m[1]) ? { id: `b-${m[1]}`, key: m[2] } : null;
  }
  // Grundrezepte → ein gewöhnliches Rezept pro Grundrezept (Saison = alle Monate, in denen ein Gemüse passt),
  // Zutaten mit dem Gemüse von «month»; Plan, Einkauf und Wochenwahl nehmen es unverändert
  function expandBases(bases, seasonItems, month) {
    return (bases || []).filter(b => (b.variants || []).length).map(b => {
      const opts = b.variants.map(v => ({ ...v, months: baseMonths(v, seasonItems) }));
      BASES.set(b.id, { b, opts });
      const skel = {
        id: `b-${b.id}`, base_id: b.id, category: "einfach", servings: b.servings || DEFAULT_SERVINGS,
        prep_time_min: b.total_min || b.active_min, active_min: b.active_min, simple: true,
        season_months: ALL_MONTHS.filter(m => opts.some(o => o.months.includes(m))), primary_vegetables: []
      };
      if (b.vegi_swap) skel.vegi_swap = { ...b.vegi_swap };
      if (b.meat_swap) skel.meat_swap = { ...b.meat_swap };
      if (b.no_addons) skel.no_addons = true;
      if (b.no_salad) skel.no_salad = true;
      const r = withSeason(skel, null, month);
      return { ...r, title: b.name || r.title, addons: { season: opts.map(o => ({ key: o.key, label: o.label, months: o.months })) } };
    });
  }
  const COUNT_SKIP = /^(salz|pfeffer|öl|olivenöl|rapsöl|wasser|leitungswasser)\b/i;
  const ingredientCount = r => (r.ingredients || []).filter(i => !COUNT_SKIP.test(String((i && i.name) || i).trim())).length;
  // aktive Zeit (Rüsten, Kochen am Herd); ohne Angabe gilt die ganze Zeit (prep_time_min = total, so liefern es die Rezeptseiten)
  const activeMin = r => (Number(r.active_min) > 0 ? Number(r.active_min) : Number(r.prep_time_min) || 30);
  const totalMin = r => Math.max(activeMin(r), Number(r.prep_time_min) || 0);
  // einfach = Grundrezept oder höchstens 8 Zutaten und höchstens 30 Min. aktiv (Ofen-/Kochzeit daneben zählt nicht); Schnelles hat seinen eigenen Platz
  const isSimple = r => !!r && !r.quick && !r.is_leftovers && (r.simple === true || (activeMin(r) <= 30 && ingredientCount(r) <= 8));
  // Aufwändige zeigen ihre aktive Zeit statt eines Worts (Joshua 25.11.: «> 1 h», «> 1,5 h», «> 2 h»)
  const timeBadge = r => { const a = activeMin(r); return a > 120 ? "> 2 h" : a > 90 ? "> 1,5 h" : a > 60 ? "> 1 h" : ""; };
  const minText = m => `${m} Min.`;
  // «15 Min. aktiv · 55 Min. total» – nur eine Zahl, wenn beides gleich ist
  const timeText = r => { const a = activeMin(r), t = totalMin(r); return t > a ? `${minText(a)} aktiv · ${minText(t)} total` : minText(a); };
  // Rezeptliste ohne Doppelte: gleicher Link = ein Rezept; eigene Rezepte (is_custom) gehen vor (evtl. angepasst);
  // eigene ohne Link mit gleichem Titel = ein Rezept (das zuletzt gespeicherte). Reihenfolge bleibt.
  function uniqueRecipes(list) {
    const isCustom = r => r.is_custom || String(r.id).startsWith("custom-");
    const winner = new Map(); // Schlüssel -> Rezept
    const keyOf = r => (r.source_url ? "u:" + canonicalUrl(r.source_url) : isCustom(r) && dishKey(r) ? "t:" + dishKey(r) : "id:" + r.id);
    for (const r of list) {
      const k = keyOf(r), w = winner.get(k);
      if (!w || (isCustom(r) && !isCustom(w)) || (isCustom(r) && isCustom(w) && String(r.id) > String(w.id))) winner.set(k, r);
    }
    const keep = new Set(winner.values());
    return list.filter(r => keep.has(r));
  }
  // pred (z.B. isSimple): nur passende Rezepte und nur solche mit Saison – sonst null, dann greift der normale Weg
  function backupRecipe(all, group, excludeIds, quick, month, pred) {
    const taken = all.filter(r => excludeIds.includes(String(r.id)));
    const free = all.filter(r => !excludeIds.includes(String(r.id)) && !taken.some(t => sameDish(t, r)) && !!r.quick === !!quick && (!pred || pred(r)));
    const tiers = [
      free.filter(r => inSeason(r, month) && dietGroup(r) === group),
      free.filter(r => inSeason(r, month)),
      ...(pred ? [] : [free.filter(r => dietGroup(r) === group), free])
    ];
    const tier = tiers.find(t => t.length) || [];
    return tier[Math.floor(Math.random() * tier.length)];
  }
  // Die Gerichte der Wochenwahl: abwechselnd vegi / Fleisch, die letzten «quickSlots» sind Schnelles & Reste, nie doppelt;
  // die ersten «minSimple» sind einfach (Joshua 25.11.: mindestens 5 von 14)
  function pickCandidates(all, month, gridSize, quickSlots, minSimple = 0) {
    const ids = [];
    for (let i = 0; i < gridSize; i++) {
      const quick = i >= gridSize - quickSlots;
      const group = i % 2 === 0 ? "vegi" : "fleisch";
      const simple = !quick && i < minSimple ? backupRecipe(all, group, ids, false, month, isSimple) : null;
      const r = simple || backupRecipe(all, group, ids, quick, month) || backupRecipe(all, group, ids, !quick, month);
      if (!r) break;
      ids.push(String(r.id));
    }
    return ids;
  }
  // Gespeicherte Wochenwahl reparieren: unbekannte und doppelte Gerichte weg (auch alte Listen vom WG-Server,
  // die noch aus der Zeit vor dem Mischen-Fix stammen), dann wieder auf gridSize auffüllen
  function cleanCandidates(all, ids, month, gridSize, quickSlots, minSimple = 0) {
    const out = [];
    (ids || []).forEach(id => {
      const r = all.find(x => String(x.id) === String(id));
      if (r && !out.some(o => sameDish(all.find(x => String(x.id) === o), r))) out.push(String(r.id));
    });
    const quickCount = () => out.filter(id => all.find(x => String(x.id) === id).quick).length;
    while (out.length < gridSize) {
      const quick = quickCount() < quickSlots;
      const vegi = out.filter(id => dietGroup(all.find(x => String(x.id) === id)) === "vegi").length;
      const group = vegi * 2 < out.length ? "vegi" : "fleisch";
      const needSimple = !quick && out.filter(id => isSimple(all.find(x => String(x.id) === id))).length < minSimple;
      const simple = needSimple ? backupRecipe(all, group, out, false, month, isSimple) : null;
      const r = simple || backupRecipe(all, group, out, quick, month) || backupRecipe(all, group, out, !quick, month);
      if (!r) break;
      out.push(String(r.id));
    }
    return out;
  }
  // votes = { mitbewohnerId: { likes: [rezeptId], days: { rezeptId: tagIdx } } }
  const votersOf = (members, votes, recipeId) => members.filter(m => ((votes[m.id] || {}).likes || []).includes(recipeId));
  // Rangliste: meiste Stimmen zuerst, bei Gleichstand die Reihenfolge im Raster
  function ranking(candidates, members, votes) {
    return candidates
      .map((id, order) => ({ id, order, voters: votersOf(members, votes, id) }))
      .sort((a, b) => b.voters.length - a.voters.length || a.order - b.order);
  }
  // Gerichte auf Tage verteilen: 2 Punkte pro Fan, der an dem Tag isst, 3 Punkte für den Wunschtag -> rezeptId: tagIdx
  function assignDays(recipeIds, plan, members, votes) {
    const score = (id, day) => votersOf(members, votes, id).reduce((s, m) => {
      const v = votes[m.id];
      return s + (plan[day].eaters.includes(m.id) ? 2 : 0) + (v.days[id] === day ? 3 : 0);
    }, 0);
    const pairs = [];
    recipeIds.forEach(id => plan.forEach((_, day) => pairs.push({ id, day, s: score(id, day) })));
    pairs.sort((a, b) => b.s - a.s || a.day - b.day);
    const result = {};
    const usedDays = new Set();
    pairs.forEach(p => {
      if (result[p.id] === undefined && !usedDays.has(p.day)) {
        result[p.id] = p.day;
        usedDays.add(p.day);
      }
    });
    return result;
  }

  // Tage im WG-Ranking von Hand umstellen (Joshua 19.11., docs/design/wahl-tage-entwurf.html):
  // picked = { rezeptId: tag } aus diesem Öffnen; was noch passt, bleibt, der Rest bekommt den Vorschlag oder den nächsten freien Tag.
  function rankDays(recipeIds, proposed, picked, days = 7) {
    const out = {}, used = new Set();
    recipeIds.forEach(id => { const d = picked && picked[id]; if (d != null && !used.has(d)) { out[id] = d; used.add(d); } });
    recipeIds.forEach(id => {
      if (out[id] != null) return;
      let d = proposed[id];
      if (d == null || used.has(d)) d = Array.from({ length: days }, (_, k) => k).find(k => !used.has(k));
      if (d == null) return;
      out[id] = d; used.add(d);
    });
    return out;
  }
  // Gericht auf einen Tag legen; liegt dort schon eines, tauschen die zwei
  function moveDay(map, id, day) {
    const out = { ...map };
    const other = Object.keys(out).find(k => k !== id && out[k] === day);
    if (other != null) out[other] = out[id];
    out[id] = day;
    return out;
  }
  // Warum dieser Tag? «wish» = Wunschtag von jemandem, «home» = ein Fan isst an dem Tag, sonst ""
  function dayReason(id, day, plan, members, votes) {
    const fans = votersOf(members, votes, id);
    if (fans.some(m => ((votes[m.id] || {}).days || {})[id] === day)) return "wish";
    if (plan[day] && fans.some(m => (plan[day].eaters || []).includes(m.id))) return "home";
    return "";
  }
  // Platz 8 und weiter mit mindestens einer Stimme kommen in die Wochenwahl der nächsten Woche (Joshua 19.11.)
  function carryOver(prevVote, members, planSize = 7) {
    if (!prevVote || !Array.isArray(prevVote.candidates)) return [];
    return ranking(prevVote.candidates, members, prevVote.votes || {}).slice(planSize).filter(x => x.voters.length > 0).map(x => x.id);
  }

  // ---------------------------------------------------------------------------
  // Grundvorrat mit Mengen (Variante C, docs/design/grundvorrat-varianten.html)
  // Ein Artikel im Vorrat-Dokument /vorrat: { id, name, keywords, in_stock, sent,           <- altes Format (weiter gültig)
  //   qty, unit: "Znacht"|"Stk", pack, size, since: "2026-11", weekly, empties: ["2026-W46"], booked: { w, n }, prev, checked }
  // Alte Handys kennen nur in_stock (false = leer). Darum gilt: in_stock === false -> leer (0), egal was qty sagt;
  // in_stock true, aber qty 0 (altes Handy hat «wieder da» gemeldet) -> eine volle Packung. Neue Handys halten
  // in_stock immer passend zu qty (in_stock = qty > 0), so verliert keiner etwas.
  // ---------------------------------------------------------------------------
  const KNAPP_MAX = 2;
  const vUnit = st => (st && st.unit === "Stk" ? "Stk" : "Znacht");
  const vPack = st => (st && st.pack > 0 ? Math.round(st.pack) : vUnit(st) === "Stk" ? 2 : 10);
  function vQty(st) {
    if (!st || st.in_stock === false) return 0;
    const q = Number(st.qty);
    return Number.isFinite(q) && q > 0 ? Math.round(q) : vPack(st);
  }
  // Knapp: 2 oder weniger – bei Artikeln mit nur 1–2 Stück pro Packung erst unter einer vollen Packung
  const knappAb = st => Math.min(KNAPP_MAX, Math.max(0, vPack(st) - 1));
  const isKnapp = st => vQty(st) <= knappAb(st);
  // Menge setzen: in_stock passt immer dazu; «leer» merkt sich die Woche (für «geht oft aus»)
  function setQty(st, n, week) {
    const q = Math.max(0, Math.round(Number(n) || 0));
    if (q === 0 && vQty(st) > 0) {
      st.prev = vQty(st);
      if (week) st.empties = [...new Set([...(st.empties || []), week])].sort().slice(-8);
    }
    st.qty = q;
    st.in_stock = q > 0;
    return st;
  }
  // In Bring! gekauft (abgehakt): eine Packung dazu, «im Vorrat seit» neu
  function boughtStaple(st, month) {
    setQty(st, vQty(st) + vPack(st));
    st.since = month;
    st.sent = false;
    return st;
  }
  // Wie viele gekochte Tage der Woche brauchen den Artikel? (offene Tage, Resteessen, niemand zuhause zählen nicht)
  function stapleUse(st, plan) {
    const keys = (st.keywords && st.keywords.length ? st.keywords : [String(st.name).toLowerCase()]).map(k => String(k).toLowerCase());
    return (plan || []).filter(day => day && !day.empty && !day.is_leftovers && portionsFor(day) > 0 &&
      (day.ingredients || []).some(ing => { const n = cleanIngredient(ing.name).name.toLowerCase(); return keys.some(k => hasWord(n, k)); })).length;
  }
  // «Woche gekocht»: abbuchen, was der Plan braucht (pro Woche nur einmal) – und wieder rückgängig
  const isBooked = (staples, week) => staples.some(st => st.booked && st.booked.w === week);
  function bookWeek(staples, plan, week) {
    let count = 0;
    staples.forEach(st => {
      if (st.booked && st.booked.w === week) return;
      const use = stapleUse(st, plan);
      if (!use) return;
      const n = Math.min(use, vQty(st));
      setQty(st, vQty(st) - n, week);
      st.booked = { w: week, n };
      count++;
    });
    return count;
  }
  function unbookWeek(staples, week) {
    let count = 0;
    staples.forEach(st => {
      if (!st.booked || st.booked.w !== week) return;
      const back = vQty(st) + st.booked.n;
      if (vQty(st) === 0 && st.empties) st.empties = st.empties.filter(w => w !== week);
      setQty(st, back);
      delete st.booked;
      count++;
    });
    return count;
  }
  // Wochen zwischen zwei KW-Schlüsseln («2026-W42» -> «2026-W46» = 4)
  function weeksBetween(a, b) {
    const ma = mondayOf(a), mb = mondayOf(b);
    return ma && mb ? Math.round((mb - ma) / (7 * 86400000)) : Infinity;
  }
  // Von der App erkannt: in wie vielen der letzten 4 Wochen leer gemeldet? (ab 3 = Vorschlag «geht oft aus»)
  function emptyWeeks(st, week) {
    return (st.empties || []).filter(w => { const d = weeksBetween(w, week); return d >= 0 && d < 4; }).length;
  }
  const oftLeer = (st, week) => !!st.weekly || emptyWeeks(st, week) >= 3;
  // Monate seit «2025-10» bis «2026-11»
  function monthsSince(ym, nowYm) {
    const a = /^(\d{4})-(\d{2})/.exec(ym || ""), b = /^(\d{4})-(\d{2})/.exec(nowYm || "");
    return a && b ? (+b[1] - +a[1]) * 12 + (+b[2] - +a[2]) : 0;
  }
  const isOld = (st, nowYm) => !!st.since && monthsSince(st.since, nowYm) > 12;
  // Anzeige: «2 × 1 l», «3 Stk», «~6 Znacht», «leer»
  function qtyText(st, n = vQty(st), long = false) {
    if (n === 0) return "leer";
    if (vUnit(st) === "Stk") return st.size ? (long ? `${n} Stück à ${st.size}` : `${n} × ${st.size}`) : `${n} Stk`;
    return long ? `reicht für ~${n} Znacht` : `~${n} Znacht`;
  }
  const packText = st => (vUnit(st) === "Stk" ? qtyText(st, vPack(st)) : `${vPack(st)} Znacht`);
  const qtyLevels = st => [["Leer", 0], ["Fast leer", 1], ["Halb", Math.max(2, Math.ceil(vPack(st) / 2))], ["Voll", vPack(st)]];

  // Hinzufügen: Vorschläge aus dem Bring!-Katalog («Olivenoel» -> Olivenöl, «Rüebli» -> Karotten), höchstens 5
  const normName = s => String(s || "").toLowerCase().replace(/\(.*?\)/g, "").replace(/ae/g, "ä").replace(/oe/g, "ö").replace(/ue/g, "ü").replace(/ß/g, "ss").replace(/[^a-z0-9äöüéèàç]/g, "");
  function lev(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  function bringSuggest(query, limit = 5) {
    const n = normName(query);
    if (!n) return [];
    const out = new Map();
    const syn = bringLookup(String(query).trim());
    if (syn) out.set((root.BRING_CATALOG || {})[syn] || syn, -1);
    for (const name of Object.values(root.BRING_CATALOG || {})) {
      const nn = normName(name);
      let sc = 9;
      if (nn === n) sc = 0; else if (nn.startsWith(n)) sc = 1; else if (nn.includes(n)) sc = 2;
      else if (n.length >= 4 && Math.abs(nn.length - n.length) <= 2 && lev(n, nn) <= (n.length > 7 ? 2 : 1)) sc = 3;
      if (sc < 9 && !(out.has(name) && out.get(name) <= sc)) out.set(name, sc);
    }
    return [...out.entries()].sort((a, b) => a[1] - b[1] || a[0].length - b[0].length).slice(0, limit).map(e => e[0]);
  }

  // ---------------------------------------------------------------------------
  // Wochenplan: Gerichte zwischen zwei Tagen tauschen. Was zum Tag gehört (wer isst, Gäste, Reste-Puffer, Zeit)
  // bleibt am Tag, nur das Gericht wandert.
  // ---------------------------------------------------------------------------
  const DAY_KEYS = ["day", "eaters", "leftover_buffer", "extra_guests", "time", "time_by"];
  function dishOf(day) {
    const out = {};
    Object.keys(day || {}).forEach(k => { if (!DAY_KEYS.includes(k)) out[k] = day[k]; });
    return out;
  }
  function slotOf(day) {
    const out = {};
    DAY_KEYS.forEach(k => { if (day && day[k] !== undefined) out[k] = day[k]; });
    return out;
  }
  function swapDishes(plan, a, b) {
    if (a === b || !plan[a] || !plan[b]) return plan.slice();
    const out = plan.slice();
    out[a] = { ...dishOf(plan[b]), ...slotOf(plan[a]) };
    out[b] = { ...dishOf(plan[a]), ...slotOf(plan[b]) };
    return out;
  }

  // Einkauf nach Gericht: pro Gericht in der Reihenfolge des Plans, was nur dieses Gericht braucht; was mehrere
  // Gerichte brauchen (z.B. Salat, Extra-Fleisch), steht zusammen unter «Für mehrere Gerichte».
  function groupByDish(items, plan) {
    const titles = [];
    (plan || []).forEach(d => { if (d && d.title && !d.empty && !titles.includes(d.title)) titles.push(d.title); });
    const groups = new Map(titles.map(t => [t, []]));
    const several = [], other = [];
    items.forEach(it => {
      const from = [...new Set(it.from || [])];
      if (from.length > 1) several.push(it);
      else if (from.length === 1 && groups.has(from[0])) groups.get(from[0]).push(it);
      else other.push(it);
    });
    const byName = list => list.slice().sort((x, y) => x.name.localeCompare(y.name, "de"));
    const out = [...groups.entries()].filter(([, list]) => list.length).map(([title, list]) => ({ title, items: byName(list) }));
    if (several.length) out.push({ title: "Für mehrere Gerichte", several: true, items: byName(several) });
    if (other.length) out.push({ title: "Sonstiges", items: byName(other) });
    return out;
  }

  // Einkauf nach Kategorie wie in Bring! (Abteilung des Artikels), Abteilungen und Artikel alphabetisch
  function groupByCategory(items) {
    const cats = [...new Set(items.map(it => it.cat || "Sonstiges"))].sort((a, b) => a.localeCompare(b, "de"));
    return cats.map(c => ({ title: c, cat: true, items: items.filter(it => (it.cat || "Sonstiges") === c).sort((x, y) => x.name.localeCompare(y.name, "de")) }));
  }

  // Beliebtheit (pro WG): Stimmen der Wochenwahl, gesammelt pro Woche { "2026-W46": { rezeptId: Anzahl } }
  function popularity(weeks) {
    const out = {};
    Object.values(weeks || {}).forEach(w => Object.entries(w || {}).forEach(([id, n]) => { out[id] = (out[id] || 0) + (+n || 0); }));
    return out;
  }
  const byPopularity = (counts, month) => (a, b) =>
    ((counts[b.id] || 0) - (counts[a.id] || 0)) || (inSeason(b, month) - inSeason(a, month)) || a.title.localeCompare(b.title, "de");


  // «Alle Rezepte»: nach Herkunft (Eigene, Swissmilk, Fooby, Betty Bossi, Migusto, andere Seiten, Klassiker, andere WGs),
  // darin zuerst was jetzt Saison hat, Gerichte ohne Saison in diesem Monat am Schluss der Herkunft; sonst alphabetisch
  const SOURCES = [
    ["eigene", "Eigene Rezepte"], ["swissmilk", "Swissmilk"], ["fooby", "Fooby"], ["bettybossi", "Betty Bossi"], ["migusto", "Migusto"],
    ["gemuese", "gemuese.ch"], ["kartoffel", "kartoffel.ch"], ["schweizerfleisch", "Schweizer Fleisch"], ["joelundmuriel", "Joël & Muriel"] // Joshua 18.11.
  ];
  function recipeSource(r) {
    if (r.shared_from) return { key: "geteilt", label: "Andere WGs" };
    if (r.is_custom || String(r.id).startsWith("custom-")) return { key: "eigene", label: "Eigene Rezepte" };
    let host = "";
    try { host = new URL(r.source_url).hostname.replace(/^www\./, ""); } catch (e) { /* ohne Link */ }
    if (!host) return { key: "klassiker", label: "Klassiker" };
    const known = SOURCES.find(([k]) => host.replace(/[^a-z]/g, "").includes(k));
    return known ? { key: known[0], label: known[1] } : { key: `web:${host}`, label: host };
  }
  function groupBySource(recipes, month) {
    const rank = key => {
      const i = SOURCES.findIndex(([k]) => k === key);
      return i >= 0 ? i : key === "klassiker" ? 90 : key === "geteilt" ? 91 : 50;
    };
    const groups = new Map();
    recipes.forEach(r => {
      const src = recipeSource(r);
      if (!groups.has(src.key)) groups.set(src.key, { ...src, recipes: [] });
      groups.get(src.key).recipes.push(r);
    });
    return [...groups.values()]
      .sort((a, b) => rank(a.key) - rank(b.key) || a.label.localeCompare(b.label, "de"))
      .map(g => ({
        ...g,
        recipes: g.recipes.sort((a, b) => (inSeason(b, month) - inSeason(a, month)) || String(a.title).localeCompare(String(b.title), "de")),
        inSeason: g.recipes.filter(r => inSeason(r, month)).length
      }));
  }
  // Reiter Rezepte «Ordnen» (Joshua 25.11., Entwurf docs/design/review-2511-entwurf.html): Abschnitte je nach Wahl.
  // herkunft = «Einfach» (Grundrezepte mit Saison) zuerst, dann wie «Alle Rezepte»; vegName(x) = Anzeigename eines Gemüses
  const RECIPE_SORTS = [["herkunft", "Herkunft"], ["az", "A–Z"], ["saison", "Saison"], ["schnell", "Schnell"], ["protein", "Protein"], ["gemuese", "Hauptgemüse"]];
  // Feiner filtern (Joshua 25.11.), mit jeder Ordnung kombinierbar: f = { simple, quick, protein, vegi, veg }; diet = «Ich bin»
  const RECIPE_FILTERS = [["simple", "einfach"], ["quick", "≤ 30 Min."], ["protein", "💪 proteinreich"], ["vegi", "🥦 vegi"]];
  const mainVeg = (r, vegName = x => x) => r.season_label || ((r.primary_vegetables || [])[0] ? vegName(r.primary_vegetables[0]) : "");
  function recipeFilter(r, f, diet, vegName = x => x) {
    if (!f) return true;
    if (f.simple && !isSimple(r)) return false;
    if (f.quick && activeMin(r) > 30) return false;
    if (f.vegi && r.diet === "fleisch") return false;
    if (f.veg && mainVeg(r, vegName) !== f.veg) return false;
    if (f.protein && nutritionTag(nutritionFor(r, diet), "protein") !== "proteinreich") return false;
    return true;
  }
  function recipeGroups(recipes, mode, month, vegName = x => x) {
    const byTitle = (a, b) => String(a.title).localeCompare(String(b.title), "de");
    const bucket = (list, keyOf, order) => {
      const m = new Map();
      list.forEach(r => { const k = keyOf(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); });
      return [...m].map(([label, rs]) => ({ key: `${mode}:${label}`, label, recipes: rs })).sort(order);
    };
    if (mode === "az") return [{ key: "az", label: "Alle A–Z", recipes: recipes.slice().sort(byTitle) }];
    if (mode === "protein") {
      const p = new Map(recipes.map(r => [r, (nutritionFor(r) || {}).protein]));
      return [{ key: "protein", label: "Proteinreichste zuerst", recipes: recipes.slice().sort((a, b) => ((p.get(b) ?? -1) - (p.get(a) ?? -1)) || byTitle(a, b)) }];
    }
    if (mode === "saison") {
      const order = ["Jetzt Saison", "Gerade nicht Saison"];
      return bucket(recipes.slice().sort(byTitle), r => order[inSeason(r, month) ? 0 : 1], (a, b) => order.indexOf(a.label) - order.indexOf(b.label));
    }
    if (mode === "schnell") {
      const order = ["≤ 15 Min. aktiv", "≤ 30 Min. aktiv", "≤ 60 Min. aktiv", "länger"];
      const slot = r => { const a = activeMin(r); return order[a <= 15 ? 0 : a <= 30 ? 1 : a <= 60 ? 2 : 3]; };
      return bucket(recipes.slice().sort((a, b) => activeMin(a) - activeMin(b) || byTitle(a, b)), slot, (a, b) => order.indexOf(a.label) - order.indexOf(b.label));
    }
    if (mode === "gemuese") {
      const none = "Ohne Gemüse";
      const veg = r => mainVeg(r, vegName) || none;
      return bucket(recipes.slice().sort(byTitle), veg, (a, b) => (a.label === none) - (b.label === none) || b.recipes.length - a.recipes.length || a.label.localeCompare(b.label, "de"));
    }
    const easy = recipes.filter(r => r.base_id && inSeason(r, month)).sort(byTitle);
    const rest = groupBySource(recipes.filter(r => !easy.includes(r)), month);
    return [...(easy.length ? [{ key: "einfach", label: "Einfach", recipes: easy }] : []), ...rest];
  }

  // ---------------------------------------------------------------------------
  // Hofläden & Märkte (Daten aus OpenStreetMap, static/hoflaeden.js): Öffnungszeiten, Entfernung
  // ---------------------------------------------------------------------------
  // Liest das Übliche aus «opening_hours» (z.B. «Apr-Oct: Mo-Fr 08:00-12:00,14:00-18:30; Sa 08:00-12:00; PH off»).
  // Spätere Regeln ersetzen frühere für ihre Tage (wie bei OSM). Feiertage (PH) werden übergangen.
  // Unbekanntes (sunrise, «by appointment», Wochen-Nummern …) → null: dann zeigt die App den Text roh.
  const OH_DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
  const OH_DE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
  const OH_MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const ohRange = (list, a, b) => { const i = list.indexOf(a), j = list.indexOf(b), out = []; for (let k = i; ; k = (k + 1) % list.length) { out.push(k); if (k === j) break; } return out; };
  function ohSel(txt, list) { // «Mo-Fr,Sa» → Set der Indizes; null wenn unbekannt
    const set = new Set();
    for (const p of txt.split(",")) {
      const m = p.trim().match(/^(\w\w\w?)(?:\s*-\s*(\w\w\w?))?$/);
      if (!m || !list.includes(m[1]) || (m[2] && !list.includes(m[2]))) return null;
      (m[2] ? ohRange(list, m[1], m[2]) : [list.indexOf(m[1])]).forEach(i => set.add(i));
    }
    return set;
  }
  const ohMin = t => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  function parseHours(oh) {
    const s = String(oh || "").trim();
    if (!s) return null;
    if (s === "24/7") return [{ months: null, days: new Set([0, 1, 2, 3, 4, 5, 6]), spans: [[0, 1440]] }];
    const rules = [];
    const DAY = "(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)";
    const parts = s.replace(new RegExp(`(\\d)\\s*,\\s*(?=${DAY}\\b)`, "g"), "$1; ").split(/\s*(?:;|\|\|)\s*/).filter(Boolean);
    const MONS = "Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec";
    for (let part of parts) {
      // Tagesgenauer Zeitraum vorne: «2026 Oct 31-2027 Mar 25 off» (mit Jahr = einmalig, z.B. Winterpause) oder «Mar 28 - Oct 24 Sa …» (jedes Jahr)
      let range = null;
      const dr = part.match(new RegExp(`^(?:(\\d{4})\\s+)?(${MONS})\\s+(\\d{1,2})\\s*-\\s*(?:(\\d{4})\\s+)?(${MONS})\\s+(\\d{1,2})\\s*:?\\s*(.*)$`));
      if (dr) {
        range = { a: { y: dr[1] ? +dr[1] : null, m: OH_MON.indexOf(dr[2]), d: +dr[3] }, b: { y: dr[4] ? +dr[4] : dr[1] ? +dr[1] : null, m: OH_MON.indexOf(dr[5]), d: +dr[6] } };
        if (range.a.y && range.b.y && (range.b.y < range.a.y || (range.b.y === range.a.y && range.b.m < range.a.m))) range.b.y = range.a.y + 1;
        part = dr[7] || "";
        if (!part) return null;
      }
      const m = part.match(/^(?:((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[\w,\s-]*?)\s*:?\s+)?(?:((?:Mo|Tu|We|Th|Fr|Sa|Su|PH)[\w,\s-]*?)\s+)?(off|closed|(?:\d{1,2}:\d\d\s*-\s*\d{1,2}:\d\d\+?(?:\s*,\s*\d{1,2}:\d\d\s*-\s*\d{1,2}:\d\d\+?)*))$/);
      if (!m) return null;
      const months = m[1] ? ohSel(m[1].replace(/\s+/g, ""), OH_MON) : null;
      if (m[1] && !months) return null;
      let dayTxt = m[2] ? m[2].replace(/\s+/g, "") : "";
      if (dayTxt) {
        dayTxt = dayTxt.split(",").filter(d => d !== "PH").join(",");
        if (!dayTxt) continue; // nur Feiertage
      }
      const days = dayTxt ? ohSel(dayTxt, OH_DAYS) : new Set([0, 1, 2, 3, 4, 5, 6]);
      if (!days) return null;
      const spans = /^(off|closed)$/.test(m[3]) ? [] : m[3].split(",").map(t => {
        const [a, b] = t.replace(/\+/g, "").split("-").map(x => ohMin(x.trim()));
        return [a, b > a ? b : 1440];
      });
      rules.push({ months, days, spans, range });
    }
    return rules.length ? rules : null;
  }
  const ohWeekday = date => (date.getDay() + 6) % 7; // Mo = 0
  function ohSpansOn(rules, date) {
    const wd = ohWeekday(date), mon = date.getMonth();
    let spans = [];
    for (const r of rules) if (r.days.has(wd) && (!r.months || r.months.has(mon)) && (!r.range || inRange(r.range, date))) spans = r.spans;
    return spans;
  }
  // Tag im Zeitraum? Mit Jahr: genau; ohne Jahr: jedes Jahr (auch über Neujahr, z.B. Nov 1 - Mar 15)
  function inRange(r, date) {
    const v = (y, m, d) => y * 10000 + m * 100 + d, md = (m, d) => m * 100 + d;
    if (r.a.y) return v(r.a.y, r.a.m, r.a.d) <= v(date.getFullYear(), date.getMonth(), date.getDate()) && v(date.getFullYear(), date.getMonth(), date.getDate()) <= v(r.b.y, r.b.m, r.b.d);
    const x = md(date.getMonth(), date.getDate()), a = md(r.a.m, r.a.d), b = md(r.b.m, r.b.d);
    return a <= b ? a <= x && x <= b : x >= a || x <= b;
  }
  // Nächster Tag mit Öffnungszeiten ab morgen (bis gut ein Jahr voraus), sonst null – für «Saisonpause bis …»
  function nextOpenDay(rules, now) {
    for (let k = 1; k <= 400; k++) { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + k); if (ohSpansOn(rules, d).length) return d; }
    return null;
  }
  const dmy = d => `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
  const ohClock = min => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
  // Jetzt offen? → { open, text } («offen bis 18:30», «öffnet 14:00», «öffnet Sa 8:00», «geschlossen»); null = unbekannt
  function openState(oh, now) {
    const rules = parseHours(oh);
    if (!rules) return null;
    const min = now.getHours() * 60 + now.getMinutes();
    const today = ohSpansOn(rules, now);
    const cur = today.find(([a, b]) => min >= a && min < b);
    if (cur) return { open: true, text: cur[1] >= 1440 ? (cur[0] === 0 ? "immer offen" : "offen bis Mitternacht") : `offen bis ${ohClock(cur[1])}` };
    const later = today.find(([a]) => a > min);
    if (later) return { open: false, text: `öffnet ${ohClock(later[0])}` };
    for (let k = 1; k <= 7; k++) {
      const d = new Date(now); d.setDate(d.getDate() + k);
      const sp = ohSpansOn(rules, d);
      if (sp.length) return { open: false, text: `öffnet ${k === 1 ? "morgen" : OH_DE[ohWeekday(d)]} ${ohClock(sp[0][0])}` };
    }
    const next = nextOpenDay(rules, now);
    if (!next) return { open: false, text: "Saisonpause" };
    const last = new Date(next); last.setDate(next.getDate() - 1);
    return { open: false, text: `Saisonpause bis ${dmy(last)}`, until: last };
  }
  // Öffnungszeiten der Woche (im Monat von «now») kurz auf Deutsch: «Mo–Fr 8:00–18:30 · Sa 8:00–12:00»; unbekannt = Text roh
  // In der Saisonpause: die Zeiten der Woche, in der es wieder losgeht.
  function hoursText(oh, now) {
    const rules = parseHours(oh);
    if (!rules) return String(oh || "").trim();
    const txt = weekText(rules, now);
    if (txt) return txt;
    const next = nextOpenDay(rules, now);
    return (next && weekText(rules, next)) || "Saisonpause";
  }
  function weekText(rules, now) {
    const monday = new Date(now); monday.setDate(now.getDate() - ohWeekday(now));
    const week = OH_DAYS.map((_, i) => { const d = new Date(monday); d.setDate(monday.getDate() + i); return ohSpansOn(rules, d); });
    const key = sp => sp.map(([a, b]) => `${ohClock(a)}–${b >= 1440 ? "24:00" : ohClock(b)}`).join(", ");
    const out = [];
    for (let i = 0; i < 7;) {
      let j = i;
      while (j + 1 < 7 && key(week[j + 1]) === key(week[i])) j++;
      if (week[i].length) out.push(`${i === 0 && j === 6 ? "täglich" : i === j ? OH_DE[i] : `${OH_DE[i]}${j === i + 1 ? "," : "–"}${OH_DE[j]}`} ${key(week[i])}`);
      i = j + 1;
    }
    return out.length ? (key(week[0]) === "0:00–24:00" && out.length === 1 ? "immer offen" : out.join(" · ")) : "";
  }
  // Entfernung in km (Luftlinie)
  function distKm(a, b) {
    const R = 6371, rad = x => x * Math.PI / 180;
    const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  // ---- Hofläden & Märkte: Woche nach Tagen, nächster Ort, Lieblinge, Spezialmärkte ----
  const farmKey = it => `${it.n}@${it.lat},${it.lon}`;
  const dayStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => { const x = dayStart(d); x.setDate(x.getDate() + n); return x; };
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  // Orte mit bekannten Zeiten, nach Entfernung; Hofautomaten bleiben aussen vor (immer offen)
  function farmPlaces(items, ref, now) {
    return items.filter(it => it.k !== "automat").map(it => ({ ...it, key: farmKey(it), km: distKm(ref, it), state: openState(it.oh, now) }))
      .sort((a, b) => a.km - b.km);
  }
  // Nach Art (Joshua 17.11.): Wochenmärkte, Hofläden, Bio-Läden, Hofautomaten – je Abschnitt nach Entfernung, im Umkreis maxKm.
  // Lieblinge stehen immer drin, auch weiter weg. Orte ohne Zeiten stehen auch drin (Text «Zeiten unbekannt» macht die App).
  const FARM_GROUPS = [["markt", "Wochenmärkte"], ["hof", "Hofläden"], ["bio", "Bio-Läden"], ["automat", "Hofautomaten"]];
  function farmGroups(items, { ref, now, maxKm = 60, favs = [] }) {
    const all = items.map(it => { const key = farmKey(it); return { ...it, key, km: distKm(ref, it), state: openState(it.oh, now), fav: favs.includes(key) }; })
      .filter(p => p.fav || p.km <= maxKm).sort((a, b) => a.km - b.km);
    const kindOf = p => (p.k === "hof" && p.bio ? "bio" : p.k);
    return FARM_GROUPS.map(([key, name]) => ({ key, name, rows: all.filter(p => kindOf(p) === key) })).filter(g => g.rows.length);
  }
  // Karte «Am nächsten»: der nächste Hofladen/Markt mit bekannten Zeiten (offen oder nicht).
  // skip = Schlüssel, der schon als «Lieblings» oben steht – sonst steht derselbe Ort doppelt da (Issue #8)
  function nearestFarm(items, ref, now, skip = null) {
    return farmPlaces(items, ref, now).find(p => p.state && p.key !== skip) || null;
  }
  // Karte «Lieblings»: von den Lieblingen der, der jetzt offen ist (der nächste), sonst der nächste
  function favFarm(items, favs, ref, now) {
    const f = farmPlaces(items, ref, now).filter(p => favs.includes(p.key));
    return f.find(p => p.state && p.state.open) || f[0] || null;
  }
  // Saisongemüse des Monats (VSGP-Daten season_items): Freiland zuerst, dann Lagerware; nameOf macht den einfachen Namen; ohne Doppelte
  function seasonVeg(items, month, nameOf = it => it.name) {
    const has = (it, k) => (it[k] || []).includes(month);
    const out = [];
    for (const it of [...items.filter(i => has(i, "field_months")), ...items.filter(i => !has(i, "field_months") && has(i, "storage_months"))]) {
      const nm = nameOf(it);
      if (nm && !out.includes(nm)) out.push(nm);
    }
    return out;
  }
  // Ort öffnen: immer über Koordinaten (nie Textsuche). iPhone = Apple Karten (mit Name), sonst Google Maps
  function routeUrl(it, ios) {
    return ios ? `https://maps.apple.com/?ll=${it.lat},${it.lon}&q=${encodeURIComponent(it.n)}` : `https://www.google.com/maps/search/?api=1&query=${it.lat},${it.lon}`;
  }
  const xmlEsc = t => String(t == null ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const OH_LONG = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
  const OH_MONTH = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
  const ohDate = x => { const [y, m, d] = x.split("-").map(Number); return `${d}.${m}.${y}`; };
  // Wann ein Spezialmarkt stattfindet, als Text («4. Montag im November», «14.11.2026», «3.12.2026–20.12.2026, Do/Fr/Sa/So»)
  function specialWhen(ev) {
    const out = [];
    if (ev.rule) out.push(`${ev.rule.nth < 0 ? "letzter" : ev.rule.nth + "."} ${OH_LONG[ev.rule.wd]} im ${OH_MONTH[ev.rule.m - 1]}`);
    (ev.dates || []).forEach(x => out.push(ohDate(x)));
    (ev.ranges || []).forEach(([x, y]) => out.push(`${ohDate(x)}–${ohDate(y)}${ev.days ? ", " + ev.days.map(d => OH_DE[d]).join("/") : ""}`));
    return out.join("; ");
  }
  const kmlPm = (name, desc, it, style) => `<Placemark><name>${xmlEsc(name)}</name><description>${xmlEsc(desc)}</description>${style ? `<styleUrl>#${style}</styleUrl>` : ""}<Point><coordinates>${it.lon},${it.lat},0</coordinates></Point></Placemark>`;
  const placeDesc = (i, now) => [i.oh ? hoursText(i.oh, now) : "Öffnungszeiten unbekannt", [i.adr, i.ort].filter(Boolean).join(", "), i.bio ? "Bio" : "", i.web || ""].filter(Boolean).join("\n");
  const specialDesc = e => [specialWhen(e), e.zeit || "", e.ort || "", e.pruefen ? "Datum prüfen" : "", e.web || ""].filter(Boolean).join("\n");
  // Eine KML-Datei pro Art (Ebenen in Google «Meine Karten», je mit Häkchen): Hofläden, Bio-Läden, Wochenmärkte, Spezialmärkte, Hofautomaten.
  // Eigene Farbe je Ebene (Symbole von Google). Leere Arten fehlen. [{ key, name, count, file, kml }]
  function kmlLayers(items, specials, now) {
    const defs = [
      { key: "hof", name: "Hofläden", icon: "grn-circle", list: items.filter(i => i.k === "hof" && !i.bio), desc: i => placeDesc(i, now) },
      { key: "bio", name: "Bio-Läden", icon: "ltblu-circle", list: items.filter(i => i.k === "hof" && i.bio), desc: i => placeDesc(i, now) },
      { key: "markt", name: "Wochenmärkte", icon: "orange-circle", list: items.filter(i => i.k === "markt"), desc: i => placeDesc(i, now) },
      { key: "spezial", name: "Spezialmärkte", icon: "purple-circle", list: specials || [], desc: specialDesc },
      { key: "automat", name: "Hofautomaten", icon: "blu-circle", list: items.filter(i => i.k === "automat"), desc: i => placeDesc(i, now) }
    ];
    return defs.filter(d => d.list.length).map(d => ({
      key: d.key, name: d.name, count: d.list.length, file: `BringFresh – ${d.name}.kml`,
      kml: `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xmlEsc("BringFresh – " + d.name)}</name><Style id="s"><IconStyle><scale>1.1</scale><Icon><href>https://maps.google.com/mapfiles/kml/paddle/${d.icon}.png</href></Icon></IconStyle></Style>${d.list.map(i => kmlPm(i.n, d.desc(i), i, "s")).join("")}</Document></kml>\n`
    }));
  }
  // n-ter Wochentag eines Monats (month 1–12, wd Mo=0, n 1–5); n = -1: der letzte
  function nthWeekday(year, month, n, wd) {
    if (n > 0) {
      const first = new Date(year, month - 1, 1), d = 1 + ((wd - ohWeekday(first) + 7) % 7) + (n - 1) * 7;
      const r = new Date(year, month - 1, d);
      return r.getMonth() === month - 1 ? r : null;
    }
    const last = new Date(year, month, 0);
    return new Date(year, month - 1, last.getDate() - ((ohWeekday(last) - wd + 7) % 7));
  }
  // Tage eines Spezialmarkts zwischen from und to (einschliesslich). Eintrag: { rule:{m,nth,wd} } oder { ranges:[["2026-12-03","2026-12-20"]], days:[3,4,5,6] } oder { dates:["2026-11-14"] }
  function specialDays(ev, from, to) {
    const out = [], a = dayStart(from), b = dayStart(to);
    if (ev.rule) {
      for (let y = a.getFullYear(); y <= b.getFullYear(); y++) { const d = nthWeekday(y, ev.rule.m, ev.rule.nth, ev.rule.wd); if (d && d >= a && d <= b) out.push(d); }
    }
    for (const x of ev.dates || []) { const d = dayStart(new Date(x + "T00:00:00")); if (d >= a && d <= b) out.push(d); }
    for (const [x, y] of ev.ranges || []) {
      for (let d = dayStart(new Date(x + "T00:00:00")), e = dayStart(new Date(y + "T00:00:00")); d <= e; d = addDays(d, 1)) {
        if (d >= a && d <= b && (!ev.days || ev.days.includes(ohWeekday(d)))) out.push(d);
      }
    }
    return out.sort((p, q) => p - q);
  }
  // Spezialmärkte der nächsten «days» Tage (Standard 6 Wochen): Name, erster und letzter Tag in diesem Fenster, Entfernung; nach Datum
  function specialUpcoming(list, { ref, now, days = 42 }) {
    const end = addDays(now, days);
    return list.map(ev => {
      const ds = specialDays(ev, now, end);
      return ds.length ? { ...ev, first: ds[0], last: ds[ds.length - 1], count: ds.length, today: ds[0].getTime() === dayStart(now).getTime(), km: distKm(ref, ev) } : null;
    }).filter(Boolean).sort((a, b) => a.first - b.first || a.km - b.km);
  }

  // ---- Benachrichtigungen (Push): Ruhezeit, Wochenwahl-Texte, wöchentliche Markt-/Hof-Erinnerung ----
  // Uhrzeit in Zürich als «Wanduhr»: ein Date, dessen getHours()/getDay() die Zürcher Zeit liefern – auch im
  // WG-Server (läuft in UTC). Alle Regeln unten rechnen mit solchen Wanduhr-Daten.
  function wallClock(d = new Date(), tz = "Europe/Zurich") {
    const p = {};
    new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d).forEach(x => { p[x.type] = +x.value; });
    return new Date(p.year, p.month - 1, p.day, p.hour % 24, p.minute);
  }
  // Ruhezeit 21:00–8:00: Wochenwahl-Meldungen und Anstupser warten bis 8:00 (Joshua 19.11.)
  const QUIET_FROM = 21, QUIET_TO = 8;
  const isQuiet = wall => wall.getHours() >= QUIET_FROM || wall.getHours() < QUIET_TO;
  // Meldung nach einer Stimme: «Leonie hat für KW 48 gewählt» · «Noch offen: Lukas, Jo»; letzte Stimme: «Alle haben gewählt»
  function voteMessage(members, votes, voterId, week) {
    const kw = `KW ${+String(week).split("-W")[1]}`;
    const did = m => (((votes || {})[m.id] || {}).likes || []).length > 0;
    const open = (members || []).filter(m => !did(m));
    if (!open.length) return { title: "Alle haben gewählt", body: `Plan für ${kw} übernehmen`, all: true };
    const who = (members || []).find(m => m.id === voterId);
    return { title: `${who ? who.name : "Jemand"} hat für ${kw} gewählt`, body: `Noch offen: ${open.map(m => m.name).join(", ")}`, all: false };
  }
  // Wochentage (Mo = 0), an denen ein Ort offen hat – für die Auswahl «an welchem Tag». In der Saisonpause: die Woche,
  // in der es wieder losgeht. Unbekannte Zeiten = null (dann darf man jeden Tag wählen).
  function openDays(oh, now) {
    const rules = parseHours(oh);
    if (!rules) return null;
    const week = from => [...new Set(Array.from({ length: 7 }, (_, i) => addDays(from, i)).filter(d => ohSpansOn(rules, d).length).map(ohWeekday))].sort();
    const now7 = week(now);
    if (now7.length) return now7;
    const next = nextOpenDay(rules, now);
    return next ? week(next) : [];
  }
  const shortClock = min => ohClock(min).replace(/:00$/, "");
  // Wöchentliche Erinnerung an Markt oder Hof (ein Tag pro Woche, Joshua 19.11.).
  // pref = { name, oh?, day (Mo = 0), when: "eve" (Vorabend 19:00) | "pre" (30 Min. vor Öffnung) | "fix" (Uhrzeit time am Tag) }
  // Fällig, sobald der Zeitpunkt erreicht ist (höchstens 3 h danach, falls der Zeitplan einmal ausfällt) und für diesen
  // Tag noch nichts gesendet wurde (sent = Datum «2026-11-21» der letzten Meldung). Hat der Ort laut Zeiten an dem Tag
  // zu (Winterpause, Feiertag laut Daten), kommt nichts. -> { date, title } oder null
  function marketDue(pref, now, sent) {
    if (!pref || !(pref.day >= 0 && pref.day <= 6)) return null;
    const rules = pref.oh ? parseHours(pref.oh) : null;
    for (const k of [0, 1]) {
      const target = addDays(now, k);
      if (ohWeekday(target) !== +pref.day || iso(target) === sent) continue;
      const spans = rules ? ohSpansOn(rules, target) : null;
      if (rules && !spans.length) continue;
      const when = pref.when === "pre" && !spans ? "eve" : pref.when || "eve";
      const at = new Date(target);
      if (when === "eve") { at.setDate(at.getDate() - 1); at.setHours(19, 0, 0, 0); }
      else if (when === "pre") at.setMinutes(spans[0][0] - 30);
      else { const [h, m] = String(pref.time || "09:00").split(":").map(Number); at.setHours(h || 0, m || 0, 0, 0); }
      if (now < at || now - at > 3 * 3600000) continue;
      const hours = spans ? ` ${shortClock(spans[0][0])}–${spans[spans.length - 1][1] >= 1440 ? "24" : shortClock(spans[spans.length - 1][1])}` : "";
      return { date: iso(target), title: `${k === 1 ? "Morgen" : "Heute"} ${String(pref.name || "Markt").slice(0, 60)}${hours}` };
    }
    return null;
  }
  // Text zur Bring!-Liste: «6 Sachen auf Bring!: Lauch, Rüebli, Eier …» (leer = nichts zu erinnern)
  function bringReminder(items) {
    const list = (items || []).filter(Boolean);
    if (!list.length) return "";
    const shown = list.slice(0, 4).join(", ") + (list.length > 4 ? " …" : "");
    return `${list.length === 1 ? "1 Sache" : `${list.length} Sachen`} auf Bring!: ${shown}`;
  }
  // Hofläden/Märkte suchen: Name des Bauern oder Ortschaft (Name, Ort, Adresse), Lieblinge und Nahes zuerst
  function searchFarms(items, query, { ref, favs = [], limit = 8 } = {}) {
    const words = foldText(query).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return (items || []).filter(it => { const t = foldText(`${it.n} ${it.ort || ""} ${it.adr || ""}`); return words.every(w => t.includes(w)); })
      .map(it => ({ ...it, key: farmKey(it), km: ref ? distKm(ref, it) : 0, fav: favs.includes(farmKey(it)) }))
      .sort((a, b) => (b.fav - a.fav) || a.km - b.km).slice(0, limit);
  }

  // Einladungslink (Schritt 1): `…/#join=<wg>.<code>`; erste WG ohne Namen = `#join=.<code>`. Code = base64url, mind. 16 Zeichen
  function inviteLink(pageUrl, wg, code) {
    // kurz (Joshua 27.11.): ohne «static/index.html» und ohne ?…; die Startseite leitet mit dem #join weiter (index.html)
    const base = String(pageUrl).replace(/#.*$/, "").replace(/\?.*$/, "").replace(/static\/(index\.html)?$/, "").replace(/index\.html$/, "");
    return base + "#join=" + encodeURIComponent(wg || "") + "." + code;
  }
  function parseJoin(hash) {
    const m = /^#join=([^.#]*)\.([A-Za-z0-9_-]{16,64})$/.exec(String(hash || ""));
    if (!m) return null;
    let wg = "";
    try { wg = decodeURIComponent(m[1]); } catch (e) { return null; }
    return { wg, code: m[2] };
  }

  // «Nächster Schritt»-Karte oben im Plan (plan.md Schritt 2, Entwurf docs/design/naechster-schritt-entwurf.html, Joshua 10.12.):
  // genau ein nächster Schritt je nach Stand der Woche, sonst null (Karte weg). Reihenfolge: Wochenwahl → Bring! → Kochtag.
  //  s.kw / s.applied (Wahl der Zielwoche übernommen) / s.meVoted / s.solo (ohne WG-Server: niemand sonst wählt)
  //  s.voted / s.open = Namen · s.bringN = fehlt auf Bring! · s.allOn + s.filledToday = eben gefüllt
  //  s.today = { title, n, time, active, leftovers } oder null (offen, niemand isst, andere Woche)
  const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  function nextStep(s) {
    const voted = s.voted || [], open = s.open || [];
    const total = voted.length + open.length;
    if (!s.applied) {
      if (!s.meVoted) return {
        k: "wahl", ic: "🃏", t: `Wochenwahl für KW ${s.kw}`, go: s.first ? "Starten" : "Wählen",
        s: s.first ? "Antippen, was du essen willst" : voted.length ? `${voted.length} von ${total} haben gewählt · du bist dran` : "Noch niemand hat gewählt",
        first: !!s.first,
      };
      if (!s.solo && open.length) return {
        k: "warten", ic: "⏳", t: `${voted.length} von ${total} haben gewählt`, s: `Noch offen: ${open.join(", ")}`, go: "Anstupsen",
        bar: Math.round(100 * voted.length / Math.max(1, total)),
      };
      return { k: "uebernehmen", ic: "✅", t: s.solo ? "Du hast gewählt" : "Alle haben gewählt", s: "Top 7 auf die Tage legen", go: "Übernehmen" };
    }
    if (s.bringN > 0) return { k: "bring", ic: "🛒", t: "Bring! füllen", s: `${s.bringN} ${s.bringN === 1 ? "Sache" : "Sachen"} für diese Woche`, go: "Füllen" };
    if (s.allOn && s.filledToday) return { k: "offen", ic: "✓", t: "Alles auf Bring!", s: s.list ? `Liste «${s.list}»` : "Einkaufsliste ist bereit", go: "Bring! öffnen" };
    const d = s.today;
    if (d && d.leftovers) return { k: "reste", ic: "🥡", t: `Heute: ${d.title}`, s: "Was koche ich mit den Resten?", go: "Mit KI" };
    if (d) return { k: "heute", ic: "🍳", t: `Heute: ${d.title}`, s: [d.n ? `für ${d.n}` : "", d.time || "", d.active || ""].filter(Boolean).join(" · "), go: "Rezept ↗" };
    return null;
  }

  // Prompt für «Mit KI» am Resteabend (kurz; der ganze Weg mit «Einfügen» kommt mit Schritt 5)
  function leftoverPrompt({ n = 0, vegi = 0, staples = [] } = {}) {
    return [
      `Wir sind heute ${n || "ein paar"} Personen${vegi ? `, davon ${vegi} vegetarisch` : ""} und wollen Reste aus dem Kühlschrank verkochen.`,
      "Schlag mir ein einfaches Znacht vor: höchstens 8 Zutaten, höchstens 30 Minuten Arbeit, möglichst nur Zutaten, die wir schon haben.",
      staples.length ? `Sicher da sind: ${staples.slice(0, 15).join(", ")}.` : "",
      "Frag mich zuerst kurz, was an Resten da ist.",
    ].filter(Boolean).join("\n");
  }
  const AI_URLS = { chatgpt: "https://chatgpt.com/?q=", claude: "https://claude.ai/new?q=", gemini: "https://gemini.google.com/app" };
  const aiUrl = (ai, prompt) => { const u = AI_URLS[ai]; return !u ? null : u.endsWith("=") ? u + encodeURIComponent(prompt) : u; };

  // «Foto mit KI» (plan.md Schritt 5): Obsonare kopiert diesen Prompt, die Lieblings-KI liest Foto/Screenshot und antwortet im
  // festen Format; die kopierte Antwort liest parseRecipeText. Kein API-Schlüssel, kein Bild über unseren Server.
  const AI_HEAD = "OBSONARE-REZEPT";
  function photoPrompt() {
    return [
      "Lies das Rezept auf meinem Foto oder Screenshot (Kochbuch, Zettel, Instagram). Mehrere Bilder gehören zum selben Rezept.",
      "Ist noch kein Bild dabei, antworte nur: Schick mir das Foto.",
      "Sonst antworte nur mit einem Codeblock genau in diesem Format, auf Deutsch, ohne Text davor oder danach:",
      "",
      AI_HEAD,
      "Titel: …",
      "Portionen: 4",
      "Zeit aktiv: 20 Min.",
      "Zeit total: 45 Min.",
      "Ernährung: Vegi, Vegan oder Fleisch (auch bei Fisch)",
      "Link: https://… (nur wenn auf dem Bild sichtbar, sonst Zeile weglassen)",
      "Zutaten:",
      "200 g Lauch",
      "2 EL Öl",
      "Salz",
      "Schritte:",
      "1. …",
      "",
      "Eine Zutat pro Zeile: Menge, Einheit, Name. Einheiten nur g, kg, ml, dl, l, EL, TL, Stk, Bund, Prise, Dose, Packung.",
      "Mengen und Portionen wie im Original, nichts erfinden; Unlesbares mit ? markieren.",
      "Zeigt das Bild nur ein fertiges Gericht ohne Rezept: schlag ein einfaches Rezept für 4 Personen vor und schreib unter den Titel die Zeile «Hinweis: geschätzt».",
    ].join("\n");
  }

  // Zutaten-Zeile aus fremdem Text in die Form, die der Rezept-Import versteht («½ TL Salz» → «0.5 TL Salz», «Mehl: 200g» → «200 g Mehl»)
  const FRACTIONS = { "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 0.33, "⅔": 0.67, "⅛": 0.13 };
  const UNIT_WORDS = [
    [/^(gramm|gr)$/i, "g"], [/^(kilo|kilogramm)$/i, "kg"], [/^liter$/i, "l"], [/^deziliter$/i, "dl"], [/^milliliter$/i, "ml"],
    [/^(esslöffel|essl|tbsp)$/i, "EL"], [/^(teelöffel|kaffeelöffel|tsp)$/i, "TL"], [/^(stücke?|st|stk)$/i, "Stk"], [/^(dosen|büchsen?)$/i, "Dose"],
    [/^(päckchen|päckli|pack|packungen|pkg|pck|beutel)$/i, "Packung"], [/^prisen$/i, "Prise"], [/^gläser$/i, "Glas"], [/^bünde$/i, "Bund"],
    [/^(scheiben?|tranche)$/i, "Tranchen"],
  ];
  const UNITS = "kg|g|gramm|gr|kilo|kilogramm|dl|deziliter|ml|milliliter|cl|l|liter|el|tl|esslöffel|essl|teelöffel|kaffeelöffel|tbsp|tsp|stk|st|stücke?|bund|bünde|prisen?|glas|gläser|dosen?|büchsen?|becher|päckchen|päckli|pack|packung|packungen|pkg|pck|beutel|tranchen?|scheiben?|zehen?";
  const cleanLine = l => String(l).replace(/\*\*|__|`/g, "").replace(/^\s*#{1,6}\s+/, "").replace(/^\s*[-–•*·▪◦☐✓]+\s+/, "").replace(/[\u200b\ufe0f]/g, "").replace(/\s+/g, " ").trim();
  function ingredientLine(line) {
    let s = cleanLine(line).replace(/^(ca\.?|circa|etwa|ungefähr)\s+(?=[\d½¼¾⅓⅔⅛])/i, "");
    const back = s.match(new RegExp(`^([^\\d½¼¾⅓⅔⅛]+?)[:,]?\\s+((?:\\d+(?:[.,]\\d+)?|[½¼¾⅓⅔⅛])\\s*(?:${UNITS})\\.?)$`, "i")); // «Mehl 200 g»
    if (back) s = `${back[2]} ${back[1].trim()}`;
    s = s.replace(/^(\d+)\s*([½¼¾⅓⅔⅛])/, (_, a, f) => String(+a + FRACTIONS[f]))
      .replace(/^[½¼¾⅓⅔⅛]/, f => String(FRACTIONS[f]))
      .replace(/^(?:(\d+)\s+)?([1-9])\/([2-9])(?!\d)/, (_, a, x, y) => String(Math.round(((+a || 0) + x / y) * 100) / 100))
      .replace(/^\d+(?:[.,]\d+)?\s*(?:-|–|bis)\s*(?=\d)/, ""); // «2–3 Rüebli» → 3 (lieber genug)
    const m = s.match(new RegExp(`^(\\d+(?:[.,]\\d+)?)\\s*(${UNITS})\\b\\.?\\s+(.+)$`, "i"));
    if (!m) return s;
    const u = UNIT_WORDS.find(([re]) => re.test(m[2]));
    return `${m[1]} ${u ? u[1] : m[2]} ${m[3]}`;
  }
  const minutesIn = t => {
    const s = String(t || "").replace(",", ".");
    const h = s.match(/(\d+(?:\.\d+)?)\s*(?:h\b|std|stunde)/i), m = s.match(/(\d+)\s*(?:m\b|min|')/i);
    const n = Math.round((h ? h[1] * 60 : 0) + (m ? +m[1] : 0)) || (/^\s*\d+\s*$/.test(s) ? +s : 0);
    return n > 0 && n <= 1440 ? n : null;
  };
  const isSocialLink = url => /^https?:\/\/([\w-]+\.)*(instagram\.com|tiktok\.com|facebook\.com|fb\.watch)(\/|$)/i.test(String(url || ""));

  // Rezept aus Text: Antwort der KI (OBSONARE-REZEPT) oder freier Text (WhatsApp, Notiz, Instagram-Beschreibung).
  // → { title, servings, active, total, diet, ingredients: ["200 g Lauch"], steps, url, estimated } oder null (nichts Brauchbares)
  function parseRecipeText(text) {
    let raw = String(text || "").replace(/\r\n?/g, "\n");
    if (raw.includes("Lies das Rezept auf meinem Foto")) { // die eigene Anweisung (oder das ganze Gespräch kopiert): nur was danach kommt
      raw = raw.slice(raw.lastIndexOf("«Hinweis: geschätzt»") + "«Hinweis: geschätzt»".length);
      if (!raw.includes(AI_HEAD)) return null;
    }
    const at = raw.lastIndexOf(AI_HEAD);
    const ai = at >= 0;
    if (ai) raw = raw.slice(at + AI_HEAD.length).split("```")[0];
    raw = raw.replace(/^(\W*(?:link|quelle|original)\s*:\s*)((?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?)\s*$/im, "$1https://$2"); // «Quelle: www.fooby.ch/…»
    const url = (raw.match(/https?:\/\/[\w-]+\.[^\s<>"']+/) || [""])[0].replace(/[),.!?]+$/, "");
    const lines = raw.split("\n").map(l => cleanLine(l.replace(/https?:\/\/\S+/g, ""))).filter(l => l && !/^(link|quelle|original)\s*:\s*(\W*|\(nur wenn.*)$/i.test(l) && !/^(#[\wäöü]+\s*)+$/i.test(l));
    const out = { title: "", servings: null, active: null, total: null, diet: "", ingredients: [], steps: "", url, estimated: false };
    const steps = [];
    let part = "";
    const amount = new RegExp(`^(ca\\.?\\s+)?(\\d+([.,]\\d+)?|[½¼¾⅓⅔⅛])(?!\\s*[.)]\\s)(?!\\s*(min|std|stunde|h\\b|°|grad|personen|portionen))`, "i");
    for (const l of lines) {
      const serv = l.match(/(?:^(?:portionen|personen|für)\s*:?\s*(?:ca\.?\s*)?(\d+))|(?:(\d+)\s*(?:portionen|personen|pers\b))/i);
      const kv = l.match(/^(titel|rezept|zeit aktiv|aktive zeit|arbeitszeit|zubereitungszeit|zeit total|gesamtzeit|zeit|ernährung|hinweis)\s*:\s*(.*)$/i);
      const head = l.match(/^(?:(?:die|das|unsere)\s+)?(zutaten(?:liste)?|ingredients|einkaufsliste|schritte|zubereitung|anleitung|so geht'?s|instructions|method|directions|du brauchst|ihr braucht)\b([^:]*):?\s*(.*)$/i);
      if (kv && part !== "steps") {
        const k = kv[1].toLowerCase(), v = kv[2].trim();
        if (/^(titel|rezept)$/.test(k)) out.title = v;
        else if (/aktiv|arbeitszeit/.test(k)) out.active = minutesIn(v);
        else if (k === "ernährung") out.diet = /fleisch|fisch/i.test(v) ? "fleisch" : /vegan/i.test(v) ? "vegan" : /veg/i.test(v) ? "vegi" : "";
        else if (k === "hinweis") out.estimated = /geschätzt/i.test(v);
        else out.total = minutesIn(v);
        continue;
      }
      if (head && head[2].length < 30 && (l.includes(":") || l.length < 35)) {
        part = /zutaten|ingredients|einkaufsliste|braucht|brauchst/i.test(head[1]) ? "ing" : "steps";
        if (serv && !out.servings) out.servings = +(serv[1] || serv[2]);
        if (head[3]) (part === "ing" ? out.ingredients.push(...head[3].split(/,\s+/).map(ingredientLine)) : steps.push(head[3]));
        continue;
      }
      if (part !== "steps" && serv && l.length < 40) { if (!out.servings) out.servings = +(serv[1] || serv[2]); continue; }
      if (part === "ing") { if (!/:$/.test(l)) out.ingredients.push(ingredientLine(l)); continue; } // «Für die Sauce:» = Zwischentitel
      if (part === "steps") { steps.push(l); continue; }
      if (!out.title && !amount.test(l)) { out.title = l; continue; }
      if (amount.test(l) && l.length <= 60) out.ingredients.push(ingredientLine(l));
      else if (out.ingredients.length || /^\d+\s*[.)]/.test(l)) steps.push(l);
    }
    out.title = out.title.replace(/^[\p{Extended_Pictographic}\s]+|[\p{Extended_Pictographic}\s]+$/gu, "").replace(/[:!]+$/, "").slice(0, 80).trim();
    if (/^…?$/.test(out.title)) out.title = "";
    if (!(out.servings >= 1 && out.servings <= 20)) out.servings = null;
    out.ingredients = out.ingredients.filter(Boolean).slice(0, 60);
    out.steps = steps.join("\n").slice(0, 4000);
    return out.ingredients.length ? out : null;
  }

  root.BF_CORE = {
    partPayload, partOnBring, nextStep, leftoverPrompt, photoPrompt, parseRecipeText, isSocialLink, aiUrl, dayKey,
    inviteLink, parseJoin,
    wallClock, isQuiet, QUIET_FROM, QUIET_TO, voteMessage, openDays, marketDue, bringReminder, searchFarms,
    parseHours, openState, hoursText, distKm, farmKey, farmPlaces, farmGroups, nearestFarm, favFarm, routeUrl, seasonVeg, kmlLayers, specialWhen, nthWeekday, specialDays, specialUpcoming,
    swapDishes, groupByDish, groupByCategory, popularity, byPopularity, recipeSource, groupBySource,
    normName, bringSuggest, vUnit, vPack, vQty, knappAb, isKnapp, setQty, boughtStaple, stapleUse, isBooked, bookWeek, unbookWeek, weeksBetween,
    emptyWeeks, oftLeer, monthsSince, isOld, qtyText, packText, qtyLevels,
    effectiveDiet, fitsDiet, inSeason, dietGroup, pickRecipe, backupRecipe, pickCandidates, cleanCandidates, dishKey, sameDish, canonicalUrl, sameLink, uniqueRecipes, SEARCH_SITES, searchSite, searchHref, webSearchLinks, recipeMatches, foldText, votersOf, ranking, assignDays, expandBases, baseMonths, seasonChoices, withSeason, toggleSeasonKey, legacyBaseId, RECIPE_SORTS, recipeGroups, RECIPE_FILTERS, recipeFilter, mainVeg, isSimple, activeMin, totalMin, timeBadge, timeText, ingredientCount, rankDays, moveDay, dayReason, carryOver,
    DEFAULT_SERVINGS, isoWeek, weekKey, plusWeek, mondayOf, weekAfter, portionsFor, guestsOf, resetGuests,
    formatAmount, formatCookAmount, cleanIngredient, hasWord, inStaples, bringLookup, bringItemId, bringPayload, shoppingList, boughtOf, noLongerNeeded, otherOnBring, dayExtras, cookSteps, cookTimes,
    nutrientOf, nutritionFor, cleanNutrition, nutritionTag, GOAL_WORD, goalsOf, toggleGoal
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
