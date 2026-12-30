"""
Obsonare Rezept-Import (einmalig, von Hand gestartet – nicht Teil der App).

Liest die standardisierten Rezeptdaten (schema.org Recipe als JSON-LD oder Microdata)
von Betty Bossi, Migusto, Fooby, Swissmilk und einzelnen Chefkoch-Links.

Übernommen werden nur Fakten: Titel, Link, Portionen, Zutaten mit Mengen, Zeit.
Keine Zubereitungstexte und keine Bilder – die App verlinkt auf das Originalrezept.

Ablauf:
  python tools/import_recipes.py discover   # Rezept-Links aus den Sitemaps sammeln (Vorfilter nach Titel)
  python tools/import_recipes.py fetch      # Seiten höflich abrufen (1 Anfrage / 3 s pro Website), Cache in tools/.cache
  python tools/import_recipes.py add        # NUR die neuen Seiten (gemuese.ch, kartoffel.ch, schweizerfleisch.ch) ergänzen,
                                            # je bis 12 Hauptgerichte, an static/recipes_imported.js anhängen (überschreibt nichts)
  python tools/import_recipes.py build      # Parsen, Diät + Saison bestimmen, Vorschlag zusammenstellen
                                            # -> tools/recipes_staging.json (zum Durchsehen)

Zusätzliche Einzel-Links (z.B. Chefkoch): eine URL pro Zeile in tools/extra_urls.txt
Nur Standardbibliothek, Python 3.9+.
"""
from __future__ import annotations

import gzip
import hashlib
import html
import json
import random
import re
import sys
import threading
import time
import urllib.parse
import urllib.request
import urllib.robotparser
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CACHE = ROOT / ".cache"
CANDIDATES = CACHE / "candidates.json"
PAGES = CACHE / "recipes"
STAGING = ROOT / "recipes_staging.json"
EXTRA_URLS = ROOT / "extra_urls.txt"

UA = "Obsonare-RecipeImport/1.0 (private WG meal planner; low volume)"
DELAY_S = 3.0
PER_SITE = 90  # Kandidaten pro Website, die abgerufen werden
SEED = 2026

SITES = {
    "bettybossi": {
        "sitemap": "https://www.bettybossi.ch/sitemap-recipe-de.xml",
        "match": r"^https://www\.bettybossi\.ch/de/rezepte/rezept/",
    },
    "migusto": {
        "sitemap": "https://migusto.migros.ch/de/sitemap.xml",
        "match": r"^https://migusto\.migros\.ch/de/rezepte/[^/]+/\d+$",
    },
    "fooby": {
        "sitemap": "https://fooby.ch/sitemap.xml",
        "match": r"^https://fooby\.ch/de/rezepte/\d+/[^/]+$",
    },
    "swissmilk": {
        "sitemap": "https://www.swissmilk.ch/sitemap.xml",
        "match": r"^https://www\.swissmilk\.ch/de/rezepte-kochideen/rezepte/[^/]+/[^/]+/$",
    },
    # Joshua 18.11.2026: Branchen-Seiten als weitere Quellen (je ~10 Rezepte; nur mit `add`, ergänzt statt überschreibt)
    "gemuese": {  # VSGP, Zutaten nur im HTML (recipe_from_gemuese)
        "sitemap": "https://www.gemuese.ch/sitemap.xml",
        "match": r"^https://www\.gemuese\.ch/rezepte/[^/]+$",
    },
    "kartoffel": {  # Swisspatat, JSON-LD; nur Hauptgänge
        "sitemap": "https://www.kartoffel.ch/sitemap.xml",
        "match": r"^https://www\.kartoffel\.ch/de/rezepte/hauptgang/[^/]+\.html$",
    },
    "schweizerfleisch": {  # Proviande, Microdata (itemProp); Sammelseiten fallen ohne Zutaten weg
        "sitemap": "https://schweizerfleisch.ch/sitemap.xml",
        "match": r"^https://schweizerfleisch\.ch/rezepte/[^/]+$",
    },
    # Joshua 16./18.11.2026: Koch-Seiten. robots.txt erlaubt, AGB regeln nur den Shop; nur Fakten (vegan, Kochbuch-Verlag).
    # noahbachofen.ch und 5liber-manufaktur.ch haben (Stand 18.11.2026) keine Rezepte auf der Website.
    "joelundmuriel": {
        "sitemap": "https://joelundmuriel.ch/sitemap_articles_1.xml",
        "match": r"^https://joelundmuriel\.ch/blogs/rezepte/[^/]+$",
    },
}
NEW_SITES = ("gemuese", "kartoffel", "schweizerfleisch", "joelundmuriel")
MAX_MIN_ADD = 60  # vereinbart: Znacht-Rezepte höchstens 60 Minuten

