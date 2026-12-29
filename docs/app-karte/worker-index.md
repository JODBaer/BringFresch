# worker/index.js

*Obsonare Worker: kleine Brücke zwischen der Handy-App und Bring! + gemeinsamer WG-Speicher.*

`worker/src/index.js` · 207 Zeilen

## Importiert

- [worker/einladung.js](worker-einladung.md)
- [worker/neue_wg.js](worker-neue_wg.md)
- [worker/http.js](worker-http.md)
- [worker/auth.js](worker-auth.md)
- [worker/speicher.js](worker-speicher.md)
- [worker/bring.js](worker-bring.md)
- [worker/kalender.js](worker-kalender.md)
- [worker/rezept.js](worker-rezept.md)
- [worker/geteilt.js](worker-geteilt.md)
- [worker/freigabe.js](worker-freigabe.md)
- [worker/push.js](worker-push.md)

## Importiert von

- niemandem (Einstieg)

## Endpunkte

- `/backup` ← keine App-Datei (Kurzbefehl, Kalender, Werkzeug oder Test-Server)
- `/bring/list` ← [app_einkauf.js](app_einkauf.md), [app_vorrat.js](app_vorrat.md), [app_sync.js](app_sync.md), [app_einstellungen.js](app_einstellungen.md)
- `/bring/lists` ← [app_einstellungen.js](app_einstellungen.md), [app_einladen.js](app_einladen.md)
- `/bring/remove` ← [app_einkauf.js](app_einkauf.md), [app_vorrat.js](app_vorrat.md), [app_sync.js](app_sync.md)
- `/bring/sync` ← [app_einkauf.js](app_einkauf.md), [app_vorrat.js](app_vorrat.md), [app_sync.js](app_sync.md)
- `/bring/target` ← [app_einstellungen.js](app_einstellungen.md), [app_einladen.js](app_einladen.md)
- `/bring/unbuy` ← [app_einkauf.js](app_einkauf.md)
- `/cal` ← keine App-Datei (Kurzbefehl, Kalender, Werkzeug oder Test-Server)
- `/cal-link` ← [app_einstellungen.js](app_einstellungen.md)
- `/erinnerung` ← [app_push.js](app_push.md)
- `/health` ← keine App-Datei (Kurzbefehl, Kalender, Werkzeug oder Test-Server)
- `/img` ← [app_wahl.js](app_wahl.md)
- `/invite` ← [app_einladen.js](app_einladen.md)
- `/join` ← [app_einladen.js](app_einladen.md)
- `/plan` ← [app_sync.js](app_sync.md)
- `/popular` ← [app_sync.js](app_sync.md)
- `/recipe` ← [app_rezepte.js](app_rezepte.md)
- `/recipes/shared` ← [app_sync.js](app_sync.md)
- `/settings` ← [app_sync.js](app_sync.md), [app_einstellungen.js](app_einstellungen.md)
- `/vorrat` ← [app_sync.js](app_sync.md)
- `/week` ← [app_wahl.js](app_wahl.md), [app_push.js](app_push.md)
- `/wg` ← [app_einstellungen.js](app_einstellungen.md)
- `/wgs` ← keine App-Datei (Kurzbefehl, Kalender, Werkzeug oder Test-Server)

---
Zurück: [App-Karte](../app-karte.md)
