# Obsonare – Übersicht

Startseite für die Doku. Funktioniert auf GitHub (Graphen werden gezeichnet) und in **Obsidian**: Ordner `BringFresch` als Vault öffnen, diese Seite anheften, Graph-Ansicht zeigt alle Dokumente, die von hier aus verlinkt sind. Links sind normale Markdown-Links (keine `[[…]]`), damit sie auf GitHub auch gehen.

In Obsidian als Karte: [Doku-Karte](doku-karte.canvas) (Notizen nach Thema, Pfeile = Links).

Code statt Doku: [App-Karte](app-karte.md) (wer ruft wen, eine Notiz pro Datei, als Karte: [app-karte.canvas](app-karte.canvas)) · Befunde: [App-Prüfung](app-pruefung.md)

Stand: 24.12.2026 · aktueller Stand und nächster Schritt: [Übergabe – Stand](uebergabe-stand.md)

## Dokumente

```mermaid
graph LR
  U[Übersicht] --> S[Übergabe – Stand]
  U --> CM[CLAUDE.md]
  U --> P[plan.md]
  U --> E[entscheide.md]
  U --> R[README.md]
  S --> O2[Obsonare 2.0.0]
  O2 --> UZ[Umzug Obsonare]
  P --> PB[Plan Benachrichtigungen]
  P --> PH[Plan Hofläden]
  P --> D1[Plan D1]
  P --> RF[Refactoring-Plan]
  U --> T[Teststrategie]
  U --> DS[Design-Entwürfe]
  S --> UA[ältere Übergaben]
```

| Bereich | Dokument |
|---|---|
| **Einstieg** | [Übergabe – Stand](uebergabe-stand.md) · [CLAUDE.md](../CLAUDE.md) (Regeln, Fachregeln, Befehle) · [README](../README.md) |
| **Planung** | [plan.md](../plan.md) · [Entscheide](../entscheide.md) · [Plan D1](plan-d1.md) · [Refactoring-Plan](refactoring-plan.md) |
| **Pläne einzelner Funktionen** | [Benachrichtigungen](plan/benachrichtigungen.md) · [Hofläden-Übersicht](plan/hoflaeden-uebersicht.md) |
| **Obsonare 2.0.0** | [Übergabe Obsonare 2](uebergabe-obsonare-2.md) · [Umzug Obsonare](umzug-obsonare.md) |
| **Code** | [App-Karte](app-karte.md) (aus dem Code erzeugt: `node tools/build_app_karte.mjs`) · [App-Karte als Canvas](app-karte.canvas) · [App-Prüfung 10.12.](app-pruefung.md) |
| **Tests** | [Teststrategie](teststrategie.md) |
| **Design** | [Plan-Redesign (massgeblich)](design/Obsonare-Plan-Redesign.md) · HTML-Entwürfe in `design/` (im Browser öffnen), Architektur interaktiv: `design/obsonare-architektur.html` |
| **Ältere Übergaben** | [Umbau](uebergabe-umbau.md) · [v2](uebergabe-v2.md) · [Extras & Rezepte](uebergabe-extras-rezepte.md) |

## Pläne für Claude

| Datei | Worum es geht | Stand 24.12.2026 |
|---|---|---|
| [plan.md](../plan.md) | Hauptplan: 8 UX-Schritte, Rückmeldungen, Ideen | **läuft**: 0, 1, 2 erledigt (Karte aus 2 wieder entfernt), 3 und 7 teilweise, 5 bis auf Reste-Rezept und Android «Teilen» gebaut, 6 gebaut (ohne Timer), 4 offen |
| [Übergabe – Stand](uebergabe-stand.md) | Was gerade gilt und was als Nächstes kommt | **aktuell**, hier anfangen |
| [Übergabe Obsonare 2](uebergabe-obsonare-2.md) · [Umzug Obsonare](umzug-obsonare.md) | Umbenennung und neue Adresse | **grösstenteils überholt**: Name ist seit 24.12. «BringFresh», Adresse `obsonare.pages.dev` ist vorbereitet; vom Umbau 2.0.0 bliebe nur der Speicher-Umzug |
| [Extras & Rezepte](uebergabe-extras-rezepte.md) | Salate als Hauptgang, «+ Extra» pro Tag | **nicht gebaut**, eine Frage an Joshua offen |
| [Plan D1](plan-d1.md) | Umzug auf eine SQL-Datenbank | **zurückgestellt**, heute nicht nötig |
| [Refactoring-Plan](refactoring-plan.md) | Umbau des Codes | **erledigt** bis auf echte Browser-Module |
| [Benachrichtigungen](plan/benachrichtigungen.md) | Meldungen aufs Handy | **gebaut** |
| [Hofläden-Übersicht](plan/hoflaeden-uebersicht.md) | Hofläden und Märkte | **gebaut** |
| [App-Prüfung](app-pruefung.md) | Befunde vom 10.12. | **erledigt** |
| [Umbau](uebergabe-umbau.md) · [v2](uebergabe-v2.md) | ältere Übergaben | **Verlauf** |

