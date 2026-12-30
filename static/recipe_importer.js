// Obsonare: Eigene Rezepte (von Hand oder mit Link einer Rezeptseite), bearbeiten, löschen

const UNIT_PATTERN = "kg|g|dl|ml|cl|l|el|tl|stk|stück|bund|prise|glas|dose|becher|pck|packung|tranchen|kopf|rolle|zehe|zehen|portion|packung|stange|stangen|flasche|flaschen|tube|würfel|zweig|zweige|blatt|blätter|handvoll|msp|cm";

const KEEP_KEYS = ["season_months", "primary_vegetables", "quick", "no_addons", "no_salad", "vegi_swap", "meat_swap"];

class RecipeImporter {
  constructor() {
    // Speicher über store.js (lädt vorher), damit der Umzug auf obsonare_* alle Schlüssel an einer Stelle findet
    this.customRecipesKey = window.BF_STORE.KEYS.CUSTOM_RECIPES_KEY;
    this.customRecipes = this.loadCustomRecipes();
  }

  // Doppelte eigene Rezepte zusammenfassen (gleicher Link / ohne Link gleicher Titel; das zuletzt gespeicherte bleibt). Gibt true zurück, wenn etwas wegfiel.
  dedupe() {
    const C = window.BF_CORE;
    if (!C) return false;
    const before = this.customRecipes.length;
    this.customRecipes = C.uniqueRecipes(this.customRecipes);
    if (this.customRecipes.length === before) return false;
    this.saveCustomRecipes();
    return true;
  }

  loadCustomRecipes() {
    const list = window.BF_STORE.load(this.customRecipesKey, []);
    return Array.isArray(list) ? list : [];
  }

  saveCustomRecipes() {
    window.BF_STORE.save(this.customRecipesKey, this.customRecipes);
  }

  // Erkennt die Supermarkt-Abteilung grob am Namen
  guessCategory(name) {
    const n = name.toLowerCase();
    if (/rüebli|lauch|kartoffel|wirz|salat|zwiebel|kürbis|gemüse|tomate|pilz|randen|sellerie|knoblauch|apfel|zitrone|kräuter|petersilie|spinat|kohl|fenchel|zucchetti|peperoni/.test(n)) return "Obst & Gemüse";
    if (/käse|quark|milch|butter|rahm|joghurt|\bei\b|eier|mozzarella|feta|halloumi/.test(n)) return "Milch & Käse";
    if (/fleisch|hack|schinken|poulet|rind|speck|wurst|lachs|fisch|kalb|schwein/.test(n)) return "Fleisch & Fisch";
    if (/brot|teig|zopf/.test(n)) return "Brot & Gebäck";
    if (/nudel|teigwaren|pasta|spaghetti|hörnli|reis|mehl|linse|bohne|kichererbse|dose|polenta|couscous/.test(n)) return "Vorrat & Konserven";
    return "Sonstiges";
  }

  // "500 g Kartoffeln" / "2 Stk Zwiebeln" / "1 Bund Schnittlauch" / "Salz"
  parseIngredients(text) {
    const re = new RegExp(`^([0-9]+(?:[.,][0-9]+)?)?\\s*(?:(${UNIT_PATTERN})\\.?\\s+)?(.+)$`, "i");
    return (text || "")
      .split("\n")
      .map(l => window.BF_CORE.ingredientLine(l.trim().replace(/^[-•*]\s*/, "")))
      .filter(Boolean)
      .map(line => {
        const m = line.match(re);
        const amount = m && m[1] ? m[1].replace(",", ".") : "1";
        const unit = m && m[2] ? m[2] : "Stk";
        const name = (m && m[3] ? m[3] : line).trim();
        // «etwas Petersilie» = nach Bedarf (so schreibt es auch ingredientsToText)
        if (!(m && (m[1] || m[2])) && /^etwas\s+\S/i.test(name)) { const n = name.replace(/^etwas\s+/i, ""); return { name: n, amount: "", unit: "", bring_cat: this.guessCategory(n) }; }
        // «Salz», «wenig Öl» ohne Menge: nach Bedarf statt «1 Stk Salz»
        if (!(m && (m[1] || m[2])) && /^(salz|pfeffer|muskat|wenig|einige|nach belieben)\b/i.test(name)) return { name, amount: "", unit: "", bring_cat: this.guessCategory(name) };
        return { name, amount, unit, bring_cat: this.guessCategory(name) };
      });
  }

  // Leitet aus einer Rezept-URL einen lesbaren Titel ab
  analyzeRecipeUrl(url) {
    if (!url) return { title: "", domain: "" };
    try {
      const u = new URL(url.trim());
      const domain = u.hostname.replace(/^www\./, "");
      const segments = u.pathname.split("/").filter(s => s && s.length > 2 && !/^(de|fr|it|en|rezepte|rezept|showrezept|recipes|rezepte-kochideen)$/i.test(s));
      let candidate = "";
      if (segments.length > 0) {
        candidate = segments[segments.length - 1]
          .replace(/\.(html|php|asp)$/i, "")
          .replace(/^[A-Z0-9_-]{8,}[-_]/i, "");
        candidate = decodeURIComponent(candidate).replace(/[-_]+/g, " ").trim();
        candidate = candidate.split(" ").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
      }
      if (!candidate || candidate.length < 3 || /^[A-Z0-9 ]+$/.test(candidate)) candidate = `Rezept von ${domain}`;
      return { title: candidate, domain };
    } catch (e) {
      return { title: "", domain: "" };
    }
  }

