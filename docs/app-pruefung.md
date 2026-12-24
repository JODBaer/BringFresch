# App-Prüfung – Sackgassen, toter Code, Zoom (10.12.2026)

Geprüft mit der [App-Karte](app-karte.md) (aus dem Code erzeugt), einem Durchklicken im Browser (390×844, Touch, «Ohne WG ausprobieren»: keine Fehler in der Konsole, nichts ragt seitlich hinaus) und Suchen im Code. **Stand 15.12.:** 3 (nur «Foto mit KI»; die Lieblings-KI wird seit dem Resteabend «Mit KI» gebraucht), 4, 5 und 7 sind behoben, 1 auch (Gesten fragen `app.zoomed()`), 6 (alle `<details>` → Knopf `button.fold`, app.js) und 8 («Im Web suchen» stand schon unter dem Suchfeld, neu «Filter aus» bei keinen Treffern) ebenfalls. 2 ist mit PR 81 gebaut (24.12.), am echten Handy noch nicht geprüft.

## Was in Ordnung ist

- **Zoom ist nicht abgeschaltet.** `index.html` hat kein `user-scalable=no` / `maximum-scale`. Eingabefelder haben auf dem Handy 16 px (kein Hineinzoomen beim Antippen auf dem iPhone), Knöpfe `touch-action: manipulation` (kein Doppeltipp-Zoom), Zusammenziehen mit zwei Fingern ist erlaubt (`app.css`, «Kein Zoom-Falle auf dem Handy»).
- **Alle Knöpfe mit Id haben eine Funktion**, alle `$("…")` im Code finden ihr Element, alle Links auf `rechtliches.html#…` haben ihr Ziel, alle Server-Aufrufe der App gibt es im Worker.
- **Server-Endpunkte ohne App-Aufruf** sind gewollt: `/cal/…` (Kalender-Abo), `/erinnerung/…` (Kurzbefehl), `/backup`, `/health`, `/release/…` (Test-Freigabe).

## Befunde

| # | Was | Wo | Folge | Vorschlag | Aufwand |
|---|---|---|---|---|---|
| 1 | **Gezoomt wischt man ins Nirgendwo.** Die Wisch-Gesten prüfen nicht, ob gezoomt ist. Wer mit zwei Fingern hineinzoomt und dann seitlich schiebt, wechselt im Einkauf den Reiter bzw. im Plan die Woche; nach unten schieben löst «Herunterziehen = Abgleichen» aus. Dazu erlaubt `main { touch-action: pan-y pinch-zoom }` gezoomt kein seitliches Schieben: man sieht die rechte Hälfte nicht. | `app_einkauf.js` (Reiter wischen), `app_plan.js` `weekSwipe`, `app_sync.js` `pullToRefresh`, `app.css` `main` | Zoomen ist erlaubt, aber kaum brauchbar | Kleiner Helfer `zoomed()` (`visualViewport.scale > 1`) in `app.js`; die drei Gesten tun gezoomt nichts. `touch-action: pan-x pan-y pinch-zoom` auf `main`. Am iPhone prüfen. | klein, berührt aber `app_plan.js` (anderer Chat arbeitet dort) |
| 2 | **Zurück-Geste auf Android schliesst die App.** Kein `history`/`popstate`: Zurück aus einem Reiter, dem Menü-Blatt (`#msheet`) oder der Wochenwahl (`#wpop`) verlässt Obsonare. Echte `<dialog>` schliesst Chrome selbst. | `app_start.js` (Navigation) | Man landet ausserhalb der App | Beim Öffnen von Reiter ≠ Plan, `#msheet` und `#wpop` einen Eintrag mit `history.pushState` setzen, bei `popstate` schliessen bzw. zum Plan. | mittel |
| 3 | **«Lieblings-KI» ohne Wirkung.** Einstellungen → Mehr lässt ChatGPT/Claude/Gemini wählen «für Foto mit KI und Reste-Rezepte», aber «Foto mit KI» ist gesperrt («kommt bald») und ein Reste-Rezept gibt es nicht; die Wahl wird nirgends gelesen. | `index.html` `#aiPick`, `#addPhotoBtn`, `app_einstellungen.js` | Einstellung, die nichts tut; Knopf, der nichts tut | Beides ausblenden, bis «Foto mit KI» (plan.md Schritt 5) kommt. | klein |
| 4 | **Toter Code in `core.js`**: `kmlExport` (ersetzt durch `kmlLayers`), `farmWeek` (ersetzt durch `farmGroups`), `baseVariants`, `nutritionText`, `GOAL_LABEL` werden von der App und vom Worker nie benutzt (die ersten zwei nur noch von Tests). | `core.js`, `tests/core.test.mjs` | einige Dutzend Zeilen Ballast | Entfernen samt ihren Tests. | klein |
| 5 | **`recipe_importer.js` umgeht `store.js`**: liest und schreibt `localStorage` direkt mit eigenem Schlüssel, obwohl `CUSTOM_RECIPES_KEY` in `store.js` steht (Regel in CLAUDE.md: nie direkt). Wichtig für den Speicher-Umzug in Obsonare 2.0.0. | `recipe_importer.js` Z. 7, 24, 33 | Umzug `bringfrisch_*` → `obsonare_*` würde die eigenen Rezepte vergessen | Über `BF_STORE.load/save(KEYS.CUSTOM_RECIPES_KEY)` gehen. | klein |
| 6 | **Aufklappen mit `<details>` auf dem iPhone?** «Mehr» wurde auf einen Knopf umgebaut, weil `<details>` auf dem iPhone nicht aufging. Drei `<details>` gibt es noch: «Beim Ankommen erinnern» (`#pushKb`), «Alle exportieren» in den Hofläden, «Alles da» im Vorrat. | `index.html`, `app_hof.js`, `app_vorrat.js` | Vielleicht gleiche Sackgasse | Am iPhone antippen; geht es nicht, gleich wie «Mehr» umbauen. | klein |
| 7 | **«Nichts mehr zu kaufen 🎉» auch ohne Plan.** Sind alle Tage offen oder ist die Woche leer, sagt der Einkauf «Nichts mehr zu kaufen», statt auf den Plan zu zeigen. | `app_einkauf.js` `renderShop` | Missverständlich | Bei leerem Plan: «Noch nichts geplant» mit Knopf zum Plan. | klein |
| 8 | **«Keine Rezepte gefunden» ohne Ausweg.** Suche ohne Treffer im Reiter Rezepte zeigt nur den Satz. | `app_alle.js` | Sackgasse | Darunter «Im Web suchen» (wie «Rezept suchen», Fooby) und «Filter aus». | klein |

## Nicht geändert, nur notiert

- Viele Funktionen werden über `BF_APP` angeboten, aber nur in der eigenen Datei benutzt (z.B. `app_wahl.js`: `imgCache`, `loadImg`, `shrinkImage`). Kein Fehler, nur breiter als nötig; Liste in jeder Notiz unter «Von keiner anderen Datei benutzt».
- `app_sync.js` hängt an fast allem (benutzt 7 andere App-Dateien, wird von 12 benutzt): der Knoten, an dem ein Umbau am meisten bricht.

---
Verwandt: [App-Karte](app-karte.md) · [Refactoring-Plan](refactoring-plan.md) · [Übersicht](uebersicht.md)