## Architektur

```mermaid
graph TB
  subgraph Handy["Handy – PWA (static/, GitHub Pages)"]
    APP["App-Skripte app*.js<br/>(Namensraum BF_APP)"]
    CORE["core.js – reine Regeln (BF_CORE)"]
    STORE["store.js – localStorage (BF_STORE)"]
    DATA["standalone_data.js · recipes_imported.js<br/>bring_catalog.js · hoflaeden.js"]
    SW["sw.js – Offline-Cache"]
    APP --> CORE
    APP --> STORE
    APP --> DATA
  end
  subgraph Worker["Cloudflare Worker (worker/src)"]
    IDX["index.js – Endpunkte"]
    AUTH["auth.js – WG, PIN, Sperre"]
    SP["speicher.js – Abgleich, Sicherung"]
    BR["bring.js – Bot"]
    KAL["kalender.js – iCal"]
    REZ["rezept.js – Link-Import, Bilder"]
    GE["geteilt.js – geteilte Rezepte"]
    PU["push.js – Web Push"]
    EIN["einladung.js – Einladungslink"]
    IDX --> AUTH & SP & BR & KAL & REZ & GE & PU & EIN
  end
  KV[("KV-Speicher")]
  BRING[("Bring!-Liste")]
  TOOLS["tools/import_recipes.py<br/>Monatsabgleich (GitHub Actions)"]
  APP -- "X-WG + X-WG-PIN" --> IDX
  IDX -. "import" .-> CORE
  SP --> KV
  BR --> BRING
  TOOLS --> DATA
```

## App-Skripte (Ladereihenfolge in `index.html`)

```mermaid
graph LR
  c[core.js] --> s[store.js] --> a[app.js]
  a --> pl[app_plan] --> ek[app_einkauf] --> vo[app_vorrat] --> ho[app_hof]
  ho --> re[app_rezepte] --> wa[app_wahl] --> al[app_alle] --> sy[app_sync]
  sy --> es[app_einstellungen] --> ei[app_einladen] --> pu[app_push] --> th[app_theme] --> st[app_start]
```

`app.js` = Grundlage (`state`, `refresh()`, `subscribe`), jede weitere Datei holt sich daraus, was sie braucht. Neue Datei → `index.html` + `STATIC_ASSETS` in `sw.js`.

## Wochenablauf

```mermaid
graph LR
  W["Wochenwahl<br/>14 Saison-Gerichte"] --> R["Ranking<br/>Top 7 → Tage"]
  R --> P["Plan<br/>Esser, Gäste, Puffer"]
  P --> E["Einkauf<br/>nach Gericht"]
  V["Grundvorrat"] --> E
  E --> B["Bring! füllen<br/>(Bot)"]
  R -. "Platz 8+" .-> W
```

## Abgleich zwischen Handys

```mermaid
sequenceDiagram
  participant A as Handy A
  participant W as Worker
  participant B as Handy B
  A->>W: speichern (base = letzter Stand)
  W-->>A: ok, neuer Stempel
  B->>W: speichern (base = alter Stand)
  W-->>B: 409 – jemand war schneller
  B->>B: zusammenführen (pro Tag / Artikel)
  B->>W: speichern (base = neuer Stand)
  W-->>B: ok
```

## Worker-Endpunkte

`/settings` · `/plan` (+ `/plan/:week`) · `/vorrat` · `/popular` · `/recipe` · `/recipes/shared` · `/img` · `/invite` + `/join/:id` · `/bring/lists` · `/bring/list` · `/bring/target` · `/bring/sync` · `/bring/remove` · `/cal-link` + `/cal/:token.ics` · `/erinnerung/:token` · `/backup` · `/health` · `/release/…` (nur Test-Server)