# --- Saison: Gemüse-Stichworte -> Monate (aus standalone_data.js season_items, field ∪ storage) ---------
# Ganzjährige Zutaten (Kartoffeln, Zwiebeln, Käse …) beeinflussen die Saison nicht.
SEASON_VEG = {
    "Bärlauch": (["bärlauch"], [3, 4, 5], [3, 4, 5]),
    "Spargeln": (["spargel"], [4, 5, 6], [4, 5, 6]),
    "Rhabarber": (["rhabarber"], [4, 5, 6], [4, 5, 6]),
    "Radiesli": (["radiesli", "radieschen"], [4, 5, 6, 7, 8, 9, 10], [4, 5, 6, 7, 8, 9, 10]),
    "Kohlrabi": (["kohlrabi"], [5, 6, 7, 8, 9, 10, 11], [5, 6, 7, 8, 9, 10, 11]),
    "Fenchel": (["fenchel"], [5, 6, 7, 8, 9, 10, 11], [5, 6, 7, 8, 9, 10, 11]),
    "Blumenkohl": (["blumenkohl"], [5, 6, 7, 8, 9, 10, 11], [5, 6, 7, 8, 9, 10, 11]),
    "Brokkoli": (["brokkoli", "broccoli"], [5, 6, 7, 8, 9, 10, 11], [5, 6, 7, 8, 9, 10, 11]),
    "Zucchetti": (["zucchetti", "zucchini", "courgette"], [5, 6, 7, 8, 9, 10], [5, 6, 7, 8, 9, 10]),
    "Tomaten": (["tomate"], [5, 6, 7, 8, 9, 10], [5, 6, 7, 8, 9, 10]),
    "Gurken": (["gurke"], [4, 5, 6, 7, 8, 9, 10], [4, 5, 6, 7, 8, 9, 10]),
    "Peperoni": (["peperoni", "paprikaschote", "rote paprika", "gelbe paprika"], [6, 7, 8, 9, 10], [6, 7, 8, 9, 10]),
    "Auberginen": (["aubergine"], [6, 7, 8, 9, 10], [6, 7, 8, 9, 10]),
    "Bohnen": (["buschbohnen", "stangenbohnen", "grüne bohnen", "prinzessbohnen"], [6, 7, 8, 9, 10], [6, 7, 8, 9, 10]),
    "Zuckermais": (["zuckermais", "maiskolben"], [8, 9, 10], [8, 9, 10]),
    "Kürbis": (["kürbis", "butternut", "knirps", "hokkaido"], [8, 9, 10, 11], [8, 9, 10, 11, 12, 1, 2]),
    "Federkohl": (["federkohl", "grünkohl", "kale"], [10, 11, 12, 1, 2], [10, 11, 12, 1, 2]),
    "Rüebli": (["rüebli", "karotte", "möhre"], [6, 7, 8, 9, 10, 11], list(range(1, 13))),
    "Lauch": (["(?<!knob)(?<!schnitt)(?<!bär)lauch"], [6, 7, 8, 9, 10, 11, 12], list(range(1, 13))),
    "Wirz": (["wirz", "wirsing"], [6, 7, 8, 9, 10, 11], [6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4]),
    "Weisskabis": (["weisskabis", "weisskohl", "spitzkabis"], [6, 7, 8, 9, 10, 11], list(range(1, 13))),
    "Rotkabis": (["rotkabis", "rotkohl", "blaukraut"], [7, 8, 9, 10, 11], [7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5]),
    "Randen": (["randen", "rande", "rote bete", "rote beete"], [7, 8, 9, 10, 11], [7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5]),
    "Pastinaken": (["pastinake"], [9, 10, 11, 12], [9, 10, 11, 12, 1, 2, 3, 4]),
    "Sellerie": (["knollensellerie", "sellerie"], [8, 9, 10, 11], [8, 9, 10, 11, 12, 1, 2, 3, 4, 5]),
    "Chicorée": (["chicorée", "chicoree"], [10, 11, 12, 1, 2, 3], [10, 11, 12, 1, 2, 3, 4]),
    "Nüsslisalat": (["nüsslisalat", "feldsalat"], [1, 2, 3, 9, 10, 11, 12], [1, 2, 3, 9, 10, 11, 12]),
    "Rosenkohl": (["rosenkohl"], [10, 11, 12, 1, 2], [10, 11, 12, 1, 2]),
    "Schwarzwurzeln": (["schwarzwurzel"], [10, 11, 12, 1, 2, 3], [10, 11, 12, 1, 2, 3]),
    "Topinambur": (["topinambur"], [10, 11, 12, 1, 2, 3], [10, 11, 12, 1, 2, 3]),
    "Erdbeeren": (["erdbeer"], [5, 6, 7], [5, 6, 7]),
    "Kirschen": (["kirsche"], [6, 7], [6, 7]),
    "Aprikosen": (["aprikose"], [7, 8], [7, 8]),
    "Zwetschgen": (["zwetschge", "pflaume"], [8, 9, 10], [8, 9, 10]),
    "Melone": (["melone"], [6, 7, 8, 9], [6, 7, 8, 9]),
    "Beeren": (["heidelbeer", "himbeer", "brombeer"], [6, 7, 8, 9], [6, 7, 8, 9]),
    "Spinat": (["spinat"], [3, 4, 5, 6, 9, 10, 11], [3, 4, 5, 6, 9, 10, 11]),
}
# Zeilen mit diesen Wörtern sind Konserven/Gewürze, keine frische Saisonware
NOT_FRESH = re.compile(r"püree|mark|dose|passiert|pelati|getrocknet|sugo|essiggurke|gewürzgurke|cornichon|pulver|kerne|kernöl|tiefgekühlt|tk-|schnittlauch|bärlauchpesto", re.I)

SEASONS = {"winter": [12, 1, 2], "fruehling": [3, 4, 5], "sommer": [6, 7, 8], "herbst": [9, 10, 11]}

# --- Diät -------------------------------------------------------------------------------------------
MEAT = re.compile(
    r"fleisch|poulet|huhn|hühner|hähnchen|\brind|kalb|schwein|lamm|speck|schinken|hackfleisch|ghackets|gehacktes\b|"
    r"wurst|würste|salami|mortadella|chorizo|cervelat|wienerli|landjäger|merguez|pancetta|prosciutto|coppa|bündner|mostbröckli|"
    r"lachs|fisch|thon|thunfisch|crevette|krevette|garnele|scampi|forelle|egli|dorsch|kabeljau|zander|sardelle|anchovis|"
    r"seeteufel|dorade|wolfsbarsch|\bfelchen|saibling|pangasius|muschel|tintenfisch|calamar|sepia|hummer|krabbe|"
    r"salsiccia|surimi|brät|kebab|gyros|nduja|'nduja|lardo|guanciale|kassler|leberkäse|fleischkäse|"
    r"steak|entrecôte|geschnetzeltes|plätzli|\bente\b|\benten|bresaola|truthahn|trute|kaninchen|hirsch|\breh\b|leber|saucisson|kutteln",
    re.I,
)
MEAT_EXCEPTIONS = re.compile(r"vegi|vegetar|vegan|planted|quorn|ersatz|bouillon|fond|gelatine|fischsauce|pasta-muschel|muschelnudel|conchiglioni|bergkäse|kohlsteak|selleriesteak|tamarind", re.I)
ANIMAL = re.compile(
    r"milch|rahm|butter|käse|quark|joghurt|jogurt|\beier?\b|eigelb|eiweiss|mozzarella|parmesan|sbrinz|gruyère|"
    r"ricotta|burrata|stracciatella|mascarpone|crème fraîche|creme fraiche|sauerrahm|feta|halloumi|honig|mayonnaise|raclette|fondue",
    re.I,
)
ANIMAL_EXCEPTIONS = re.compile(r"kokos|hafer|soja|mandel|pflanz|vegan|erdnussbutter", re.I)

NOT_MAIN = re.compile(
    r"dessert|kuchen|torte|guetzli|gebäck|cake|muffin|biscuit|cookie|brownie|konfitüre|sirup|glace|sorbet|"
    r"getränk|drink|smoothie|punsch|bowle|zopf|\bbrot\b|brötchen|apéro|apero|dip\b|sauce\b|pesto\b|crêpe süss|"
    r"porridge|müesli|birchermüesli|frühstück|creme\b|mousse|tiramisu|guezli|weihnachtsgebäck|brunsli|mailänderli|"
    r"chräbeli|lebkuchen|grittibänz|osterfladen|praline|konfekt|marmelade|chutney|sirup|tee\b|kompott|"
    r"eingelegt|znüni|zvieri|lassi|^milchreis$",  # 19.11.: «Süss eingelegte Zitrusfrüchte», «Znüni-Täschli» sind kein Znacht
    re.I,
)
MAIN_HINT = re.compile(r"hauptgericht|hauptspeise|hauptmahlzeit|main|abendessen|mittagessen", re.I)

# Vorfilter auf den URL-Slug, damit nicht tausende Seiten geladen werden
SLUG_GOOD = re.compile(
    r"risotto|gratin|eintopf|curry|pasta|spaghetti|nudel|hörnli|hoernli|magronen|rösti|roesti|waehe|wähe|quiche|"
    r"ragout|geschnetzelt|braten|auflauf|lasagne|gnocchi|polenta|ofen|pfanne|bowl|suppe|chili|tajine|"
    r"kuerbis|kürbis|lauch|wirz|randen|ruebli|rüebli|kartoffel|spinat|fenchel|kohl|kabis|sellerie|pastinake|"
    r"chicoree|chicorée|zucchetti|zucchini|aubergine|peperoni|tomate|spargel|baerlauch|bärlauch|bohnen|"
    r"poulet|rind|kalb|schwein|lachs|fisch|hackfleisch|ghackets|wurst|cervelat|capuns|pizokel|spaetzli|spätzli|"
    r"knoepfli|knöpfli|pizza|tofu|linsen|kichererbsen",
    re.I,
)
SLUG_BAD = re.compile(
    r"kuchen|torte|guetzli|cake|muffin|dessert|glace|creme|mousse|konfitu|sirup|drink|smoothie|zopf|brot|"
    r"biscuit|cookie|brownie|tiramisu|parfait|sorbet|punsch|apero|dip|chutney|kompott|porridge|muesli|crepe|"
    r"waffel|praline|schoggi|schokolade|lebkuchen|gritti|osterfladen|brunsli|mailaenderli|zimtstern",
    re.I,
)

