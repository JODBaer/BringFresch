# App-Karte – wer ruft wen?

Erzeugt von `node tools/build_app_karte.mjs` aus dem Code (nicht von Hand ändern, neu erzeugen). Eine Notiz pro Datei in [app-karte/](app-karte/app.md); in Obsidian zeigt die Graph-Ansicht damit die Abhängigkeiten. Als Karte: [App-Karte (Canvas)](app-karte.canvas). Befunde der Prüfung: [App-Prüfung](app-pruefung.md).

Stand: 24.12.2026 · 18 App-Skripte, 12 Worker-Dateien

## Wie die App zusammenhängt

Kein Bündler: `index.html` lädt alle Skripte nacheinander. Jedes `app_*.js` holt oben mit `const { … } = app;` was `app.js` anbietet und ruft andere Dateien über `app.name(…)` auf (erst nach dem Laden aller Dateien). Pfeil = «benutzt Funktionen von», Zahl = wie viele. Alle App-Skripte benutzen `app.js`, `core.js` und `store.js`; Pfeile dorthin sind weggelassen (Pfeile von `app.js` weg = Grundlage ruft Ansichten auf, z.B. in `refresh()`).

```mermaid
graph LR
  subgraph Grundlage["Grundlage"]
    core["core"]
    store["store"]
    app["app"]
  end
  subgraph Ansichten["Ansichten"]
    app_plan["app_plan"]
    app_einkauf["app_einkauf"]
    app_vorrat["app_vorrat"]
    app_hof["app_hof"]
    app_rezepte["app_rezepte"]
    app_wahl["app_wahl"]
    app_alle["app_alle"]
  end
  subgraph AbgleichServer["Abgleich & Server"]
    app_sync["app_sync"]
  end
  subgraph EinstellungenStart["Einstellungen & Start"]
    app_einstellungen["app_einstellungen"]
    app_einladen["app_einladen"]
    app_push["app_push"]
    app_theme["app_theme"]
    app_start["app_start"]
  end
  SRV[("WG-Server<br/>worker/src")]
  app -- 1 --> app_start
  app -- 5 --> app_sync
  app -- 2 --> app_plan
  app -- 1 --> app_einkauf
  app -- 1 --> app_einstellungen
  app_plan -- 4 --> app_wahl
  app_plan -- 2 --> app_sync
  app_plan -- 3 --> app_kochen
  app_plan -- 2 --> app_foto
  app_plan -- 1 --> app_alle
  app_plan -- 5 --> app_rezepte
  app_einkauf -- 7 --> app_vorrat
  app_einkauf -- 6 --> app_sync
  app_vorrat -- 3 --> app_einkauf
  app_vorrat -- 5 --> app_sync
  app_hof -- 1 --> app_rezepte
  app_hof -- 1 --> app_sync
  app_rezepte -- 2 --> app_plan
  app_rezepte -- 5 --> app_wahl
  app_rezepte -- 3 --> app_foto
  app_rezepte -- 3 --> app_sync
  app_rezepte -- 1 --> app_einlesen
  app_einlesen -- 2 --> app_rezepte
  app_einlesen -- 1 --> app_einstellungen
  app_einlesen -- 1 --> app_plan
  app_wahl -- 3 --> app_sync
  app_wahl -- 3 --> app_foto
  app_wahl -- 2 --> app_push
  app_wahl -- 1 --> app_alle
  app_wahl -- 4 --> app_plan
  app_wahl -- 1 --> app_einstellungen
  app_wahl -- 1 --> app_rezepte
  app_wahl -- 1 --> app_schritt
  app_foto -- 1 --> app_sync
  app_alle -- 2 --> app_wahl
  app_alle -- 2 --> app_rezepte
  app_alle -- 1 --> app_sync
  app_alle -- 2 --> app_plan
  app_sync -- 2 --> app_wahl
  app_sync -- 8 --> app_plan
  app_sync -- 3 --> app_rezepte
  app_sync -- 1 --> app_hof
  app_sync -- 1 --> app_einstellungen
  app_sync -- 1 --> app_foto
  app_sync -- 3 --> app_vorrat
  app_sync -- 1 --> app_einkauf
  app_einstellungen -- 16 --> app_sync
  app_einstellungen -- 2 --> app_plan
  app_einstellungen -- 1 --> app_push
  app_einstellungen -- 2 --> app_wahl
  app_einstellungen -- 2 --> app_einladen
  app_einladen -- 2 --> app_sync
  app_einladen -- 3 --> app_einstellungen
  app_einladen -- 1 --> app_wahl
  app_push -- 2 --> app_sync
  app_push -- 2 --> app_wahl
  app_theme -- 1 --> app_plan
  app_kochen -- 1 --> app_plan
  app_kochen -- 1 --> app_foto
  app_kochen -- 1 --> app_rezepte
  app_start -- 4 --> app_plan
  app_start -- 4 --> app_sync
  app_start -- 1 --> app_alle
  app_start -- 2 --> app_wahl
  app_start -- 1 --> app_rezepte
  app_start -- 3 --> app_einstellungen
  app_start -- 1 --> app_einladen
  app_start -- 1 --> app_push
  app_start -- 1 --> app_einlesen
  app_einkauf -.-> SRV
  app_vorrat -.-> SRV
  app_rezepte -.-> SRV
  app_wahl -.-> SRV
  app_foto -.-> SRV
  app_sync -.-> SRV
  app_einstellungen -.-> SRV
  app_einladen -.-> SRV
  app_push -.-> SRV
```