  freeId(id) {
    const taken = new Set(this.customRecipes.map(r => String(r.id)));
    let n = 1, out = id;
    while (taken.has(out)) out = `${id}-${++n}`;
    return out;
  }

  // shared: für alle WGs sichtbar (Standard). Nur «false» wird gespeichert (fehlt = geteilt).
  // nutrition: Nährwerte der Rezeptseite pro Portion (vom WG-Server beim Link-Import), sonst schätzt die App aus den Zutaten
  // from: angepasstes Katalog-Rezept – was zum Gericht gehört und nicht im Formular steht (kein Salat zum Müesli, Vegi-Ersatz …), bleibt
  createCustomRecipe({ title, url = "", diet = "vegi", servings = 4, ingredientsText = "", instructions = "", shared = true, nutrition, active, total, from = null }) {
    const cleanUrl = (url || "").trim();
    const recipe = {
      id: this.freeId("custom-" + Date.now()), // zwei Rezepte in derselben Millisekunde: eindeutig bleiben
      title: (title || "").trim() || this.analyzeRecipeUrl(cleanUrl).title || "Eigenes Rezept",
      category: "eigenes",
      diet,
      servings: Math.max(1, parseInt(servings, 10) || 4),
      prep_time_min: 30, // ohne Angabe
      ingredients: this.parseIngredients(ingredientsText),
      instructions: instructions.trim(),
      season_months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      is_custom: true
    };
    for (const k of KEEP_KEYS) if (from && from[k] !== undefined) recipe[k] = from[k];
    this.setTimes(recipe, active, total);
    if (shared === false) recipe.shared = false;
    if (cleanUrl) recipe.source_url = cleanUrl;
    if (nutrition && cleanUrl) recipe.nutrition = nutrition;
    // gleicher Link (auch als Variante: www, Schrägstrich, utm_…) oder – ohne Link – gleicher Titel: bestehendes Rezept aktualisieren statt doppelt
    const C = window.BF_CORE;
    const same = C ? this.customRecipes.find(r => (cleanUrl && C.sameLink(r.source_url, cleanUrl)) || (!cleanUrl && !r.source_url && C.dishKey(r) && C.dishKey(r) === C.dishKey(recipe)))
      : cleanUrl && this.customRecipes.find(r => r.source_url === cleanUrl);
    if (same) return this.updateCustomRecipe(same.id, { title, url: cleanUrl, diet, servings, ingredientsText, instructions, shared, nutrition, active, total });
    this.customRecipes.push(recipe);
    this.saveCustomRecipes();
    return recipe;
  }

  // Minuten: aktiv (Rüsten, Kochen) und total; leer = nicht ändern. Nur total bekannt = aktiv unbekannt (dann gilt total)
  setTimes(r, active, total) {
    const a = parseInt(active, 10) || 0, t = parseInt(total, 10) || 0;
    if (!a && !t) return;
    r.prep_time_min = Math.max(a, t);
    if (a) r.active_min = a; else delete r.active_min;
  }

  updateCustomRecipe(id, { title, url = "", diet = "vegi", servings = 4, ingredientsText = "", instructions = "", shared = true, nutrition, active, total }) {
    const r = this.customRecipes.find(x => x.id === id);
    if (!r) return null;
    const cleanUrl = (url || "").trim();
    Object.assign(r, {
      title: (title || "").trim() || r.title,
      diet,
      servings: Math.max(1, parseInt(servings, 10) || r.servings || 4),
      ingredients: this.parseIngredients(ingredientsText),
      instructions: (instructions || "").trim(),
    });
    this.setTimes(r, active, total);
    // Nährwerte der Rezeptseite: neu geholte übernehmen; anderer Link ohne neue Angaben = alte Angaben passen nicht mehr
    if (nutrition) r.nutrition = nutrition;
    else if (nutrition === null || (r.source_url || "") !== cleanUrl) delete r.nutrition;
    if (cleanUrl) r.source_url = cleanUrl; else delete r.source_url;
    if (shared === false) r.shared = false; else delete r.shared;
    this.saveCustomRecipes();
    return r;
  }

  // Zutaten zurück in Text (zum Bearbeiten): «500 g Lauch»
  ingredientsToText(ingredients) {
    return (ingredients || []).map(i => {
      const amount = String(i.amount ?? "").trim(), unit = String(i.unit || "").trim();
      if (!unit) return /^(salz|pfeffer|muskat|wenig|einige|nach belieben)\b/i.test(i.name) ? i.name : `etwas ${i.name}`; // ohne Einheit = nach Bedarf
      if (unit === "Stk" && (amount === "1" || !amount) && !/^\d/.test(i.name)) return i.name;
      return [amount, unit, i.name].filter(Boolean).join(" ");
    }).join("\n");
  }

  deleteCustomRecipe(id) {
    this.customRecipes = this.customRecipes.filter(r => r.id !== id);
    this.saveCustomRecipes();
  }
}

window.recipeImporter = new RecipeImporter();