# --- Zutaten ----------------------------------------------------------------------------------------
UNITS = {
    "g": "g", "gr": "g", "kg": "kg", "dl": "dl", "l": "l", "ml": "ml", "cl": "cl",
    "el": "EL", "tl": "TL", "msp": "Msp", "prise": "Prise", "prisen": "Prise",
    "stk": "Stk", "stück": "Stk", "bund": "Bund", "dose": "Dose", "dosen": "Dose", "becher": "Becher",
    "packung": "Pck", "pck": "Pck", "päckchen": "Pck", "beutel": "Pck", "zweig": "Zweig", "zweige": "Zweig",
    "zehe": "Zehe", "zehen": "Zehe", "scheibe": "Scheibe", "scheiben": "Scheibe", "glas": "Glas",
    "kopf": "Kopf", "köpfe": "Kopf", "tranche": "Tranchen", "tranchen": "Tranchen", "rolle": "Rolle",
    "rollen": "Rolle", "handvoll": "Handvoll", "stange": "Stange", "stangen": "Stange", "würfel": "Würfel",
    "cm": "cm", "pack": "Pck", "tropfen": "Tropfen", "zweiglein": "Zweig", "blatt": "Blatt", "blätter": "Blatt",
}
FRACTIONS = {"½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125}
# Küchengeräte & Hilfsmittel gehören nicht auf die Einkaufsliste
EQUIPMENT = re.compile(r"\b(form|gratinform|springform|cakeform|ausstechform|blech|backpapier|alufolie|klarsichtfolie|"
                       r"brattopf|topf|pfanne|bratpfanne|grillpfanne|schüssel|spiess(chen|li)?|zahnstocher|küchenschnur|"
                       r"schnur|spritzbeutel|pinsel|thermometer|holzspiesse|muffinförmchen)\b", re.I)
# "Öl zum Braten", "Butter für die Form", "Kräuter zum Garnieren" -> Zusatz entfernen
USAGE = re.compile(r"\s+(zum|zur|für (die|das|den)|fürs)\s+.*$", re.I)
FILLER = re.compile(r"^(ca\.?|circa|etwa|wenig|etwas|einige|evtl\.?|nach belieben|je)\s+", re.I)

AISLES = [
    ("Gewürze & Saucen", r"salz|pfeffer|aromat|bouillon|paprika(pulver)?\b|curry(pulver)?|muskat|zimt|oregano|thymian|"
                         r"rosmarin|lorbeer|chili(flocken)?|cayenne|kümmel|kreuzkümmel|kurkuma|senf|essig|öl\b|öl,|olivenöl|"
                         r"rapsöl|sojasauce|ketchup|mayonnaise|tomatenpüree|tomatenmark|honig|zucker|mehl|maizena|backpulver"),
    ("Fleisch & Fisch", MEAT.pattern),
    ("Milch & Käse", r"milch|rahm|butter|käse|quark|joghurt|jogurt|\beier?\b|mozzarella|parmesan|sbrinz|gruyère|"
                     r"ricotta|burrata|stracciatella|mascarpone|crème fraîche|sauerrahm|feta|halloumi|tofu|raclette"),
    ("Brot & Gebäck", r"brot|baguette|toast|teig|blätterteig|kuchenteig|pizzateig|tortilla|wraps"),
    ("Vorrat & Konserven", r"reis|risotto|pasta|teigwaren|spaghetti|nudel|hörnli|magronen|penne|gnocchi|polenta|"
                           r"linsen|bohnen.*dose|kichererbsen|couscous|bulgur|quinoa|dose|kokosmilch|nüsse|mandeln|"
                           r"pinienkerne|kerne|wein|tomaten, gehackt|pelati|passata"),
    ("Obst & Gemüse", r".*"),
]


def guess_aisle(name: str) -> str:
    n = name.lower()
    for aisle, pat in AISLES:
        if aisle == "Fleisch & Fisch" and "bergkäse" in n:
            continue  # «Bündner Bergkäse» ist kein Bündnerfleisch
        if re.search(pat, n, re.I):
            return aisle
    return "Sonstiges"


def parse_amount(tok: str) -> float | None:
    tok = tok.strip()
    for f, v in FRACTIONS.items():
        if tok == f:
            return v
        if tok.endswith(f) and tok[:-1].strip().isdigit():
            return int(tok[:-1]) + v
    m = re.match(r"^(\d+(?:[.,]\d+)?)(?:\s*[-–]\s*(\d+(?:[.,]\d+)?))?$", tok)
    if not m:
        m2 = re.match(r"^(\d+)/(\d+)$", tok)
        return int(m2.group(1)) / int(m2.group(2)) if m2 else None
    hi = m.group(2) or m.group(1)  # bei "1-2" die obere Menge nehmen
    return float(hi.replace(",", "."))


def parse_ingredient(line: str) -> dict | None:
    s = html.unescape(re.sub(r"<[^>]+>", " ", line)).strip()
    s = re.sub(r"\s+", " ", s)
    if not s or len(s) > 120:
        return None
    s = re.sub(r"\([^)]*\)", "", s).strip()   # "(ca. 600 g)" entfernen
    s = re.sub(r"([\d½¼¾⅓⅔⅛]+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)", r"\2", s)  # "400 - 500 g" -> "500 g"
    if EQUIPMENT.search(s.split(",")[0]) and not re.search(r"\b(für|zum)\b", s, re.I):
        return None
    s = re.sub(r"(\d+)\s+([½¼¾⅓⅔⅛])", lambda m: f"{int(m.group(1)) + FRACTIONS[m.group(2)]:g}", s)  # "1 ½" -> "1.5"
    s = FILLER.sub("", s)
    parts = s.split(" ", 2)
    amount, unit, rest = None, "", s
    if parts:
        amount = parse_amount(parts[0])
        if amount is None and len(parts) > 1 and re.match(r"^\d+$", parts[0]) is None:
            # Zahl direkt am Wort: "500g"
            m = re.match(r"^(\d+(?:[.,]\d+)?)([a-zA-Zäöü]+)\.?$", parts[0])
            if m and m.group(2).lower() in UNITS:
                amount, unit = float(m.group(1).replace(",", ".")), UNITS[m.group(2).lower()]
                rest = s.split(" ", 1)[1]
        elif amount is not None:
            tail = s.split(" ", 1)[1] if " " in s else ""
            u = tail.split(" ", 1)[0].rstrip(".").lower() if tail else ""
            if u in UNITS and " " in tail:
                unit, rest = UNITS[u], tail.split(" ", 1)[1]
            else:
                unit, rest = "Stk", tail
    # "gewaschener, gerüsteter Federkohl" -> "Federkohl" (Zubereitungs-Adjektive vor dem Nomen)
    rest = re.sub(r"^(?:[a-zäöüß]+,\s+)+", "", rest.strip())
    rest = re.sub(r"^(?:(?:gewaschen|gerüstet|geschält|gerieben|geputzt)(?:e|er|es|en)\s+)+(?=[A-ZÄÖÜ])", "", rest)
    name = USAGE.sub("", FILLER.sub("", rest.split(",")[0].strip(" .:-"))).strip()
    # Tippfehler der Rezeptseite: «Mmuskatnuss» -> «Muskatnuss» (kein deutsches Wort beginnt mit doppeltem Konsonanten)
    name = re.sub(r"^([BCDFGHJKLMNPQRSTVWXZ])([a-z])", lambda m: m.group(1) if m.group(2) == m.group(1).lower() else m.group(0), name)
    if not name or EQUIPMENT.fullmatch(name.split()[-1]) or re.match(r"^(ofenfeste|grill-|brat-)", name, re.I):
        return None
    if amount is None:
        amount, unit = 1.0, ""
    return {
        "name": name[0].upper() + name[1:],
        "amount": str(round(amount, 2)).rstrip("0").rstrip(".") if amount % 1 else str(int(amount)),
        "unit": unit,
        "bring_cat": guess_aisle(name),
    }


# --- HTTP -------------------------------------------------------------------------------------------
_robots: dict[str, urllib.robotparser.RobotFileParser] = {}


def get(url: str, timeout: int = 60) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Encoding": "gzip"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = r.read()
    if data[:2] == b"\x1f\x8b":
        data = gzip.decompress(data)
    return data.decode("utf-8", "replace")


def allowed(url: str) -> bool:
    host = urllib.parse.urlparse(url).netloc
    if host not in _robots:
        rp = urllib.robotparser.RobotFileParser()
        try:
            rp.parse(get(f"https://{host}/robots.txt").splitlines())
        except Exception:
            rp.parse([])
        _robots[host] = rp
    return _robots[host].can_fetch(UA, url)


# --- Rezeptdaten aus HTML ---------------------------------------------------------------------------
def recipe_from_jsonld(page: str) -> dict | None:
    for m in re.finditer(r"<script[^>]+application/ld\+json[^>]*>(.*?)</script>", page, re.S):
        try:
            data = json.loads(m.group(1).strip())
        except Exception:
            continue
        stack = [data]
        while stack:
            x = stack.pop()
            if isinstance(x, list):
                stack.extend(x)
            elif isinstance(x, dict):
                t = x.get("@type")
                if "Recipe" in (t if isinstance(t, list) else [t]):
                    return x
                stack.extend(v for v in x.values() if isinstance(v, (list, dict)))
    return None


class MicrodataRecipe(HTMLParser):
    """Liest itemprop-Felder (Swissmilk nutzt Microdata statt JSON-LD)."""
    WANT = {"recipeYield", "recipeIngredient", "totalTime", "prepTime", "recipeCategory", "keywords", "calories", "proteinContent", "fatContent", "carbohydrateContent"}
    VOID = {"meta", "link", "img", "br", "input", "hr", "source"}

    def __init__(self):
        super().__init__()
        self.data: dict[str, list[str]] = {}
        self.capture: list[list] = []  # [prop, depth, parts]
        self.depth = 0
        self.h1: list[str] = []
        self.in_h1 = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        prop = a.get("itemprop")
        if tag == "h1":
            self.in_h1 = True
        if prop in self.WANT:
            if "content" in a or tag in self.VOID:
                self.data.setdefault(prop, []).append(a.get("content") or a.get("datetime") or "")
            else:
                self.capture.append([prop, self.depth, []])
        if tag not in self.VOID:
            self.depth += 1

    def handle_endtag(self, tag):
        if tag == "h1":
            self.in_h1 = False
        if tag in self.VOID:
            return
        self.depth -= 1
        while self.capture and self.capture[-1][1] >= self.depth:
            prop, _, parts = self.capture.pop()
            self.data.setdefault(prop, []).append(re.sub(r"\s+", " ", " ".join(parts)).strip())

    def handle_data(self, d):
        for c in self.capture:
            c[2].append(d)
        if self.in_h1:
            self.h1.append(d)


def recipe_from_microdata(page: str) -> dict | None:
    if not re.search(r'itemprop="recipeIngredient"', page, re.I):
        return None
    p = MicrodataRecipe()
    p.feed(page)
    d = p.data
    m = re.search(r'<meta property="og:title" content="([^"]+)"', page)
    title = html.unescape(m.group(1)).split(" | ")[0].strip() if m else clean_title(" ".join(p.h1))
    return {
        "name": title,
        "recipeYield": (d.get("recipeYield") or [""])[0] or (lambda m: f"{m.group(1)} Personen" if m else "")(re.search(r"numberOfPersons&quot;:\s*&quot;(\d+)", page)),
        "recipeIngredient": [x for x in d.get("recipeIngredient", []) if x],
        "totalTime": (d.get("totalTime") or [""])[0],
        "prepTime": (d.get("prepTime") or [""])[0],
        "recipeCategory": d.get("recipeCategory", []),
        "keywords": ", ".join(d.get("keywords", [])),
        "nutrition": {k: d[k][0] for k in ("calories", "proteinContent", "fatContent", "carbohydrateContent") if d.get(k)},
    }


def recipe_from_gemuese(page: str) -> dict | None:
    """gemuese.ch: keine schema.org-Daten; Zutaten als <li class="list__ingredient"> (Menge + Produkt), «Zutatenliste für 4 Personen»."""
    if "c-recipe-ingredients" not in page:
        return None
    strip = lambda x: re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", re.sub(r'<span class="brush">.*?</span>', "", x, flags=re.S)))).strip()
    lines = []
    for li in re.findall(r'<li class="list__ingredient">(.*?)</li>', page, re.S):
        q = re.search(r'ingredient__quantity">(.*?)</span>', li, re.S)
        prod = re.search(r'ingredient__product">(.*?)</span>\s*</li>|ingredient__product">(.*)', li + "</li>", re.S)
        name = strip((prod.group(1) or prod.group(2)) if prod else "")
        if name:
            lines.append(f"{strip(q.group(1)) if q else ''} {name}".strip())
    m = re.search(r"Zutatenliste f(?:&#xFC;|ü)r (\d+) Personen", page)
    t = re.search(r'<meta property="og:title" content="([^"]+)"', page) or re.search(r"<h1[^>]*>(.*?)</h1>", page, re.S)
    return {"name": re.sub(r"\s+Rezept$", "", strip(t.group(1)).split(" | ")[0]) if t else "", "recipeYield": f"{m.group(1)} Personen" if m else "",
            "recipeIngredient": lines, "totalTime": "", "recipeCategory": "", "keywords": ""}


def clean_title(t: str) -> str:
    t = re.sub(r"\s+", " ", t or "").strip()
    t = re.sub(r"^Navigieren auf [\w.]+\s*", "", t)
    t = re.sub(r"\s*Fusszeile$", "", t)
    return t.split(" | ")[0].strip()


def nutrition_of(n) -> dict | None:
    """«520 kcal», «32 g» → {kcal, protein, fat, carbs, src: "seite"}; gleiche Regel wie CORE.cleanNutrition (static/core.js)."""
    if isinstance(n, list):
        n = n[0] if n else None
    if not isinstance(n, dict):
        return None

    def num(v):
        m = re.search(r"\d+(?:[.,]\d+)?", str(v or ""))
        return float(m.group(0).replace(",", ".")) if m else None
    kcal = num(n.get("calories"))
    if kcal is not None and re.search(r"kj", str(n.get("calories")), re.I) and not re.search(r"kcal", str(n.get("calories")), re.I):
        kcal /= 4.184
    if kcal is None or not 30 < kcal < 3000:
        return None
    out = {"kcal": kcal, "protein": num(n.get("proteinContent")), "fat": num(n.get("fatContent")), "carbs": num(n.get("carbohydrateContent"))}
    return {**{k: (round(v) if v is not None and 0 <= v < 3000 else None) for k, v in out.items()}, "src": "seite"}


def extract(page: str) -> dict | None:
    r = recipe_from_jsonld(page) or recipe_from_microdata(page) or recipe_from_gemuese(page)
    if not r:
        return None

    def as_text(v):
        if isinstance(v, list):
            return ", ".join(as_text(x) for x in v)
        if isinstance(v, dict):
            return v.get("name") or v.get("@id") or ""
        return str(v or "")

    return {
        "name": html.unescape(as_text(r.get("name"))).strip(),
        "yield": as_text(r.get("recipeYield")),
        "ingredients": [html.unescape(as_text(i)) for i in (r.get("recipeIngredient") or [])],
        "totalTime": as_text(r.get("totalTime")),
        "prepTime": as_text(r.get("prepTime")),  # aktive Zeit (Rüsten/Kochen): «einfach» zählt nur sie (Joshua 25.11.)
        "category": as_text(r.get("recipeCategory")),
        "keywords": as_text(r.get("keywords")),
        "diet": as_text(r.get("suitableForDiet")),
        # Vorschaubild vorhanden? (nur ja/nein – das Bild selbst holt der WG-Server beim Anzeigen, nie ins Repo)
        "image": bool(r.get("image")) or bool(re.search(r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']https?://', page)),
        # Nährwerte pro Portion (schema.org NutritionInformation), nur Zahlen – die App schätzt sonst aus den Zutaten
        "nutrition": nutrition_of(r.get("nutrition")),
    }


# --- Schritte ---------------------------------------------------------------------------------------
def cmd_discover():
    CACHE.mkdir(exist_ok=True)
    rnd = random.Random(SEED)
    out = {}
    for site, cfg in SITES.items():
        try:
            xml = get(cfg["sitemap"], timeout=120)
        except Exception as e:
            print(f"{site}: Sitemap-Fehler {e}")
            continue
        locs = [u.strip() for u in re.findall(r"<loc>([^<]+)</loc>", xml)]
        recipes = [u for u in locs if re.match(cfg["match"], u)]
        slug = lambda u: urllib.parse.unquote(u.rstrip("/").split("/")[-1 if site != "migusto" else -2])
        good = [u for u in recipes if SLUG_GOOD.search(slug(u)) and not SLUG_BAD.search(slug(u))]
        rnd.shuffle(good)
        out[site] = good[:PER_SITE]
        print(f"{site}: {len(recipes)} Rezepte, {len(good)} passen zum Vorfilter, {len(out[site])} ausgewählt")
        time.sleep(DELAY_S)
    if EXTRA_URLS.exists():
        extra = [l.strip() for l in EXTRA_URLS.read_text(encoding="utf-8").splitlines() if l.strip() and not l.startswith("#")]
        out["extra"] = extra
        print(f"extra: {len(extra)} Einzel-Links")
    CANDIDATES.write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")


def cache_file(url: str) -> Path:
    return PAGES / (hashlib.sha1(url.encode()).hexdigest()[:16] + ".json")


def fetch_site(urls: list[str], log):
    for url in urls:
        f = cache_file(url)
        if f.exists():
            continue
        rec = {"url": url}
        try:
            if not allowed(url):
                rec["error"] = "robots.txt"
            else:
                r = extract(get(url))
                rec.update(r or {"error": "keine Rezeptdaten"})
        except Exception as e:
            rec["error"] = str(e)[:200]
        f.write_text(json.dumps(rec, ensure_ascii=False), encoding="utf-8")
        log(f"{'✗' if 'error' in rec else '✓'} {url}")
        time.sleep(DELAY_S)


def cmd_fetch():
    PAGES.mkdir(parents=True, exist_ok=True)
    cands = json.loads(CANDIDATES.read_text(encoding="utf-8"))
    lock = threading.Lock()

    def log(msg):
        with lock:
            print(msg, flush=True)

    # eine Warteschlange pro Website: parallel über Websites, höflich innerhalb einer Website
    threads = [threading.Thread(target=fetch_site, args=(urls, log)) for urls in cands.values()]
    for t in threads:
        t.start()
    for t in threads:
        t.join()


def iso_minutes(s: str) -> int | None:
    if not s:
        return None
    if re.match(r"^\d+$", s.strip()):
        return int(s)
    m = re.match(r"P(?:\d+D)?T?(?:(\d+)H)?(?:(\d+)M)?", s.strip())
    if not m or not (m.group(1) or m.group(2)):
        return None
    return int(m.group(1) or 0) * 60 + int(m.group(2) or 0)


def source_of(url: str) -> str:
    host = urllib.parse.urlparse(url).netloc
    for key in ("bettybossi", "migusto", "fooby", "swissmilk", "chefkoch", "gemuese", "kartoffel", "schweizerfleisch", "joelundmuriel"):
        if key in host:
            return key
    return host


def classify(raw: dict, min_servings: int = 2) -> dict | str:
    """Gibt ein App-Rezept zurück oder einen Ablehnungsgrund (str). min_servings=1 für Seiten mit Einzelportionen (Joël & Muriel)."""
    name = clean_title(raw.get("name") or "")
    lines = raw.get("ingredients") or []
    cat_kw = f"{raw.get('category', '')} {raw.get('keywords', '')}"
    if NOT_MAIN.search(name) or NOT_MAIN.search(raw.get("category", "")):
        return "kein Hauptgericht"
    if raw.get("category") and not MAIN_HINT.search(cat_kw) and re.search(r"vorspeise|beilage|apéro|snack|dessert|gebäck", cat_kw, re.I):
        return "Vorspeise/Beilage"
    m = re.search(r"(\d+)", raw.get("yield") or "")
    servings = int(m.group(1)) if m else 0
    if not min_servings <= servings <= 8:
        return f"Portionen unklar ({raw.get('yield')})"
    minutes = iso_minutes(raw.get("totalTime", ""))
    active = iso_minutes(raw.get("prepTime", ""))
    active = active if active and (not minutes or active < minutes) else 0  # nur wenn kürzer als total, sonst sagt es nichts
    if minutes and minutes > 120:
        return f"zu lang ({minutes} Min.)"
    ingredients = [i for i in (parse_ingredient(l) for l in lines) if i]
    if not 4 <= len(ingredients) <= 22:
        return f"{len(ingredients)} Zutaten"

    meat_lines = [l for l in lines + [name] if MEAT.search(l) and not MEAT_EXCEPTIONS.search(l)]
    animal_lines = [l for l in lines if ANIMAL.search(l) and not ANIMAL_EXCEPTIONS.search(l)]
    declared = raw.get("diet", "").lower()
    if meat_lines:
        diet = "fleisch"
    elif "vegan" in declared or not animal_lines:
        diet = "vegan"
    else:
        diet = "vegi"

    # Saison: Schnittmenge der verfügbaren Monate aller erkannten Saisongemüse
    months = set(range(1, 13))
    field_veg, veg_found = [], []
    for veg, (kws, field, available) in SEASON_VEG.items():
        hit = any(re.search(k if k.startswith("(?") else re.escape(k), l, re.I) and not NOT_FRESH.search(l) for k in kws for l in lines)
        if hit:
            veg_found.append(veg)
            months &= set(available)
            field_veg.append((veg, set(field)))
    if not months:
        return "Saison widersprüchlich"
    seasons = [s for s, ms in SEASONS.items() if len(months & set(ms)) >= 2]
    if not seasons:
        return "passt in keine Saison"
    # Saisonwörter im Titel schliessen andere Saisons aus ("Sommerliche Spätzli" nicht im Herbst)
    title_season = {
        "winter": r"winter|weihnacht|advent", "fruehling": r"frühling|frühlings|oster|spargel|bärlauch",
        "sommer": r"sommer|grill|erdbeer", "herbst": r"herbst|kürbis|wild\b|marroni",
    }
    named = [s for s, pat in title_season.items() if re.search(pat, name, re.I)]
    if named:
        seasons = [s for s in seasons if s in named] or seasons
    # Saison-Stärke: Freiland-frisch zählt 2, Lagerware 1
    strength = {}
    for s in seasons:
        ms = set(SEASONS[s])
        strength[s] = sum(2 if len(f & ms) >= 2 else 1 for veg, f in field_veg) + (2 if s in named else 0)

    rid = re.sub(r"[^a-z0-9]+", "-", name.lower().translate(str.maketrans("äöüéèàç", "aoueeac"))).strip("-")[:48]
    return {
        "id": f"{source_of(raw['url'])}-{rid}",
        "source_url": raw["url"],
        "source": source_of(raw["url"]),
        "title": name,
        "category": "import",
        "diet": diet,
        "servings": servings,
        "prep_time_min": minutes or 30,
        **({"active_min": active} if active else {}),
        "primary_vegetables": veg_found,
        "ingredients": ingredients,
        "season_months": sorted(months),
        **({"nutrition": raw["nutrition"]} if raw.get("nutrition") else {}),
        "seasons": seasons,
        "season_strength": strength,
    }


def cmd_build(per_season: int = 26):
    recipes, rejected = [], {}
    for f in sorted(PAGES.glob("*.json")):
        raw = json.loads(f.read_text(encoding="utf-8"))
        if "error" in raw:
            rejected[raw["url"]] = raw["error"]
            continue
        r = classify(raw)
        if isinstance(r, str):
            rejected[raw["url"]] = r
        else:
            recipes.append(r)

    # Doppelte Titel entfernen
    seen, unique = set(), []
    for r in recipes:
        key = re.sub(r"[^a-z]", "", r["title"].lower())
        if key not in seen:
            seen.add(key)
            unique.append(r)

    # Vorschlag: pro Saison ½ vegi (inkl. vegan) und ½ Fleisch, saisonal stärkste zuerst, Quellen gemischt
    proposed = {}
    for season in SEASONS:
        for diet_group in ("vegi", "fleisch"):
            pool = [r for r in unique if season in r["seasons"] and ((r["diet"] == "fleisch") == (diet_group == "fleisch"))]
            is_salad = lambda r: bool(re.search(r"salat|bowl", r["title"], re.I))
            pool.sort(key=lambda r: (is_salad(r), -r["season_strength"].get(season, 0), r["prep_time_min"] > 60, r["source"]))
            # Quellen abwechseln
            by_src: dict[str, list] = {}
            for r in pool:
                by_src.setdefault(r["source"], []).append(r)
            picked = []
            while len(picked) < per_season // 2 and any(by_src.values()):
                for src in list(by_src):
                    if by_src[src] and len(picked) < per_season // 2:
                        picked.append(by_src[src].pop(0))
            for r in picked:
                proposed.setdefault(r["id"], set()).add(season)

    for r in unique:
        r["proposed"] = r["id"] in proposed
        r["proposed_for"] = sorted(proposed.get(r["id"], []))

    STAGING.write_text(json.dumps({"recipes": unique, "rejected": rejected}, indent=1, ensure_ascii=False), encoding="utf-8")

    print(f"\n{len(unique)} brauchbare Rezepte, {len(rejected)} abgelehnt → {STAGING.name}")
    print(f"{'Saison':<10} {'vegi':>5} {'fleisch':>8}   (vorgeschlagen / verfügbar)")
    for s in SEASONS:
        v = [r for r in unique if s in r["seasons"] and r["diet"] != "fleisch"]
        m = [r for r in unique if s in r["seasons"] and r["diet"] == "fleisch"]
        pv = sum(1 for r in v if s in r["proposed_for"])
        pm = sum(1 for r in m if s in r["proposed_for"])
        print(f"{s:<10} {pv:>2}/{len(v):<3} {pm:>4}/{len(m):<3}")
    reasons: dict[str, int] = {}
    for why in rejected.values():
        k = re.sub(r"\(.*\)", "", why).strip()[:40]
        reasons[k] = reasons.get(k, 0) + 1
    print("Ablehnungsgründe:", dict(sorted(reasons.items(), key=lambda x: -x[1])[:8]))


def cmd_merge():
    """Vorgeschlagene (oder in tools/recipes_selected.json ausgewählte) Rezepte in die App übernehmen."""
    data = json.loads(STAGING.read_text(encoding="utf-8"))
    selected_file = ROOT / "recipes_selected.json"
    if selected_file.exists():
        ids = set(json.loads(selected_file.read_text(encoding="utf-8")))
        chosen = [r for r in data["recipes"] if r["id"] in ids]
    else:
        chosen = [r for r in data["recipes"] if r["proposed"]]
    keep = ("id", "source_url", "title", "category", "diet", "servings", "prep_time_min", "active_min", "primary_vegetables", "ingredients", "season_months", "nutrition")
    out = [{k: r[k] for k in keep if k in r} for r in sorted(chosen, key=lambda r: r["title"])]
    target = ROOT.parent / "static" / "recipes_imported.js"
    target.write_text(
        "// Automatisch erzeugt von tools/import_recipes.py merge – nicht von Hand bearbeiten.\n"
        "// Nur Fakten (Titel, Portionen, Zutaten); Zubereitung steht auf der verlinkten Originalseite.\n"
        "window.OBSONARE_IMPORTED = " + json.dumps(out, ensure_ascii=False, indent=0).replace("\n", "") + ";\n",
        encoding="utf-8",
    )
    print(f"{len(out)} Rezepte → {target.relative_to(ROOT.parent)}")


# Beilagen, Vorspeisen, Süsses, die der allgemeine Filter durchlässt (v.a. gemuese.ch): nicht in die Wochenwahl
SIDE = re.compile(r"\b(cuts|smashed|slaw|pie|crème|creme|beilage|dip|chips|fries|sticks|apfel-rettich|ketchup|aufstrich|crostini|bruschetta)\b|caramell?isiert|^(apfel|rettich)", re.I)


def cmd_add(per_site: int = 12):
    """Neue Seiten (NEW_SITES) ERGÄNZEN statt überschreiben: Kandidaten aus der Sitemap (höflich, je ~30), abrufen, prüfen,
    je Seite bis per_site Hauptgerichte (gemischt vegi/Fleisch, saisonal), an static/recipes_imported.js anhängen (ohne Doppelte)."""
    CACHE.mkdir(exist_ok=True)
    PAGES.mkdir(parents=True, exist_ok=True)
    rnd = random.Random(SEED)
    target = ROOT.parent / "static" / "recipes_imported.js"
    src = target.read_text(encoding="utf-8")
    existing = json.loads(src[src.index("["):src.rindex("]") + 1])
    have = {re.sub(r"[^a-z]", "", r["title"].lower()) for r in existing} | {r["source_url"] for r in existing}
    keep = ("id", "source_url", "title", "category", "diet", "servings", "prep_time_min", "active_min", "primary_vegetables", "ingredients", "season_months", "nutrition")
    added = []
    # ohne Angabe die neuen Seiten; mit Namen auch die grossen (Joshua 19.11.: mehr Rezepte, am liebsten mit Nährwerten)
    only = [a for a in sys.argv[2:] if a in SITES]
    for site in (only or NEW_SITES):
        cfg = SITES[site]
        xml = get(cfg["sitemap"], timeout=120)
        locs = [u.strip() for u in re.findall(r"<loc>([^<]+)</loc>", xml) if re.match(cfg["match"], u.strip())]
        rnd.shuffle(locs)
        n = int(__import__("os").environ.get("ADD_CHECK", "40"))
        fetch_site(locs[:n], lambda m: print(m, flush=True))
        ok, why = [], {}
        for u in locs[:n]:
            raw = json.loads(cache_file(u).read_text(encoding="utf-8"))
            if "error" not in raw:  # Preisangaben «(0.40 Fr.)» gehören nicht auf die Einkaufsliste
                raw["ingredients"] = [re.sub(r"\s*\(\s*\d+(?:[.,]\d+)?\s*Fr\.?\s*\)", "", l) for l in raw.get("ingredients", [])]
            r = raw if "error" in raw else classify(raw, min_servings=1 if site == "joelundmuriel" else 2)
            if not isinstance(r, str) and "error" not in r and SIDE.search(r["title"]):
                r = "Beilage/Vorspeise/Süsses"
            elif not isinstance(r, str) and "error" not in r and r["prep_time_min"] > MAX_MIN_ADD:
                r = f"über {MAX_MIN_ADD} Min."
            if isinstance(r, str) or "error" in r:
                k = r if isinstance(r, str) else r["error"]
                why[re.sub(r"\(.*\)", "", k).strip()[:30]] = why.get(re.sub(r"\(.*\)", "", k).strip()[:30], 0) + 1
            elif re.sub(r"[^a-z]", "", r["title"].lower()) not in have and r["source_url"] not in have:
                ok.append(r)
        # Rezepte mit Nährwerten der Seite zuerst (stabil sortiert, Zufallsreihenfolge bleibt sonst)
        ok.sort(key=lambda r: not r.get("nutrition"))
        # abwechselnd vegi / Fleisch, damit beide Seiten der WG etwas haben (bei schweizerfleisch natürlich fast nur Fleisch)
        veg = [r for r in ok if r["diet"] != "fleisch"]; meat = [r for r in ok if r["diet"] == "fleisch"]
        pick = []
        while len(pick) < per_site and (veg or meat):
            for lst in (veg, meat):
                if lst and len(pick) < per_site:
                    pick.append(lst.pop(0))
        for r in pick:
            have.add(re.sub(r"[^a-z]", "", r["title"].lower()))
        added += pick
        print(f"{site}: {len(locs)} Rezept-Links, {min(n, len(locs))} geprüft, {len(ok)} brauchbar, {len(pick)} übernommen; abgelehnt: {why}")
    out = existing + [{k: r[k] for k in keep if k in r} for r in sorted(added, key=lambda r: r["title"])]
    target.write_text(
        "// Automatisch erzeugt von tools/import_recipes.py merge/add – nicht von Hand bearbeiten.\n"
        "// Nur Fakten (Titel, Portionen, Zutaten); Zubereitung steht auf der verlinkten Originalseite.\n"
        "window.OBSONARE_IMPORTED = " + json.dumps(out, ensure_ascii=False, indent=0).replace("\n", "") + ";\n",
        encoding="utf-8",
    )
    print(f"{len(added)} Rezepte dazu, jetzt {len(out)} → {target.relative_to(ROOT.parent)}")


def cmd_nutrition():
    """Nährwerte (pro Portion, schema.org) für die schon übernommenen Rezepte nachtragen (Joshua 19.11.: erneutes Abrufen ok).
    Höflich wie fetch: robots.txt, pro Website eine Seite nach der anderen (DELAY_S), Websites parallel. Nur Zahlen, kein Text.
    Rezepte ohne Angaben bleiben ohne – die App schätzt dann aus den Zutaten (CORE.nutritionFor)."""
    sys.stdout.reconfigure(encoding="utf-8")  # Windows-Konsole (cp1252) kennt ✓ nicht – sonst bricht der Abruf einer Website ab
    target = ROOT.parent / "static" / "recipes_imported.js"
    src = target.read_text(encoding="utf-8")
    recipes = json.loads(src[src.index("["):src.rindex("]") + 1])
    todo: dict[str, list[dict]] = {}
    for r in recipes:
        if r.get("source_url") and not r.get("nutrition"):
            todo.setdefault(urllib.parse.urlparse(r["source_url"]).netloc, []).append(r)
    lock = threading.Lock()
    stats = {"ok": 0, "keine": 0, "fehler": 0}

    def run(lst):
        for r in lst:
            try:
                if not allowed(r["source_url"]):
                    raise RuntimeError("robots.txt")
                x = extract(get(r["source_url"]))
                n = x.get("nutrition") if x else None
                if n:
                    r["nutrition"] = n
                with lock:
                    stats["ok" if n else "keine"] += 1
                    print(("✓ " + r["title"] + " – " + str(n["kcal"]) + " kcal") if n else ("· " + r["title"]), flush=True)
            except Exception as e:
                with lock:
                    stats["fehler"] += 1
                    print(f"✗ {r['title']}: {str(e)[:80]}", flush=True)
            time.sleep(DELAY_S)

    threads = [threading.Thread(target=run, args=(lst,)) for lst in todo.values()]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    target.write_text(src[:src.index("[")] + json.dumps(recipes, ensure_ascii=False, indent=0).replace("\n", "") + ";\n", encoding="utf-8")
    print(f"Nährwerte: {stats['ok']} gefunden, {stats['keine']} ohne Angaben, {stats['fehler']} Fehler → {target.relative_to(ROOT.parent)}")


def month_season(month: int) -> str:
    return next(s for s, ms in SEASONS.items() if month in ms)


def pick_new(cands: list[dict], month: int, have: set[str], n: int = 3) -> list[dict]:
    """Aus geprüften Kandidaten n neue Znacht für den Monat wählen (rein, ohne Netz – tools/test_import_recipes.py).
    Nur was im Monat Saison hat und ein frisches Saisongemüse enthält, ≤ MAX_MIN_ADD Min., keine Doppelten (Titel/Link).
    Reihenfolge: stärkste Saison, mit Nährwerten der Seite zuerst; gemischt: zuerst je ein vegi und ein Fleisch."""
    season = month_season(month)
    key = lambda t: re.sub(r"[^a-z]", "", t.lower())
    ok, seen = [], set(have)
    for r in cands:
        if month not in r["season_months"] or r["season_strength"].get(season, 0) < 2 or r["prep_time_min"] > MAX_MIN_ADD or SIDE.search(r["title"]):
            continue
        if key(r["title"]) in seen or r["source_url"] in seen:
            continue
        seen |= {key(r["title"]), r["source_url"]}
        ok.append(r)
    ok.sort(key=lambda r: (-r["season_strength"].get(season, 0), not r.get("nutrition")))
    veg = [r for r in ok if r["diet"] != "fleisch"]
    meat = [r for r in ok if r["diet"] == "fleisch"]
    pick = [lst.pop(0) for lst in (veg, meat) if lst][:n]
    rest = sorted(veg + meat, key=lambda r: (-r["season_strength"].get(season, 0), not r.get("nutrition")))
    return pick + rest[: n - len(pick)]


def refresh_recipe(r: dict, page: str) -> list[str]:
    """Rezept mit der aktuellen Seite abgleichen. Gibt die geänderten Felder zurück (leer = gleich geblieben).
    Titel und id bleiben (Wochenwahl und Pläne speichern ids). Ernährung nur strenger («fleisch»), nie automatisch lockerer –
    dafür gab es zu viele falsche Treffer («Peperoniwürfelchen» = Felchen); lockerer nur von Hand."""
    x = extract(page)
    if not x:
        return []
    c = classify({**x, "url": r["source_url"]}, min_servings=1 if "joelundmuriel" in r["source_url"] else 2)
    if isinstance(c, str):
        return []
    changed = []
    for k in ("servings", "prep_time_min", "active_min", "ingredients", "nutrition"):
        if c.get(k) is not None and c.get(k) != r.get(k):
            r[k] = c[k]
            changed.append(k)
    if c["diet"] == "fleisch" and r["diet"] != "fleisch":
        r["diet"] = "fleisch"
        changed.append("diet")
    return changed


def cmd_monthly(n_new: int = 3, per_site: int = 15):
    """Einmal im Monat (GitHub Actions, .github/workflows/rezepte-monat.yml; CLAUDE.md «Rezepte = ein Katalog»):
    1. alle importierten Rezepte auf ihren Seiten abgleichen (Zutaten, Portionen, Zeit, Nährwerte); Seite weg (404/410) = Rezept weg
    2. drei neue Znacht suchen, die im NÄCHSTEN Monat Saison haben, und einfügen.
    Höflich: robots.txt, pro Website eine Seite nach der anderen (DELAY_S), Websites parallel. Bericht: tools/.cache/monatsbericht.md"""
    import datetime
    import os
    import urllib.error
    sys.stdout.reconfigure(encoding="utf-8")
    today = datetime.date.today()
    month = int(os.environ.get("MONTH") or (today.month % 12 + 1))
    target = ROOT.parent / "static" / "recipes_imported.js"
    src = target.read_text(encoding="utf-8")
    recipes = json.loads(src[src.index("["):src.rindex("]") + 1])
    lock = threading.Lock()
    rep = {"updated": [], "gone": [], "errors": [], "added": []}

    # 1. Abgleich
    by_host: dict[str, list[dict]] = {}
    for r in recipes:
        if r.get("source_url"):
            by_host.setdefault(urllib.parse.urlparse(r["source_url"]).netloc, []).append(r)

    def check(lst):
        for r in lst:
            try:
                if not allowed(r["source_url"]):
                    raise RuntimeError("robots.txt")
                changed = refresh_recipe(r, get(r["source_url"]))
                if changed:
                    with lock:
                        rep["updated"].append(f"{r['title']} ({', '.join(changed)})")
            except urllib.error.HTTPError as e:
                with lock:
                    (rep["gone"] if e.code in (404, 410) else rep["errors"]).append(f"{r['title']} – {e.code}")
                if e.code in (404, 410):
                    r["_gone"] = True
            except Exception as e:
                with lock:
                    rep["errors"].append(f"{r['title']} – {str(e)[:60]}")
            time.sleep(DELAY_S)

    threads = [threading.Thread(target=check, args=(lst,)) for lst in by_host.values()]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    recipes = [r for r in recipes if not r.pop("_gone", False)]

    # 2. Neue für den nächsten Monat: Stichprobe aus den Sitemaps (Zufall fest pro Monat), prüfen, auswählen
    rnd = random.Random(f"{today.year}-{month}")
    have = {re.sub(r"[^a-z]", "", r["title"].lower()) for r in recipes} | {r["source_url"] for r in recipes}
    cands: list[dict] = []

    def sample(site):
        cfg = SITES[site]
        try:
            xml = get(cfg["sitemap"], timeout=120)
        except Exception as e:
            with lock:
                rep["errors"].append(f"Sitemap {site} – {str(e)[:60]}")
            return
        locs = [u.strip() for u in re.findall(r"<loc>([^<]+)</loc>", xml) if re.match(cfg["match"], u.strip()) and u.strip() not in have]
        rnd_site = random.Random(f"{today.year}-{month}-{site}")
        good = [u for u in locs if SLUG_GOOD.search(u) and not SLUG_BAD.search(u)] or locs
        rnd_site.shuffle(good)
        for u in good[:per_site]:
            time.sleep(DELAY_S)
            try:
                if not allowed(u):
                    continue
                x = extract(get(u))
                c = classify({**x, "url": u}, min_servings=1 if site == "joelundmuriel" else 2) if x else "keine Rezeptdaten"
                if not isinstance(c, str):
                    with lock:
                        cands.append(c)
            except Exception:
                pass

    threads = [threading.Thread(target=sample, args=(s,)) for s in SITES]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    cands.sort(key=lambda r: r["source_url"])  # gleiche Reihenfolge unabhängig von den Threads
    rnd.shuffle(cands)
    keep = ("id", "source_url", "title", "category", "diet", "servings", "prep_time_min", "active_min", "primary_vegetables", "ingredients", "season_months", "nutrition")
    new = pick_new(cands, month, have, n_new)
    recipes += [{k: r[k] for k in keep if k in r} for r in new]
    rep["added"] = [f"{r['title']} ({r['diet']}, {r['prep_time_min']} Min.{', ' + str(r['nutrition']['kcal']) + ' kcal' if r.get('nutrition') else ''}) – {r['source_url']}" for r in new]

    target.write_text(src[:src.index("[")] + json.dumps(recipes, ensure_ascii=False, indent=0).replace("\n", "") + ";\n", encoding="utf-8")
    MONTHS_DE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"]
    lines = [f"## Rezepte-Monatsabgleich für {MONTHS_DE[month - 1]}", "",
             f"{len(recipes)} Rezepte · {len(rep['updated'])} aktualisiert · {len(rep['gone'])} entfernt (Seite weg) · {len(rep['added'])} neu · {len(rep['errors'])} nicht erreichbar", ""]
    for title, k in (("Neu", "added"), ("Aktualisiert", "updated"), ("Entfernt", "gone"), ("Nicht erreichbar (bleiben)", "errors")):
        if rep[k]:
            lines += [f"### {title}", *[f"- {x}" for x in rep[k]], ""]
    text = "\n".join(lines)
    CACHE.mkdir(exist_ok=True)
    (CACHE / "monatsbericht.md").write_text(text, encoding="utf-8")
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f:
            f.write(text + "\n")
    print(text)


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    {"discover": cmd_discover, "fetch": cmd_fetch, "build": cmd_build, "merge": cmd_merge, "add": cmd_add, "nutrition": cmd_nutrition, "monthly": cmd_monthly}.get(cmd, lambda: print(__doc__))()