## Dateien

| Datei | Aufgabe | Zeilen | benutzt (ohne Grundlage) | wird benutzt von | Server |
|---|---|---|---|---|---|
| [core](app-karte/core.md) | reine Regeln (Woche, Portionen, Zutaten, Einkaufsliste). Kein Bildschirm, kein Speicher, kein Netz. | 1758 | – | alle + Worker | – |
| [store](app-karte/store.md) | Speicher auf dem Handy (localStorage) an einer Stelle: alle Schlüssel, Lesen, Schreiben, Löschen. | 109 | – | alle | – |
| [app](app-karte/app.md) | WG-Menüplaner mit Schweizer Saisongemüse und Bring!-Übergabe. | 456 | [app_start](app-karte/app_start.md), [app_sync](app-karte/app_sync.md), [app_plan](app-karte/app_plan.md), [app_einkauf](app-karte/app_einkauf.md), [app_einstellungen](app-karte/app_einstellungen.md) | [app_plan](app-karte/app_plan.md), [app_einkauf](app-karte/app_einkauf.md), [app_vorrat](app-karte/app_vorrat.md), [app_hof](app-karte/app_hof.md), [app_rezepte](app-karte/app_rezepte.md), [app_einlesen](app-karte/app_einlesen.md), [app_wahl](app-karte/app_wahl.md), [app_foto](app-karte/app_foto.md), [app_alle](app-karte/app_alle.md), [app_sync](app-karte/app_sync.md), [app_einstellungen](app-karte/app_einstellungen.md), [app_einladen](app-karte/app_einladen.md), [app_push](app-karte/app_push.md), [app_theme](app-karte/app_theme.md), [app_schritt](app-karte/app_schritt.md), [app_kochen](app-karte/app_kochen.md), [app_start](app-karte/app_start.md) | – |
| [app_plan](app-karte/app_plan.md) | Plan-Ansicht: Kopf, Tage (auf/zu, Esser, Reste, Zeit), Menü-Blatt «Gericht wechseln», Dichte d1–d3, | 930 | [app_wahl](app-karte/app_wahl.md), [app_sync](app-karte/app_sync.md), [app_kochen](app-karte/app_kochen.md), [app_foto](app-karte/app_foto.md), [app_alle](app-karte/app_alle.md), [app_rezepte](app-karte/app_rezepte.md) | [app](app-karte/app.md), [app_rezepte](app-karte/app_rezepte.md), [app_einlesen](app-karte/app_einlesen.md), [app_wahl](app-karte/app_wahl.md), [app_alle](app-karte/app_alle.md), [app_sync](app-karte/app_sync.md), [app_einstellungen](app-karte/app_einstellungen.md), [app_theme](app-karte/app_theme.md), [app_kochen](app-karte/app_kochen.md), [app_start](app-karte/app_start.md) | – |
| [app_einkauf](app-karte/app_einkauf.md) | Einkauf: Liste (zu kaufen / auf Bring! / Grundvorrat), kopieren, Bring! füllen per Teilen/Kopieren. | 212 | [app_vorrat](app-karte/app_vorrat.md), [app_sync](app-karte/app_sync.md) | [app](app-karte/app.md), [app_vorrat](app-karte/app_vorrat.md), [app_sync](app-karte/app_sync.md) | `/bring/list` `/bring/remove` `/bring/sync` `/bring/unbuy` |
| [app_vorrat](app-karte/app_vorrat.md) | Grundvorrat (Variante C, docs/design/grundvorrat-varianten.html): Mengen pro Artikel, Knappes und | 629 | [app_einkauf](app-karte/app_einkauf.md), [app_sync](app-karte/app_sync.md) | [app_einkauf](app-karte/app_einkauf.md), [app_sync](app-karte/app_sync.md) | `/bring/list` `/bring/remove` `/bring/sync` |
| [app_hof](app-karte/app_hof.md) | Hofläden & Märkte (keine Karte). Oben «Am nächsten» und «Lieblings», dann Spezialmärkte der nächsten Wochen, | 172 | [app_rezepte](app-karte/app_rezepte.md), [app_sync](app-karte/app_sync.md) | [app_sync](app-karte/app_sync.md) | – |
| [app_rezepte](app-karte/app_rezepte.md) | Rezepte & Saison: Saisonliste, Rezeptsuche, Katalog (Gericht wählen), eigenes Rezept, Webseiten, | 525 | [app_plan](app-karte/app_plan.md), [app_wahl](app-karte/app_wahl.md), [app_foto](app-karte/app_foto.md), [app_sync](app-karte/app_sync.md), [app_einlesen](app-karte/app_einlesen.md) | [app_plan](app-karte/app_plan.md), [app_hof](app-karte/app_hof.md), [app_einlesen](app-karte/app_einlesen.md), [app_wahl](app-karte/app_wahl.md), [app_alle](app-karte/app_alle.md), [app_sync](app-karte/app_sync.md), [app_kochen](app-karte/app_kochen.md), [app_start](app-karte/app_start.md) | `/recipe` |
| [app_einlesen](app-karte/app_einlesen.md) | Rezept einlesen («+ Einfügen»: Foto mit KI, Text) und eigene Rezepte lesen (#readDialog). plan.md Schritt 5. | 148 | [app_rezepte](app-karte/app_rezepte.md), [app_einstellungen](app-karte/app_einstellungen.md), [app_plan](app-karte/app_plan.md) | [app_rezepte](app-karte/app_rezepte.md), [app_start](app-karte/app_start.md) | – |
| [app_wahl](app-karte/app_wahl.md) | Wochenwahl (Memory): 14 Saison-Gerichte, Stimmen der WG, Bilder, Top 7 -> Plan, Pop-up beim Start. | 608 | [app_sync](app-karte/app_sync.md), [app_foto](app-karte/app_foto.md), [app_push](app-karte/app_push.md), [app_alle](app-karte/app_alle.md), [app_plan](app-karte/app_plan.md), [app_einstellungen](app-karte/app_einstellungen.md), [app_rezepte](app-karte/app_rezepte.md), [app_schritt](app-karte/app_schritt.md) | [app_plan](app-karte/app_plan.md), [app_rezepte](app-karte/app_rezepte.md), [app_alle](app-karte/app_alle.md), [app_sync](app-karte/app_sync.md), [app_einstellungen](app-karte/app_einstellungen.md), [app_einladen](app-karte/app_einladen.md), [app_push](app-karte/app_push.md), [app_start](app-karte/app_start.md) | `/img` `/week` |
| [app_foto](app-karte/app_foto.md) | eigene Fotos zu Gerichten (Joshua 24.12.): aufnehmen oder aus der Galerie, im Rezept-Formular und nach «gekoch | 273 | [app_sync](app-karte/app_sync.md) | [app_plan](app-karte/app_plan.md), [app_rezepte](app-karte/app_rezepte.md), [app_wahl](app-karte/app_wahl.md), [app_sync](app-karte/app_sync.md), [app_kochen](app-karte/app_kochen.md) | `/foto` `/fotos` |
| [app_alle](app-karte/app_alle.md) | Reiter Rezepte = «Alle Rezepte» (Joshua 14.11. / 25.11., Entwurf docs/design/review-2511-entwurf.html): | 239 | [app_wahl](app-karte/app_wahl.md), [app_rezepte](app-karte/app_rezepte.md), [app_sync](app-karte/app_sync.md), [app_plan](app-karte/app_plan.md) | [app_plan](app-karte/app_plan.md), [app_wahl](app-karte/app_wahl.md), [app_start](app-karte/app_start.md) | – |
| [app_sync](app-karte/app_sync.md) | Abgleich mit dem WG-Server (Cloudflare Worker): Verbindung, Plan / nächste Woche / Vorrat / Einstellungen | 586 | [app_wahl](app-karte/app_wahl.md), [app_plan](app-karte/app_plan.md), [app_rezepte](app-karte/app_rezepte.md), [app_hof](app-karte/app_hof.md), [app_einstellungen](app-karte/app_einstellungen.md), [app_foto](app-karte/app_foto.md), [app_vorrat](app-karte/app_vorrat.md), [app_einkauf](app-karte/app_einkauf.md) | [app](app-karte/app.md), [app_plan](app-karte/app_plan.md), [app_einkauf](app-karte/app_einkauf.md), [app_vorrat](app-karte/app_vorrat.md), [app_hof](app-karte/app_hof.md), [app_rezepte](app-karte/app_rezepte.md), [app_wahl](app-karte/app_wahl.md), [app_foto](app-karte/app_foto.md), [app_alle](app-karte/app_alle.md), [app_einstellungen](app-karte/app_einstellungen.md), [app_einladen](app-karte/app_einladen.md), [app_push](app-karte/app_push.md), [app_start](app-karte/app_start.md) | `/bring/list` `/bring/remove` `/bring/sync` `/plan` `/popular` `/recipes/shared` `/settings` `/vorrat` |
| [app_einstellungen](app-karte/app_einstellungen.md) | Einstellungen + Willkommen: Mitbewohner, Anwesenheit, «Du bist», Verbindung (WG + PIN), | 512 | [app_sync](app-karte/app_sync.md), [app_plan](app-karte/app_plan.md), [app_push](app-karte/app_push.md), [app_wahl](app-karte/app_wahl.md), [app_einladen](app-karte/app_einladen.md) | [app](app-karte/app.md), [app_einlesen](app-karte/app_einlesen.md), [app_wahl](app-karte/app_wahl.md), [app_sync](app-karte/app_sync.md), [app_einladen](app-karte/app_einladen.md), [app_start](app-karte/app_start.md) | `/bring/list` `/bring/lists` `/bring/target` `/cal-link` `/settings` `/wg` |
| [app_einladen](app-karte/app_einladen.md) | Erster Start in 3 Schritten (plan.md Schritt 1, Entwurf docs/design/erster-start-entwurf.html, Joshua 25.11.): | 172 | [app_sync](app-karte/app_sync.md), [app_einstellungen](app-karte/app_einstellungen.md), [app_wahl](app-karte/app_wahl.md) | [app_einstellungen](app-karte/app_einstellungen.md), [app_start](app-karte/app_start.md) | `/bring/lists` `/bring/target` `/invite` `/join` |
| [app_push](app-karte/app_push.md) | Benachrichtigungen (Joshua 19.11.): Karte unter Einstellungen (pro Handy) und «Anstupsen» in der Wochenwahl. | 269 | [app_sync](app-karte/app_sync.md), [app_wahl](app-karte/app_wahl.md) | [app_wahl](app-karte/app_wahl.md), [app_einstellungen](app-karte/app_einstellungen.md), [app_start](app-karte/app_start.md) | `/erinnerung` `/push` `/push/key` `/push/off` `/week` |
| [app_theme](app-karte/app_theme.md) | Theme: Formen, Stil iPhone (Glas) / Android (Material 3), Farben (Akzent, Hintergrund), Hell/Dunkel. | 205 | [app_plan](app-karte/app_plan.md) | – | – |
| [app_schritt](app-karte/app_schritt.md) | Wochenwahl-Knopf im Plan (Joshua 16.12.): ein kleiner Kalender schwebt unten links (#openVoteBtn), nur auf dem | 25 | – | [app_wahl](app-karte/app_wahl.md) | – |
| [app_kochen](app-karte/app_kochen.md) | Kochseite (Plan: Tag aufklappen → «Kochen»): Zutaten gross und schon für die Portionen des Tages gerechnet, | 101 | [app_plan](app-karte/app_plan.md), [app_foto](app-karte/app_foto.md), [app_rezepte](app-karte/app_rezepte.md) | [app_plan](app-karte/app_plan.md) | – |
| [app_start](app-karte/app_start.md) | Start: Dialoge schliessen, Navigation (Tabs), Plan laden (Link, Wochenwechsel), erstes Zeichnen, Service Worke | 156 | [app_plan](app-karte/app_plan.md), [app_sync](app-karte/app_sync.md), [app_alle](app-karte/app_alle.md), [app_wahl](app-karte/app_wahl.md), [app_rezepte](app-karte/app_rezepte.md), [app_einstellungen](app-karte/app_einstellungen.md), [app_einladen](app-karte/app_einladen.md), [app_push](app-karte/app_push.md), [app_einlesen](app-karte/app_einlesen.md) | [app](app-karte/app.md) | – |

## Worker

```mermaid
graph LR
  w_auth["auth"] --> w_http["http"]
  w_bring["bring"] --> w_http["http"]
  w_bring["bring"] --> w_auth["auth"]
  w_einladung["einladung"] --> w_http["http"]
  w_fotos["fotos"] --> w_http["http"]
  w_fotos["fotos"] --> w_rezept["rezept"]
  w_freigabe["freigabe"] --> w_http["http"]
  w_index["index"] --> w_einladung["einladung"]
  w_index["index"] --> w_http["http"]
  w_index["index"] --> w_auth["auth"]
  w_index["index"] --> w_speicher["speicher"]
  w_index["index"] --> w_bring["bring"]
  w_index["index"] --> w_kalender["kalender"]
  w_index["index"] --> w_fotos["fotos"]
  w_index["index"] --> w_rezept["rezept"]
  w_index["index"] --> w_geteilt["geteilt"]
  w_index["index"] --> w_freigabe["freigabe"]
  w_index["index"] --> w_push["push"]
  w_kalender["kalender"] --> w_auth["auth"]
  w_push["push"] --> w_http["http"]
  w_push["push"] --> w_auth["auth"]
  w_push["push"] --> w_bring["bring"]
  w_push["push"] --> w_speicher["speicher"]
  w_rezept["rezept"] --> w_http["http"]
  w_speicher["speicher"] --> w_http["http"]
```

| Endpunkt | Datei | aufgerufen von |
|---|---|---|
| `/backup` | [index](app-karte/worker-index.md) | – (Kurzbefehl, Kalender, Werkzeug oder Test-Server) |
| `/bring/list` | [index](app-karte/worker-index.md) | [app_einkauf](app-karte/app_einkauf.md), [app_vorrat](app-karte/app_vorrat.md), [app_sync](app-karte/app_sync.md), [app_einstellungen](app-karte/app_einstellungen.md) |
| `/bring/lists` | [index](app-karte/worker-index.md) | [app_einstellungen](app-karte/app_einstellungen.md), [app_einladen](app-karte/app_einladen.md) |
| `/bring/remove` | [index](app-karte/worker-index.md) | [app_einkauf](app-karte/app_einkauf.md), [app_vorrat](app-karte/app_vorrat.md), [app_sync](app-karte/app_sync.md) |
| `/bring/sync` | [index](app-karte/worker-index.md) | [app_einkauf](app-karte/app_einkauf.md), [app_vorrat](app-karte/app_vorrat.md), [app_sync](app-karte/app_sync.md) |
| `/bring/target` | [index](app-karte/worker-index.md) | [app_einstellungen](app-karte/app_einstellungen.md), [app_einladen](app-karte/app_einladen.md) |
| `/bring/unbuy` | [index](app-karte/worker-index.md) | [app_einkauf](app-karte/app_einkauf.md) |
| `/cal` | [index](app-karte/worker-index.md) | – (Kurzbefehl, Kalender, Werkzeug oder Test-Server) |
| `/cal-link` | [index](app-karte/worker-index.md) | [app_einstellungen](app-karte/app_einstellungen.md) |
| `/erinnerung` | [index](app-karte/worker-index.md), [push](app-karte/worker-push.md) | [app_push](app-karte/app_push.md) |
| `/foto` | [index](app-karte/worker-index.md) | [app_foto](app-karte/app_foto.md) |
| `/fotos` | [index](app-karte/worker-index.md) | [app_foto](app-karte/app_foto.md) |
| `/health` | [index](app-karte/worker-index.md) | – (Kurzbefehl, Kalender, Werkzeug oder Test-Server) |
| `/img` | [index](app-karte/worker-index.md) | [app_wahl](app-karte/app_wahl.md) |
| `/invite` | [index](app-karte/worker-index.md) | [app_einladen](app-karte/app_einladen.md) |
| `/join` | [index](app-karte/worker-index.md) | [app_einladen](app-karte/app_einladen.md) |
| `/plan` | [index](app-karte/worker-index.md) | [app_sync](app-karte/app_sync.md) |
| `/popular` | [index](app-karte/worker-index.md) | [app_sync](app-karte/app_sync.md) |
| `/push` | [push](app-karte/worker-push.md) | [app_push](app-karte/app_push.md) |
| `/push/key` | [push](app-karte/worker-push.md) | [app_push](app-karte/app_push.md) |
| `/push/off` | [push](app-karte/worker-push.md) | [app_push](app-karte/app_push.md) |
| `/recipe` | [index](app-karte/worker-index.md) | [app_rezepte](app-karte/app_rezepte.md) |
| `/recipes/shared` | [index](app-karte/worker-index.md) | [app_sync](app-karte/app_sync.md) |
| `/release/approve` | [freigabe](app-karte/worker-freigabe.md) | – (Kurzbefehl, Kalender, Werkzeug oder Test-Server) |
| `/release/issue` | [freigabe](app-karte/worker-freigabe.md) | – (Kurzbefehl, Kalender, Werkzeug oder Test-Server) |
| `/release/status` | [freigabe](app-karte/worker-freigabe.md) | – (Kurzbefehl, Kalender, Werkzeug oder Test-Server) |
| `/settings` | [index](app-karte/worker-index.md) | [app_sync](app-karte/app_sync.md), [app_einstellungen](app-karte/app_einstellungen.md) |
| `/vorrat` | [index](app-karte/worker-index.md) | [app_sync](app-karte/app_sync.md) |
| `/week` | [index](app-karte/worker-index.md), [push](app-karte/worker-push.md) | [app_wahl](app-karte/app_wahl.md), [app_push](app-karte/app_push.md) |
| `/wg` | [index](app-karte/worker-index.md) | [app_einstellungen](app-karte/app_einstellungen.md) |

## Daten-Dateien

[standalone_data.js](app-karte/standalone_data.md) · [recipes_imported.js](app-karte/recipes_imported.md) · [bring_catalog.js](app-karte/bring_catalog.md) · [recipe_importer.js](app-karte/recipe_importer.md) · [hoflaeden.js](app-karte/hoflaeden.md) · [maerkte_spezial.js](app-karte/maerkte_spezial.md) · [app_einlesen.js](app-karte/app_einlesen.md) · [app_foto.js](app-karte/app_foto.md) · [app_schritt.js](app-karte/app_schritt.md) · [app_kochen.js](app-karte/app_kochen.md)

---
Zurück: [Übersicht](uebersicht.md)
